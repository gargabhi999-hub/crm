import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../utils/api';
import PageHeader from '../components/PageHeader';
import RightDrawer from '../components/RightDrawer';
import WhatsAppIcon from '../components/WhatsAppIcon';
import {
  Plus, Search, Edit2, Trash2, MessageCircle, Building2, Check, X, Shield
} from 'lucide-react';

const CATEGORIES = ['General', 'Follow-up', 'Appointment', 'Receipt / Payment', 'Greeting', 'Offer'];
const PLACEHOLDERS = ['{{name}}', '{{phone}}', '{{agent}}', '{{amount}}'];

const WhatsappTemplates = () => {
  const { user, hasFeature } = useAuth();
  const { socket } = useSocket();
  const isSuperAdmin = user?.role === 'superadmin';
  const canManage = ['superadmin', 'admin'].includes(user?.role) && hasFeature('whatsappTemplates');

  const [templates, setTemplates] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'General',
    content: '',
    isActive: true,
    adminId: '',
  });

  const fetchTemplates = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ includeInactive: 'true' });
      if (isSuperAdmin && companyFilter !== 'all') {
        params.append('adminId', companyFilter);
      }
      const res = await api.get(`/whatsapp-templates?${params.toString()}`);
      setTemplates(res.data || []);
    } catch (err) {
      console.error('Failed to fetch WhatsApp templates:', err);
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, companyFilter]);

  useEffect(() => {
    if (isSuperAdmin) {
      api.get('/reports/companies').then((r) => setCompanies(r.data || [])).catch(() => {});
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    fetchTemplates();
    if (!socket) return;
    const h = () => fetchTemplates();
    socket.on('whatsapp_templates_updated', h);
    return () => socket.off('whatsapp_templates_updated', h);
  }, [fetchTemplates, socket]);

  if (!['superadmin', 'admin'].includes(user?.role) || (!isSuperAdmin && !hasFeature('whatsappTemplates'))) {
    return (
      <div className="glass-panel" style={{ padding: 60, textAlign: 'center' }}>
        <Shield size={46} style={{ opacity: 0.2, margin: '0 auto 14px', display: 'block' }} />
        <h3>Access Restricted</h3>
        <p style={{ color: 'var(--text-muted)', marginTop: 8 }}>
          WhatsApp Templates management is not enabled for your account.
        </p>
      </div>
    );
  }

  const openDrawer = (tpl = null) => {
    if (tpl) {
      setEditing(tpl);
      setForm({
        name: tpl.name || '',
        category: tpl.category || 'General',
        content: tpl.content || '',
        isActive: tpl.isActive !== false,
        adminId: tpl.adminId || '',
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        category: 'General',
        content: '',
        isActive: true,
        adminId: isSuperAdmin && companyFilter !== 'all' ? companyFilter : '',
      });
    }
    setDrawerOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.content.trim()) {
      alert('Template name and content are required.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/whatsapp-templates/${editing.id || editing._id}`, {
          name: form.name,
          category: form.category,
          content: form.content,
          isActive: form.isActive,
        });
      } else {
        await api.post('/whatsapp-templates', form);
      }
      setDrawerOpen(false);
      fetchTemplates();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to save WhatsApp template');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tpl) => {
    if (!window.confirm(`Delete template "${tpl.name}"?`)) return;
    try {
      await api.delete(`/whatsapp-templates/${tpl.id || tpl._id}`);
      fetchTemplates();
    } catch (err) {
      alert(err.response?.data?.error || 'Delete failed');
    }
  };

  const handleToggleActive = async (tpl) => {
    try {
      await api.put(`/whatsapp-templates/${tpl.id || tpl._id}`, {
        isActive: !(tpl.isActive !== false),
      });
      fetchTemplates();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update status');
    }
  };

  const insertPlaceholder = (token) => {
    setForm((p) => ({ ...p, content: p.content ? `${p.content} ${token}` : token }));
  };

  const filtered = templates.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (t.name || '').toLowerCase().includes(q) ||
      (t.category || '').toLowerCase().includes(q) ||
      (t.content || '').toLowerCase().includes(q)
    );
  });

  const companyNameById = Object.fromEntries(companies.map((c) => [c.id, c.name]));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="WhatsApp Templates"
        actions={
          canManage ? (
            <button type="button" className="btn btn-primary" onClick={() => openDrawer()} style={{ gap: 6 }}>
              <Plus size={15} /> Create Template
            </button>
          ) : null
        }
      />

      <div className="glass-panel" style={{ padding: '14px 18px', marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 200, position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="input-field"
              placeholder="Search templates by name, category, or message..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 38, marginBottom: 0 }}
            />
          </div>
          {isSuperAdmin && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={15} color="var(--text-muted)" />
              <select
                className="input-field"
                style={{ marginBottom: 0, minWidth: 190 }}
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
              >
                <option value="all">All Companies</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid-cards">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="glass-panel" style={{ padding: 18 }}>
              <div className="skeleton" style={{ height: 18, width: '60%', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 54, width: '100%', marginBottom: 12 }} />
              <div className="skeleton" style={{ height: 28, width: '45%' }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel" style={{ padding: '60px 24px', textAlign: 'center' }}>
          <MessageCircle size={42} style={{ opacity: 0.2, margin: '0 auto 12px', display: 'block', color: '#16a34a' }} />
          <h3>No WhatsApp Templates Yet</h3>
          <p style={{ color: 'var(--text-muted)', marginTop: 6, marginBottom: 18 }}>
            Create reusable WhatsApp templates for your agents to send directly from their phones.
          </p>
          {canManage && (
            <button type="button" className="btn btn-primary" onClick={() => openDrawer()}>
              <Plus size={15} /> Create First Template
            </button>
          )}
        </div>
      ) : (
        <div className="grid-cards">
          {filtered.map((tpl) => {
            const active = tpl.isActive !== false;
            return (
              <div key={tpl.id || tpl._id} className="glass-panel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span style={{ width: 26, height: 26, borderRadius: 8, background: 'rgba(22,163,74,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <WhatsAppIcon size={14} fill="#16a34a" />
                      </span>
                      <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {tpl.name}
                      </h3>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <span className="badge badge-primary">{tpl.category || 'General'}</span>
                      <span className={`badge ${active ? 'badge-success' : 'badge-danger'}`}>
                        {active ? 'Active' : 'Inactive'}
                      </span>
                      {isSuperAdmin && tpl.adminId && companyNameById[tpl.adminId] && (
                        <span className="badge" style={{ background: 'var(--bg-surface-2)', color: 'var(--text-secondary)' }}>
                          {companyNameById[tpl.adminId]}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-surface-2)', border: '1px solid var(--border)', fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', flex: 1 }}>
                  {tpl.content}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--border)', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                    onClick={() => handleToggleActive(tpl)}
                  >
                    {active ? <><X size={13} /> Disable</> : <><Check size={13} /> Enable</>}
                  </button>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '5px 10px', fontSize: '0.75rem', gap: 4 }}
                      onClick={() => openDrawer(tpl)}
                    >
                      <Edit2 size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => handleDelete(tpl)}
                      title="Delete Template"
                    >
                      <Trash2 size={15} color="var(--danger)" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RightDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? 'Edit WhatsApp Template' : 'New WhatsApp Template'}
        icon={<WhatsAppIcon size={18} fill="#16a34a" />}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDrawerOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" form="wa-template-form" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Update Template' : 'Create Template'}
            </button>
          </>
        }
      >
        <form id="wa-template-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {isSuperAdmin && !editing && (
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label>Company / Admin (Optional)</label>
              <select
                className="input-field"
                value={form.adminId}
                onChange={(e) => setForm((p) => ({ ...p, adminId: e.target.value }))}
              >
                <option value="">Select Admin...</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="input-group" style={{ marginBottom: 0 }}>
            <label>Template Name *</label>
            <input
              type="text"
              className="input-field"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g., Callback Reminder / Donation Details"
              required
            />
          </div>

          <div className="input-group" style={{ marginBottom: 0 }}>
            <label>Category</label>
            <select
              className="input-field"
              value={form.category}
              onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="input-group" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={{ margin: 0 }}>Message Content *</label>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Tap to insert variable:</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {PLACEHOLDERS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => insertPlaceholder(tok)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: 6,
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    background: 'var(--primary-light)',
                    color: 'var(--primary)',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  + {tok}
                </button>
              ))}
            </div>
            <textarea
              className="input-field"
              rows={6}
              value={form.content}
              onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
              placeholder="Hello {{name}}, following up regarding your inquiry..."
              required
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
              style={{ width: 16, height: 16, accentColor: 'var(--primary)' }}
            />
            Active (visible to agents when clicking WhatsApp)
          </label>
        </form>
      </RightDrawer>
    </div>
  );
};

export default WhatsappTemplates;
