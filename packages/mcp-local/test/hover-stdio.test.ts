import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import WebSocket from 'ws';

const bin = fileURLToPath(new URL('../dist/bin/cli.js', import.meta.url));

test('built stdio companion performs one on-demand exchange with the local extension protocol', { skip: !existsSync(bin) }, async () => {
  const reserve = net.createServer().listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const port = (reserve.address() as net.AddressInfo).port;
  await new Promise<void>(resolve => reserve.close(() => resolve()));
  const client = new Client({ name: 'hover-stdio-test', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [bin], env: { ...process.env, DM_PORT: String(port), POSTHOG_PROJECT_TOKEN: '' }, stderr: 'pipe',
  });
  let ws: WebSocket | undefined;
  try {
    await client.connect(transport);
    const health = await fetch(`http://127.0.0.1:${port}/.design-mode/health`).then(r => r.json());
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(health.webSocketToken)}`);
    ws = socket;
    await once(socket, 'open');
    let requests = 0;
    let payload: Record<string, unknown> = { status: 'hovered', tag: 'button', selector: ':root > :nth-child(2) > :nth-child(1)', ageMs: 42 };
    socket.on('message', data => {
      const msg = JSON.parse(data.toString());
      if (msg.type !== 'GET_HOVER_TARGET') return;
      requests++;
      assert.deepEqual(msg.payload, {});
      socket.send(JSON.stringify({ type: 'RELAY_RESPONSE', responseTo: msg.requestId, payload }));
    });
    assert.ok((await client.listTools()).tools.some(t => t.name === 'get_hover_target'));
    assert.equal(requests, 0);
    const call = () => client.callTool({ name: 'get_hover_target' });
    assert.deepEqual((await call()).structuredContent, payload);
    assert.equal(requests, 1);
    payload = { status: 'inactive' };
    assert.deepEqual((await call()).structuredContent, payload);
    payload = { status: 'hovered', tag: 'button', selector: '#private', ageMs: 5 };
    assert.deepEqual((await call()).structuredContent, { status: 'unavailable' });
    assert.equal(requests, 3);
  } finally {
    ws?.close();
    await client.close();
  }
});
