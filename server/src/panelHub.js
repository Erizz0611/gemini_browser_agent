// Local WebSocket hub between this MCP server and the Chrome side panel.
//
// - Streams every tool call (activity) to the panel.
// - Carries chat both ways: user -> agent (queued, attached to the next tool
//   result or answered through ask_user) and agent -> user.
// - Receives the emergency stop / resume commands.
//
// Listens on 127.0.0.1 only and accepts connections only from the extension's
// own origin, so web pages cannot connect to it.

import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';

export const DEFAULT_EXTENSION_ID = 'mmlmfjhmonkocbjadbfplnigmagldckm';
export const PORT_FIRST = 17321;
export const PORT_LAST = 17330;
const HISTORY_LIMIT = 300;

let nextId = 1;
const newId = prefix => `${prefix}${Date.now().toString(36)}${(nextId++).toString(36)}`;

export class PanelHub extends EventEmitter {
  constructor({ sessionName, extensionId = DEFAULT_EXTENSION_ID, port, log = () => {} }) {
    super();
    this.sessionName = sessionName;
    this.allowedOrigin = `chrome-extension://${extensionId}`;
    this.fixedPort = port;
    this.log = log;
    this.port = undefined;
    this.startedAt = Date.now();
    this.stopped = false;
    this.activities = [];       // { id, tool, detail, status, startedAt, endedAt, summary }
    this.chat = [];             // { id, from: 'user'|'agent'|'system', text, ts, kind?, askId?, delivered?, status? }
    this._asks = new Map();     // askId -> { resolve, timer, entry }
    this._sockets = new Set();
  }

  get panelCount() { return this._sockets.size; }

  async start() {
    const ports = this.fixedPort ? [this.fixedPort] : range(PORT_FIRST, PORT_LAST);
    for (const port of ports) {
      try {
        await this._listen(port);
        this.port = port;
        this.log(`side panel hub on ws://127.0.0.1:${port}`);
        return port;
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
      }
    }
    this.log('side panel hub: no free port, panel features disabled');
    return undefined;
  }

  _listen(port) {
    return new Promise((resolve, reject) => {
      const http = createServer((req, res) => { res.writeHead(404); res.end(); });
      const wss = new WebSocketServer({
        server: http,
        verifyClient: ({ origin, req }) =>
          origin === this.allowedOrigin && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? ''),
      });
      wss.on('connection', ws => this._onConnection(ws));
      http.once('error', reject);
      http.listen(port, '127.0.0.1', () => {
        http.off('error', reject);
        http.on('error', error => this.log('hub error:', error.message));
        this._http = http;
        this._wss = wss;
        resolve();
      });
    });
  }

  close() {
    for (const ws of this._sockets) ws.close();
    this._wss?.close();
    this._http?.close();
  }

  // ---- connection handling ----

  _onConnection(ws) {
    this._sockets.add(ws);
    ws.on('close', () => this._sockets.delete(ws));
    ws.on('error', () => {});
    ws.on('message', data => {
      let message;
      try { message = JSON.parse(String(data)); } catch { return; }
      this._onMessage(message);
    });
    ws.send(JSON.stringify({
      type: 'hello',
      session: this._sessionInfo(),
      activities: this.activities,
      chat: this.chat,
    }));
  }

  _onMessage(message) {
    switch (message?.type) {
      case 'chat':
        if (typeof message.text === 'string' && message.text.trim())
          this.addUserMessage(message.text.trim().slice(0, 4000));
        break;
      case 'answer':
        if (typeof message.text === 'string')
          this._answer(message.askId, message.text.trim().slice(0, 4000));
        break;
      case 'stop':
        this.stop('Stopped from the Chrome side panel');
        break;
      case 'resume':
        this.resume();
        break;
    }
  }

  _sessionInfo() {
    return { name: this.sessionName, port: this.port, pid: process.pid, startedAt: this.startedAt, stopped: this.stopped };
  }

  _broadcast(message) {
    const data = JSON.stringify(message);
    for (const ws of this._sockets) {
      if (ws.readyState === ws.OPEN) ws.send(data);
    }
  }

  _push(list, item) {
    list.push(item);
    if (list.length > HISTORY_LIMIT) list.splice(0, list.length - HISTORY_LIMIT);
  }

  // ---- activity ----

  startActivity(tool, detail) {
    const activity = { id: newId('a'), tool, detail, status: 'running', startedAt: Date.now() };
    this._push(this.activities, activity);
    this._broadcast({ type: 'activity', activity });
    return activity.id;
  }

  finishActivity(id, status, summary) {
    const activity = this.activities.find(a => a.id === id);
    if (!activity) return;
    Object.assign(activity, { status, summary, endedAt: Date.now() });
    this._broadcast({ type: 'activity', activity });
  }

  // ---- chat ----

  _addChat(entry) {
    const full = { id: newId('m'), ts: Date.now(), ...entry };
    this._push(this.chat, full);
    this._broadcast({ type: 'chat', message: full });
    return full;
  }

  _updateChat(entry) {
    this._broadcast({ type: 'chat', message: entry });
  }

  addAgentMessage(text) {
    return this._addChat({ from: 'agent', text });
  }

  addSystemMessage(text) {
    return this._addChat({ from: 'system', text });
  }

  addUserMessage(text) {
    // A pending question takes the next chat message as its answer.
    const pending = [...this._asks.keys()][0];
    if (pending) {
      this._answer(pending, text);
      return;
    }
    this._addChat({ from: 'user', text, delivered: false });
  }

  /** Returns undelivered user messages and marks them delivered. */
  takeUserMessages() {
    const pending = this.chat.filter(m => m.from === 'user' && m.delivered === false);
    for (const message of pending) {
      message.delivered = true;
      this._updateChat(message);
    }
    return pending;
  }

  /** Shows a question in the panel; resolves with the answer, or null on timeout/stop. */
  ask(question, timeoutMs) {
    const askId = newId('q');
    const entry = this._addChat({ from: 'agent', kind: 'ask', askId, text: question, status: 'pending' });
    return new Promise(resolve => {
      const timer = setTimeout(() => this._closeAsk(askId, 'expired', null), timeoutMs);
      this._asks.set(askId, { resolve, timer, entry });
    });
  }

  _answer(askId, text) {
    if (!this._asks.has(askId)) return;
    this._addChat({ from: 'user', text, delivered: true, answerTo: askId });
    this._closeAsk(askId, 'answered', text);
  }

  _closeAsk(askId, status, value) {
    const ask = this._asks.get(askId);
    if (!ask) return;
    this._asks.delete(askId);
    clearTimeout(ask.timer);
    ask.entry.status = status;
    this._updateChat(ask.entry);
    ask.resolve(value);
  }

  // ---- emergency stop ----

  stop(reason) {
    if (this.stopped) return;
    this.stopped = true;
    for (const askId of [...this._asks.keys()]) this._closeAsk(askId, 'cancelled', null);
    for (const activity of this.activities) {
      if (activity.status === 'running') this.finishActivity(activity.id, 'stopped', 'Stopped by the user');
    }
    this.addSystemMessage('Đã dừng nhiệm vụ. Agent không dùng được trình duyệt cho tới khi bạn bấm Tiếp tục.');
    this._broadcast({ type: 'session', session: this._sessionInfo() });
    this.log('EMERGENCY STOP:', reason);
    this.emit('stop', reason);
  }

  resume() {
    if (!this.stopped) return;
    this.stopped = false;
    this.addSystemMessage('Đã tiếp tục. Agent dùng được trình duyệt trở lại.');
    this._broadcast({ type: 'session', session: this._sessionInfo() });
    this.emit('resume');
  }

  /** { promise, dispose }: promise resolves when stop() is next called; call dispose() when done waiting. */
  whenStopped() {
    if (this.stopped) return { promise: Promise.resolve(), dispose: () => {} };
    let listener;
    const promise = new Promise(resolve => { listener = resolve; this.once('stop', listener); });
    return { promise, dispose: () => this.off('stop', listener) };
  }
}

function range(first, last) {
  const result = [];
  for (let i = first; i <= last; i++) result.push(i);
  return result;
}
