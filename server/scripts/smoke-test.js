// Smoke test: starts the server over stdio like Antigravity does.
//   npm run smoke            -> list tools only (no Chrome needed)
//   npm run smoke -- --live  -> also open a page in your Chrome via the extension
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../src/index.js', import.meta.url));
const live = process.argv.includes('--live');

const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], stderr: 'inherit' });
const client = new Client({ name: 'smoke-test', version: '0.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`${tools.length} tools:`, tools.map(t => t.name).join(', '));

if (live) {
  console.log('Opening https://example.com in Chrome (approve the connection page if it appears)...');
  const nav = await client.callTool({ name: 'browser_navigate', arguments: { url: 'https://example.com' } }, undefined, { timeout: 180_000 });
  const text = nav.content?.map(c => c.text ?? '').join('\n') ?? '';
  console.log(nav.isError ? 'NAVIGATE FAILED:' : 'navigate ok:', text.slice(0, 600));
  const tabs = await client.callTool({ name: 'browser_tabs', arguments: { action: 'list' } });
  console.log('tabs:', tabs.content?.map(c => c.text ?? '').join('\n').slice(0, 400));
}

await client.close();
