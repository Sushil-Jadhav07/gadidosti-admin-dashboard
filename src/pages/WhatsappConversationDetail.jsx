import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquare, Bot, User } from 'lucide-react';
import Avatar from '../components/Avatar';
import { api, getToken } from '../services/api';

const POLL_INTERVAL_MS = 15000;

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
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchConversation = useCallback(async ({ silent } = {}) => {
    if (!silent) { setLoading(true); setError(''); }
    try {
      const res = await api.get(`/api/admin/whatsapp/conversations/${phone}`, getToken());
      if (res.success) {
        setMessages(res.data.messages || []);
        setError('');
      } else if (!silent) {
        setError(res.message || 'Conversation not found');
      }
    } catch {
      if (!silent) setError('Network error — could not load this conversation');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [phone]);

  useEffect(() => {
    fetchConversation();
    const interval = setInterval(() => fetchConversation({ silent: true }), POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchConversation]);

  return (
    <div className="space-y-4 animate-fade-in">
      <button onClick={() => navigate('/whatsapp')} className="flex items-center gap-1.5 text-sm text-neutral-500 hover:text-secondary transition-colors">
        <ArrowLeft size={15} /> Back to WhatsApp
      </button>

      <div className="flex items-center gap-3">
        <Avatar name={phone} size={44} />
        <div>
          <h1 className="text-xl font-poppins font-bold text-secondary font-mono">{phone}</h1>
          <p className="text-xs text-neutral-400">Full WhatsApp message history, read-only</p>
        </div>
      </div>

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
              const bubbleCls = isInbound
                ? 'bg-white text-neutral-700 border border-neutral-100 rounded-tl-sm'
                : 'bg-primary/10 text-primary-dark border border-primary/15 rounded-tr-sm';
              return (
                <div key={m.id} className={`flex ${isInbound ? 'justify-start' : 'justify-end'} mt-3`}>
                  <div className={`max-w-[78%] flex flex-col ${isInbound ? 'items-start' : 'items-end'}`}>
                    <div className={`flex items-center gap-1.5 mb-1 px-0.5 ${isInbound ? '' : 'flex-row-reverse'}`}>
                      {isInbound ? <User size={11} className="text-neutral-400" /> : <Bot size={11} className="text-primary" />}
                      <span className="text-[11px] font-semibold text-neutral-500">{isInbound ? 'Customer' : 'GadiDost Bot'}</span>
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
        </div>
      </div>
    </div>
  );
}
