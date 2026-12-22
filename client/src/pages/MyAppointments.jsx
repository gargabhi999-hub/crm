import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { Calendar, Clock, Phone, ChevronRight, Bell, User, AlertTriangle, X, Check, Trash2, FileSpreadsheet, ChevronLeft, RotateCw, PhoneCall } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import RightDrawer from '../components/RightDrawer';
import CallDispositionDrawer from '../components/CallDispositionDrawer';
import WhatsAppIcon from '../components/WhatsAppIcon';
import { openWhatsAppWithTemplate } from '../utils/whatsapp';
import { CRM_TIMEZONE, formatDateTimeIST, formatTimeOnlyIST, getISTYmd } from '../utils/dateTime';
import './MyLeads.css';

const MyAppointments = () => {
  const { user }   = useAuth();
  const navigate   = useNavigate();
  const [appointments, setAppointments] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [showModal,    setShowModal]    = useState(false);
  const [selectedApp,  setSelectedApp]  = useState(null);
  const [editAppt,     setEditAppt]     = useState(null);
  const [requiredDisposeMode, setRequiredDisposeMode] = useState(false);
  const isDeleteApptCompany =
    user?.role === 'agent' && user?.featureConfig?.behavior?.appointmentPolicy === 'delete_on_call_or_workflow';
  const [selectedIds,  setSelectedIds]  = useState([]);
  const [searchTerm,   setSearchTerm]   = useState('');
  const [page,         setPage]         = useState(1);
  const [limit]                         = useState(50);
  const [totalPages,   setTotalPages]   = useState(1);

  const fetchAppointments = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchTerm) params.append('search', searchTerm);
      params.append('page', page);
      params.append('limit', limit);
      
      const res = await api.get(`/leads/appointments?${params.toString()}`);
      setAppointments(res.data.appointments || res.data);
      if (res.data.pages) setTotalPages(res.data.pages);
    } catch (err) {
      console.error('Fetch appointments failed', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAppointments(); }, [page, limit, searchTerm]);

  const handleContactNow = async (app) => {
    const appTime = new Date(app.appointmentDt).getTime();
    const now = new Date().getTime();
    const targetId = app.contactId || app._id;

    if (now >= appTime) {
      // Time has passed -> auto requeue
      try {
        await api.post(`/contacts/${targetId}/requeue`);
        setSelectedIds(prev => prev.filter(i => i !== app._id));
        if (user?.role === 'agent') {
          navigate(`/workflow?contactId=${targetId}`);
        } else {
          fetchAppointments();
          alert('Appointment added back to calling workflow queue.');
        }
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to add to workflow queue');
      }
    } else {
      // Time in the future -> show modal
      setSelectedApp(app);
      setShowModal(true);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this appointment record?')) return;
    try {
      await api.delete(`/leads/appointments/${id}`);
      fetchAppointments();
      setSelectedIds(prev => prev.filter(i => i !== id));
    } catch (err) {
      alert('Delete failed');
    }
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Are you sure you want to delete ${selectedIds.length} selected appointments?`)) return;
    try {
      await api.post('/leads/appointments/bulk-delete', { ids: selectedIds });
      setSelectedIds([]);
      fetchAppointments();
    } catch (err) {
      alert('Bulk delete failed');
    }
  };

  const handleWipeAppointments = async () => {
    const confirmation = window.prompt("WARNING: This will delete ALL scheduled appointments. Type 'DELETE' to confirm.");
    if (confirmation === 'DELETE') {
      try {
        await api.delete('/leads/appointments/wipe');
        fetchAppointments();
        alert('All appointments have been wiped.');
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to wipe appointments');
      }
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === appointments.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(appointments.map(a => a._id));
    }
  };

  const confirmContactNow = async () => {
    if (!selectedApp) return;
    const targetId = selectedApp.contactId || selectedApp._id;
    try {
      await api.post(`/contacts/${targetId}/requeue`);
      setShowModal(false);
      // Retained in list until converted to Lead, DND, or Not Interested
      setSelectedIds(prev => prev.filter(i => i !== selectedApp._id));
      if (user?.role === 'agent') {
        navigate(`/workflow?contactId=${targetId}`);
      } else {
        fetchAppointments();
        alert('Appointment added back to calling workflow queue.');
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to add to workflow queue');
    }
  };

  const handleBulkRequeue = async () => {
    if (!window.confirm(`Add ${selectedIds.length} selected contacts to workflow?`)) return;
    try {
      // We need to map selected appointment IDs to their respective contact IDs
      const targetContactIds = appointments
        .filter(a => selectedIds.includes(a._id))
        .map(a => a.contactId || a._id);

      await api.post('/contacts/bulk-requeue', { ids: targetContactIds });
      // Retain in list until converted to Lead, DND, or Not Interested
      setSelectedIds([]);
      fetchAppointments();
      alert('Successfully added to workflow');
    } catch (err) {
      alert('Bulk re-queue failed');
    }
  };

  const isToday = (dateStr) =>
    Boolean(dateStr) && getISTYmd(dateStr) === getISTYmd();

  const formatTime = (dateStr) =>
    formatTimeOnlyIST(dateStr, { second: undefined });

  const handleDirectCall = async (app, phone) => {
    if (phone && phone !== 'N/A') {
      window.location.href = `tel:${String(phone).replace(/[^\d+]/g, '')}`;
    }
    const targetId = app.contactId || app._id;
    setRequiredDisposeMode(isDeleteApptCompany);
    setEditAppt(app);
    try {
      await api.post(`/contacts/${targetId}/schedule-called`, { type: 'appointment', skipLog: true });
    } catch {
      // Non-blocking
    }
  };

  const formatMonthDay = (dateStr) => {
    if (!dateStr) return { month: 'DUE', day: 'NOW', time: 'In Queue', year: '', isPast: false };
    const d = new Date(dateStr);
    const currYear = getISTYmd().slice(0, 4);
    const apptYmd = getISTYmd(d);
    const apptYear = apptYmd.slice(0, 4);
    return {
      month: d.toLocaleDateString('en-IN', { timeZone: CRM_TIMEZONE, month: 'short' }).toUpperCase(),
      day:   Number(apptYmd.slice(8, 10)),
      time:  formatTime(dateStr),
      year:  apptYear !== currYear ? apptYear : '',
      isPast: d.getTime() < (Date.now() - 30 * 60 * 1000)
    };
  };

  const pageOffset = (page - 1) * limit;

  return (
    <div className="leads-page-container">
      <PageHeader
        title="My Appointments"
        actions={
          <>
            <div className="search-box">
              <input
                type="text"
                placeholder="Search appointments..."
                value={searchTerm}
                onChange={e => { setSearchTerm(e.target.value); setPage(1); }}
                className="input-field"
                style={{ marginBottom: 0, minWidth: 180, height: 36, padding: '6px 12px' }}
              />
            </div>
            {user?.role === 'superadmin' && (
              <>
                <button className="btn btn-danger" onClick={handleWipeAppointments} style={{ fontSize: '0.78rem', padding: '7px 12px' }}>
                  <Trash2 size={14} /> Wipe All Appointments
                </button>
                <span className="badge badge-primary" style={{ padding: '7px 14px', fontSize: '0.8rem' }}>
                  {appointments.length} Scheduled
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
                <div className="skeleton" style={{ height: 28, width: 156, borderRadius: 8 }} />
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
                  <th>Schedule Date</th>
                  <th>Status</th>
                  <th>Agent</th>
                  <th>Remarks</th>
                  <th className="excel-actions-header" style={{ minWidth: 185, width: 185 }}>Actions</th>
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
                    <td><div className="skeleton" style={{ height: 13, width: 92 }} /></td>
                    <td><div className="skeleton" style={{ height: 22, width: 116, borderRadius: 999 }} /></td>
                    <td><div className="skeleton" style={{ height: 13, width: 82 }} /></td>
                    <td><div className="skeleton" style={{ height: 13, width: 148 }} /></td>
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
      ) : appointments.length === 0 ? (
        <div className="glass-panel" style={{ padding: '80px 40px', textAlign: 'center' }}>
          <Calendar size={64} style={{ opacity: 0.08, margin: '0 auto 20px', display: 'block' }} />
          <h3 style={{ marginBottom: 8 }}>No upcoming appointments</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
            Schedule appointments during your workflow to see them here.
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
                  <span>Appointments Sheet</span>
                </div>
              </div>
              <div className="excel-toolbar-stats">
                <span className="excel-stat-pill">
                  Rows: <strong>{appointments.length}</strong>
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
                      checked={appointments.length > 0 && selectedIds.length === appointments.length}
                      onChange={toggleSelectAll}
                      style={{ cursor: 'pointer', accentColor: 'var(--primary)' }}
                      title="Select All"
                    />
                  </th>
                  <th className="sticky-col-name">Client / Contact</th>
                  <th>Phone</th>
                  <th>Schedule Date</th>
                  <th>Status</th>
                  <th>Agent</th>
                  <th>Remarks</th>
                  <th className="excel-actions-header" style={{ minWidth: 185, width: 185 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((app, idx) => {
                  const fields = app.fields || {};
                  const name = fields.Name || fields.name || 'Unknown Client';
                  const phone = fields.Phone || fields.phone || fields.Mobile || 'N/A';
                  const today = isToday(app.appointmentDt);
                  const { month, day, time, year, isPast } = formatMonthDay(app.appointmentDt);
                  const isSel = selectedIds.includes(app._id);
                  const rowNum = pageOffset + idx + 1;
                  const statusColor = today ? 'var(--primary)' : isPast ? '#f59e0b' : '#8b5cf6';

                  return (
                    <tr key={app._id} className={`excel-row ${isSel ? 'selected' : ''}`}>
                      <td className="sticky-col-index" style={{ borderLeft: `4px solid ${statusColor}` }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleSelect(app._id)}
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
                              background: today ? 'rgba(37,99,235,0.14)' : isPast ? 'rgba(245,158,11,0.14)' : 'rgba(139,92,246,0.14)',
                              color: statusColor,
                            }}
                          >
                            {today ? <Bell size={13} /> : <Calendar size={13} />}
                          </div>
                          <div style={{ minWidth: 0, overflow: 'hidden' }}>
                            <div className="excel-name-text" title={name}>{name}</div>
                            {app.agentName && (
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                Agent: {app.agentName}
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

                      <td className="excel-date-cell">
                        <div className="excel-date-wrapper">
                          <span className="excel-date-day" style={today ? { color: 'var(--primary)', fontWeight: 800 } : undefined}>
                            {today ? 'TODAY' : `${day} ${month}${year ? ' ' + year : ''}`}
                          </span>
                          <span className="excel-date-time">{time}</span>
                        </div>
                      </td>

                      <td>
                        {app.status && String(app.status).startsWith('Completed') ? (
                          <span className="badge badge-success" style={{ fontSize: '0.68rem', padding: '3px 8px', fontWeight: 800 }}>
                            {app.status}
                          </span>
                        ) : today ? (
                          <span className="badge badge-primary" style={{ fontSize: '0.68rem', padding: '3px 8px', fontWeight: 800 }}>
                            Appointment Today
                          </span>
                        ) : isPast ? (
                          <span className="badge" style={{ fontSize: '0.68rem', padding: '3px 8px', fontWeight: 800, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>
                            Past / Due
                          </span>
                        ) : (
                          <span className="badge" style={{ fontSize: '0.68rem', padding: '3px 8px', fontWeight: 800, background: 'rgba(139,92,246,0.12)', color: '#7c3aed' }}>
                            Scheduled
                          </span>
                        )}
                      </td>

                      <td style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {app.agentName ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <User size={12} style={{ color: 'var(--text-muted)' }} /> {app.agentName}
                          </span>
                        ) : '—'}
                      </td>

                      <td>
                        <div className="excel-remarks-cell" title={app.remarks || 'No remarks'}>
                          {app.remarks || '—'}
                        </div>
                      </td>

                      <td className="excel-actions-cell" style={{ minWidth: 250, width: 250 }}>
                        <div className="excel-actions-wrapper">
                          {phone !== 'N/A' && (
                            <>
                              <button
                                type="button"
                                className="excel-action-btn call-btn"
                                onClick={() => handleDirectCall(app, phone)}
                                title="Call Customer"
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
                            onClick={() => handleContactNow(app)}
                            title="Add Appointment to Workflow Queue"
                            style={{ width: 'auto', padding: '0 11px', gap: 5, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                          >
                            <RotateCw size={12} />
                            <span>Add to Workflow</span>
                          </button>
                          {user?.role === 'admin' && (
                            <button
                              className="excel-action-btn"
                              onClick={() => handleDelete(app._id)}
                              title="Delete Appointment"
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
        isOpen={showModal && !!selectedApp}
        onClose={() => setShowModal(false)}
        title="Appointment Time Validation"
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
        {selectedApp && (
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.6 }}>
            <strong style={{ color: 'var(--text-primary)' }}>{selectedApp?.fields?.Name || selectedApp?.fields?.name || 'This lead'}</strong> has an appointment scheduled for:
            <div style={{ backgroundColor: 'var(--bg-surface-2)', padding: '14px 16px', borderRadius: '12px', margin: '16px 0', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--primary)' }}>
                {new Date(selectedApp.appointmentDt).toLocaleString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </div>
            </div>
            The appointment time has not yet arrived. Do you want to add this contact back to your workflow queue anyway?
          </div>
        )}
      </RightDrawer>

      <CallDispositionDrawer
        isOpen={!!editAppt}
        contact={editAppt}
        required={requiredDisposeMode}
        callSource="appointments"
        onClose={() => {
          setEditAppt(null);
          setRequiredDisposeMode(false);
        }}
        onDisposed={() => {
          setEditAppt(null);
          setRequiredDisposeMode(false);
          fetchAppointments();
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

export default MyAppointments;
