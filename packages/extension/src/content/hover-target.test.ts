import test from 'node:test';
import assert from 'node:assert/strict';
import { createHoverTarget, HOVER_FRESH_MS } from './hover-target';

function fixture() {
  let time = 0, visible = true, focused = true, hit: any;
  const makeNode = (localName: string, parentElement?: any) => {
    const node: any = { localName, parentElement, children: [], closest: () => null };
    parentElement?.children.push(node);
    return node;
  };
  const doc = new EventTarget();
  const window = new EventTarget();
  const root = makeNode('html');
  const body = makeNode('body', root);
  const a = makeNode('button', body);
  const b = makeNode('a', body);
  const location = { href: 'http://example.test/a', protocol: 'http:' };
  Object.assign(window, { location, top: window, navigation: new EventTarget() });
  Object.assign(doc, { hasFocus: () => focused, elementFromPoint: (x: number) => hit ?? (x < 10 ? a : b), documentElement: root });
  Object.defineProperty(doc, 'visibilityState', { get: () => visible ? 'visible' : 'hidden' });
  const state = createHoverTarget(window as unknown as Window, doc as unknown as Document, () => time, () => 1_000 + time);
  function fire(target: EventTarget, name: string, props: Record<string, unknown> = {}) {
    const ev = new Event(name);
    Object.defineProperties(ev, Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { value: v }])));
    target.dispatchEvent(ev);
  }
  return {
    ...state, location, a, b, point: (x: number, isTrusted = true) => fire(doc, 'pointermove', {
      isTrusted, pointerType: 'mouse', buttons: 0, clientX: x, clientY: 3,
    }),
    exit: () => fire(doc, 'pointerout', { relatedTarget: null }),
    tabVisible: (next: boolean) => { visible = next; fire(doc, 'visibilitychange'); },
    focus: (next: boolean) => { focused = next; if (!next) fire(window, 'blur'); },
    advance: (delta: number) => { time += delta; },
    hit: (next: unknown) => { hit = next; },
    nav: () => fire((window as any).navigation, 'currententrychange'),
  };
}

test('trusted hover samples A → B resolve without authored attributes or a click', () => {
  const x = fixture();
  x.point(2);
  assert.deepEqual(x.read(), { status: 'not_enabled' });
  assert.equal(x.setEnabled(true), true);
  assert.deepEqual(x.read(), { status: 'no_hover' });
  x.point(2);
  const a = x.read();
  assert.deepEqual(a, { status: 'hovered', tag: 'button', selector: ':root > :nth-child(1) > :nth-child(1)', ageMs: 0 });
  x.point(22, false);
  assert.deepEqual(x.read(), a);
  x.point(22);
  assert.deepEqual(x.read(), { status: 'hovered', tag: 'a', selector: ':root > :nth-child(1) > :nth-child(2)', ageMs: 0 });
  x.hit(x.a);
  assert.deepEqual(x.read(), a, 'resolve the element currently hit, not the previously observed node');
});

test('blur, hidden document, exit and stale input never return the prior element', () => {
  const x = fixture();
  x.setEnabled(true);
  x.point(2);
  x.focus(false);
  assert.deepEqual(x.read(), { status: 'inactive' });
  x.focus(true);
  assert.deepEqual(x.read(), { status: 'no_hover' });
  x.point(2); x.tabVisible(false); x.point(22);
  assert.deepEqual(x.read(), { status: 'inactive' });
  x.tabVisible(true);
  assert.deepEqual(x.read(), { status: 'no_hover' });
  x.point(2); x.exit();
  assert.deepEqual(x.read(), { status: 'no_hover' });
  x.point(2); x.advance(HOVER_FRESH_MS + 1);
  assert.deepEqual(x.read(), { status: 'stale' });
  assert.deepEqual(x.read(), { status: 'no_hover' });
});

test('route change and revocation require a new explicit opt-in', () => {
  const x = fixture();
  x.setEnabled(true); x.point(2);
  x.location.href = 'http://example.test/b'; x.nav();
  x.location.href = 'http://example.test/a'; x.point(22);
  assert.deepEqual(x.read(), { status: 'not_enabled' });
  x.setEnabled(true); x.point(2); x.disable(); x.point(22);
  assert.deepEqual(x.read(), { status: 'not_enabled' });
  x.location.protocol = 'file:';
  assert.equal(x.setEnabled(true), false);
});

test('browser activation and worker restart invalidate old samples without revoking consent', () => {
  const x = fixture();
  x.setEnabled(true);
  x.point(2);
  assert.equal(x.read(999).status, 'hovered');
  assert.equal(x.read(1000).status, 'no_hover', 'same-ms sample is not newer than browser focus event');
  assert.equal(x.enabled(), true);
  x.advance(1);
  x.point(22);
  assert.equal(x.read(1000).status, 'hovered');
  assert.equal(x.read(1003).status, 'no_hover', 'a new worker must reject earlier samples');
  assert.equal(x.enabled(), true);
});
