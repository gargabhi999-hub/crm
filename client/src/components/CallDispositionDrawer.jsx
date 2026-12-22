import React, { useState, useEffect } from 'react';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import RightDrawer from './RightDrawer';
import WhatsAppIcon from './WhatsAppIcon';
import { openWhatsAppWithTemplate } from '../utils/whatsapp';
import {
  PhoneCall,
  TrendingUp,
  RotateCw,
  Image as ImageIcon,
  AlertCircle,
} from 'lucide-react';
import {
  formatDateTimeIST,
  getISTDateTimeLocalValue,
  parseISTDateTimeLocalToISO,
} from '../utils/dateTime';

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

const INITIAL_FORM = {
  disposition: '',
  remarks: '',
  appointmentDt: '',
  callBackDt: '',
  leadAmount: '',
  status: '',
  transactionId: '',
  receiptImage: '',
};

const CallDispositionDrawer = ({
  isOpen,
  contact,
  onClose,
  onDisposed,
  required = false,
  callSource = 'workflow',
}) => {
  const { user, hasFeature } = useAuth();
  const [form, setForm] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [customer360, setCustomer360] = useState(null);
  const [loading360, setLoading360] = useState(false);

  const canWhatsApp = user?.role === 'superadmin' || hasFeature('whatsappMessaging');
  const cbPolicy = user?.featureConfig?.behavior?.callbackPolicy || 'default';

  const fields = contact?.fields || {};
  const name = fields.Name || fields.name || 'Contact';
  const phone = fields.Phone || fields.phone || fields.Mobile || '';
  const contactId = contact?.contactId || contact?._id || contact?.id;

  useEffect(() => {
    if (!isOpen || !contact) {
      setForm(INITIAL_FORM);
      setCustomer360(null);
      return;
    }
    setForm({
      disposition: '',
      remarks: '',
      appointmentDt: contact.appointmentDt ? getISTDateTimeLocalValue(contact.appointmentDt) : '',
      callBackDt: contact.callBackDt ? getISTDateTimeLocalValue(contact.callBackDt) : '',
      leadAmount: contact.leadAmount ? String(contact.leadAmount) : '',
      status: contact.status || '',
      transactionId: contact.transactionId || '',
      receiptImage: '',
    });

    if (phone) {
      setLoading360(true);
      api
        .get(`/contacts/customer-360/${encodeURIComponent(phone)}`)
        .then((res) => setCustomer360(res.data))
        .catch(() => setCustomer360(null))
        .finally(() => setLoading360(false));
    } else {
      setCustomer360(null);
    }
  }, [isOpen, contact, phone]);

  const handleReceiptScan = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setScanningReceipt(true);
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const imageBase64 = reader.result;
        const res = await api.post('/leads/extract-transaction', { imageBase64 });
        if (res.data?.success && res.data.transactionId) {
          setForm((p) => ({
            ...p,
            disposition: 'Lead',
            status: 'Converted',
            transactionId: res.data.transactionId,
            leadAmount: res.data.amount ? String(res.data.amount) : p.leadAmount,
            receiptImage: imageBase64,
            remarks: p.remarks || `[Auto-converted via receipt scan] Transaction ID: ${res.data.transactionId}`,
          }));
        } else {
          setForm((p) => ({ ...p, receiptImage: imageBase64 }));
          alert(res.data?.error || 'Receipt attached. Enter Transaction ID manually.');
        }
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to scan receipt.');
      } finally {
        setScanningReceipt(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!contactId) return;

    const now = new Date();
    if (!form.disposition) {
      alert('Please select a disposition.');
      return;
    }
    if (form.disposition === 'Lead') {
      if (!form.leadAmount || !form.status) {
        alert('Lead Amount and Status are required.');
        return;
      }
      if (form.status === 'Converted' && !form.transactionId.trim()) {
        alert('Transaction ID / UTR is required for Converted leads.');
        return;
      }
      if (form.status === 'Call Back') {
        if (!form.callBackDt) { alert('Callback Date & Time is required.'); return; }
        if (new Date(form.callBackDt) < now) { alert('Callback cannot be scheduled for a past date/time.'); return; }
      }
    } else if (form.disposition === 'Appointment') {
      if (!form.appointmentDt) { alert('Appointment date is required.'); return; }
      if (new Date(form.appointmentDt) < now) { alert('Appointment cannot be scheduled for a past date/time.'); return; }
    } else if (form.disposition === 'CallBack') {
      if (!form.callBackDt) { alert('Callback date is required.'); return; }
      if (new Date(form.callBackDt) < now) { alert('Callback cannot be scheduled for a past date/time.'); return; }
    }

    const remarkWords = form.remarks.trim().split(/\s+/).filter(Boolean);
    if (remarkWords.length < 1) {
      alert('Remarks are mandatory (min 1 word).');
      return;
    }

    setSaving(true);
    try {
      const payload = { ...form, callSource };
      if (payload.appointmentDt) payload.appointmentDt = parseISTDateTimeLocalToISO(payload.appointmentDt);
      if (payload.callBackDt) payload.callBackDt = parseISTDateTimeLocalToISO(payload.callBackDt);

      // Only prompt to edit an existing callback if company is NOT using delete_on_call_or_workflow
      if (payload.disposition === 'CallBack' && cbPolicy !== 'delete_on_call_or_workflow') {
        const checkRes = await api.get(`/contacts/${contactId}/check-callback`);
        if (checkRes.data?.exists) {
          const existing = checkRes.data.callback;
          const choice = window.confirm(
            `A callback already exists for this contact scheduled for ${formatDateTimeIST(existing.callBackDt)}.\n\n` +
            `Click OK to EDIT the existing callback with your new date and remarks.\n` +
            `Click CANCEL to CREATE A NEW separate callback record.`
          );
          if (choice) {
            await api.put(`/leads/callbacks/${existing._id}`, {
              callBackDt: payload.callBackDt,
              remarks: payload.remarks,
            });
            setForm(INITIAL_FORM);
            if (onDisposed) onDisposed({ updatedExistingCallback: true });
            return;
          }
        }
      }

      const res = await api.post(`/contacts/${contactId}/dispose`, payload);
      setForm(INITIAL_FORM);
      if (onDisposed) onDisposed(res.data);
    } catch (err) {
      alert(err.response?.data?.error || 'Disposition failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <RightDrawer
      isOpen={isOpen && !!contact}
      onClose={required ? undefined : onClose}
      disableClose={required || saving}
      wide
      zIndex={1000030}
      title={required ? 'Required Call Disposition' : 'Dispose Call'}
      subtitle={contact ? `${name}${phone ? ` • ${phone}` : ''}` : ''}
      icon={<PhoneCall size={18} color={required ? '#dc2626' : 'var(--primary)'} />}
      footer={
        <>
          {!required && (
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              Cancel
            </button>
          )}
          <button
            type="submit"
            form="call-disposition-shared-form"
            className="btn btn-primary"
            disabled={saving || !form.disposition}
            style={required ? { width: '100%', justifyContent: 'center' } : undefined}
          >
            {saving ? 'Saving Disposition...' : 'Save Disposition'}
          </button>
        </>
      }
    >
      {contact && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {required && (
            <div className="alert alert-warning" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', fontWeight: 700 }}>
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>Disposition is required after this call. Submit the update below to continue (choosing Call Back will create a new callback).</span>
            </div>
          )}

          {phone && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 12, background: 'var(--bg-surface-2)', border: '1px solid var(--border)' }}>
              <a
                href={`tel:${String(phone).replace(/[^\d+]/g, '')}`}
                className="btn btn-primary"
                style={{ flex: 1, background: '#059669', borderColor: '#059669', gap: 6, justifyContent: 'center' }}
              >
                <PhoneCall size={14} /> Open Dialer
              </a>
              {canWhatsApp && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ flex: 1, color: '#16a34a', borderColor: 'rgba(22,163,74,0.35)', gap: 6, justifyContent: 'center' }}
                  onClick={() =>
                    openWhatsAppWithTemplate({
                      phone,
                      name,
                      amount: contact.leadAmount,
                      fields,
                    })
                  }
                >
                  <WhatsAppIcon size={14} fill="#16a34a" /> WhatsApp
                </button>
              )}
            </div>
          )}

          <form id="call-disposition-shared-form" onSubmit={handleSubmit}>
            <div className="input-group">
              <label htmlFor="sharedCallDisp">Disposition *</label>
              <select
                id="sharedCallDisp"
                className="input-field"
                value={form.disposition}
                onChange={(e) =>
                  setForm({
                    ...form,
                    disposition: e.target.value,
                    appointmentDt: '',
                    callBackDt: '',
                    leadAmount: '',
                    status: '',
                    transactionId: '',
                    receiptImage: '',
                  })
                }
                required
              >
                <option value="">-- Select Disposition --</option>
                {DISPS.map((d) => (
                  <option key={d.key} value={d.key}>{d.label}</option>
                ))}
              </select>
            </div>

            {form.disposition === 'Appointment' && (
              <div className="input-group">
                <label htmlFor="sharedApptDt">Appointment Date & Time *</label>
                <input
                  id="sharedApptDt"
                  type="datetime-local"
                  className="input-field"
                  value={form.appointmentDt}
                  min={getISTDateTimeLocalValue()}
                  onChange={(e) => setForm({ ...form, appointmentDt: e.target.value })}
                  required
                />
              </div>
            )}

            {form.disposition === 'CallBack' && (
              <div className="input-group">
                <label htmlFor="sharedCBDt">Callback Date & Time *</label>
                <input
                  id="sharedCBDt"
                  type="datetime-local"
                  className="input-field"
                  value={form.callBackDt}
                  min={getISTDateTimeLocalValue()}
                  onChange={(e) => setForm({ ...form, callBackDt: e.target.value })}
                  required
                />
              </div>
            )}

            {form.disposition === 'Lead' && (
              <>
                <div className="input-group">
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Scan Payment Receipt (Optional)</span>
                    {scanningReceipt && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>
                        <RotateCw size={12} className="animate-spin" /> Scanning...
                      </span>
                    )}
                  </label>
                  <input type="file" accept="image/*" id="shared-receipt-upload" style={{ display: 'none' }} onChange={handleReceiptScan} disabled={scanningReceipt} />
                  <label htmlFor="shared-receipt-upload" className="btn btn-outline" style={{ width: '100%', justifyContent: 'center', gap: 6, borderStyle: 'dashed' }}>
                    <ImageIcon size={15} /> {form.receiptImage ? 'Receipt Attached (Replace)' : 'Upload / Scan Receipt Image'}
                  </label>
                </div>
                <div className="input-group">
                  <label htmlFor="sharedLeadAmt">Lead Amount (₹) *</label>
                  <input
                    id="sharedLeadAmt"
                    type="number"
                    className="input-field"
                    value={form.leadAmount}
                    onChange={(e) => setForm({ ...form, leadAmount: e.target.value })}
                    required
                  />
                </div>
                <div className="input-group">
                  <label htmlFor="sharedLeadStatus">Lead Status *</label>
                  <select
                    id="sharedLeadStatus"
                    className="input-field"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    required
                  >
                    <option value="">Select Status...</option>
                    <option value="Converted">Converted</option>
                    <option value="Not Interested">Not Interested</option>
                    <option value="DNC/DND">DNC/DND</option>
                    <option value="Call Back">Call Back</option>
                    <option value="Others">Others</option>
                  </select>
                </div>
                {form.status === 'Converted' && (
                  <div className="input-group">
                    <label htmlFor="sharedTxId">Transaction ID / UTR *</label>
                    <input
                      id="sharedTxId"
                      type="text"
                      className="input-field"
                      value={form.transactionId}
                      onChange={(e) => setForm({ ...form, transactionId: e.target.value })}
                      required
                    />
                  </div>
                )}
                {form.status === 'Call Back' && (
                  <div className="input-group">
                    <label htmlFor="sharedLeadCBDt">Callback Date & Time *</label>
                    <input
                      id="sharedLeadCBDt"
                      type="datetime-local"
                      className="input-field"
                      value={form.callBackDt}
                      min={getISTDateTimeLocalValue()}
                      onChange={(e) => setForm({ ...form, callBackDt: e.target.value })}
                      required
                    />
                  </div>
                )}
              </>
            )}

            <div className="input-group" style={{ marginBottom: 0 }}>
              <label htmlFor="sharedRemarks">Remarks *</label>
              <textarea
                id="sharedRemarks"
                className="input-field"
                rows={3}
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                placeholder="Enter call notes..."
                required
                style={{ marginBottom: 0 }}
              />
            </div>
          </form>

          {/* Customer 360 Timeline */}
          <div style={{ padding: 14, background: 'var(--bg-surface-2)', borderRadius: 12, border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
              <TrendingUp size={13} color="var(--primary)" /> Customer 360 History
            </div>
            {loading360 ? (
              <div className="skeleton" style={{ height: 48, borderRadius: 8 }} />
            ) : !customer360 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>No prior history for this number.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {customer360.hasConvertedLead && (
                  <div style={{ padding: 10, borderRadius: 10, background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)', fontSize: '0.78rem', fontWeight: 700, color: '#059669' }}>
                    Converted Lead History Found ({customer360.convertedLeads?.length || 1})
                  </div>
                )}
                {(customer360.timeline || []).slice(0, 6).map((entry, idx) => (
                  <div key={idx} style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-surface-1)', border: '1px solid var(--border)', fontSize: '0.78rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 3 }}>
                      <strong style={{ color: 'var(--primary)' }}>{entry.label || 'Note'}</strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>{entry.date ? formatDateTimeIST(entry.date) : ''}</span>
                    </div>
                    {entry.content && <div style={{ color: 'var(--text-primary)' }}>{entry.content}</div>}
                  </div>
                ))}
                {(customer360.timeline || []).length === 0 && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>No remarks logged yet.</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </RightDrawer>
  );
};

export default CallDispositionDrawer;
