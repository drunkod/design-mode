const assert = require('node:assert/strict');
const path = require('node:path');
const net = require('node:net');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { configureMcp } = require('./panel-actions.cjs');

module.exports = async ({ context, page, panelPage, panel, navigate, base, wait }) => {
  const root = path.resolve(__dirname, '../../../..');
  const reserve = net.createServer();
  await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve));
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const client = new Client({ name: 'hover-certification', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, 'packages/mcp-local/dist/bin/cli.js')],
    cwd: root,
    env: { ...process.env, DM_PORT: String(port), POSTHOG_PROJECT_TOKEN: '' },
  }));
  const read = async () => {
    const result = await client.callTool({ name: 'get_hover_target' });
    assert.ok(!result.isError, JSON.stringify(result));
    assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text));
    return result.structuredContent;
  };
  const hover = async (id) => {
    const box = await page.locator('#' + id).boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    return read();
  };
  try {
    const tools = await client.listTools();
    const tool = tools.tools.find(t => t.name === 'get_hover_target');
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.ok(tool.outputSchema.properties.selector);
    await panel(configureMcp, port);
    await panelPage.reload();
    await navigate(base + '/hover');
    await page.bringToFront();
    for (let i = 0; i < 10; i++) {
      if ((await read()).status !== 'unavailable') break;
      await wait(300);
    }
    assert.equal((await hover('heading')).status, 'not_enabled');
    await panelPage.locator('[data-dm-action="mcp"]').evaluate(button => button.click());
    const consent = panelPage.locator('[data-dm-action="toggle-hover-sharing"]');
    await consent.evaluate(button => button.click());
    await panelPage.locator('[data-dm-action="toggle-hover-sharing"][aria-pressed="true"]').waitFor();
    assert.equal((await read()).status, 'no_hover');
    const a = await hover('heading');
    const b = await hover('copy');
    for (const [result, tag, id] of [[a, 'h1', 'heading'], [b, 'p', 'copy']]) {
      assert.equal(result.status, 'hovered');
      assert.equal(result.tag, tag);
      assert.equal(await page.locator(result.selector).getAttribute('id'), id);
      assert.deepEqual(Object.keys(result).sort(), ['ageMs','selector','status','tag']);
    }
    assert.notEqual(a.selector, b.selector);
    console.log('PASS on-demand trusted mouse hover A→B without click', a.selector, b.selector);
    await page.evaluate(() => {
      document.querySelector('#heading').dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, clientX: 0, clientY: 0, pointerType: 'mouse',
      }));
    });
    assert.equal((await read()).selector, b.selector);
    await page.mouse.move(-5, 5);
    assert.equal((await read()).status, 'no_hover');
    await hover('heading');
    const other = await context.newPage();
    await other.goto(base.replace('localhost', '127.0.0.1') + '/other');
    assert.ok(['unavailable', 'inactive', 'not_enabled'].includes((await read()).status));
    await other.close();
    await page.bringToFront();
    assert.equal((await read()).status, 'no_hover');
    assert.equal((await hover('copy')).status, 'hovered');
    await wait(15_100);
    assert.equal((await read()).status, 'stale');
    assert.equal((await read()).status, 'no_hover');
    await consent.evaluate(button => button.click());
    await panelPage.locator('[data-dm-action="toggle-hover-sharing"][aria-pressed="false"]').waitFor();
    assert.equal((await hover('heading')).status, 'not_enabled');
    await consent.evaluate(button => button.click());
    await panelPage.locator('[data-dm-action="toggle-hover-sharing"][aria-pressed="true"]').waitFor();
    assert.equal((await hover('copy')).status, 'hovered');
    await page.evaluate(() => history.pushState({}, '', '/other-route'));
    assert.ok(['not_enabled','unavailable','inactive'].includes((await read()).status));
    console.log('PASS no untrusted synthetic input, pointer exit, tab/origin isolation, focus, stale and route checks');
  } finally {
    await client.close();
  }
};
