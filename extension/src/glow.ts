/**
 * Gemini Browser Agent: glowing Gemini-gradient border on tabs that the agent controls.
 *
 * The background keeps the set of controlled tabs; lib/glow.js (content script)
 * draws the border. A page that loads asks for its state with { type: 'glowQuery' }.
 */

const glowing = new Set<number>();

export function isGlowing(tabId: number | undefined): boolean {
  return tabId !== undefined && glowing.has(tabId);
}

export function setGlow(tabId: number, on: boolean): void {
  if (on)
    glowing.add(tabId);
  else
    glowing.delete(tabId);
  void notifyTab(tabId, on);
}

async function notifyTab(tabId: number, on: boolean): Promise<void> {
  const message = { type: 'gbaGlow', on };
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tabs opened before the extension was installed have no content script yet.
    if (!on)
      return;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/glow.js'] });
      await chrome.tabs.sendMessage(tabId, message);
    } catch {
      // chrome:// pages, the Web Store and similar cannot be scripted.
    }
  }
}

export type CursorEventKind = 'move' | 'down' | 'up' | 'wheel';

export function sendCursorEvent(tabId: number, kind: CursorEventKind, x: number, y: number): void {
  if (!glowing.has(tabId))
    return;
  void chrome.tabs.sendMessage(tabId, { type: 'gbaCursor', kind, x, y }).catch(() => {});
}

chrome.tabs.onRemoved.addListener(tabId => glowing.delete(tabId));
