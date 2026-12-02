/**
 * Gemini Browser Agent - side panel.
 *
 * Connects to the local MCP server(s) of Gemini Browser Agent over WebSocket
 * (ws://127.0.0.1:17321-17330) and shows:
 *   - what the agent is doing right now and a timeline of its tool calls,
 *   - a chat with the agent (messages, questions from ask_user),
 *   - an emergency stop that blocks the agent and disconnects it from all tabs.
 */

import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './colors.css';
import './sidepanel.css';

import type { PageMessage, PanelNotice } from '../types';

const PORT_FIRST = 17321;
const PORT_LAST = 17330;
const SCAN_INTERVAL_MS = 3000;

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
const clock = (ts: number) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const duration = (ms: number) => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;

const STATUS_ICON: Record<Activity['status'], string> = { running: '', done: '✓', error: '✕', stopped: '■' };

// ---------------------------------------------------------------------------

const App: React.FC = () => {
  const [sessions, dispatch] = useReducer(reducer, {});
  const sockets = useRef(new Map<number, WebSocket>());
  const [selectedPort, setSelectedPort] = useState<number | undefined>();
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState<string | undefined>();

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

  const send = (port: number, message: object) => {
    const ws = sockets.current.get(port);
    if (ws?.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify(message));
  };
  const sendAll = (message: object) => {
    for (const port of sockets.current.keys())
      send(port, message);
  };

  // Keyboard shortcut (Alt+Shift+X) handled by the background.
  useEffect(() => {
    const listener = (message: PanelNotice) => {
      if (message?.type === 'emergencyStopTriggered') {
        sendAll({ type: 'stop' });
        setNotice(`Đã dừng khẩn cấp bằng phím tắt. Đã ngắt ${message.disconnected} kết nối.`);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const connected = Object.values(sessions).filter(s => s.connected).sort((a, b) => b.startedAt - a.startedAt);
  const session = connected.find(s => s.port === selectedPort) ?? connected[0];

  const emergencyStop = async () => {
    sendAll({ type: 'stop' });
    try {
      const response = await chrome.runtime.sendMessage<PageMessage>({ type: 'emergencyStop' });
      setNotice(`Đã dừng khẩn cấp. Đã ngắt ${response?.disconnected ?? 0} kết nối với tab.`);
    } catch {
      setNotice('Đã gửi lệnh dừng tới agent.');
    }
  };

  const openManage = () => void chrome.runtime.sendMessage<PageMessage>({ type: 'openManagePage' });

  return (
    <div className='panel'>
      <header className='panel-header'>
        <div className='brand'>
          <span className={'dot ' + (connected.length ? 'dot-on' : 'dot-off')} />
          <span className='brand-name'>Gemini Browser Agent</span>
        </div>
        <button className='link-button' onClick={openManage} title='Quản lý kết nối và token'>Kết nối</button>
      </header>

      <button className='stop-button' onClick={emergencyStop} title='Alt+Shift+X'>
        <span className='stop-square' /> DỪNG KHẨN CẤP
      </button>
      <div className='stop-hint'>Phím tắt: Alt+Shift+X. Agent bị ngắt khỏi mọi tab và bị chặn dùng trình duyệt.</div>

      {notice && (
        <div className='notice' onClick={() => setNotice(undefined)}>{notice}</div>
      )}

      {connected.length > 1 && (
        <div className='session-tabs'>
          {connected.map(s => (
            <button key={s.port} className={'session-tab' + (s === session ? ' active' : '')} onClick={() => setSelectedPort(s.port)}>
              {s.name} <span className='muted'>:{s.port}</span>
            </button>
          ))}
        </div>
      )}

      {session ? <SessionView session={session} now={now} send={message => send(session.port, message)} /> : <EmptyState />}
    </div>
  );
};

const EmptyState: React.FC = () => (
  <div className='empty'>
    <div className='empty-title'>Chưa có agent nào kết nối</div>
    <div className='muted'>
      Giao task dùng trình duyệt cho agent trong Antigravity. Panel tự kết nối khi MCP server <code>gemini-browser-agent</code> chạy.
    </div>
  </div>
);

// ---------------------------------------------------------------------------

type TimelineItem =
  | { kind: 'activity', ts: number, activity: Activity }
  | { kind: 'chat', ts: number, message: ChatMessage };

const SessionView: React.FC<{ session: Session, now: number, send: (message: object) => void }> = ({ session, now, send }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...session.activities.map(activity => ({ kind: 'activity' as const, ts: activity.startedAt, activity })),
      ...session.chat.map(message => ({ kind: 'chat' as const, ts: message.ts, message })),
    ];
    return items.sort((a, b) => a.ts - b.ts);
  }, [session.activities, session.chat]);

  const running = [...session.activities].reverse().find(a => a.status === 'running');
  const pendingAsk = session.chat.find(m => m.kind === 'ask' && m.status === 'pending');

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

  return (
    <>
      {session.stopped ? (
        <div className='stopped-banner'>
          <div><strong>Agent đang bị dừng.</strong> Mọi thao tác trình duyệt đều bị chặn.</div>
          <button className='resume-button' onClick={() => send({ type: 'resume' })}>Tiếp tục</button>
        </div>
      ) : (
        <div className={'now-card' + (running ? ' busy' : '')}>
          {running ? (
            <>
              <span className='spinner' />
              <div className='now-text'>
                <div><strong>{toolLabel(running.tool)}</strong> <span className='muted'>{duration(now - running.startedAt)}</span></div>
                {running.detail && <div className='detail'>{running.detail}</div>}
              </div>
            </>
          ) : (
            <div className='muted'>Đang chờ, chưa làm gì.</div>
          )}
        </div>
      )}

      <div className='timeline' ref={scroller} onScroll={onScroll}>
        {timeline.length === 0 && <div className='muted center'>Tiến trình và tin nhắn sẽ hiện ở đây.</div>}
        {timeline.map(item => item.kind === 'activity'
          ? <ActivityRow key={item.activity.id} activity={item.activity} now={now} />
          : <ChatBubble key={item.message.id} message={item.message} send={send} />)}
      </div>

      <Composer pendingAsk={pendingAsk} send={send} />
    </>
  );
};

const ActivityRow: React.FC<{ activity: Activity, now: number }> = ({ activity, now }) => {
  const elapsed = (activity.endedAt ?? now) - activity.startedAt;
  return (
    <details className={'activity status-' + activity.status}>
      <summary>
        <span className='activity-icon'>{activity.status === 'running' ? <span className='spinner small' /> : STATUS_ICON[activity.status]}</span>
        <span className='activity-label'>{toolLabel(activity.tool)}</span>
        <span className='activity-detail'>{activity.detail}</span>
        <span className='activity-time'>{duration(elapsed)}</span>
      </summary>
      <div className='activity-body'>
        <div><span className='muted'>Tool:</span> <code>{activity.tool}</code> · {clock(activity.startedAt)}</div>
        {activity.detail && <div className='wrap'>{activity.detail}</div>}
        {activity.summary && <div className='wrap muted'>{activity.summary}</div>}
      </div>
    </details>
  );
};

const ChatBubble: React.FC<{ message: ChatMessage, send: (message: object) => void }> = ({ message, send }) => {
  if (message.from === 'system')
    return <div className='system-line'>{message.text}</div>;

  if (message.kind === 'ask') {
    const pending = message.status === 'pending';
    const answer = (text: string) => send({ type: 'answer', askId: message.askId, text });
    return (
      <div className={'ask-card' + (pending ? ' pending' : '')}>
        <div className='ask-title'>Agent hỏi bạn</div>
        <div className='wrap'>{message.text}</div>
        {pending ? (
          <div className='ask-actions'>
            <button className='btn btn-primary' onClick={() => answer('Đồng ý')}>Đồng ý</button>
            <button className='btn' onClick={() => answer('Không đồng ý')}>Không</button>
            <span className='muted small'>hoặc gõ câu trả lời bên dưới</span>
          </div>
        ) : (
          <div className='muted small'>{{ answered: 'Đã trả lời', expired: 'Hết thời gian chờ', cancelled: 'Đã huỷ', pending: '' }[message.status ?? 'pending']}</div>
        )}
      </div>
    );
  }

  const mine = message.from === 'user';
  return (
    <div className={'bubble-row ' + (mine ? 'mine' : 'theirs')}>
      <div className='bubble'>
        <div className='wrap'>{message.text}</div>
        <div className='bubble-meta'>
          {clock(message.ts)}
          {mine && !message.answerTo && (message.delivered ? ' · agent đã nhận' : ' · chờ agent đọc')}
        </div>
      </div>
    </div>
  );
};

const Composer: React.FC<{ pendingAsk?: ChatMessage, send: (message: object) => void }> = ({ pendingAsk, send }) => {
  const [text, setText] = useState('');
  const submit = () => {
    const value = text.trim();
    if (!value)
      return;
    if (pendingAsk)
      send({ type: 'answer', askId: pendingAsk.askId, text: value });
    else
      send({ type: 'chat', text: value });
    setText('');
  };
  return (
    <div className='composer'>
      <textarea
        value={text}
        placeholder={pendingAsk ? 'Trả lời câu hỏi của agent…' : 'Nhắn cho agent (agent đọc ở thao tác kế tiếp)…'}
        rows={2}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button className='btn btn-primary send-button' onClick={submit} disabled={!text.trim()}>Gửi</button>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
