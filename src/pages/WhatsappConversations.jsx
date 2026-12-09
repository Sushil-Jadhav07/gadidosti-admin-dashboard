import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { Search, Eye, MessageSquare, Headset } from 'lucide-react';
import { api, getToken } from '../services/api';

const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
// Live socket events (see below) handle the common case instantly — this is just a fallback in
// case a connection drops without the browser noticing right away.
const FALLBACK_POLL_INTERVAL_MS = 60000;

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Keeps a long message readable in the list view — the full text is always visible on the
// detail page, this is just a preview snippet.
function truncate(text, max = 70) {
  if (!text) return '—';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export default function WhatsappConversations() {
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const fetchConversations = useCallback(async ({ silent } = {}) => {
    if (!silent) { setLoading(true); setError(''); }
    try {
      const res = await api.get(`/api/admin/whatsapp/conversations${searchTerm ? `?search=${encodeURIComponent(searchTerm)}` : ''}`, getToken());
      if (res.success) {
        setConversations(res.data.conversations || []);
        setError('');
      } else if (!silent) {
        setError(res.message || 'Failed to load WhatsApp conversations');
      }
    } catch {
      if (!silent) setError('Network error — could not load WhatsApp conversations');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [searchTerm]);

  useEffect(() => {
    fetchConversations();
    const interval = setInterval(() => fetchConversations({ silent: true }), FALLBACK_POLL_INTERVAL_MS);

    const socket = io(BASE, { auth: { token: getToken() }, transports: ['websocket', 'polling'] });
    const refresh = () => fetchConversations({ silent: true });
    socket.on('whatsapp-message', refresh);
    socket.on('whatsapp-takeover-changed', refresh);

    return () => { clearInterval(interval); socket.disconnect(); };
  }, [fetchConversations]);

  const openConversation = (phone) => navigate(`/whatsapp/${phone}`);

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-poppins font-bold text-secondary">WhatsApp</h1>
        <p className="text-sm text-neutral-500 mt-1">Every conversation the booking bot has had — support requests, leads, and everything else</p>
      </div>

      <div className="card p-4">
        <div className="relative max-w-xs w-full">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            placeholder="Search by phone or name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="form-input pl-9"
          />
        </div>
      </div>

      {error && (
        <div className="card p-4 text-sm text-danger flex items-center gap-2">
          <span>{error}</span>
          <button onClick={() => fetchConversations()} className="underline">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="card p-10 flex justify-center">
          <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Phone</th>
                  <th>Name</th>
                  <th>Last Message</th>
                  <th>Messages</th>
                  <th>Last Activity</th>
                  <th className="text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {conversations.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-12 text-neutral-400">
                    <MessageSquare size={24} className="mx-auto mb-2 opacity-40" />
                    No WhatsApp conversations yet.
                  </td></tr>
                ) : conversations.map((c) => (
                  <tr key={c.phone}>
                    <td className="whitespace-nowrap font-mono text-sm text-neutral-700">
                      {c.phone}
                      {c.handled_by_admin && (
                        <span title={c.handled_by_name ? `Being handled by ${c.handled_by_name}` : 'Being handled by an admin'} className="inline-flex items-center gap-0.5 ml-1.5 text-[10px] font-semibold text-secondary bg-secondary/10 rounded px-1 py-0.5 align-middle">
                          <Headset size={10} /> Live
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">{c.client_name || <span className="text-neutral-300">Unregistered</span>}</td>
                    <td className="max-w-xs">
                      <span className={c.last_direction === 'outbound' ? 'text-neutral-400' : 'text-neutral-700'}>
                        {c.last_direction === 'outbound' ? '↩ ' : ''}{truncate(c.last_message)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-neutral-500">{c.message_count}</td>
                    <td className="whitespace-nowrap text-neutral-500">{formatDateTime(c.last_message_at)}</td>
                    <td className="text-center">
                      <button onClick={() => openConversation(c.phone)} className="p-1.5 text-primary bg-primary/10 rounded-lg hover:bg-primary/20 transition-colors" title="View Conversation">
                        <Eye size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
