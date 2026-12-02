// Tests the side panel hub without Chrome: a fake panel talks to the server
// over WebSocket while a fake agent calls tools over MCP.
//   npm run test:panel
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 17399;
const ORIGIN = 'chrome-extension://mmlmfjhmonkocbjadbfplnigmagldckm';
const serverPath = fileURLToPath(new URL('../src/index.js', import.meta.url));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failures++; };
const text = r => (r.content ?? []).map(c => c.text ?? '').join('\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const agent = new Client({ name: 'panel-test', version: '0' });
await agent.connect(new StdioClientTransport({
  command: process.execPath, args: [serverPath], stderr: 'ignore',
  env: { ...process.env, GBA_PANEL_PORT: String(PORT) },
}));

const tools = (await agent.listTools()).tools.map(t => t.name);
check(['ask_user', 'send_user_message', 'get_user_messages', 'browser_navigate'].every(n => tools.includes(n)), `tools listed (${tools.length})`);

// A web page origin must be refused.
const refused = await new Promise(resolve => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: 'https://evil.example' });
  ws.on('open', () => { ws.close(); resolve(false); });
  ws.on('error', () => resolve(true));
});
check(refused, 'foreign origin refused');

// Fake side panel.
const received = [];
const panel = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: ORIGIN });
panel.on('message', d => received.push(JSON.parse(String(d))));
await new Promise((resolve, reject) => { panel.on('open', resolve); panel.on('error', reject); });
await sleep(200);
check(received[0]?.type === 'hello' && received[0].session.port === PORT, 'hello received');

// Agent -> user
await agent.callTool({ name: 'send_user_message', arguments: { text: 'Đang mở trang' } });
await sleep(100);
check(received.some(m => m.type === 'chat' && m.message.from === 'agent' && m.message.text === 'Đang mở trang'), 'agent message reaches panel');

// User -> agent (queued)
panel.send(JSON.stringify({ type: 'chat', text: 'Dừng ở trang chủ nhé' }));
await sleep(100);
const got = text(await agent.callTool({ name: 'get_user_messages', arguments: {} }));
check(got.includes('Dừng ở trang chủ nhé'), 'user message delivered to agent');
check(text(await agent.callTool({ name: 'get_user_messages', arguments: {} })).includes('No new messages'), 'messages delivered once');

// ask_user round trip
const askPromise = agent.callTool({ name: 'ask_user', arguments: { question: 'Gửi form chứ?', timeout_seconds: 30 } });
await sleep(200);
const ask = received.find(m => m.type === 'chat' && m.message.kind === 'ask');
check(!!ask, 'question shown in panel');
panel.send(JSON.stringify({ type: 'answer', askId: ask?.message.askId, text: 'Có' }));
check(text(await askPromise).includes('User answered: Có'), 'answer returned to agent');

// Emergency stop
panel.send(JSON.stringify({ type: 'stop' }));
await sleep(200);
check(received.some(m => m.type === 'session' && m.session.stopped), 'panel told about stop');
const blocked = await agent.callTool({ name: 'browser_navigate', arguments: { url: 'https://example.com' } });
check(blocked.isError && text(blocked).includes('EMERGENCY STOP'), 'browser tools blocked while stopped');
check(!text(await agent.callTool({ name: 'send_user_message', arguments: { text: 'ok, đã dừng' } })).includes('EMERGENCY'), 'bridge tools still work while stopped');

// ask_user is cancelled by stop
panel.send(JSON.stringify({ type: 'resume' }));
await sleep(100);
const ask2 = agent.callTool({ name: 'ask_user', arguments: { question: 'Tiếp?', timeout_seconds: 30 } });
await sleep(200);
panel.send(JSON.stringify({ type: 'stop' }));
check(text(await ask2).includes('EMERGENCY STOP'), 'pending question cancelled by stop');

panel.send(JSON.stringify({ type: 'resume' }));
await sleep(100);
check(received.filter(m => m.type === 'session').at(-1)?.session.stopped === false, 'resume works');

// One-shot stop, as the extension background sends it with the panel closed:
// connect, send stop, close right away.
await new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { origin: ORIGIN });
  ws.on('open', () => { ws.send(JSON.stringify({ type: 'stop' })); setTimeout(() => { ws.close(); resolve(); }, 100); });
  ws.on('error', reject);
});
await sleep(200);
const blocked2 = await agent.callTool({ name: 'browser_navigate', arguments: { url: 'https://example.com' } });
check(blocked2.isError && text(blocked2).includes('EMERGENCY STOP'), 'one-shot stop (panel closed) blocks browser tools');
panel.send(JSON.stringify({ type: 'resume' }));
await sleep(100);

panel.close();
await agent.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
