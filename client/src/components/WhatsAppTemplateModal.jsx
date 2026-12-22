import React, { useState, useEffect, useRef, useCallback } from 'react';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import RightDrawer from './RightDrawer';
import WhatsAppIcon from './WhatsAppIcon';
import {
  WHATSAPP_PICKER_EVENT,
  buildWhatsAppUrl,
  renderTemplateContent,
  formatWhatsAppDigits,
} from '../utils/whatsapp';
import { Send, Search, CheckCircle2, FileText, ExternalLink } from 'lucide-react';

const WhatsAppTemplateModal = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const [payload, setPayload] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [messageText, setMessageText] = useState('');
  const cacheRef = useRef(null);

  const loadTemplates = useCallback(async () => {
    if (!user) {
      cacheRef.current = null;
      return [];
    }
    try {
      const res = await api.get('/whatsapp-templates');
      const list = Array.isArray(res.data) ? res.data : [];
      cacheRef.current = list;
      setTemplates(list);
      return list;
    } catch {
      return cacheRef.current || [];
    }
  }, [user]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!socket) return;
    const h = () => loadTemplates();
    socket.on('whatsapp_templates_updated', h);
    return () => socket.off('whatsapp_templates_updated', h);
  }, [socket, loadTemplates]);

  useEffect(() => {
    const openDirectlyInWhatsApp = (phone) => {
      const url = buildWhatsAppUrl(phone);
      if (!url) return;
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        window.location.href = url;
      }
    };

    const handler = async (e) => {
      const detail = e.detail || {};
      if (!detail.phone) return;

      // Fast path when cache already loaded: no templates => redirect immediately without opening modal
      if (Array.isArray(cacheRef.current) && cacheRef.current.length === 0) {
        openDirectlyInWhatsApp(detail.phone);
        return;
      }

      const openWithList = (list) => {
        setPayload(detail);
        setTemplates(list);
        setSearch('');
        const first = list[0];
        setSelectedId(first.id || first._id);
        setMessageText(
          renderTemplateContent(first.content, {
            ...detail,
            agent: user?.name || user?.username || '',
          })
        );
      };

      if (Array.isArray(cacheRef.current) && cacheRef.current.length > 0) {
        openWithList(cacheRef.current);
        loadTemplates();
        return;
      }

      setLoading(true);
      const list = await loadTemplates();
      setLoading(false);

      if (!list || list.length === 0) {
        openDirectlyInWhatsApp(detail.phone);
        return;
      }
      openWithList(list);
    };

    window.addEventListener(WHATSAPP_PICKER_EVENT, handler);
    return () => window.removeEventListener(WHATSAPP_PICKER_EVENT, handler);
  }, [user, loadTemplates]);

  const handleSelectTemplate = (tpl) => {
    const tid = tpl.id || tpl._id;
    setSelectedId(tid);
    setMessageText(
      renderTemplateContent(tpl.content, {
        ...payload,
        agent: user?.name || user?.username || '',
      })
    );
  };

  const handleSendWhatsApp = () => {
    if (!payload?.phone) return;
    const url = buildWhatsAppUrl(payload.phone, messageText.trim());
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    setPayload(null);
  };

  const filteredTemplates = templates.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (t.name || '').toLowerCase().includes(q) ||
      (t.category || '').toLowerCase().includes(q) ||
      (t.content || '').toLowerCase().includes(q)
    );
  });

  const displayName =
    payload?.name ||
    payload?.fields?.Name ||
    payload?.fields?.name ||
    'Customer';
  const digits = payload ? formatWhatsAppDigits(payload.phone) : '';

  return (
    <RightDrawer
      isOpen={!!payload}
      onClose={() => setPayload(null)}
      wide
      zIndex={1000025}
      title="Send WhatsApp Message"
      subtitle={payload ? `${displayName} (+${digits})` : ''}
      icon={<WhatsAppIcon size={20} fill="#16a34a" />}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={() => setPayload(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSendWhatsApp}
            style={{ background: '#16a34a', borderColor: '#16a34a', gap: 8 }}
          >
            <Send size={15} /> Open WhatsApp <ExternalLink size={13} />
          </button>
        </>
      }
    >
      {payload && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'block', marginBottom: 8 }}>
              Choose WhatsApp Template
            </label>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="input-field"
                placeholder="Search templates..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ paddingLeft: 36, marginBottom: 0, height: 36, fontSize: '0.84rem' }}
              />
            </div>

            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[1, 2, 3].map((n) => (
                  <div key={n} className="skeleton" style={{ height: 58, borderRadius: 12 }} />
                ))}
              </div>
            ) : filteredTemplates.length === 0 ? (
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-surface-2)', border: '1px solid var(--border)', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                <FileText size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                No WhatsApp templates found. You can still type a custom message below or ask your Admin to add templates.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 230, overflowY: 'auto', paddingRight: 4 }}>
                {filteredTemplates.map((tpl) => {
                  const tid = tpl.id || tpl._id;
                  const active = selectedId === tid;
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: active ? '1.5px solid #16a34a' : '1px solid var(--border)',
                        background: active ? 'rgba(22, 163, 74, 0.08)' : 'var(--bg-surface-2)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          {active && <CheckCircle2 size={14} color="#16a34a" />}
                          {tpl.name}
                        </span>
                        <span className="badge badge-primary" style={{ fontSize: '0.68rem' }}>
                          {tpl.category || 'General'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {tpl.content}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="input-group" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={{ margin: 0 }}>Message Preview (Editable)</label>
              {messageText && (
                <button
                  type="button"
                  onClick={() => { setSelectedId(''); setMessageText(''); }}
                  style={{ border: 'none', background: 'none', color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  Clear Text
                </button>
              )}
            </div>
            <textarea
              className="input-field"
              rows={5}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Select a template above or type your message..."
              style={{ marginBottom: 0, lineHeight: 1.5 }}
            />
          </div>
        </div>
      )}
    </RightDrawer>
  );
};

export default WhatsAppTemplateModal;
