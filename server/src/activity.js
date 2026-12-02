// Short, human-readable descriptions of tool calls for the side panel.

const truncate = (text, max) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};

const SECRET_FIELD = /pass|mật khẩu|mat khau|otp|cvv|cvc|pin|secret|token/i;

/** One-line description of the arguments of a tool call. */
export function describeArgs(tool, args = {}) {
  const el = args.element ? truncate(args.element, 60) : '';
  switch (tool) {
    case 'browser_navigate': return truncate(args.url, 120);
    case 'browser_click': return (args.doubleClick ? 'double: ' : '') + el;
    case 'browser_hover': return el;
    case 'browser_type': {
      const text = SECRET_FIELD.test(args.element ?? '') ? '••••••' : `"${truncate(args.text, 50)}"`;
      return `${text} → ${el}${args.submit ? ' (Enter)' : ''}`;
    }
    case 'browser_fill_form': {
      const fields = Array.isArray(args.fields) ? args.fields : [];
      return `${fields.length} field(s): ${truncate(fields.map(f => f.name).join(', '), 80)}`;
    }
    case 'browser_select_option': return `${truncate((args.values ?? []).join(', '), 40)} → ${el}`;
    case 'browser_press_key': return args.key ?? '';
    case 'browser_tabs': return [args.action, args.index ?? '', args.url ? truncate(args.url, 80) : ''].filter(Boolean).join(' ');
    case 'browser_wait_for':
      if (args.text) return `text "${truncate(args.text, 50)}"`;
      if (args.textGone) return `text gone "${truncate(args.textGone, 50)}"`;
      return args.time ? `${args.time}s` : '';
    case 'browser_evaluate': return truncate(args.function, 90);
    case 'browser_run_code_unsafe': return truncate(args.code, 90);
    case 'browser_drag': return `${truncate(args.startElement, 40)} → ${truncate(args.endElement, 40)}`;
    case 'browser_file_upload': return (args.paths ?? []).map(p => String(p).split(/[\\/]/).pop()).join(', ');
    case 'browser_handle_dialog': return args.accept ? 'accept' : 'dismiss';
    case 'browser_take_screenshot': return el || (args.fullPage ? 'full page' : 'viewport');
    case 'browser_find': return truncate(args.text ?? args.regex, 60);
    case 'browser_resize': return `${args.width}×${args.height}`;
    default: {
      const json = JSON.stringify(args);
      return json === '{}' ? '' : truncate(json, 100);
    }
  }
}

/** One-line summary of a tool result. */
export function summarizeResult(result) {
  const text = (result?.content ?? [])
    .filter(c => c.type === 'text')
    .map(c => c.text)
    .join('\n');
  if (result?.isError) return truncate(text || 'Error', 200);
  const url = text.match(/Page URL:\s*(\S+)/)?.[1];
  const title = text.match(/Page Title:\s*(.+)/)?.[1];
  if (url || title) return truncate([title, url].filter(Boolean).join(' — '), 200);
  const line = text.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#') && !l.startsWith('```'));
  return line ? truncate(line, 160) : '';
}
