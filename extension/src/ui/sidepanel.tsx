/**
 * Gemini Browser Agent - side panel.
 *
 * Minimal chat panel. Connects to the local MCP server(s) of Gemini Browser
 * Agent over WebSocket (ws://127.0.0.1:17321-17330) and shows the chat with the
 * agent and a compact log of what it does. While the agent is working, the send
 * button turns into a red square that stops the task.
 */

import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './sidepanel.css';

import { SIDE_PANEL_PORT } from '../types';

import type { PageMessage, PanelNotice } from '../types';

const PORT_FIRST = 17321;
const PORT_LAST = 17330;
const SCAN_INTERVAL_MS = 3000;
// The agent thinks between tool calls; treat it as busy for a while after the last one.
const BUSY_GRACE_MS = 20_000;

type Activity = {
  id: string;
  tool: string;
  detail?: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  startedAt: number;
  endedAt?: number;
  summary?: string;
};

type ChatMessage = {
  id: string;
  from: 'user' | 'agent' | 'system';
  text: string;
  ts: number;
  kind?: 'ask';
  askId?: string;
  status?: 'pending' | 'answered' | 'expired' | 'cancelled';
  delivered?: boolean;
  answerTo?: string;
};

type SessionInfo = { name: string; port: number; pid: number; startedAt: number; stopped: boolean };

type Session = SessionInfo & {
  connected: boolean;
  activities: Activity[];
  chat: ChatMessage[];
};

type ServerMessage =
  | { type: 'hello', session: SessionInfo, activities: Activity[], chat: ChatMessage[] }
  | { type: 'activity', activity: Activity }
  | { type: 'chat', message: ChatMessage }
  | { type: 'session', session: SessionInfo };

type Action =
  | { type: 'server', port: number, message: ServerMessage }
  | { type: 'closed', port: number };

const upsert = <T extends { id: string }>(list: T[], item: T): T[] => {
  const index = list.findIndex(x => x.id === item.id);
  if (index === -1)
    return [...list, item];
  const copy = list.slice();
  copy[index] = item;
  return copy;
};

function reducer(state: Record<number, Session>, action: Action): Record<number, Session> {
  if (action.type === 'closed') {
    if (!state[action.port])
      return state;
    return { ...state, [action.port]: { ...state[action.port], connected: false } };
  }
  const { port, message } = action;
  const current = state[port];
  switch (message.type) {
    case 'hello':
      return { ...state, [port]: { ...message.session, connected: true, activities: message.activities, chat: message.chat } };
    case 'session':
      return current ? { ...state, [port]: { ...current, ...message.session } } : state;
    case 'activity':
      return current ? { ...state, [port]: { ...current, activities: upsert(current.activities, message.activity) } } : state;
    case 'chat':
      return current ? { ...state, [port]: { ...current, chat: upsert(current.chat, message.message) } } : state;
  }
  return state;
}

const TOOL_LABELS: Record<string, string> = {
  browser_navigate: 'Mở trang',
  browser_navigate_back: 'Quay lại',
  browser_click: 'Nhấn',
  browser_hover: 'Rê chuột',
  browser_type: 'Gõ chữ',
  browser_fill_form: 'Điền form',
  browser_select_option: 'Chọn',
  browser_press_key: 'Bấm phím',
  browser_snapshot: 'Đọc trang',
  browser_take_screenshot: 'Chụp màn hình',
  browser_tabs: 'Quản lý tab',
  browser_wait_for: 'Chờ',
  browser_evaluate: 'Chạy JavaScript',
  browser_run_code_unsafe: 'Chạy mã Playwright',
  browser_find: 'Tìm trên trang',
  browser_drag: 'Kéo thả',
  browser_drop: 'Thả file',
  browser_file_upload: 'Tải file lên',
  browser_handle_dialog: 'Xử lý hộp thoại',
  browser_console_messages: 'Đọc console',
  browser_network_requests: 'Xem network',
  browser_network_request: 'Xem request',
  browser_resize: 'Đổi kích thước',
  browser_emulate_media: 'Giả lập media',
  browser_close: 'Đóng trình duyệt',
};

const toolLabel = (tool: string) => TOOL_LABELS[tool] ?? tool;

// ---------------------------------------------------------------------------

// Extension logo (icons/ is copied next to sidepanel.html).
const Spark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <img src={size > 32 ? 'icons/icon-128.png' : 'icons/icon-48.png'} width={size} height={size} alt='' aria-hidden='true' />
);

const IconButton: React.FC<{ title: string, onClick: () => void, children: React.ReactNode }> = ({ title, onClick, children }) => (
  <button className='icon-button' title={title} aria-label={title} onClick={onClick}>{children}</button>
);

const App: React.FC = () => {
  const [sessions, dispatch] = useReducer(reducer, {});
  const sockets = useRef(new Map<number, WebSocket>());
  const [selectedPort, setSelectedPort] = useState<number | undefined>();
  const [now, setNow] = useState(Date.now());

  // Discover and connect to local servers.
  useEffect(() => {
    const connect = (port: number) => {
      if (sockets.current.has(port))
        return;
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      sockets.current.set(port, ws);
      ws.onmessage = event => {
        try {
          dispatch({ type: 'server', port, message: JSON.parse(event.data) });
        } catch {}
      };
      ws.onclose = () => {
        sockets.current.delete(port);
        dispatch({ type: 'closed', port });
      };
      ws.onerror = () => {};
    };
    const scan = () => {
      for (let port = PORT_FIRST; port <= PORT_LAST; port++)
        connect(port);
    };
    scan();
    const timer = setInterval(scan, SCAN_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      for (const ws of sockets.current.values())
        ws.close();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Tell the background that the panel is open (connections are then approved
  // without the dialog). Reconnect when the service worker restarts.
  useEffect(() => {
    let port: chrome.runtime.Port | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const open = () => {
      try {
        port = chrome.runtime.connect({ name: SIDE_PANEL_PORT });
        port.onDisconnect.addListener(() => {
          if (!closed)
            retry = setTimeout(open, 1000);
        });
      } catch {
        retry = setTimeout(open, 1000);
      }
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      port?.disconnect();
    };
  }, []);

  const send = (port: number, message: object) => {
    const ws = sockets.current.get(port);
    if (ws?.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify(message));
  };
  const sendAll = (message: object) => {
    for (const port of sockets.current.keys())
      send(port, message);
  };

  // Keyboard shortcut (Alt+Shift+X) and the in-page pill are handled by the background.
  useEffect(() => {
    const listener = (message: PanelNotice) => {
      if (message?.type === 'emergencyStopTriggered')
        sendAll({ type: 'stop' });
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const connected = Object.values(sessions).filter(s => s.connected).sort((a, b) => b.startedAt - a.startedAt);
  const session = connected.find(s => s.port === selectedPort) ?? connected[0];

  const stopTask = () => {
    sendAll({ type: 'stop' });
    void chrome.runtime.sendMessage<PageMessage>({ type: 'emergencyStop' }).catch(() => {});
  };

  const openManage = () => void chrome.runtime.sendMessage<PageMessage>({ type: 'openManagePage' });

  const cycleSession = () => {
    if (connected.length < 2 || !session)
      return;
    const index = connected.indexOf(session);
    setSelectedPort(connected[(index + 1) % connected.length].port);
  };

  return (
    <div className='panel'>
      <header className='header'>
        <div className='brand'>
          <Spark />
          <span>Gemini Browser Agent</span>
        </div>
        <div className='header-actions'>
          <IconButton title='Quản lý kết nối và token' onClick={openManage}>
            <svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
              <path d='M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7' />
              <path d='M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7' />
            </svg>
          </IconButton>
        </div>
      </header>

      {session ? (
        <Conversation session={session} now={now} send={message => send(session.port, message)} />
      ) : (
        <div className='empty'>
          <Spark size={28} />
          <div>Giao task trong Antigravity, tiến trình sẽ hiện ở đây.</div>
        </div>
      )}

      <Composer
        session={session}
        sessionCount={connected.length}
        now={now}
        send={message => session && send(session.port, message)}
        onStop={stopTask}
        onCycleSession={cycleSession}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------

type TimelineItem =
  | { kind: 'activity', ts: number, activity: Activity }
  | { kind: 'chat', ts: number, message: ChatMessage };

const Conversation: React.FC<{ session: Session, now: number, send: (message: object) => void }> = ({ session, now, send }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...session.activities.map(activity => ({ kind: 'activity' as const, ts: activity.startedAt, activity })),
      ...session.chat.map(message => ({ kind: 'chat' as const, ts: message.ts, message })),
    ];
    return items.sort((a, b) => a.ts - b.ts);
  }, [session.activities, session.chat]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stickToBottom.current)
      el.scrollTop = el.scrollHeight;
  }, [timeline.length, timeline[timeline.length - 1]]);

  const onScroll = () => {
    const el = scroller.current;
    if (el)
      stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  if (!timeline.length) {
    return (
      <div className='empty'>
        <Spark size={28} />
        <div>Đã kết nối với <b>{session.name}</b>. Đang chờ agent bắt đầu.</div>
      </div>
    );
  }

  return (
    <div className='conversation' ref={scroller} onScroll={onScroll}>
      {timeline.map(item => item.kind === 'activity'
        ? <ActivityLine key={item.activity.id} activity={item.activity} now={now} />
        : <Message key={item.message.id} message={item.message} send={send} />)}
    </div>
  );
};

const ActivityLine: React.FC<{ activity: Activity, now: number }> = ({ activity }) => {
  const icon = activity.status === 'running' ? <span className='spinner' />
    : activity.status === 'error' ? <span className='mark error'>!</span>
      : activity.status === 'stopped' ? <span className='mark error'>■</span>
        : <span className='mark'>✓</span>;
  return (
    <div className={'activity' + (activity.status === 'error' ? ' is-error' : '')} title={activity.summary || activity.tool}>
      {icon}
      <span className='activity-label'>{toolLabel(activity.tool)}</span>
      {activity.detail && <span className='activity-detail'>{activity.detail}</span>}
    </div>
  );
};

const Message: React.FC<{ message: ChatMessage, send: (message: object) => void }> = ({ message, send }) => {
  if (message.from === 'system')
    return <div className='system'>{message.text}</div>;

  if (message.kind === 'ask') {
    const pending = message.status === 'pending';
    const answer = (text: string) => send({ type: 'answer', askId: message.askId, text });
    return (
      <div className={'ask' + (pending ? ' pending' : '')}>
        <div className='text'>{message.text}</div>
        {pending ? (
          <div className='ask-actions'>
            <button className='chip primary' onClick={() => answer('Đồng ý')}>Đồng ý</button>
            <button className='chip' onClick={() => answer('Không đồng ý')}>Không</button>
          </div>
        ) : (
          <div className='meta'>{{ answered: 'Đã trả lời', expired: 'Hết thời gian chờ', cancelled: 'Đã huỷ', pending: '' }[message.status ?? 'pending']}</div>
        )}
      </div>
    );
  }

  if (message.from === 'user') {
    return (
      <div className='user-row'>
        <div className='user-bubble'>
          <div className='text'>{message.text}</div>
          {!message.answerTo && !message.delivered && <div className='meta'>chờ agent đọc</div>}
        </div>
      </div>
    );
  }

  return <div className='agent text'>{message.text}</div>;
};

// ---------------------------------------------------------------------------

const Composer: React.FC<{
  session?: Session,
  sessionCount: number,
  now: number,
  send: (message: object) => void,
  onStop: () => void,
  onCycleSession: () => void,
}> = ({ session, sessionCount, now, send, onStop, onCycleSession }) => {
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  const pendingAsk = session?.chat.find(m => m.kind === 'ask' && m.status === 'pending');
  const running = session && [...session.activities].reverse().find(a => a.status === 'running');
  const last = session?.activities[session.activities.length - 1];
  const lastAt = last ? (last.endedAt ?? now) : 0;
  const busy = !!session && !session.stopped && (!!running || !!pendingAsk || now - lastAt < BUSY_GRACE_MS);
  const hasText = !!text.trim();

  useEffect(() => {
    const el = input.current;
    if (!el)
      return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  }, [text]);

  const submit = () => {
    const value = text.trim();
    if (!value || !session)
      return;
    send(pendingAsk ? { type: 'answer', askId: pendingAsk.askId, text: value } : { type: 'chat', text: value });
    setText('');
  };

  let status: React.ReactNode;
  if (!session)
    status = <span className='status muted'>Chưa kết nối</span>;
  else if (session.stopped)
    status = <button className='status-button' onClick={() => send({ type: 'resume' })}>Đã dừng · <b>Tiếp tục</b></button>;
  else if (running)
    status = <span className='status'><span className='spinner small' />{toolLabel(running.tool)}…</span>;
  else
    status = <span className='status muted'>{busy ? 'Đang làm việc…' : 'Sẵn sàng'}</span>;

  return (
    <div className='composer'>
      <textarea
        ref={input}
        value={text}
        rows={1}
        disabled={!session}
        placeholder={pendingAsk ? 'Trả lời câu hỏi của agent…' : 'Nhắn cho agent…'}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className='composer-bar'>
        <div className='composer-left'>{status}</div>
        <div className='composer-right'>
          {session && (
            <button className='session-name' onClick={onCycleSession} title={sessionCount > 1 ? 'Đổi phiên' : `Cổng ${session.port}`}>
              {session.name}{sessionCount > 1 ? ` (${sessionCount})` : ''}
            </button>
          )}
          {busy && !hasText ? (
            <button className='round-button stop' onClick={onStop} title='Dừng nhiệm vụ (Alt+Shift+X)' aria-label='Dừng nhiệm vụ'>
              <span className='stop-square' />
            </button>
          ) : (
            <button className='round-button send' onClick={submit} disabled={!hasText || !session} title='Gửi' aria-label='Gửi'>
              <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.4' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M12 19V5M5 12l7-7 7 7' />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
