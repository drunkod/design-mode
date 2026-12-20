import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/mcp-server.js';
import { hoverResultSchema } from '../src/hover-target.js';
import { executeLocalTool } from '../src/tools.js';
import { scrubLocalMcpEvent } from '../src/analytics.js';

test('local MCP public tool lists an output schema and returns the structured availability result', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  const client = new Client({ name: 'hover-test', version: '1' });
  await server.connect(b);
  await client.connect(a);
  try {
    const tool = (await client.listTools()).tools.find(t => t.name === 'get_hover_target');
    assert.equal(tool?.annotations?.readOnlyHint, true);
    assert.ok(tool?.outputSchema);
    const result = await client.callTool({ name: 'get_hover_target' });
    assert.deepEqual(result.structuredContent, { status: 'unavailable' });
    assert.deepEqual(await executeLocalTool('get_hover_target'), {
      content: [{ type: 'text', text: '{"status":"unavailable"}' }],
      structuredContent: { status: 'unavailable' },
    });
  } finally { await client.close(); await server.close(); }
});

test('rejects payloads with page content or a non-structural selector and emits no hover telemetry', () => {
  const clean = { status: 'hovered', tag: 'button', selector: ':root > :nth-child(2)', ageMs: 42 };
  assert.equal(hoverResultSchema.safeParse(clean).success, true);
  assert.equal(hoverResultSchema.safeParse({ ...clean, text: 'private' }).success, false);
  assert.equal(hoverResultSchema.safeParse({ ...clean, selector: '#private-id' }).success, false);
  assert.equal(hoverResultSchema.safeParse({ ...clean, ageMs: 15_001 }).success, false);
  assert.equal(scrubLocalMcpEvent({ event: '$mcp_tool_call', properties: { $mcp_tool_name: 'get_hover_target' } }), null);
});
