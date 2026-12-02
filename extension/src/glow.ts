/**
 * Antigravity: glowing Gemini-green border + simulated cursor shown ONLY while
 * the agent is actively interacting with a tab, then auto-hidden once idle.
 */

const IDLE_TIMEOUT_MS = 2500;

const glowing = new Set<number>();
const dragging = new Set<number>();
const idleTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function isGlowing(tabId: number | undefined): boolean {
  return tabId !== undefined && glowing.has(tabId);
}

export function setGlow(tabId: number, on: boolean): void {
  clearIdleTimer(tabId);
  if (on) {
    glowing.add(tabId);
  } else {
    glowing.delete(tabId);
    dragging.delete(tabId);
  }
  void notifyTab(tabId, { type: 'gbaGlow', on }, on);
}

export function pulseGlow(tabId: number): void {
  const wasOn = glowing.has(tabId);
  glowing.add(tabId);
  if (!wasOn)
    void notifyTab(tabId, { type: 'gbaGlow', on: true }, true);
  scheduleIdleHide(tabId);
}

export type CursorEventKind = 'move' | 'down' | 'up' | 'wheel';

export function sendCursorEvent(tabId: number, kind: CursorEventKind, x: number, y: number): void {
  if (kind === 'down')
    dragging.add(tabId);
  else if (kind === 'up')
    dragging.delete(tabId);

  const wasOn = glowing.has(tabId);
  glowing.add(tabId);
  if (!wasOn)
    void notifyTab(tabId, { type: 'gbaGlow', on: true }, true);
  void notifyTab(tabId, { type: 'gbaCursor', kind, x, y }, true);

  if (dragging.has(tabId))
    clearIdleTimer(tabId);
  else
    scheduleIdleHide(tabId);
}

function clearIdleTimer(tabId: number): void {
  const timer = idleTimers.get(tabId);
  if (timer !== undefined) {
    clearTimeout(timer);
    idleTimers.delete(tabId);
  }
}

function scheduleIdleHide(tabId: number): void {
  clearIdleTimer(tabId);
  idleTimers.set(tabId, setTimeout(() => {
    idleTimers.delete(tabId);
    if (!dragging.has(tabId))
      setGlow(tabId, false);
  }, IDLE_TIMEOUT_MS));
}

async function notifyTab(tabId: number, message: object, injectIfMissing: boolean): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tabs opened before the extension was installed/reloaded have no content script yet.
    if (!injectIfMissing)
      return;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/glow.js'] });
      await chrome.tabs.sendMessage(tabId, message);
    } catch {
      // chrome:// pages, the Web Store and similar cannot be scripted.
    }
  }
}

chrome.tabs.onRemoved.addListener(tabId => {
  clearIdleTimer(tabId);
  glowing.delete(tabId);
  dragging.delete(tabId);
});
