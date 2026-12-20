import type { HoverTargetResult } from '@shared/hover-target';

export const HOVER_FRESH_MS = 15_000;
const TAGS = new Set('a article aside button canvas code dd div dl dt em fieldset footer form h1 h2 h3 h4 h5 h6 header img input label li main nav ol option p pre section select small span strong svg table tbody td textarea th thead tr ul video'.split(' '));
const OMIT = '[data-dm-ui="1"], [data-dm-overlay], #dm-toolbar, #dm-hover, #dm-select, #dm-dim-label, #dm-hover-margin, #dm-hover-padding, #dm-select-margin, #dm-select-padding, #dm-axis-guides, #dm-distance, #dm-resize-dots, #dm-computed-layout, .dm-multi-overlay, .dm-comment-pin, .dm-comment-region, .dm-hover-pill';

export function structuralSelector(el: Element, root: Element): string | null {
  const segments: string[] = [];
  for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
    if (!node.parentElement || segments.length === 24) return null;
    const index = Array.prototype.indexOf.call(node.parentElement.children, node);
    if (index < 0 || index >= 100_000) return null;
    segments.push(`:nth-child(${index + 1})`);
  }
  const selector = [':root', ...segments.reverse()].join(' > ');
  return segments.length && selector.length <= 512 ? selector : null;
}

type Point = { x: number; y: number; at: number; epochAt: number };

export function createHoverTarget(w: Window, d: Document, now = () => w.performance.now(), epochNow = Date.now) {
  let route: string | null = null;
  let point: Point | null = null;
  let listeners: AbortController | null = null;

  const enabled = () => route !== null && route === w.location.href;
  const active = () => d.visibilityState === 'visible' && d.hasFocus();
  const clear = () => { point = null; };
  const disable = () => { route = null; clear(); listeners?.abort(); listeners = null; };

  function setEnabled(on: boolean) {
    disable();
    if (!on || !/^https?:$/.test(w.location.protocol) || w.top !== w) return false;
    route = w.location.href;
    listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    const record = (e: PointerEvent) => {
      if (!enabled()) { disable(); return; }
      if (!e.isTrusted || e.pointerType !== 'mouse') return;
      if (!active() || e.buttons) { clear(); return; }
      point = { x: e.clientX, y: e.clientY, at: now(), epochAt: epochNow() };
    };
    d.addEventListener('pointermove', record, options);
    d.addEventListener('pointerover', record, options);
    d.addEventListener('pointerout', e => { if (!e.relatedTarget) clear(); }, options);
    d.addEventListener('pointerdown', clear, options);
    d.addEventListener('pointercancel', clear, options);
    d.addEventListener('visibilitychange', clear, options);
    w.addEventListener('blur', clear, options);
    w.addEventListener('pagehide', disable, options);
    w.addEventListener('popstate', disable, options);
    w.addEventListener('hashchange', disable, options);
    (w as Window & { navigation?: EventTarget }).navigation?.addEventListener('currententrychange', () => {
      if (!enabled()) disable();
    }, options);
    return true;
  }

  function read(invalidatedAt = 0): HoverTargetResult {
    if (!enabled()) { if (route !== null) disable(); return { status: 'not_enabled' }; }
    if (!active()) { clear(); return { status: 'inactive' }; }
    // Browser-level focus events are authoritative when document.hasFocus() is ambiguous.
    if (point && point.epochAt <= invalidatedAt) clear();
    if (!point) return { status: 'no_hover' };
    const ageMs = Math.floor(now() - point.at);
    if (ageMs > HOVER_FRESH_MS) { clear(); return { status: 'stale' }; }
    const hit = d.elementFromPoint(point.x, point.y);
    if (!hit || ['iframe', 'frame', 'html', 'body'].includes(hit.localName) || hit.closest(OMIT)) return { status: 'no_hover' };
    const selector = structuralSelector(hit, d.documentElement);
    if (!selector) return { status: 'no_hover' };
    // Structural selectors omit authored IDs/classes, which may contain private content.
    const tag = TAGS.has(hit.localName) ? hit.localName : 'element';
    return { status: 'hovered', tag, selector, ageMs };
  }
  return { setEnabled, enabled, read, disable };
}
