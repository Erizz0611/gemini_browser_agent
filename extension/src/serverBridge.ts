/**
 * Gemini Browser Agent: lets the background tell the local MCP servers to stop,
 * so an emergency stop works even when the side panel is closed. Without this,
 * a server with an auth token could simply reconnect after the stop.
 *
 * Servers listen on ws://127.0.0.1:17321-17330 and accept only this extension's origin.
 */

const PORT_FIRST = 17321;
const PORT_LAST = 17330;

/** Sends { type: 'stop' } to every running server. Resolves with how many were reached. */
export async function stopAllServers(timeoutMs = 1500): Promise<number> {
  const ports: number[] = [];
  for (let port = PORT_FIRST; port <= PORT_LAST; port++)
    ports.push(port);
  const reached = await Promise.all(ports.map(port => sendStop(port, timeoutMs)));
  return reached.filter(Boolean).length;
}

function sendStop(port: number, timeoutMs: number): Promise<boolean> {
  return new Promise(resolve => {
    let ws: WebSocket;
    let done = false;
    const finish = (ok: boolean) => {
      if (done)
        return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      ws = new WebSocket(`ws://127.0.0.1:${port}`);
    } catch {
      finish(false);
      return;
    }
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'stop' }));
      // Give the frame a moment to leave before closing.
      setTimeout(() => finish(true), 100);
    };
    ws.onerror = () => finish(false);
    ws.onclose = () => finish(false);
  });
}
