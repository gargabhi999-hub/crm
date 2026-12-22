import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { Phone, Clock, ChevronRight, Bell, User, AlertTriangle, X, Check, Award, Star, Trash2, FileSpreadsheet, ChevronLeft, RotateCw, Edit3, PhoneCall } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import RightDrawer from '../components/RightDrawer';
import CallDispositionDrawer from '../components/CallDispositionDrawer';
import WhatsAppIcon from '../components/WhatsAppIcon';
import { openWhatsAppWithTemplate } from '../utils/whatsapp';
import { CRM_TIMEZONE, formatDateTimeIST, formatTimeOnlyIST, getISTYmd, getISTDateTimeLocalValue, parseISTDateTimeLocalToISO } from '../utils/dateTime';
import './MyLeads.css';

const CB_DISPS = [
  { key: 'NotInterested', label: 'Not Interested' },
  { key: 'DoNotCall', label: 'Do Not Call' },
  { key: 'Invalid', label: 'Invalid / Wrong No.' },
  { key: 'LanguageBarrier', label: 'Language Barrier' },
  { key: 'CallBack', label: 'Reschedule Call Back' },
  { key: 'Appointment', label: 'Appointment' },
  { key: 'Lead', label: 'Lead' },
];

const MyCallbacks = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [callbacks, setCallbacks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedCb, setSelectedCb] = useState(null);
  const [editCb, setEditCb] = useState(null);
  const [requiredDisposeMode, setRequiredDisposeMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const isDeleteCbCompany =
    user?.role === 'agent' && user?.featureConfig?.behavior?.callbackPolicy === 'delete_on_call_or_workflow';
  const [searchTerm,  setSearchTerm]  = useState('');
  const [page,        setPage]        = useState(1);
  const [limit]                       = useState(50);
  const [totalPages,  setTotalPages]  = useState(1);

  const fetchCallbacks = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchTerm) params.append('search', searchTerm);
      params.append('page', page);
      params.append('limit', limit);

      const res = await api.get(`/leads/callbacks?${params.toString()}`);
      const data = res.data.callbacks || res.data;
      if (res.data.pages) setTotalPages(res.data.pages);

      // Sort chronologically. Urgent/No-date callbacks go first.
      const sorted = (data || []).sort((a, b) => {
        if (!a.callBackDt && !b.callBackDt) return 0;
        if (!a.callBackDt) return -1;
        if (!b.callBackDt) return 1;
        return new Date(a.callBackDt) - new Date(b.callBackDt);
      });
      setCallbacks(sorted);
    } catch (err) {
      console.error('Fetch callbacks failed', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchCallbacks(); }, [page, limit, searchTerm]);

  useEffect(() => {
    if (!socket) return;
    const h = () => fetchCallbacks();
    ['contact_disposed', 'contacts_updated', 'lead_updated', 'lead_disposed'].forEach(ev => socket.on(ev, h));
    return () => ['contact_disposed', 'contacts_updated', 'lead_updated', 'lead_disposed'].forEach(ev => socket.off(ev, h));
  }, [socket, page, limit, searchTerm]);

  const openChangeDisposition = (cb, requiredMode = false) => {
    setRequiredDisposeMode(requiredMode);
    setEditCb(cb);
  };

  const handleDirectCall = async (cb, phone) => {
    if (phone && phone !== 'N/A') {
      window.location.href = `tel:${String(phone).replace(/[^\d+]/g, '')}`;
    }
    const targetId = cb.contactId || cb._id;
    openChangeDisposition(cb, isDeleteCbCompany);
    try {
      await api.post(`/contacts/${targetId}/schedule-called`, { type: 'callback', skipLog: true });
    } catch {
      // Non-blocking
    }
  };

  const handleContactNow = async (cb) => {
    const cbTime = new Date(cb.callBackDt).getTime();
    const now = new Date().getTime();
    const targetId = cb.contactId || cb._id;

    if (now >= cbTime) {
      // Time has passed -> auto requeue
      try {
        await api.post(`/contacts/${targetId}/requeue`);
        setSelectedIds(prev => prev.filter(i => i !== cb._id));
        if (user?.role === 'agent') {
          navigate(`/workflow?contactId=${targetId}`);
        } else {
          fetchCallbacks();
          alert('Callback added back to calling workflow queue.');
        }
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to add to workflow queue');
      }
    } else {
      // Time in the future -> show modal
      setSelectedCb(cb);
      setShowModal(true);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this callback record?')) return;
    try {
      await api.delete(`/leads/callbacks/${id}`);
      fetchCallbacks();
      setSelectedIds(prev => prev.filter(i => i !== id));
    } catch (err) {
      alert('Delete failed');
    }
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Are you sure you want to delete ${selectedIds.length} selected callbacks?`)) return;
    try {
      await api.post('/leads/callbacks/bulk-delete', { ids: selectedIds });
      setSelectedIds([]);
      fetchCallbacks();
    } catch (err) {
      alert('Bulk delete failed');
    }
  };

  const handleWipeCallbacks = async () => {
    const confirmation = window.prompt("WARNING: This will delete ALL scheduled callbacks. Type 'DELETE' to confirm.");
    if (confirmation === 'DELETE') {
      try {
        await api.delete('/leads/callbacks/wipe');
        fetchCallbacks();
        alert('All callbacks have been wiped.');
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to wipe callbacks');
      }
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === callbacks.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(callbacks.map(c => c._id));
    }
  };

  const confirmContactNow = async () => {
    if (!selectedCb) return;
    const targetId = selectedCb.contactId || selectedCb._id;
    try {
      await api.post(`/contacts/${targetId}/requeue`);
      setShowModal(false);
      // Retained in list until converted to Lead, DND, or Not Interested
      setSelectedIds(prev => prev.filter(i => i !== selectedCb._id));
      if (user?.role === 'agent') {
        navigate(`/workflow?contactId=${targetId}`);
      } else {
        fetchCallbacks();
        alert('Callback added back to calling workflow queue.');
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to add to workflow queue');
    }
  };

  const handleBulkRequeue = async () => {
    if (!window.confirm(`Add ${selectedIds.length} selected contacts to workflow?`)) return;
    try {
      // Map selected IDs to contact IDs
      const targetContactIds = callbacks
        .filter(c => selectedIds.includes(c._id))
        .map(c => c.contactId || c._id);

      await api.post('/contacts/bulk-requeue', { ids: targetContactIds });
      // Retain in list until converted to Lead, DND, or Not Interested
      setSelectedIds([]);
      fetchCallbacks();
      alert('Successfully added to workflow');
    } catch (err) {
      alert('Bulk re-queue failed');
    }
  };

  const isToday = (dateStr) => {
    if (!dateStr) return true; // Treat null/requeued as due today
    return getISTYmd(dateStr) === getISTYmd();
  };

  const formatTime = (dateStr) => {
    if (!dateStr) return 'In Queue';
    return formatTimeOnlyIST(dateStr, { second: undefined });
  };

  const formatMonthDay = (dateStr) => {
    if (!dateStr) {
      return { month: 'DUE', day: 'NOW', time: 'In Queue', year: '', isPast: false };
    }
    const d = new Date(dateStr);
    const currYear = getISTYmd().slice(0, 4);
    const cbYmd = getISTYmd(d);
    const cbYear = cbYmd.slice(0, 4);
    return {
      month: d.toLocaleDateString('en-IN', { timeZone: CRM_TIMEZONE, month: 'short' }).toUpperCase(),
      day: Number(cbYmd.slice(8, 10)),
      time: formatTime(dateStr),
      year: cbYear !== currYear ? cbYear : '',
      isPast: d.getTime() < (Date.now() - 30 * 60 * 1000)
    };
  };

  const renderList = (list, emptyMessage) => {
    if (list.length === 0) {
      return (
        <div className="glass-panel" style={{ padding: '40px 20px', textAlign: 'center', marginBottom: 20 }}>
          <Clock size={40} style={{ opacity: 0.08, margin: '0 auto 16px', display: 'block' }} />
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>{emptyMessage}</p>
        </div>
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 30 }}>
        {list.map(cb => {
          const fields = cb.fields || {};
          const name = fields.Name || fields.name || 'Unknown Client';
          const phone = fields.Phone || fields.phone || fields.Mobile || 'N/A';
          const today = isToday(cb.callBackDt);
          const { month, day, time, year, isPast } = formatMonthDay(cb.callBackDt);

          return (
            <div key={cb._id} className="glass-panel appt-card" style={{ border: today ? '1px solid var(--primary)' : undefined }}>
              {/* Date sidebar */}
              <div className="appt-date-col" style={{ background: today ? 'linear-gradient(160deg, var(--primary), var(--violet))' : 'var(--bg-surface-2)', color: today ? '#fff' : 'var(--text-primary)' }}>
                <div style={{ fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', opacity: today ? 0.85 : 0.6 }}>{today ? 'TODAY' : `${month}${year ? ' ' + year : ''}`}</div>
                <div style={{ fontSize: '2rem', fontWeight: 900, lineHeight: 1.1 }}>{day}</div>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, marginTop: 2, opacity: 0.9 }}>{time}</div>
                {user?.role === 'admin' && (
                  <input type="checkbox" checked={selectedIds.includes(cb._id)} onChange={() => toggleSelect(cb._id)} onClick={e => e.stopPropagation()} style={{ marginTop: 12, width: 18, height: 18, cursor: 'pointer' }} />
                )}
              </div>

              {/* Content */}
              <div className="appt-content">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {name}
                    {today && <Bell size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} className="animate-bounce" />}
                  </h3>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Phone size={13} /> {phone}</span>
                    {cb.agentName && <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><User size={13} /> {cb.agentName}</span>}
                  </div>

                  {cb.remarks && (
                    <div style={{ marginTop: 10, padding: '8px 12px', background: 'var(--bg-surface-2)', borderRadius: 'var(--r-sm)', borderLeft: '3px solid var(--primary)', fontSize: '0.8rem' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {cb.remarks.split(' | ').map((remark, idx) => (
                          <div key={idx} style={{ 
                            color: idx === 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                            fontStyle: 'italic',
                            opacity: idx === 0 ? 1 : 0.8,
                            paddingLeft: idx === 0 ? 0 : 10,
                            borderLeft: idx === 0 ? 'none' : '1px solid var(--border)'
                          }}>
                            {remark.startsWith('[Later CB Remark:') ? (
                              <span>
                                <Clock size={10} style={{ display: 'inline', marginRight: 4, opacity: 0.6 }} />
                                {remark.replace('[Later CB Remark:', '').replace(']', '')}
                              </span>
                            ) : remark}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="badge" style={{ 
                      backgroundColor: cb.source === 'lead' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(6, 182, 212, 0.15)', 
                      color: cb.source === 'lead' ? '#10b981' : '#06b6d4', 
                      fontSize: '0.7rem',
                      fontWeight: 600
                    }}>
                      {cb.source === 'lead' ? 'Leads Follow Up' : 'Workflow Follow Up'}
                    </span>
                    {cb.disposition === 'Lead' && (
                      <span className="badge badge-success" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Award size={12} /> Lead: ₹{cb.leadAmount?.toLocaleString()}
                      </span>
                    )}
                    {cb.status && (
                      <span className="badge" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)', fontSize: '0.7rem' }}>
                        Status: {cb.status}
                      </span>
                    )}
                    {today ? (
                      <span className="badge badge-primary" style={{ fontSize: '0.7rem' }}>Callback Due Today</span>
                    ) : isPast ? (
                      <span className="badge" style={{ fontSize: '0.7rem', background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>Past / Due Follow Up</span>
                    ) : null}
                  </div>
                </div>

                {user?.role === 'agent' && (
                  <button className="btn btn-primary appt-action-btn" onClick={() => handleContactNow(cb)} style={{ padding: '10px 20px', flexShrink: 0 }}>
                    <span className="hide-mobile">Add to Workflow</span>
                    <ChevronRight size={16} />
                  </button>
                )}
                {user?.role === 'admin' && (
                  <button className="btn btn-danger appt-action-btn" onClick={() => handleDelete(cb._id)} style={{ padding: '10px 20px', flexShrink: 0 }}>
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const pageOffset = (page - 1) * limit;

  return (
    <div className="leads-page-container">
      <PageHeader
        title="Follow Ups"
        actions={
          <>
            <div className="search-box">
              <input
                type="text"
                placeholder="Search callbacks..."
                value={searchTerm}
                onChange={e => { setSearchTerm(e.target.value); setPage(1); }}
                className="input-field"
                style={{ marginBottom: 0, minWidth: 180, height: 36, padding: '6px 12px' }}
              />
            </div>
            {user?.role === 'superadmin' && (
              <>
                <button className="btn btn-danger" onClick={handleWipeCallbacks} style={{ fontSize: '0.78rem', padding: '7px 12px' }}>
                  <Trash2 size={14} /> Wipe All Callbacks
                </button>
                <span className="badge badge-primary" style={{ padding: '7px 14px', fontSize: '0.8rem' }}>
                  {callbacks.length} Scheduled
                </span>
              </>
            )}
          </>
        }
      />

      {loading ? (
        <div className="excel-spreadsheet-window">
          <div className="excel-sheet-toolbar">
            <div className="excel-sheet-toolbar-header">
              <div className="excel-sheet-toolbar-left">
                <div className="skeleton" style={{ height: 28, width: 146, borderRadius: 8 }} />
              </div>
              <div className="excel-toolbar-stats">
                <div className="skeleton" style={{ height: 24, width: 88, borderRadius: 999 }} />
              </div>
            </div>
            <div className="excel-pagination-toolbar">
              <div className="skeleton" style={{ height: 24, width: 150, borderRadius: 6 }} />
            </div>
          </div>
          <div className="excel-table-container">
            <table className="excel-grid-table">
              <thead>
                <tr>
                  <th className="sticky-col-index">#</th>
                  <th className="sticky-col-name">Client / Contact</th>
                  <th>Phone</th>
                  <th>Source & Status</th>
                  <th>Callback Date</th>
                  <th>Remarks</th>
                  <th className="excel-actions-header" style={{ minWidth: 270, width: 270 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 8 }).map((_, rIdx) => (
                  <tr key={rIdx} className="excel-row">
                    <td className="sticky-col-index"><div className="skeleton" style={{ height: 13, width: 22, margin: '0 auto' }} /></td>
                    <td className="sticky-col-name">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div className="skeleton" style={{ width: 26, height: 26, borderRadius: 6, flexShrink: 0 }} />
                        <div style={{ flex: 1 }}>
                          <div className="skeleton" style={{ height: 13, width: 118, marginBottom: 4 }} />
                          <div className="skeleton" style={{ height: 10, width: 76 }} />
                        </div>
                      </div>
                    </td>
                    <td><div className="skeleton" style={{ height: 13, width: 96 }} /></td>
                    <td><div className="skeleton" style={{ height: 22, width: 126, borderRadius: 999 }} /></td>
                    <td><div className="skeleton" style={{ height: 13, width: 96 }} /></td>
                    <td><div className="skeleton" style={{ height: 13, width: 156 }} /></td>
                    <td className="excel-actions-cell">
                      <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                        <div className="skeleton" style={{ width: 32, height: 32, borderRadius: 8 }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : callbacks.length === 0 ? (
        <div className="glass-panel" style={{ padding: '80px 40px', textAlign: 'center' }}>
          <Clock size={64} style={{ opacity: 0.08, margin: '0 auto 20px', display: 'block' }} />
          <h3 style={{ marginBottom: 8 }}>No scheduled callbacks</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
            No scheduled follow-up callbacks match your current filter.
          </p>
        </div>
      ) : (
        <div className="excel-spreadsheet-window">
          {/* Sheet Toolbar */}
          <div className="excel-sheet-toolbar">
            <div className="excel-sheet-toolbar-header">
              <div className="excel-sheet-toolbar-left">
                <div className="excel-tab-badge">
                  <FileSpreadsheet className="excel-tab-badge-icon" />
                  <span>Callbacks Sheet</span>
                </div>
              </div>
              <div className="excel-toolbar-stats">
                <span className="excel-stat-pill">
                  Rows: <strong>{callbacks.length}</strong>
                </span>
                {selectedIds.length > 0 && (
                  <>
                    <span className="excel-stat-pill" style={{ color: 'var(--primary)', borderColor: 'var(--primary-glow)' }}>
                      Sel: <strong>{selectedIds.length}</strong>
                    </span>
                    <button className="excel-page-btn" style={{ background: 'var(--primary)', color: '#fff', borderColor: 'var(--primary)', padding: '5px 10px' }} onClick={handleBulkRequeue}>
                      <Check size={12} /> Add to Workflow
                    </button>
                    {user?.role === 'admin' && (
                      <button className="excel-page-btn" style={{ background: 'var(--danger)', color: '#fff', borderColor: 'var(--danger)', padding: '5px 10px' }} onClick={handleBulkDelete}>
                        <Trash2 size={12} /> Bulk Delete
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="excel-pagination-toolbar">
              <span className="excel-pagination-counter">
                Page <strong style={{ color: 'var(--primary)' }}>{page}</strong> of <strong>{totalPages}</strong>
              </span>
              <div className="excel-pagination-divider" />
              <button
                type="button"
                className="excel-page-btn"
                disabled={page <= 1 || loading}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeft size={13} /> Prev
              </button>
              <button
                type="button"
                className="excel-page-btn"
                disabled={page >= totalPages || loading}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>

          {/* Excel Table Container */}
          <div className="excel-table-container">
            <table className="excel-grid-table">
              <thead>
                <tr>
                  <th className="sticky-col-index">
                    <input
                      type="checkbox"
                      checked={callbacks.length > 0 && selectedIds.length === callbacks.length}
                      onChange={toggleSelectAll}
                      style={{ cursor: 'pointer', accentColor: 'var(--primary)' }}
                      title="Select All"
                    />
                  </th>
                  <th className="sticky-col-name">Client / Contact</th>
                  <th>Phone</th>
                  <th>Source & Status</th>
                  <th>Callback Date</th>
                  <th>Remarks</th>
                  <th className="excel-actions-header" style={{ minWidth: 270, width: 270 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {callbacks.map((cb, idx) => {
                  const fields = cb.fields || {};
                  const name = fields.Name || fields.name || 'Unknown Client';
                  const phone = fields.Phone || fields.phone || fields.Mobile || 'N/A';
                  const today = isToday(cb.callBackDt);
                  const { month, day, time, year, isPast } = formatMonthDay(cb.callBackDt);
                  const isSel = selectedIds.includes(cb._id);
                  const rowNum = pageOffset + idx + 1;
                  const statusColor = today ? 'var(--primary)' : isPast ? '#f59e0b' : cb.source === 'lead' ? '#10b981' : '#06b6d4';

                  const cleanRemark = cb.remarks
                    ? cb.remarks
                        .split(' | ')
                        .map(r => r.startsWith('[Later CB Remark:') ? r.replace('[Later CB Remark:', '').replace(']', '').trim() : r)
                        .join(' • ')
                    : '';

                  return (
                    <tr key={cb._id} className={`excel-row ${isSel ? 'selected' : ''}`}>
                      <td className="sticky-col-index" style={{ borderLeft: `4px solid ${statusColor}` }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleSelect(cb._id)}
                            style={{ cursor: 'pointer', accentColor: 'var(--primary)', width: 14, height: 14 }}
                          />
                          <span style={{ fontSize: '0.7rem', opacity: 0.9, fontWeight: 800 }}>{rowNum}</span>
                        </div>
                      </td>

                      <td className="sticky-col-name">
                        <div className="excel-cell-name-box">
                          <div
                            className="excel-avatar-icon"
                            style={{
                              background: today ? 'rgba(37,99,235,0.14)' : cb.source === 'lead' ? 'rgba(16,185,129,0.14)' : 'rgba(6,182,212,0.14)',
                              color: statusColor,
                            }}
                          >
                            {today ? <Bell size={13} /> : <Clock size={13} />}
                          </div>
                          <div style={{ minWidth: 0, overflow: 'hidden' }}>
                            <div className="excel-name-text" title={name}>{name}</div>
                            {cb.agentName && (
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                Agent: {cb.agentName}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="excel-phone-cell">
                        <a
                          href={phone !== 'N/A' ? `tel:${phone}` : undefined}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)', textDecoration: 'none', fontWeight: 600 }}
                        >
                          <Phone size={12} style={{ color: 'var(--primary)' }} />
                          <span>{phone}</span>
                        </a>
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span
                            className="badge"
                            style={{
                              backgroundColor: cb.source === 'lead' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(6, 182, 212, 0.14)',
                              color: cb.source === 'lead' ? '#059669' : '#0891b2',
                              fontSize: '0.67rem',
                              padding: '2px 7px',
                              fontWeight: 800,
                            }}
                          >
                            {cb.source === 'lead' ? 'Leads Follow Up' : 'Workflow Follow Up'}
                          </span>
                          {cb.disposition === 'Lead' && (
                            <span className="badge badge-success" style={{ fontSize: '0.67rem', padding: '2px 7px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Award size={11} /> ₹{cb.leadAmount?.toLocaleString()}
                            </span>
                          )}
                          {cb.status && (
                            <span className="badge" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)', fontSize: '0.67rem', padding: '2px 7px', fontWeight: 700 }}>
                              {cb.status}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="excel-date-cell">
                        <div className="excel-date-wrapper">
                          <span className="excel-date-day" style={today ? { color: 'var(--primary)', fontWeight: 800 } : isPast ? { color: '#b45309', fontWeight: 800 } : undefined}>
                            {today ? 'DUE TODAY' : isPast ? `DUE · ${day} ${month}` : `${day} ${month}${year ? ' ' + year : ''}`}
                          </span>
                          <span className="excel-date-time">{time}</span>
                        </div>
                      </td>

                      <td>
                        <div className="excel-remarks-cell" title={cleanRemark || 'No remarks'}>
                          {cleanRemark || '—'}
                        </div>
                      </td>

                      <td className="excel-actions-cell" style={{ minWidth: 325, width: 325 }}>
                        <div className="excel-actions-wrapper">
                          {phone !== 'N/A' && (
                            <>
                              <button
                                type="button"
                                className="excel-action-btn call-btn"
                                onClick={() => handleDirectCall(cb, phone)}
                                title="Call & Dispose Callback"
                              >
                                <PhoneCall size={14} />
                              </button>
                              <button
                                type="button"
                                className="excel-action-btn whatsapp-btn"
                                onClick={() => openWhatsAppWithTemplate({ phone, name, fields })}
                                title="Message on WhatsApp"
                              >
                                <WhatsAppIcon size={14} fill="#ffffff" />
                              </button>
                            </>
                          )}
                          <button
                            className="excel-action-btn call-btn"
                            onClick={() => handleContactNow(cb)}
                            title="Add Callback to Workflow Queue"
                            style={{ width: 'auto', padding: '0 10px', gap: 5, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                          >
                            <RotateCw size={12} />
                            <span>Workflow</span>
                          </button>
                          <button
                            className="excel-action-btn"
                            onClick={() => openChangeDisposition(cb)}
                            title="Change Disposition (e.g. Not Interested)"
                            style={{ width: 'auto', padding: '0 10px', gap: 5, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap', background: 'rgba(99, 102, 241, 0.1)', color: 'var(--primary)', border: '1px solid rgba(99, 102, 241, 0.25)' }}
                          >
                            <Edit3 size={12} />
                            <span>Disposition</span>
                          </button>
                          {user?.role === 'admin' && (
                            <button
                              className="excel-action-btn"
                              onClick={() => handleDelete(cb._id)}
                              title="Delete Callback"
                              style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.25)' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirmation Drawer */}
      <RightDrawer
        isOpen={showModal && !!selectedCb}
        onClose={() => setShowModal(false)}
        title="Callback Time Validation"
        icon={<AlertTriangle size={20} style={{ color: '#d97706' }} />}
        footer={
          <>
            <button className="btn btn-outline" style={{ flex: 1 }} onClick={() => setShowModal(false)}>
              <X size={15} /> No, Cancel
            </button>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={confirmContactNow}>
              <Check size={15} /> Add to Workflow
            </button>
          </>
        }
      >
        {selectedCb && (
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.6 }}>
            <strong style={{ color: 'var(--text-primary)' }}>{selectedCb?.fields?.Name || selectedCb?.fields?.name || 'This lead'}</strong> has a callback scheduled for:
            <div style={{ backgroundColor: 'var(--bg-surface-2)', padding: '14px 16px', borderRadius: '12px', margin: '16px 0', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--primary)' }}>
                {formatDateTimeIST(selectedCb.callBackDt, { weekday: 'short' })}
              </div>
            </div>
            The callback time has not yet arrived. Do you want to add this contact back to your workflow queue anyway?
          </div>
        )}
      </RightDrawer>

      {/* Full Workflow-Parity Callback Call Disposition Drawer */}
      <CallDispositionDrawer
        isOpen={!!editCb}
        contact={editCb}
        required={requiredDisposeMode}
        callSource="callbacks"
        onClose={() => {
          setEditCb(null);
          setRequiredDisposeMode(false);
        }}
        onDisposed={() => {
          setEditCb(null);
          setRequiredDisposeMode(false);
          fetchCallbacks();
        }}
      />

      <style>{`
        .appt-card {
          display: flex;
          overflow: hidden;
          transition: transform var(--t-base), box-shadow var(--t-base);
          padding: 0;
        }
        .appt-card:hover { transform: translateY(-2px); box-shadow: 0 10px 28px rgba(0,0,0,0.35); }
        .appt-date-col {
          width: 110px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
          padding: 20px 12px;
          flex-shrink: 0;
          text-align: center;
        }
        .appt-content {
          flex: 1;
          padding: var(--card-p);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          min-width: 0;
        }
        @media (max-width: 640px) {
          .appt-card { flex-direction: column; }
          .appt-date-col {
            width: 100%;
            flex-direction: row;
            gap: 16px;
            padding: 12px 18px;
            justify-content: flex-start;
          }
          .appt-content { flex-direction: column; align-items: stretch; }
          .appt-action-btn { width: 100%; justify-content: center; }
        }
      `}</style>
    </div>
  );
};

export default MyCallbacks;
