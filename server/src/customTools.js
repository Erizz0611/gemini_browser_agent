// Custom tools for Gemini Browser Agent.
//
// Each entry is exposed to Antigravity next to Playwright's browser_* tools.
// A tool is: { name, description, inputSchema (JSON Schema), handler(args, ctx) }
//
// handler can return a string (sent back as text) or a full MCP result
// ({ content: [...] }). Use ctx.callTool(name, args) to reuse Playwright tools,
// for example 'browser_navigate', 'browser_snapshot', 'browser_click',
// 'browser_evaluate', 'browser_take_screenshot'.
//
// Example (uncomment to enable):
//
// export const customTools = [
//   {
//     name: 'page_title',
//     description: 'Return the title and URL of the current tab.',
//     inputSchema: { type: 'object', properties: {} },
//     annotations: { readOnlyHint: true },
//     async handler(args, ctx) {
//       return await ctx.callTool('browser_evaluate', {
//         function: '() => ({ title: document.title, url: location.href })',
//       });
//     },
//   },
// ];

export const customTools = [];
