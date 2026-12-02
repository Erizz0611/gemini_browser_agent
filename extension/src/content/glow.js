// Antigravity: content script that draws the Gemini-green border and simulated
// cursor around a tab while the AI agent actively operates on it.
(() => {
  const VERSION = 2;
  if (window.__gbaGlowVersion === VERSION)
    return;
  if (typeof window.__gbaGlowCleanup === 'function')
    window.__gbaGlowCleanup();
  document.querySelectorAll('gemini-browser-agent-glow').forEach(el => el.remove());
  window.__gbaGlowVersion = VERSION;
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

    /* Simulated Antigravity cursor (Claude / Figma multiplayer style in Gemini green) */
    .cursor-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .drag-svg {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none;
    }
    .drag-line {
      stroke: #34A853;
      stroke-width: 2.5;
      stroke-dasharray: 6 5;
      stroke-linecap: round;
      filter: drop-shadow(0 0 4px rgba(52, 168, 83, 0.7));
      opacity: 0;
      transition: opacity 0.12s;
    }
    .drag-line.visible { opacity: 0.92; }
    .drag-origin {
      fill: #34A853;
      stroke: #fff;
      stroke-width: 2;
      opacity: 0;
      transition: opacity 0.12s;
    }
    .drag-origin.visible { opacity: 0.95; }

    .agent-cursor {
      position: fixed;
      left: 0;
      top: 0;
      pointer-events: none;
      opacity: 0;
      transform: translate3d(-100px, -100px, 0);
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
      will-change: transform, opacity;
    }
    .agent-cursor.visible { opacity: 1; }
    .agent-cursor.dragging {
      transition: transform 40ms linear, opacity 220ms ease;
    }
    .cursor-arrow {
      display: block;
      width: 22px;
      height: 22px;
      margin-left: -4px;
      margin-top: -2px;
      filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.42)) drop-shadow(0 0 6px rgba(52, 168, 83, 0.45));
      transform-origin: 4px 2px;
      transition: transform 90ms ease;
    }
    .agent-cursor.pressed .cursor-arrow {
      transform: scale(0.86);
    }
    .hold-ring {
      position: absolute;
      left: -10px;
      top: -10px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2px solid #34A853;
      background: rgba(52, 168, 83, 0.22);
      box-shadow: 0 0 10px rgba(52, 168, 83, 0.65);
      opacity: 0;
      transform: scale(0.5);
      transition: opacity 120ms ease, transform 120ms ease;
    }
    .agent-cursor.pressed .hold-ring {
      opacity: 1;
      transform: scale(1);
    }
    .cursor-tag {
      position: absolute;
      left: 16px;
      top: 17px;
      padding: 2px 7px;
      border-radius: 6px;
      background: linear-gradient(135deg, #34A853, #1E8E3E);
      color: #fff;
      font: 600 10px/14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      letter-spacing: 0.01em;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.28);
    }
    .ripple {
      position: fixed;
      width: 14px;
      height: 14px;
      margin-left: -7px;
      margin-top: -7px;
      border-radius: 50%;
      border: 2.5px solid #34A853;
      background: rgba(52, 168, 83, 0.28);
      box-shadow: 0 0 12px rgba(52, 168, 83, 0.6);
      pointer-events: none;
      animation: ripple-out 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .ripple.wheel {
      border-color: #81C995;
      background: rgba(129, 201, 149, 0.16);
      animation-duration: 360ms;
    }
    @keyframes ripple-out {
      0% { transform: scale(0.4); opacity: 0.95; }
      100% { transform: scale(2.8); opacity: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      .frame, .glow, .spark { animation: none; }
      .agent-cursor { transition: none; }
    }
  `;

  let host;
  let root;
  let cursorEl;
  let cursorLayer;
  let dragLine;
  let dragOrigin;
  let hideTimer;
  let isPressed = false;
  let dragStart = null;
  let lastWheelRipple = 0;

  function show() {
    if (host?.isConnected)
      return;
    host = document.createElement('gemini-browser-agent-glow');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>${STYLE}</style>
      <div class="glow"></div>
      <div class="frame"></div>
      <div class="cursor-layer">
        <svg class="drag-svg" aria-hidden="true">
          <line class="drag-line" x1="0" y1="0" x2="0" y2="0" />
          <circle class="drag-origin" cx="0" cy="0" r="4.5" />
        </svg>
        <div class="agent-cursor" aria-hidden="true">
          <span class="hold-ring"></span>
          <svg class="cursor-arrow" viewBox="0 0 24 24" fill="none">
            <path d="M4.5 2.5L20 11.2L12.7 13.4L9.2 20.5L4.5 2.5Z" fill="#34A853" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/>
          </svg>
          <span class="cursor-tag">Antigravity</span>
        </div>
      </div>
      <div class="pill" role="status">
        <span class="spark"></span>
        <span>Antigravity đang điều khiển tab này</span>
        <button class="stop" title="Dừng khẩn cấp (Alt+Shift+X)">Dừng</button>
        <button class="close" title="Ẩn nhãn này">✕</button>
      </div>`;
    cursorLayer = root.querySelector('.cursor-layer');
    cursorEl = root.querySelector('.agent-cursor');
    dragLine = root.querySelector('.drag-line');
    dragOrigin = root.querySelector('.drag-origin');
    root.querySelector('.stop').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'emergencyStop' }).catch(() => {});
    });
    root.querySelector('.close').addEventListener('click', () => {
      root.querySelector('.pill').classList.add('hidden');
    });
    document.documentElement.appendChild(host);
  }

  function spawnRipple(x, y, extraClass) {
    if (!cursorLayer)
      return;
    const dot = document.createElement('span');
    dot.className = extraClass ? `ripple ${extraClass}` : 'ripple';
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
    cursorLayer.appendChild(dot);
    setTimeout(() => dot.remove(), 520);
  }

  function clearDragVisual() {
    dragStart = null;
    dragLine?.classList.remove('visible');
    dragOrigin?.classList.remove('visible');
    cursorEl?.classList.remove('dragging');
  }

  function handleCursor(kind, x, y) {
    if (!host?.isConnected)
      show();
    if (!cursorEl)
      return;

    cursorEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    cursorEl.classList.add('visible');

    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!isPressed)
        cursorEl?.classList.remove('visible');
    }, 4500);

    if (kind === 'down') {
      isPressed = true;
      dragStart = { x, y };
      cursorEl.classList.add('pressed');
      spawnRipple(x, y);
    } else if (kind === 'move') {
      if (isPressed && dragStart) {
        const dist = Math.hypot(x - dragStart.x, y - dragStart.y);
        if (dist > 8) {
          cursorEl.classList.add('dragging');
          dragLine.setAttribute('x1', String(dragStart.x));
          dragLine.setAttribute('y1', String(dragStart.y));
          dragLine.setAttribute('x2', String(x));
          dragLine.setAttribute('y2', String(y));
          dragOrigin.setAttribute('cx', String(dragStart.x));
          dragOrigin.setAttribute('cy', String(dragStart.y));
          dragLine.classList.add('visible');
          dragOrigin.classList.add('visible');
        }
      }
    } else if (kind === 'up') {
      const wasDragging = !!(dragStart && Math.hypot(x - dragStart.x, y - dragStart.y) > 8);
      isPressed = false;
      cursorEl.classList.remove('pressed');
      if (wasDragging)
        spawnRipple(x, y);
      clearDragVisual();
    } else if (kind === 'wheel') {
      const now = Date.now();
      if (now - lastWheelRipple > 240) {
        lastWheelRipple = now;
        spawnRipple(x, y, 'wheel');
      }
    }
  }

  function hide() {
    clearTimeout(hideTimer);
    isPressed = false;
    clearDragVisual();
    host?.remove();
    host = undefined;
    root = undefined;
    cursorEl = undefined;
    cursorLayer = undefined;
    dragLine = undefined;
    dragOrigin = undefined;
  }

  const onMessage = message => {
    if (message?.type === 'gbaGlow')
      message.on ? show() : hide();
    else if (message?.type === 'gbaCursor' && typeof message.x === 'number' && typeof message.y === 'number')
      handleCursor(message.kind, message.x, message.y);
  };

  chrome.runtime.onMessage.addListener(onMessage);

  window.__gbaGlowCleanup = () => {
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch {}
    hide();
  };

  chrome.runtime.sendMessage({ type: 'glowQuery' })
      .then(response => { if (response?.on) show(); })
      .catch(() => {});
})();
