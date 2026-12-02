// Tools that connect the agent with the user watching from the Chrome side panel.

const NO_PANEL = 'The Chrome side panel of Gemini Browser Agent is not open, so the user cannot see this. ' +
  'Ask in the Antigravity chat instead.';

export function bridgeTools(hub) {
  return [
    {
      name: 'send_user_message',
      description:
        'Show a message to the user in the Chrome side panel of Gemini Browser Agent, where the user watches what you do in the browser. ' +
        'Use it for short progress notes and to report the result when a browser task is done. Does not wait for a reply.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', description: 'Message to show (plain text, keep it short).' } },
        required: ['text'],
      },
      async handler({ text }) {
        hub.addAgentMessage(String(text ?? '').slice(0, 4000));
        return hub.panelCount ? 'Shown to the user in the side panel.' : `Saved, but ${NO_PANEL}`;
      },
    },
    {
      name: 'ask_user',
      description:
        'Ask the user a question in the Chrome side panel and wait for the answer. Use it before risky or irreversible browser actions ' +
        '(submitting forms, purchases, sending messages, deleting) and when you need information only the user has. ' +
        'Returns the answer, or a note that there was no answer.',
      inputSchema: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'The question, clear and self-contained.' },
          timeout_seconds: { type: 'number', description: 'How long to wait for an answer (default 300, max 1800).' },
        },
        required: ['question'],
      },
      async handler({ question, timeout_seconds }) {
        if (!hub.panelCount) return NO_PANEL;
        const timeout = Math.min(Math.max(Number(timeout_seconds) || 300, 10), 1800) * 1000;
        const answer = await hub.ask(String(question ?? '').slice(0, 4000), timeout);
        if (answer === null) {
          return hub.stopped
            ? 'The user pressed EMERGENCY STOP instead of answering. Stop the task now.'
            : 'No answer from the user in time. Do not take the risky action; ask again later or in the Antigravity chat.';
        }
        return `User answered: ${answer}`;
      },
    },
    {
      name: 'get_user_messages',
      description:
        'Read new messages the user typed in the Chrome side panel. New messages are also attached automatically to the result of ' +
        'every browser tool, so call this only when you are waiting for instructions without using the browser.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async handler() {
        const messages = hub.takeUserMessages();
        return messages.length ? formatUserMessages(messages) : 'No new messages from the user.';
      },
    },
  ];
}

export function formatUserMessages(messages) {
  const lines = messages.map(m => `- ${m.text}`).join('\n');
  return `\n[Message from the user via the Chrome side panel — read it and follow it before continuing]\n${lines}`;
}

export const STOPPED_TEXT =
  '⛔ EMERGENCY STOP: the user pressed the emergency stop button in Chrome. Do NOT call any more browser tools. ' +
  'End the current task now and tell the user (in the Antigravity chat) what you were doing when you were stopped. ' +
  'Browser tools stay blocked until the user presses Resume in the Chrome side panel.';
