import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../utils/api';
import {
  Database, Search, PhoneCall, Check, X, Calendar,
  Star, Clock, Plus, Trash2, Filter, TrendingUp, Lock, CheckSquare, Square, Edit3, RotateCw, Image as ImageIcon
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import RightDrawer from '../components/RightDrawer';
import WhatsAppIcon from '../components/WhatsAppIcon';
import { openWhatsAppWithTemplate } from '../utils/whatsapp';
import { formatDateOnlyIST, formatDateTimeIST, getISTYmd, getISTDateTimeLocalValue, parseISTDateTimeLocalToISO } from '../utils/dateTime';

const DISPS = [
  { key: 'Lead',            label: 'Lead',              color: '#10b981' },
  { key: 'Appointment',     label: 'Appointment',       color: '#8b5cf6' },
  { key: 'CallNotAnswered', label: 'Call Not Answered', color: '#f59e0b' },
  { key: 'HungUp',          label: 'Hung Up',           color: '#f43f5e' },
  { key: 'Invalid',         label: 'Invalid / Wrong No.', color: '#ef4444' },
  { key: 'DoNotCall',       label: 'Do Not Call',       color: '#64748b' },
  { key: 'NotInterested',    label: 'Not Interested',    color: '#ef4444' },
  { key: 'LanguageBarrier',  label: 'Language Barrier',  color: '#3b82f6' },
  { key: 'CallBack',        label: 'Call Back',         color: '#06b6d4' },
];

const Contacts = ({ filterType }) => {
  const { user, hasFeature } = useAuth();
  const { socket } = useSocket();
  const location = useLocation();
  const [contacts, setContacts]       = useState([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState(null);
  const [searchTerm, setSearchTerm]   = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  // Pagination states
  const [page, setPage]               = useState(1);
  const [limit]                       = useState(50);
  const [totalPages, setTotalPages]   = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalLeadValue, setTotalLeadValue] = useState(0);

  const [selectedContact, setSelectedContact] = useState(null);
  const [dispForm, setDispForm] = useState({ disposition: '', remarks: '', appointmentDt: '', callBackDt: '', leadAmount: '', status: '', transactionId: '', receiptImage: '' });
  const [savingDisp, setSavingDisp] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [customer360, setCustomer360] = useState(null);
  const [loading360, setLoading360] = useState(false);
  const [pendingDialReturn, setPendingDialReturn] = useState(false);

  const canCallAndDispose = user?.role === 'superadmin' || hasFeature('allContactsCallDispose');
  const canWhatsApp = user?.role === 'superadmin' || hasFeature('whatsappMessaging');

  const [selectedTl,       setSelectedTl]       = useState('');
  const [selectedAgent,    setSelectedAgent]    = useState('');
  const [tls,              setTls]              = useState([]);
  const [allAgents,        setAllAgents]        = useState([]);
  const [filteredAgents,   setFilteredAgents]   = useState([]);

  const queryStr = debouncedSearchTerm.trim();
  const isPhoneLike = /^[0-9\s+\-()]+$/.test(queryStr);
  const digitCount = (queryStr.match(/\d/g) || []).length;
  const isPhoneSearchInvalid = user?.role === 'agent' && isPhoneLike && digitCount > 0 && digitCount < 5;

  // Debouncing search term to prevent spamming queries
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 400);
    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm]);

  // Reset page to 1 when filters or search change
  useEffect(() => {
    setPage(1);
  }, [filterType, selectedTl, selectedAgent, debouncedSearchTerm]);

  const fetchContacts = async (silent = false) => {
    try {
      if (!silent) setLoading(true);

      const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
      const isTl = user?.role === 'tl';
      const isAgent = user?.role === 'agent';
      const isAllContacts = !filterType || filterType === 'all';
      const hasNoFilters = !selectedTl && !selectedAgent && !debouncedSearchTerm;

      // Load TLs/Agents dropdown options if they aren't loaded yet
      if (isAdmin && tls.length === 0) {
        try {
          const usersRes = await api.get('/users');
          const all = usersRes.data;
          setTls(all.filter(u => u.role === 'tl'));
          setAllAgents(all.filter(u => u.role === 'agent'));
          setFilteredAgents(all.filter(u => u.role === 'agent'));
        } catch (err) {
          console.error('Failed to fetch users', err);
        }
      } else if (isTl && allAgents.length === 0) {
        try {
          const myAgentsRes = await api.get('/users/my-agents');
          const myAgents = myAgentsRes.data || [];
          setAllAgents(myAgents);
          setFilteredAgents(myAgents);
        } catch (err) {
          console.error('Failed to fetch team agents', err);
        }
      }

      if ((isAdmin || isAgent) && isAllContacts && (hasNoFilters || isPhoneSearchInvalid)) {
        setContacts([]);
        setTotalRecords(0);
        setTotalPages(1);
        setTotalLeadValue(0);
        setError(null);
        setLoading(false);
        return;
      }

      let query = `?page=${page}&limit=${limit}`;
      
      if (filterType === 'leads')        query += '&disposition=Lead';
      else if (filterType === 'appointments') query += '&disposition=Appointment';
      else if (filterType === 'workflow') query += '&disposition=pending';
      
      if (selectedTl)    query += `&tlId=${selectedTl}`;
      if (selectedAgent) query += `&agentId=${selectedAgent}`;
      if (debouncedSearchTerm) query += `&search=${encodeURIComponent(debouncedSearchTerm)}`;

      const res = await api.get(`/contacts${query}`);
      
      // The API returns paginated data structure: { contacts, total, page, limit, pages, totalLeadValue }
      setContacts(res.data.contacts || []);
      setTotalRecords(res.data.total || 0);
      setTotalPages(res.data.pages || 1);
      setTotalLeadValue(res.data.totalLeadValue || 0);
      setError(null);

      if (isAdmin && tls.length === 0) {
        const usersRes = await api.get('/users');
        const all = usersRes.data;
        setTls(all.filter(u => u.role === 'tl'));
        setAllAgents(all.filter(u => u.role === 'agent'));
        setFilteredAgents(all.filter(u => u.role === 'agent'));
      }
    } catch (err) {
      console.error('Fetch contacts failed', err);
      setError(err.response?.data?.details || err.response?.data?.error || 'Failed to connect to database');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchContacts();
    if (!socket) return;
    const handler = () => fetchContacts(true);
    ['contacts_updated', 'batch_uploaded', 'users_updated'].forEach(e => socket.on(e, handler));

    const onLeadUpdated = (data) => {
      if (!data) return;
      const targetId = data.contactId || data.leadId;
      if (!targetId) return;
      setContacts(prev => prev.map(c => {
        if ((c._id && c._id === targetId) || (c.id && c.id === targetId)) {
          return { ...c, ...data.data, ...data.lead };
        }
        return c;
      }));
    };
    socket.on('lead_updated', onLeadUpdated);

    return () => {
      ['contacts_updated', 'batch_uploaded', 'users_updated'].forEach(e => socket.off(e, handler));
      socket.off('lead_updated', onLeadUpdated);
    };
  }, [filterType, socket, location.pathname, selectedTl, selectedAgent, page, debouncedSearchTerm]);

  useEffect(() => {
    if (selectedTl) {
      setFilteredAgents(allAgents.filter(a => a.tlId === selectedTl));
    } else {
      setFilteredAgents(allAgents);
    }
  }, [selectedTl, allAgents]);

  useEffect(() => {
    if (selectedContact) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedContact]);

  // Backward compatible filtered variable which points to contacts directly
  const filtered = contacts;

  const fetchCustomer360 = async (phone) => {
    if (!phone || phone === 'No Phone') {
      setCustomer360(null);
      return;
    }
    try {
      setLoading360(true);
      const res = await api.get(`/contacts/customer-360/${encodeURIComponent(phone)}`);
      setCustomer360(res.data);
    } catch {
      setCustomer360(null);
    } finally {
      setLoading360(false);
    }
  };

  const openDispositionDrawer = (contact) => {
    const f = contact.fields || {};
    const phone = f.Phone || f.phone || f.Mobile || '';
    setSelectedContact(contact);
    setDispForm({
      disposition: contact.disposition || '',
      remarks: '',
      appointmentDt: contact.appointmentDt ? getISTDateTimeLocalValue(contact.appointmentDt) : '',
      callBackDt: contact.callBackDt ? getISTDateTimeLocalValue(contact.callBackDt) : '',
      leadAmount: contact.leadAmount ? String(contact.leadAmount) : '',
      status: contact.status || '',
      transactionId: contact.transactionId || '',
      receiptImage: '',
    });
    fetchCustomer360(phone);
  };

  const handleCallContact = (contact, phone) => {
    if (!phone || phone === 'No Phone') {
      alert('No phone number available for this contact.');
      return;
    }
    openDispositionDrawer(contact);
    setPendingDialReturn(true);
    const cleaned = String(phone).replace(/[^\d+]/g, '');
    window.location.href = `tel:${cleaned}`;
  };

  useEffect(() => {
    if (!pendingDialReturn) return;
    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        setPendingDialReturn(false);
      }
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [pendingDialReturn]);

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
          setDispForm((p) => ({
            ...p,
            disposition: 'Lead',
            status: 'Converted',
            transactionId: res.data.transactionId,
            leadAmount: res.data.amount ? String(res.data.amount) : p.leadAmount,
            receiptImage: imageBase64,
            remarks: p.remarks || `[Auto-converted via receipt scan] Transaction ID: ${res.data.transactionId}`,
          }));
        } else {
          setDispForm((p) => ({ ...p, receiptImage: imageBase64 }));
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

  const handleDispose = async (e) => {
    e.preventDefault();
    try {
      const now = new Date();
      if (dispForm.disposition === 'Lead') {
        if (!dispForm.leadAmount || !dispForm.status) {
          alert('Lead Amount and Status are required.');
          return;
        }
        if (dispForm.status === 'Converted' && !dispForm.transactionId.trim()) {
          alert('Transaction ID / UTR is required for Converted leads.');
          return;
        }
        if (dispForm.status === 'Call Back') {
          if (!dispForm.callBackDt) { alert('Callback Date & Time is required.'); return; }
          if (new Date(dispForm.callBackDt) < now) { alert('Callback cannot be scheduled for a past date/time.'); return; }
        }
      } else if (dispForm.disposition === 'Appointment') {
        if (!dispForm.appointmentDt) { alert('Appointment date is required.'); return; }
        if (new Date(dispForm.appointmentDt) < now) { alert('Appointment cannot be scheduled for a past date/time.'); return; }
      } else if (dispForm.disposition === 'CallBack') {
        if (!dispForm.callBackDt) { alert('Callback date is required.'); return; }
        if (new Date(dispForm.callBackDt) < now) { alert('Callback cannot be scheduled for a past date/time.'); return; }
      }

      const remarkWords = dispForm.remarks.trim().split(/\s+/).filter(w => w.length > 0);
      if (remarkWords.length < 1) { alert('Remarks are mandatory (min 1 word)'); return; }

      setSavingDisp(true);
      const payload = { ...dispForm, callSource: 'contacts' };
      if (payload.appointmentDt) payload.appointmentDt = parseISTDateTimeLocalToISO(payload.appointmentDt);
      if (payload.callBackDt) payload.callBackDt = parseISTDateTimeLocalToISO(payload.callBackDt);

      if (payload.disposition === 'CallBack') {
        const checkRes = await api.get(`/contacts/${selectedContact._id}/check-callback`);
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
            setSelectedContact(null);
            setCustomer360(null);
            setDispForm({ disposition: '', remarks: '', appointmentDt: '', callBackDt: '', leadAmount: '', status: '', transactionId: '', receiptImage: '' });
            fetchContacts();
            return;
          }
        }
      }

      await api.post(`/contacts/${selectedContact._id}/dispose`, payload);
      setSelectedContact(null);
      setCustomer360(null);
      setDispForm({ disposition: '', remarks: '', appointmentDt: '', callBackDt: '', leadAmount: '', status: '', transactionId: '', receiptImage: '' });
      fetchContacts();
    } catch (err) {
      alert(err.response?.data?.error || 'Disposition failed');
    } finally {
      setSavingDisp(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this contact?')) return;
    try {
      await api.delete(`/contacts/${id}`);
      fetchContacts();
    } catch (err) {
      alert(err.response?.data?.error || 'Delete failed');
    }
  };

  const handleBulkDelete = async () => {
    if (!window.confirm(`Delete ${selectedIds.length} selected contacts?`)) return;
    try {
      await api.post('/contacts/bulk-delete', { ids: selectedIds });
      setSelectedIds([]);
      fetchContacts();
    } catch (err) {
      alert('Bulk delete failed');
    }
  };

  const handleWipeContacts = async () => {
    const confirmation = window.prompt("WARNING: This will delete ALL contacts in the system. Type 'DELETE' to confirm.");
    if (confirmation === 'DELETE') {
      try {
        await api.delete('/contacts/wipe');
        fetchContacts();
        alert('All contacts have been wiped.');
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to wipe data');
      }
    }
  };

  const handleExportDeletePending = async () => {
    const agentObj = allAgents.find(a => a._id === selectedAgent);
    const agentName = agentObj ? agentObj.name : 'Selected Agent';
    
    const confirm = window.confirm(`WARNING: This will permanently delete ALL pending (undisposed) contacts assigned to ${agentName} from the database. A CSV copy will be downloaded first. Are you sure you want to proceed?`);
    if (!confirm) return;

    try {
      setLoading(true);
      const res = await api.post('/contacts/export-delete-pending', { agentId: selectedAgent }, { responseType: 'blob' });
      
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      const cleanAgentName = agentName.replace(/[^a-zA-Z0-9]/g, '_');
      const filename = `pending_contacts_${cleanAgentName}_${getISTYmd()}.csv`;
      a.setAttribute('download', filename);
      document.body.appendChild(a); a.click(); a.remove();
      
      alert('Pending contacts exported and deleted successfully.');
      setSelectedAgent('');
      fetchContacts();
    } catch (err) {
      console.error(err);
      if (err.response?.data) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          alert(parsed.error || 'Failed to export and delete pending contacts');
        } catch {
          alert('Failed to export and delete pending contacts');
        }
      } else {
        alert('Failed to export and delete pending contacts');
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleSelect = (id) =>
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map(c => c._id));
    }
  };

  const pageInfo = {
    leads:        { title: 'Leads' },
    appointments: { title: 'Appointments' },
    workflow:     { title: 'Workflow Queue' },
    all:          { title: 'All Contacts' },
  };
  const { title } = pageInfo[filterType] || pageInfo.all;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={title}
        actions={
          <>
            {user?.role === 'superadmin' && (!filterType || filterType === 'all') && (
              <button className="btn btn-danger" onClick={handleWipeContacts} style={{ padding: '7px 14px', fontSize: '0.8rem' }}>
                <Trash2 size={15} /> Wipe All Contacts
              </button>
            )}
            {(user?.role === 'admin' || user?.role === 'superadmin') && (
              <button className="btn btn-outline" onClick={toggleSelectAll} style={{ padding: '7px 14px', fontSize: '0.8rem' }}>
                {selectedIds.length === filtered.length ? <CheckSquare size={15} /> : <Square size={15} />}
                {selectedIds.length === filtered.length ? 'Deselect All' : 'Select All'}
              </button>
            )}
            {selectedIds.length > 0 && (user?.role === 'admin' || user?.role === 'superadmin') && (
              <button className="btn btn-danger" onClick={handleBulkDelete} style={{ boxShadow: '0 4px 12px rgba(239,68,68,0.3)' }}>
                <Trash2 size={15} /> Delete Selected ({selectedIds.length})
              </button>
            )}
            {user?.role === 'superadmin' && (
              <span className="badge badge-primary" style={{ padding: '7px 14px', fontSize: '0.8rem' }}>{totalRecords} Records</span>
            )}
          </>
        }
      />

      {filterType === 'leads' && (
        <div className="glass-panel" style={{ marginBottom: 'var(--gap)', padding: 'var(--card-p)', background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', border: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20, flexWrap: 'wrap', boxShadow: '0 10px 30px rgba(16,185,129,0.25)' }}>
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#fff', marginBottom: 6 }}>Total Revenue Generated</div>
            <div style={{ fontSize: '2.5rem', fontWeight: 900, color: '#fff', lineHeight: 1 }}>₹{totalLeadValue.toLocaleString()}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#fff', marginBottom: 6 }}>Total Leads</div>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: '#fff' }}>{totalRecords}</div>
          </div>
        </div>
      )}

      <div className="glass-panel" style={{ marginBottom: 'var(--gap)', padding: '14px 18px' }}>
        <div className="contacts-filter-row" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, position: 'relative', minWidth: 180 }}>
            <Search size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input type="text" className="input-field" placeholder="Search..." style={{ paddingLeft: 42, marginBottom: 0 }} value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
          </div>
          {(user?.role === 'admin' || user?.role === 'superadmin' || user?.role === 'tl') && (
            <>
              {(user?.role === 'admin' || user?.role === 'superadmin') && (
                <select className="input-field" style={{ marginBottom: 0, minWidth: 150 }} value={selectedTl} onChange={e => setSelectedTl(e.target.value)}>
                  <option value="">All TLs</option>
                  {tls.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
              )}
              <select className="input-field" style={{ marginBottom: 0, minWidth: 150 }} value={selectedAgent} onChange={e => setSelectedAgent(e.target.value)}>
                <option value="">All Agents</option>
                {filteredAgents.map(a => <option key={a._id} value={a._id}>{a.name}</option>)}
              </select>
              {(user?.role === 'admin' || user?.role === 'superadmin') && selectedAgent && (
                <button 
                  className="btn btn-danger animate-fade-in" 
                  onClick={handleExportDeletePending} 
                  style={{ 
                    marginBottom: 0, 
                    padding: '10px 18px', 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: 8,
                    background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)',
                    boxShadow: '0 6px 20px rgba(239, 68, 68, 0.25)',
                    border: 'none',
                    borderRadius: 'var(--r-md)',
                    transition: 'all 0.2s ease',
                    fontSize: '0.8rem',
                    fontWeight: '700'
                  }}
                >
                  <Trash2 size={16} /> Export & Delete Pending
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid-cards">
        {loading ? (
          Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="glass-panel contact-card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div className="skeleton" style={{ height: 15, width: '62%', marginBottom: 8 }} />
                  <div className="skeleton" style={{ height: 12, width: '46%' }} />
                </div>
                <div className="skeleton" style={{ height: 22, width: 68, borderRadius: 999, flexShrink: 0 }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 12, background: 'var(--bg-surface-2)', borderRadius: 'var(--r-md)' }}>
                {[0, 1, 2, 3].map(f => (
                  <div key={f}>
                    <div className="skeleton" style={{ height: 9, width: '48%', marginBottom: 5 }} />
                    <div className="skeleton" style={{ height: 12, width: '78%' }} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                <div className="skeleton" style={{ height: 12, width: '54%' }} />
                <div className="skeleton" style={{ height: 28, width: 72, borderRadius: 8 }} />
              </div>
            </div>
          ))
        ) : error ? (
          <div className="glass-panel" style={{ padding: '60px 40px', textAlign: 'center', gridColumn: '1 / -1', border: '1px solid #fee2e2' }}>
            <X size={40} style={{ color: '#ef4444', marginBottom: 16 }} />
            <h3 style={{ color: '#ef4444' }}>Connection Error</h3>
            <p style={{ color: 'var(--text-muted)' }}>{error}</p>
            <button className="btn btn-primary" style={{ marginTop: 20 }} onClick={fetchContacts}>Retry Connection</button>
          </div>
        ) : (user?.role === 'admin' || user?.role === 'superadmin' || user?.role === 'agent') && (!filterType || filterType === 'all') && !selectedTl && !selectedAgent && (!debouncedSearchTerm || isPhoneSearchInvalid) ? (
          <div className="glass-panel animate-fade-in" style={{ padding: '60px 40px', textAlign: 'center', gridColumn: '1 / -1' }}>
            <Search size={40} style={{ color: isPhoneSearchInvalid ? 'var(--warning)' : 'var(--primary)', marginBottom: 16, opacity: 0.8 }} />
            <h3>{isPhoneSearchInvalid ? 'Search Validation' : 'Please search to find contacts'}</h3>
            <p style={{ color: 'var(--text-muted)' }}>
              {isPhoneSearchInvalid 
                ? 'Please enter at least 5 digits to search by contact number.' 
                : (user?.role === 'agent' ? 'Contacts allocated to you will be shown once you use the search bar.' : 'Contacts will be shown once you apply a filter or use the search bar.')
              }
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-panel" style={{ padding: '60px 40px', textAlign: 'center', gridColumn: '1 / -1' }}>
            <Database size={40} style={{ color: 'var(--text-muted)', marginBottom: 16, opacity: 0.5 }} />
            <h3>No contacts found</h3>
            <p style={{ color: 'var(--text-muted)' }}>Try adjusting your filters or search terms</p>
          </div>
        ) : (
          filtered.map(contact => {
            const fields = contact.fields || {};
            const mainName = fields.Name || fields.name || 'Unknown';
            const phone = fields.Phone || fields.phone || fields.Mobile || 'No Phone';
            const disp = DISPS.find(d => d.key === contact.disposition);
            const isSel = selectedIds.includes(contact._id);

            return (
              <div key={contact._id} className="glass-panel contact-card" style={{ padding: 16, position: 'relative', border: isSel ? '2px solid var(--primary)' : undefined }}>
                {(user?.role === 'admin' || user?.role === 'superadmin') && (
                  <div style={{ position: 'absolute', top: 12, left: 12, zIndex: 10 }}>
                    <input type="checkbox" checked={isSel} onChange={() => toggleSelect(contact._id)} style={{ width: 18, height: 18, cursor: 'pointer', accentColor: 'var(--primary)' }} />
                  </div>
                )}
                
                <div style={{ display: 'flex', justifySelf: 'space-between', marginBottom: 12, paddingLeft: (user?.role === 'admin' || user?.role === 'superadmin') ? 28 : 0 }}>
                  <div style={{ flex: 1 }}>
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>{mainName}</h3>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}><PhoneCall size={13} /> {phone}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {disp && <span className="badge" style={{ background: `${disp.color}18`, color: disp.color }}>{disp.label}</span>}
                    {contact.isDeleted && <span className="badge" style={{ background: '#ef444418', color: '#ef4444', marginLeft: 6 }}>Deleted</span>}
                    {contact.leadAmount > 0 && <div className="badge badge-success">₹{contact.leadAmount.toLocaleString()}</div>}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 12, background: 'var(--bg-surface-2)', borderRadius: 'var(--r-md)' }}>
                  {Object.entries(fields).slice(0, 4).map(([k, v]) => (
                    <div key={k}>
                      <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{k}</div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{String(v)}</div>
                    </div>
                  ))}
                  {contact.remarks && <div style={{ gridColumn: '1 / -1', fontSize: '0.75rem', fontStyle: 'italic', color: 'var(--text-muted)' }}>"{contact.remarks}"</div>}
                  {contact.transactionId && <div style={{ gridColumn: '1 / -1', fontSize: '0.75rem', fontWeight: 700, color: '#10b981' }}>UTR/ID: {contact.transactionId}</div>}
                  
                  {filterType === 'leads' && (
                    <div style={{ gridColumn: '1 / -1', marginTop: 10 }}>
                      <select className="input-field" value={contact.status || ''}
                        onChange={async (e) => {
                          const newStatus = e.target.value;
                          let transactionId = contact.transactionId;
                          if (newStatus === 'Converted') {
                            const tid = window.prompt('Enter Transaction ID:', transactionId || '');
                            if (tid === null) return;
                            transactionId = tid;
                          }
                          try {
                            await api.put(`/contacts/${contact._id}/status`, { status: newStatus, transactionId });
                            fetchContacts();
                          } catch(err) { alert(err.response?.data?.error || 'Update failed'); }
                        }}
                      >
                        <option value="">Set Status</option>
                        <option value="Converted">Converted</option>
                        <option value="Not Interested">Not Interested</option>
                        <option value="DNC/DND">DNC/DND</option>
                        <option value="Call Back">Call Back</option>
                        <option value="Others">Others</option>
                      </select>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                    <span>Agent: <strong>{contact.agentName}</strong></span>
                    {user?.role === 'superadmin' && contact.tlName && contact.tlName !== 'N/A' && (
                      <> <span>|</span> <span>TL: <strong>{contact.tlName}</strong></span></>
                    )}
                    {user?.role === 'superadmin' && contact.adminName && contact.adminName !== 'N/A' && (
                      <> <span>|</span> <span>Admin: <strong>{contact.adminName}</strong></span></>
                    )}
                    {fields.manuallyCreated && (
                      <span style={{ background: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.25)', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, fontSize: '0.6rem', marginLeft: 4 }}>
                        ✍️ Manually added by {fields.createdByName || 'Staff'}
                      </span>
                    )}
                  </span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {phone && phone !== 'No Phone' && (
                      <>
                        {canCallAndDispose && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleCallContact(contact, phone)}
                            style={{ padding: '5px 11px', fontSize: '0.74rem', gap: 5, background: '#059669', borderColor: '#059669' }}
                            title="Call customer and dispose contact"
                          >
                            <PhoneCall size={13} /> Call
                          </button>
                        )}
                        {canWhatsApp && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => openWhatsAppWithTemplate({ phone, name: mainName, amount: contact.leadAmount, fields })}
                            style={{ padding: '5px 10px', fontSize: '0.74rem', gap: 5, color: '#16a34a', borderColor: 'rgba(22,163,74,0.35)' }}
                            title="Message on WhatsApp"
                          >
                            <WhatsAppIcon size={13} fill="#16a34a" /> WA
                          </button>
                        )}
                      </>
                    )}
                    {canCallAndDispose && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => openDispositionDrawer(contact)}
                        style={{ padding: '5px 10px', fontSize: '0.74rem', gap: 5 }}
                        title="Update Disposition"
                      >
                        <Edit3 size={13} /> Dispose
                      </button>
                    )}
                    {(user?.role === 'admin' || user?.role === 'superadmin') && <button className="btn btn-ghost btn-icon" onClick={() => handleDelete(contact._id)}><Trash2 size={15} style={{ color: 'var(--danger)' }} /></button>}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: 'var(--gap)',
          padding: '14px 18px',
          background: 'var(--bg-surface-1)',
          borderRadius: 'var(--r-lg)',
          border: '1px solid var(--border)',
          gap: 16,
          flexWrap: 'wrap'
        }} className="glass-panel animate-fade-in">
          <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Showing <strong>{(page - 1) * limit + 1}</strong> to <strong>{Math.min(page * limit, totalRecords)}</strong> of <strong>{totalRecords}</strong> records
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn btn-outline"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              style={{ padding: '8px 16px', fontSize: '0.8rem' }}
            >
              Previous
            </button>
            
            {/* Direct Page Jump Buttons */}
            {(() => {
              const pages = [];
              const startPage = Math.max(1, page - 2);
              const endPage = Math.min(totalPages, page + 2);
              
              if (startPage > 1) {
                pages.push(
                  <button key={1} className={`btn ${page === 1 ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPage(1)} style={{ padding: '6px 10px', fontSize: '0.8rem', minWidth: 32 }}>
                    1
                  </button>
                );
                if (startPage > 2) {
                  pages.push(<span key="dots-start" style={{ color: 'var(--text-muted)', margin: '0 4px' }}>...</span>);
                }
              }
              
              for (let i = startPage; i <= endPage; i++) {
                pages.push(
                  <button key={i} className={`btn ${page === i ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPage(i)} style={{ padding: '6px 10px', fontSize: '0.8rem', minWidth: 32 }}>
                    {i}
                  </button>
                );
              }
              
              if (endPage < totalPages) {
                if (endPage < totalPages - 1) {
                  pages.push(<span key="dots-end" style={{ color: 'var(--text-muted)', margin: '0 4px' }}>...</span>);
                }
                pages.push(
                  <button key={totalPages} className={`btn ${page === totalPages ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPage(totalPages)} style={{ padding: '6px 10px', fontSize: '0.8rem', minWidth: 32 }}>
                    {totalPages}
                  </button>
                );
              }
              
              return pages;
            })()}
            
            <button
              className="btn btn-outline"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              style={{ padding: '8px 16px', fontSize: '0.8rem' }}
            >
              Next
            </button>
          </div>
        </div>
      )}

      <RightDrawer
        isOpen={!!selectedContact}
        onClose={() => { setSelectedContact(null); setCustomer360(null); }}
        wide
        title="Call & Dispose Contact"
        subtitle={selectedContact ? `${selectedContact.fields?.Name || selectedContact.fields?.name || 'Contact'} • ${selectedContact.fields?.Phone || selectedContact.fields?.phone || selectedContact.fields?.Mobile || ''}` : ''}
        icon={<PhoneCall size={18} color="var(--primary)" />}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => { setSelectedContact(null); setCustomer360(null); }} disabled={savingDisp}>Cancel</button>
            <button type="submit" form="contact-disposition-form" className="btn btn-primary" disabled={savingDisp || !dispForm.disposition}>
              {savingDisp ? 'Saving...' : 'Save Disposition'}
            </button>
          </>
        }
      >
        {selectedContact && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Quick Call & WhatsApp Bar */}
            {(selectedContact.fields?.Phone || selectedContact.fields?.phone || selectedContact.fields?.Mobile) && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 12, background: 'var(--bg-surface-2)', border: '1px solid var(--border)' }}>
                <a
                  href={`tel:${String(selectedContact.fields?.Phone || selectedContact.fields?.phone || selectedContact.fields?.Mobile).replace(/[^\d+]/g, '')}`}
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
                    onClick={() => openWhatsAppWithTemplate({
                      phone: selectedContact.fields?.Phone || selectedContact.fields?.phone || selectedContact.fields?.Mobile,
                      name: selectedContact.fields?.Name || selectedContact.fields?.name,
                      amount: selectedContact.leadAmount,
                      fields: selectedContact.fields,
                    })}
                  >
                    <WhatsAppIcon size={14} fill="#16a34a" /> WhatsApp Template
                  </button>
                )}
              </div>
            )}

            <form id="contact-disposition-form" onSubmit={handleDispose}>
              <div className="input-group">
                <label htmlFor="modalDisp">Disposition *</label>
                <select id="modalDisp" name="disposition" className="input-field" value={dispForm.disposition} onChange={e => setDispForm({ ...dispForm, disposition: e.target.value, appointmentDt: '', callBackDt: '', leadAmount: '', status: '', transactionId: '', receiptImage: '' })} required>
                  <option value="">-- Select Disposition --</option>
                  {DISPS.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
              </div>

              {dispForm.disposition === 'Appointment' && (
                <div className="input-group">
                  <label htmlFor="modalApptDt">Appointment Date & Time *</label>
                  <input id="modalApptDt" name="appointmentDt" type="datetime-local" className="input-field" value={dispForm.appointmentDt} min={getISTDateTimeLocalValue()} onChange={e => setDispForm({ ...dispForm, appointmentDt: e.target.value })} required />
                </div>
              )}

              {dispForm.disposition === 'CallBack' && (
                <div className="input-group">
                  <label htmlFor="modalCBDt">Callback Date & Time *</label>
                  <input id="modalCBDt" name="callBackDt" type="datetime-local" className="input-field" value={dispForm.callBackDt} min={getISTDateTimeLocalValue()} onChange={e => setDispForm({ ...dispForm, callBackDt: e.target.value })} required />
                </div>
              )}

              {dispForm.disposition === 'Lead' && (
                <>
                  <div className="input-group">
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Scan Payment Receipt (Optional)</span>
                      {scanningReceipt && <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}><RotateCw size={12} className="animate-spin" /> Scanning...</span>}
                    </label>
                    <input type="file" accept="image/*" id="contacts-receipt-upload" style={{ display: 'none' }} onChange={handleReceiptScan} disabled={scanningReceipt} />
                    <label htmlFor="contacts-receipt-upload" className="btn btn-outline" style={{ width: '100%', justifyContent: 'center', gap: 6, borderStyle: 'dashed' }}>
                      <ImageIcon size={15} /> {dispForm.receiptImage ? 'Receipt Attached (Replace)' : 'Upload / Scan Receipt Image'}
                    </label>
                  </div>
                  <div className="input-group">
                    <label htmlFor="modalLeadAmt">Lead Amount (₹) *</label>
                    <input id="modalLeadAmt" name="leadAmount" type="number" className="input-field" value={dispForm.leadAmount} onChange={e => setDispForm({ ...dispForm, leadAmount: e.target.value })} required />
                  </div>
                  <div className="input-group">
                    <label htmlFor="modalLeadStatus">Lead Status *</label>
                    <select id="modalLeadStatus" name="status" className="input-field" value={dispForm.status} onChange={e => setDispForm({ ...dispForm, status: e.target.value })} required>
                      <option value="">Select Status...</option>
                      <option value="Converted">Converted</option>
                      <option value="Not Interested">Not Interested</option>
                      <option value="DNC/DND">DNC/DND</option>
                      <option value="Call Back">Call Back</option>
                      <option value="Others">Others</option>
                    </select>
                  </div>
                  {dispForm.status === 'Converted' && (
                    <div className="input-group">
                      <label htmlFor="modalTxId">Transaction ID / UTR *</label>
                      <input id="modalTxId" name="transactionId" type="text" className="input-field" value={dispForm.transactionId} onChange={e => setDispForm({ ...dispForm, transactionId: e.target.value })} required />
                    </div>
                  )}
                  {dispForm.status === 'Call Back' && (
                    <div className="input-group">
                      <label htmlFor="modalLeadCBDt">Callback Date & Time *</label>
                      <input id="modalLeadCBDt" name="callBackDt" type="datetime-local" className="input-field" value={dispForm.callBackDt} min={getISTDateTimeLocalValue()} onChange={e => setDispForm({ ...dispForm, callBackDt: e.target.value })} required />
                    </div>
                  )}
                </>
              )}

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label htmlFor="modalRemarks">Remarks *</label>
                <textarea id="modalRemarks" name="remarks" className="input-field" rows="3" value={dispForm.remarks} onChange={e => setDispForm({ ...dispForm, remarks: e.target.value })} placeholder="Enter call notes..." required style={{ marginBottom: 0 }} />
              </div>
            </form>

            {/* Customer 360 Timeline Preview */}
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
    </div>
  );
};

export default Contacts;
