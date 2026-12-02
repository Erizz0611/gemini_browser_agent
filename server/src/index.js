#!/usr/bin/env node
// Gemini Browser Agent - MCP server.
//
// Wraps the Playwright MCP server (extension mode) in-process and re-exposes
// all of its browser_* tools, plus:
//   - bridge tools (send_user_message, ask_user, get_user_messages) to talk to
//     the user in the Chrome side panel,
//   - custom tools from ./customTools.js.
// Every call is reported to the side panel; the panel's emergency stop blocks
// all browser tools until the user resumes.
// stdout is reserved for the MCP protocol: log to stderr only.

import { createRequire } from 'node:module';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { customTools } from './customTools.js';
import { bridgeTools, formatUserMessages, STOPPED_TEXT } from './bridgeTools.js';
import { PanelHub, DEFAULT_EXTENSION_ID } from './panelHub.js';
import { describeArgs, summarizeResult } from './activity.js';

const require = createRequire(import.meta.url);
const { createConnection } = require('@playwright/mcp');
const pkg = require('../package.json');

const log = (...args) => console.error('[gemini-browser-agent]', ...args);

// Settings can be overridden from the "env" block of mcp_config.json.
const config = {
  extension: true,
  sessionName: process.env.GBA_SESSION_NAME || 'Gemini Browser Agent',
  sessionColor: process.env.GBA_SESSION_COLOR || 'blue',
  background: process.env.GBA_BACKGROUND === '1',
};

const hub = new PanelHub({
  sessionName: config.sessionName,
  extensionId: process.env.GBA_EXTENSION_ID || DEFAULT_EXTENSION_ID,
  port: Number(process.env.GBA_PANEL_PORT) || undefined,
  log,
});

// ---- inner Playwright MCP server (recreated after an emergency stop) ----

let inner;  // Promise<{ server, client }>

function getInner() {
  inner ??= (async () => {
    const server = await createConnection(config);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: config.sessionName, version: pkg.version });
    await client.connect(clientSide);
    return { server, client };
  })();
  return inner;
}

async function closeInner() {
  const current = inner;
  inner = undefined;
  if (!current) return;
  try {
    const { server, client } = await current;
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  } catch (error) {
    log('close inner:', error?.message ?? error);
  }
}

// Emergency stop: drop the browser connection so in-flight actions die too.
hub.on('stop', () => void closeInner());

// ---- tool registry ----

const localTools = [...bridgeTools(hub), ...customTools];
const localByName = new Map(localTools.map(t => [t.name, t]));
const BRIDGE = new Set(bridgeTools(hub).map(t => t.name));
let playwrightToolsCache;

async function listAllTools() {
  if (!playwrightToolsCache) {
    const { client } = await getInner();
    playwrightToolsCache = (await client.listTools()).tools;
  }
  const own = localTools.map(({ name, description, inputSchema, annotations }) =>
    ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) }));
  return [...playwrightToolsCache.filter(t => !localByName.has(t.name)), ...own];
}

const ctx = {
  // Lets a custom tool call any Playwright tool, e.g.
  //   await ctx.callTool('browser_navigate', { url: 'https://example.com' })
  callTool: async (name, args = {}) => {
    if (hub.stopped) throw new Error('Emergency stop is active');
    const { client } = await getInner();
    return await client.callTool({ name, arguments: args }, undefined, { timeout: 10 * 60_000 });
  },
  hub,
  log,
};

async function runLocal(tool, args) {
  const result = await tool.handler(args, ctx);
  return typeof result === 'string' ? { content: [{ type: 'text', text: result }] } : result;
}

async function callTool(name, args) {
  const local = localByName.get(name);

  // Bridge tools talk to the user; they work even during an emergency stop.
  if (BRIDGE.has(name)) return await runLocal(local, args);

  if (hub.stopped) return { isError: true, content: [{ type: 'text', text: STOPPED_TEXT }] };

  const activityId = hub.startActivity(name, describeArgs(name, args));
  const stopWatch = hub.whenStopped();
  try {
    const work = local
      ? runLocal(local, args)
      : getInner().then(({ client }) => client.callTool({ name, arguments: args }, undefined, { timeout: 10 * 60_000 }));
    const result = await Promise.race([work, stopWatch.promise.then(() => 'stopped')]);
    if (result === 'stopped') {
      work.catch(() => {});
      return { isError: true, content: [{ type: 'text', text: STOPPED_TEXT }] };
    }
    hub.finishActivity(activityId, result.isError ? 'error' : 'done', summarizeResult(result));
    const messages = hub.takeUserMessages();
    if (!messages.length) return result;
    return { ...result, content: [...(result.content ?? []), { type: 'text', text: formatUserMessages(messages) }] };
  } catch (error) {
    const text = `Error in ${name}: ${error?.message ?? error}`;
    hub.finishActivity(activityId, 'error', text);
    return { isError: true, content: [{ type: 'text', text }] };
  } finally {
    stopWatch.dispose();
  }
}

// ---- outer server that Antigravity connects to ----

async function main() {
  await hub.start();

  const server = new Server(
    { name: 'gemini-browser-agent', version: pkg.version },
    {
      capabilities: { tools: {} },
      instructions:
        'Browser tools drive the user\'s real Chrome. The user watches progress in the Chrome side panel and can type messages ' +
        'there; those messages are attached to browser tool results and must be followed. Use ask_user before risky actions and ' +
        'send_user_message to report results. If a tool returns EMERGENCY STOP, stop the task immediately.',
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await listAllTools() }));
  server.setRequestHandler(CallToolRequestSchema, async request =>
    await callTool(request.params.name, request.params.arguments ?? {}));

  const shutdown = async () => {
    hub.close();
    await closeInner();
    process.exit(0);
  };
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(new StdioServerTransport());
  log(`ready (v${pkg.version}, ${customTools.length} custom tool(s), panel port ${hub.port ?? 'none'})`);
}

main().catch(error => {
  log('fatal:', error);
  process.exit(1);
});
