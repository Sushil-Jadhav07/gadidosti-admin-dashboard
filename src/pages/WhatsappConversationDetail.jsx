import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { ArrowLeft, MessageSquare, Bot, User, Headset, Send, Hand, Unlock } from 'lucide-react';
import Avatar from '../components/Avatar';
import { api, getToken, getStoredAuth } from '../services/api';

const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Interactive sends (buttons/lists) carry their options in `meta` — rendered as small chips
// under the body text so admin can see exactly what the customer was offered, not just the
// prompt line itself.
function MessageExtras({ message }) {
  const meta = message.meta || {};
  if (message.message_type === 'button' && Array.isArray(meta.buttons)) {
    return (
      <div className="flex flex-wrap gap-1 mt-1.5">
        {meta.buttons.map((b) => (
          <span key={b.id} className="text-[11px] bg-white/60 border border-current/20 rounded-full px-2 py-0.5">{b.title}</span>
        ))}
      </div>
    );
  }
  if (message.message_type === 'list' && Array.isArray(meta.rows)) {
    return (
      <div className="flex flex-col gap-0.5 mt-1.5">
        {meta.rows.map((r) => (
          <span key={r.id} className="text-[11px] bg-white/60 border border-current/20 rounded-lg px-2 py-0.5">{r.title}</span>
        ))}
      </div>
    );
  }
  return null;
}

export default function WhatsappConversationDetail() {
  const { phone } = useParams();
  const navigate = useNavigate();
  const currentUserId = getStoredAuth()?.user?.id;
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [handledByAdmin, setHandledByAdmin] = useState(false);
  const [handledByUserId, setHandledByUserId] = useState(null);
  const [handledByName, setHandledByName] = useState(null);
  const [takeoverBusy, setTakeoverBusy] = useState(false);
  const bottomRef = useRef(null);
  const socketRef = useRef(null);

  const fetchConversation = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/api/admin/whatsapp/conversations/${phone}`, getToken());
      if (res.success) {
        setMessages(res.data.messages || []);
        setHandledByAdmin(!!res.data.handledByAdmin);
        setHandledByUserId(res.data.handledByUserId || null);
        setHandledByName(res.data.handledByName || null);
        setError('');
      } else {
        setError(res.message || 'Conversation not found');
      }
    } catch {
      setError('Network error — could not load this conversation');
    } finally {
      setLoading(false);
    }
  }, [phone]);

  // Initial load over REST, live updates over the same socket connection ChatWindow.jsx already
  // uses — no polling once connected; a message or a takeover change pushes straight in.
  useEffect(() => {
    fetchConversation();

    const token = getToken();
    const socket = io(BASE, { auth: { token }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('whatsapp-message', ({ phone: msgPhone, message }) => {
      if (msgPhone !== phone || !message) return;
      setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
    });
    socket.on('whatsapp-takeover-changed', ({ phone: changedPhone, handledByAdmin: next, handledByUserId: nextUserId }) => {
      if (changedPhone !== phone) return;
      setHandledByAdmin(next);
      setHandledByUserId(nextUserId);
      if (!next) setHandledByName(null); // released — re-fetch would show null anyway, avoid a stale name lingering
    });

    return () => socket.disconnect();
  }, [phone, fetchConversation]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError('');
    try {
      const res = await api.post(`/api/admin/whatsapp/conversations/${phone}/messages`, { body }, getToken());
      if (!res.success) throw new Error(res.message || 'Failed to send message');
      setDraft('');
      // Sending auto-takes-over server-side — reflect that immediately rather than waiting on
      // the socket round-trip, which fires a moment later anyway.
      setHandledByAdmin(true);
      setHandledByUserId(currentUserId);
    } catch (err) {
      setSendError(err.message || 'Failed to send message — the customer may be outside the 24-hour reply window.');
    } finally {
      setSending(false);
    }
  };

  const handleTakeOver = async () => {
    setTakeoverBusy(true);
    try {
      const res = await api.post(`/api/admin/whatsapp/conversations/${phone}/takeover`, {}, getToken());
      if (res.success) { setHandledByAdmin(true); setHandledByUserId(currentUserId); }
    } finally {
      setTakeoverBusy(false);
    }
  };

  const handleRelease = async () => {
    setTakeoverBusy(true);
    try {
      const res = await api.post(`/api/admin/whatsapp/conversations/${phone}/release`, {}, getToken());
      if (res.success) { setHandledByAdmin(false); setHandledByUserId(null); setHandledByName(null); }
    } finally {
      setTakeoverBusy(false);
    }
  };

  const isHandledByMe = handledByAdmin && handledByUserId === currentUserId;

  return (
    <div className="space-y-4 animate-fade-in">
      <button onClick={() => navigate('/whatsapp')} className="flex items-center gap-1.5 text-sm text-neutral-500 hover:text-secondary transition-colors">
        <ArrowLeft size={15} /> Back to WhatsApp
      </button>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Avatar name={phone} size={44} />
          <div>
            <h1 className="text-xl font-poppins font-bold text-secondary font-mono">{phone}</h1>
            <p className="text-xs text-neutral-400">Full WhatsApp message history, live</p>
          </div>
        </div>
        {handledByAdmin ? (
          <button onClick={handleRelease} disabled={takeoverBusy} className="btn-secondary !py-2 text-sm flex items-center gap-1.5 disabled:opacity-50">
            <Unlock size={14} /> Release to Bot
          </button>
        ) : (
          <button onClick={handleTakeOver} disabled={takeoverBusy} className="btn-primary !py-2 text-sm flex items-center gap-1.5 disabled:opacity-50">
            <Hand size={14} /> Take Over
          </button>
        )}
      </div>

      {handledByAdmin && (
        <div className="card p-3 text-sm bg-secondary/5 border border-secondary/15 flex items-center gap-2">
          <Headset size={15} className="text-secondary flex-shrink-0" />
          <span className="text-secondary">
            {isHandledByMe ? 'You are' : (handledByName || 'An admin is')} handling this conversation — the bot is paused and won't reply to this customer until released.
          </span>
        </div>
      )}

      {error && (
        <div className="card p-4 text-sm text-danger flex items-center gap-2">
          <span>{error}</span>
          <button onClick={() => fetchConversation()} className="underline">Retry</button>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="p-3 bg-neutral-50" style={{ minHeight: '400px' }}>
          {loading ? (
            <div className="h-full flex items-center justify-center py-20">
              <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center px-4 py-20">
              <MessageSquare className="w-8 h-8 text-neutral-200 mb-2" />
              <p className="text-sm text-neutral-400">No messages found.</p>
            </div>
          ) : (
            messages.map((m) => {
              const isInbound = m.direction === 'inbound';
              const isAdminReply = !isInbound && m.meta?.sentByAdmin;
              const bubbleCls = isInbound
                ? 'bg-white text-neutral-700 border border-neutral-100 rounded-tl-sm'
                : isAdminReply
                ? 'bg-secondary text-white rounded-tr-sm'
                : 'bg-primary/10 text-primary-dark border border-primary/15 rounded-tr-sm';
              const senderLabel = isInbound ? 'Customer' : isAdminReply ? (m.meta?.adminName || 'Support Team') : 'GadiDost Bot';
              return (
                <div key={m.id} className={`flex ${isInbound ? 'justify-start' : 'justify-end'} mt-3`}>
                  <div className={`max-w-[78%] flex flex-col ${isInbound ? 'items-start' : 'items-end'}`}>
                    <div className={`flex items-center gap-1.5 mb-1 px-0.5 ${isInbound ? '' : 'flex-row-reverse'}`}>
                      {isInbound ? <User size={11} className="text-neutral-400" /> : isAdminReply ? <Headset size={11} className="text-secondary" /> : <Bot size={11} className="text-primary" />}
                      <span className="text-[11px] font-semibold text-neutral-500">{senderLabel}</span>
                    </div>
                    <div className={`text-sm rounded-2xl px-3.5 py-2 shadow-sm ${bubbleCls}`}>
                      <p className="whitespace-pre-wrap">{m.body || <span className="italic text-neutral-400">[{m.message_type || 'unknown'}]</span>}</p>
                      <MessageExtras message={m} />
                    </div>
                    <span className="text-[10px] text-neutral-300 mt-0.5 px-0.5">{formatTime(m.created_at)}</span>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSend} className="flex-shrink-0 flex items-center gap-2 p-3 border-t border-neutral-100">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Reply as support... (sends and takes over automatically)"
            disabled={sending}
            className="form-input !py-2 flex-1"
          />
          <button type="submit" disabled={sending || !draft.trim()} className="btn-primary !px-3.5 !py-2.5 flex-shrink-0 disabled:opacity-50">
            <Send size={16} />
          </button>
        </form>
        {sendError && <p className="text-xs text-danger px-3 pb-3">{sendError}</p>}
      </div>
      <p className="text-[11px] text-neutral-400 px-1">
        Only reliably delivers within 24 hours of the customer's last message — outside that window, WhatsApp may silently drop it.
      </p>
    </div>
  );
}
