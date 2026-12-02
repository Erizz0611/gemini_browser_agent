#!/usr/bin/env node
// Gemini Browser Agent - MCP server.
//
// Wraps the Playwright MCP server (extension mode) in-process and re-exposes
// all of its browser_* tools, plus any custom tools from ./customTools.js.
// stdout is reserved for the MCP protocol: log to stderr only.

import { createRequire } from 'node:module';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { customTools } from './customTools.js';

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

async function main() {
  // 1. Inner Playwright MCP server, talked to through an in-memory pipe.
  const inner = await createConnection(config);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await inner.connect(serverSide);
  const playwright = new Client({ name: config.sessionName, version: pkg.version });
  await playwright.connect(clientSide);

  const customByName = new Map(customTools.map(t => [t.name, t]));
  const ctx = {
    // Lets a custom tool call any Playwright tool, e.g.
    //   await ctx.callTool('browser_navigate', { url: 'https://example.com' })
    callTool: (name, args = {}) => playwright.callTool({ name, arguments: args }),
    log,
  };

  // 2. Outer server that Antigravity connects to.
  const server = new Server(
    { name: 'gemini-browser-agent', version: pkg.version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const { tools } = await playwright.listTools();
    const own = customTools.map(({ name, description, inputSchema, annotations }) =>
      ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) }));
    return { tools: [...tools.filter(t => !customByName.has(t.name)), ...own] };
  });

  server.setRequestHandler(CallToolRequestSchema, async request => {
    const { name, arguments: args = {} } = request.params;
    const custom = customByName.get(name);
    if (!custom)
      return await playwright.callTool({ name, arguments: args });
    try {
      const result = await custom.handler(args, ctx);
      return typeof result === 'string' ? { content: [{ type: 'text', text: result }] } : result;
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: `Error in ${name}: ${error?.message ?? error}` }] };
    }
  });

  const shutdown = async () => {
    await playwright.close().catch(() => {});
    await inner.close().catch(() => {});
    process.exit(0);
  };
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(new StdioServerTransport());
  log(`ready (v${pkg.version}, ${customTools.length} custom tool(s))`);
}

main().catch(error => {
  log('fatal:', error);
  process.exit(1);
});
