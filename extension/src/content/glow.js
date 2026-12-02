// Gemini Browser Agent: content script that draws the Gemini-gradient glow
// around a tab while the AI agent controls it. Classic script (no imports).
(() => {
  if (window.__geminiBrowserAgentGlow)
    return;
  window.__geminiBrowserAgentGlow = true;

  const STYLE = `
    :host { all: initial; }
    .frame, .glow {
      position: fixed;
      inset: 0;
      pointer-events: none;
    }
    .frame {
      padding: 4px;
      background: linear-gradient(90deg, #34A853, #1E8E3E, #81C995, #1E8E3E, #34A853);
      background-size: 200vw 100%;
      background-repeat: repeat-x;
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
      mask-composite: exclude;
      animation: flow 5s linear infinite;
    }
    .glow {
      box-shadow:
        inset 0 0 22px 6px rgba(52, 168, 83, 0.78),
        inset 0 0 52px 14px rgba(30, 142, 62, 0.42),
        inset 0 0 96px 26px rgba(129, 201, 149, 0.25);
      animation: breathe 2.8s ease-in-out infinite;
    }
    .pill {
      position: fixed;
      left: 50%;
      bottom: 14px;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 6px 5px 12px;
      border-radius: 999px;
      background: rgba(18, 28, 22, 0.9);
      color: #fff;
      font: 500 12px/18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.25), 0 0 0 1px rgba(52, 168, 83, 0.65);
      pointer-events: auto;
      user-select: none;
      transition: opacity 0.2s;
    }
    .pill.hidden { opacity: 0; pointer-events: none; }
    .spark {
      width: 14px; height: 14px; flex-shrink: 0;
      background: linear-gradient(135deg, #81C995, #34A853 55%, #1E8E3E);
      clip-path: polygon(50% 0, 61% 39%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 39%);
      animation: twinkle 2.8s ease-in-out infinite;
    }
    button {
      all: unset;
      cursor: pointer;
      padding: 2px 10px;
      border-radius: 999px;
      background: #d1242f;
      color: #fff;
      font-weight: 700;
    }
    button:hover { filter: brightness(1.12); }
    .close { background: transparent; padding: 2px 6px; opacity: 0.7; font-weight: 400; }
    .close:hover { opacity: 1; filter: none; }
    @keyframes flow { to { background-position: 200vw 0; } }
    @keyframes breathe { 0%, 100% { opacity: 0.75; } 50% { opacity: 1; } }
    @keyframes twinkle { 0%, 100% { transform: scale(0.85); } 50% { transform: scale(1.1); } }
    @media (prefers-reduced-motion: reduce) {
      .frame, .glow, .spark { animation: none; }
    }
  `;

  let host;

  function show() {
    if (host?.isConnected)
      return;
    host = document.createElement('gemini-browser-agent-glow');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>${STYLE}</style>
      <div class="glow"></div>
      <div class="frame"></div>
      <div class="pill" role="status">
        <span class="spark"></span>
        <span>Antigravity đang điều khiển tab này</span>
        <button class="stop" title="Dừng khẩn cấp (Alt+Shift+X)">Dừng</button>
        <button class="close" title="Ẩn nhãn này">✕</button>
      </div>`;
    root.querySelector('.stop').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'emergencyStop' }).catch(() => {});
    });
    root.querySelector('.close').addEventListener('click', () => {
      root.querySelector('.pill').classList.add('hidden');
    });
    document.documentElement.appendChild(host);
  }

  function hide() {
    host?.remove();
    host = undefined;
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'gbaGlow')
      message.on ? show() : hide();
  });

  chrome.runtime.sendMessage({ type: 'glowQuery' })
      .then(response => { if (response?.on) show(); })
      .catch(() => {});
})();
