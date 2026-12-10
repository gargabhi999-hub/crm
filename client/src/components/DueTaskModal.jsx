import React, { useState, useEffect } from 'react';
import { useSocket } from '../contexts/SocketContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { 
  Phone, Check, Clock, Calendar, AlertCircle, RotateCw, PhoneCall
} from 'lucide-react';
import RightDrawer from './RightDrawer';

const DISPS = [
  { key: 'Lead', label: 'Lead', color: '#10b981' },
  { key: 'Appointment', label: 'Appointment', color: '#8b5cf6' },
  { key: 'CallNotAnswered', label: 'Call Not Answered', color: '#f59e0b' },
  { key: 'HungUp', label: 'Hung Up', color: '#f43f5e' },
  { key: 'Invalid', label: 'Invalid / Wrong No.', color: '#ef4444' },
  { key: 'DoNotCall', label: 'Do Not Call', color: '#64748b' },
  { key: 'NotInterested', label: 'Not Interested', color: '#ef4444' },
  { key: 'LanguageBarrier', label: 'Language Barrier', color: '#3b82f6' },
  { key: 'CallBack', label: 'Call Back', color: '#06b6d4' },
];

const LEAD_STATUS_OPTIONS = ['Converted', 'Not Interested', 'DNC/DND', 'Call Back', 'Others'];

const DueTaskModal = () => {
  const { socket } = useSocket();
  const { user, isAuthenticated } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [taskData, setTaskData] = useState(null);
  const [contact, setContact] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dispForm, setDispForm] = useState({ 
    disposition: '', remarks: '', appointmentDt: '', leadAmount: '', 
    callBackDt: '', status: '', statusDetails: '', transactionId: '' 
  });

  useEffect(() => {
    if (!socket || !isAuthenticated || !user) return;

    const handleReminder = async (data) => {
      // Only for the assigned agent
      if (data.agentId !== user._id) return;
      
      // We only care about IMMEDIATE due or LATE tasks for the popup
      if (data.type === 'upcoming' && data.minutesUntil > 2) return;

      try {
        setLoading(true);
        // Fetch full contact details
        const contactId = data.contactId || data.appointmentId;
        const res = await api.get(`/contacts?search=${data.contactName}`); // Search by name as a fallback if ID is missing
        // Better: fetch by ID directly
        const contactRes = await api.get(`/contacts/${contactId}`);
        setContact(contactRes.data);
        setTaskData(data);
        setIsOpen(true);
      } catch (err) {
        console.error('Failed to fetch contact for due task', err);
      } finally {
        setLoading(false);
      }
    };

    socket.on('appointment_reminder', handleReminder);
    socket.on('callback_due', (data) => {
        if (data.agentId !== user._id) return;
        handleReminder({ ...data, type: 'callback' });
    });

    return () => {
      socket.off('appointment_reminder');
      socket.off('callback_due');
    };
  }, [socket, isAuthenticated, user]);

  const handleDispose = async (e) => {
    e.preventDefault();
    if (!contact) return;

    // Validation
    if (dispForm.disposition === 'Lead') {
      if (!dispForm.leadAmount) { alert('Amount is required'); return; }
      if (!dispForm.status) { alert('Lead Status is required'); return; }
    }

    const remarkWords = dispForm.remarks.trim().split(/\s+/).filter(w => w.length > 0);
    if (remarkWords.length < 1) {
      alert('Remarks are mandatory'); return;
    }

    setSubmitting(true);
    try {
      const payload = { ...dispForm };
      // Handle Date conversions
      if (payload.appointmentDt) payload.appointmentDt = new Date(payload.appointmentDt).toISOString();
      if (payload.callBackDt) payload.callBackDt = new Date(payload.callBackDt).toISOString();

      await api.post(`/contacts/${contact._id}/dispose`, payload);
      setIsOpen(false);
      setContact(null);
      setTaskData(null);
      setDispForm({ disposition: '', remarks: '', appointmentDt: '', leadAmount: '', callBackDt: '', status: '', statusDetails: '', transactionId: '' });
      
      // Notify workflow if active without full page reload
      window.dispatchEvent(new CustomEvent('due_task_disposed', { detail: { contactId: contact._id } }));
    } catch (err) {
      alert(err.response?.data?.error || 'Disposition failed');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  return (
    <RightDrawer
      isOpen={isOpen && !!contact}
      onClose={() => setIsOpen(false)}
      wide
      title={<span style={{ color: '#fff' }}>PRIORITY TASK DUE</span>}
      subtitle={<span style={{ color: 'rgba(255,255,255,0.88)' }}>Action required immediately</span>}
      icon={
        <div className="pulse-icon">
          <AlertCircle size={22} color="#fff" />
        </div>
      }
      headerStyle={{ background: '#ef4444', color: '#fff', borderBottom: 'none' }}
      closeBtnClassName="due-drawer-close-btn"
    >
      {contact && (
        <div>
          <div className="contact-summary-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: '1.35rem', fontWeight: 900, marginBottom: 4 }}>{contact.fields?.Name || contact.fields?.name}</h3>
                <div style={{ display: 'flex', gap: 15, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><PhoneCall size={14} /> {contact.fields?.Phone || contact.fields?.Mobile}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {taskData.type === 'appointment' ? <Calendar size={14} /> : <Clock size={14} />} 
                    Scheduled for {new Date(contact.appointmentDt || contact.callBackDt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
              <a href={`tel:${contact.fields?.Phone || contact.fields?.Mobile}`} className="call-now-btn">
                <Phone size={20} fill="currentColor" />
                Call Now
              </a>
            </div>
          </div>

          <div className="disposal-section">
            <h4 style={{ marginBottom: 15 }}>Submit Disposition</h4>
            <div className="dispo-grid">
              {DISPS.map(d => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setDispForm(p => ({ ...p, disposition: d.key }))}
                  className={`dispo-pill ${dispForm.disposition === d.key ? 'active' : ''}`}
                  style={{ '--pill-color': d.color }}
                >
                  {d.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleDispose} style={{ marginTop: 20 }}>
              {dispForm.disposition === 'Lead' && (
                <div className="form-row animate-slide-up">
                  <div className="input-group">
                    <label htmlFor="dueLeadAmount">Amount (₹)</label>
                    <input id="dueLeadAmount" name="leadAmount" type="number" className="input-field" value={dispForm.leadAmount} onChange={e => setDispForm(p => ({ ...p, leadAmount: e.target.value }))} required />
                  </div>
                  <div className="input-group">
                    <label htmlFor="dueLeadStatus">Lead Status</label>
                    <select id="dueLeadStatus" name="status" className="input-field" value={dispForm.status} onChange={e => setDispForm(p => ({ ...p, status: e.target.value }))} required>
                      <option value="">Select...</option>
                      {LEAD_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  </div>
                </div>
              )}

              {dispForm.disposition === 'Appointment' && (
                <div className="input-group animate-slide-up">
                  <label htmlFor="dueAppointmentDt">New Appointment Date & Time</label>
                  <input id="dueAppointmentDt" name="appointmentDt" type="datetime-local" className="input-field" value={dispForm.appointmentDt} min={new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)} onChange={e => setDispForm(p => ({ ...p, appointmentDt: e.target.value }))} required />
                </div>
              )}

              {dispForm.disposition === 'CallBack' && (
                <div className="input-group animate-slide-up">
                  <label htmlFor="dueCallBackDt">New Callback Date & Time</label>
                  <input id="dueCallBackDt" name="callBackDt" type="datetime-local" className="input-field" value={dispForm.callBackDt} min={new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)} onChange={e => setDispForm(p => ({ ...p, callBackDt: e.target.value }))} required />
                </div>
              )}

              <div className="input-group">
                <label htmlFor="dueRemarks">Remarks *</label>
                <textarea id="dueRemarks" name="remarks" className="input-field" rows="2" value={dispForm.remarks} onChange={e => setDispForm(p => ({ ...p, remarks: e.target.value }))} required placeholder="Enter final call notes..." />
              </div>

              <button type="submit" className="btn btn-primary submit-btn" disabled={submitting || !dispForm.disposition}>
                {submitting ? <RotateCw className="animate-spin" size={18} /> : <><Check size={18} /> Complete Priority Task</>}
              </button>
            </form>
          </div>
        </div>
      )}

      <style>{`
        .due-drawer-close-btn {
          width: 34px;
          height: 34px;
          border-radius: 10px;
          border: 1px solid rgba(255,255,255,0.28);
          background: rgba(255,255,255,0.16);
          color: #fff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.18s ease, transform 0.18s ease;
        }
        .due-drawer-close-btn:hover { background: rgba(255,255,255,0.28); transform: rotate(90deg); }
        .pulse-icon {
          animation: pulse 1.5s infinite;
          background: rgba(255,255,255,0.2);
          padding: 8px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        @keyframes pulse {
          0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(255,255,255,0.4); }
          70% { transform: scale(1.05); box-shadow: 0 0 0 10px rgba(255,255,255,0); }
          100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(255,255,255,0); }
        }
        .contact-summary-card {
          padding: 18px;
          background: var(--bg-surface-2);
          border-radius: 16px;
          margin-bottom: 20px;
          border: 1px solid var(--border);
        }
        .call-now-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          background: #10b981;
          color: #fff;
          padding: 12px 20px;
          border-radius: 12px;
          text-decoration: none;
          font-weight: 800;
          transition: transform 0.2s;
        }
        .call-now-btn:hover { transform: scale(1.05); }
        .dispo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
        .dispo-pill {
          padding: 10px;
          border-radius: 10px;
          border: 1px solid var(--border);
          background: var(--bg-surface);
          color: var(--text-secondary);
          font-weight: 700;
          font-size: 0.8rem;
          cursor: pointer;
          transition: all 0.2s;
        }
        .dispo-pill:hover { border-color: var(--pill-color); background: var(--bg-surface-2); }
        .dispo-pill.active { background: var(--pill-color); color: #fff; border-color: var(--pill-color); }
        .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
        .submit-btn { width: 100%; height: 50px; margin-top: 10px; font-weight: 800; font-size: 0.98rem; }
        @media (max-width: 640px) {
          .form-row { grid-template-columns: 1fr; }
        }
      `}</style>
    </RightDrawer>
  );
};

export default DueTaskModal;
