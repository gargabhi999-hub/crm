import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { useSocket } from '../contexts/SocketContext';
import { Users as UsersIcon, Plus, Edit2, Shield, UserCheck, Search, X, Trash2, Eye, EyeOff, Copy, Check, Building2, Sliders } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import RightDrawer from '../components/RightDrawer';

const FEATURE_MODULE_LABELS = [
  { key: 'agentWorkflow', label: 'Agent Workflow Queue' },
  { key: 'allContacts', label: 'All Contacts Directory' },
  { key: 'allContactsCallDispose', label: 'All Contacts Call & Dispose' },
  { key: 'leadTracking', label: 'Lead Tracking' },
  { key: 'appointments', label: 'Appointments' },
  { key: 'callbacks', label: 'Callbacks' },
  { key: 'hungUpCalls', label: 'Hung Up Calls' },
  { key: 'dataImport', label: 'Data Import / Upload' },
  { key: 'reports', label: 'Reports & Analytics' },
  { key: 'reportsDownload', label: 'Report Downloads (CSV / XLSX)' },
  { key: 'agentLogs', label: 'Agent Activity Logs' },
  { key: 'userManagement', label: 'User Management (Add / Edit Staff)' },
  { key: 'whatsappTemplates', label: 'WhatsApp Templates Manager' },
  { key: 'whatsappMessaging', label: 'WhatsApp Quick Messaging' },
];

const PARTIAL_MODULE_PRESET = {
  userManagement: false,
  dataImport: false,
  allContacts: true,
  allContactsCallDispose: true,
  leadTracking: true,
  appointments: true,
  callbacks: true,
  hungUpCalls: false,
  reports: true,
  reportsDownload: false,
  agentLogs: false,
  whatsappTemplates: false,
  whatsappMessaging: true,
  agentWorkflow: true,
};

const FULL_MODULE_PRESET = Object.fromEntries(FEATURE_MODULE_LABELS.map((m) => [m.key, true]));

const Users = () => {
  const { user }   = useAuth();
  const { socket } = useSocket();
  const [users,      setUsers]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [loadingPassId, setLoadingPassId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [isModalOpen,  setIsModalOpen]  = useState(false);
  const [editingUser,  setEditingUser]  = useState(null);
  const [formData,     setFormData]     = useState({ 
    name: '', 
    username: '', 
    password: '', 
    role: 'agent', 
    active: true, 
    tlId: '',
    receiverMail: '',
    smtpGmail: '',
    smtpPassword: ''
  });
  const [isSaving,     setIsSaving]     = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  
  // New state for TL disposition
  const [showActionModal, setShowActionModal]           = useState(false);
  const [showReactivateModal, setShowReactivateModal] = useState(false);
  const [dispositionData, setDispositionData]           = useState({ action: 'reassign', newTlId: '' });
  const [affectedAgentsCount, setAffectedAgentsCount]   = useState(0);

  // SuperAdmin Admin Feature & Workflow Configuration state
  const [configAdmin, setConfigAdmin] = useState(null);
  const [featureForm, setFeatureForm] = useState({
    accessMode: 'full',
    modules: { ...FULL_MODULE_PRESET },
    behavior: { callbackPolicy: 'default', appointmentPolicy: 'default' },
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const openFeatureConfigDrawer = async (adminUser) => {
    setConfigAdmin(adminUser);
    const existing = adminUser.featureConfig || {};
    setFeatureForm({
      accessMode: existing.accessMode || 'full',
      modules: { ...FULL_MODULE_PRESET, ...(existing.modules || {}) },
      behavior: {
        callbackPolicy: existing.behavior?.callbackPolicy || 'default',
        appointmentPolicy: existing.behavior?.appointmentPolicy || 'default',
      },
    });
    try {
      const res = await api.get(`/users/${adminUser._id}/feature-config`);
      if (res.data?.featureConfig) {
        const fc = res.data.featureConfig;
        setFeatureForm({
          accessMode: fc.accessMode || 'full',
          modules: { ...FULL_MODULE_PRESET, ...(fc.modules || {}) },
          behavior: {
            callbackPolicy: fc.behavior?.callbackPolicy || 'default',
            appointmentPolicy: fc.behavior?.appointmentPolicy || 'default',
          },
        });
      }
    } catch {
      // Fall back to cached config
    }
  };

  const applyAccessPreset = (mode) => {
    setFeatureForm((prev) => ({
      ...prev,
      accessMode: mode,
      modules:
        mode === 'full'
          ? { ...FULL_MODULE_PRESET }
          : mode === 'partial'
          ? { ...PARTIAL_MODULE_PRESET }
          : prev.modules,
    }));
  };

  const toggleFeatureModule = (key) => {
    setFeatureForm((prev) => ({
      ...prev,
      accessMode: 'custom',
      modules: {
        ...prev.modules,
        [key]: !prev.modules[key],
      },
    }));
  };

  const handleSaveFeatureConfig = async (e) => {
    e.preventDefault();
    if (!configAdmin) return;
    setSavingConfig(true);
    try {
      await api.put(`/users/${configAdmin._id}/feature-config`, featureForm);
      setConfigAdmin(null);
      fetchUsers();
      alert('Admin permissions & workflow rules updated!');
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update admin settings');
    } finally {
      setSavingConfig(false);
    }
  };
 
  const fetchUsers = async () => {
    try {
      const res = await api.get('/users');
      setUsers(res.data);
    } catch (err) {
      console.error('Fetch users failed', err);
    } finally {
      setLoading(false);
    }
  };
 
  useEffect(() => {
    fetchUsers();
    if (!socket) return;
    socket.on('users_updated', fetchUsers);
    return () => socket.off('users_updated', fetchUsers);
  }, [socket]);
 
  useEffect(() => {
    if (isModalOpen || showActionModal || showReactivateModal) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isModalOpen, showActionModal, showReactivateModal]);
 
  const isSuperAdmin = user?.role === 'superadmin';
  const isAdmin = user?.role === 'admin';
  const isTl = user?.role === 'tl';

  const tls     = users.filter(u => u.role === 'tl');
  const admins  = users.filter(u => u.role === 'admin');
  const agents  = users.filter(u => u.role === 'agent');

  const toggleRevealPassword = async (uid) => {
    if (!isSuperAdmin) return;
    if (revealedPasswords[uid] !== undefined) {
      setRevealedPasswords(prev => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
      return;
    }
    try {
      setLoadingPassId(uid);
      const res = await api.get(`/users/${uid}/password`);
      setRevealedPasswords(prev => ({
        ...prev,
        [uid]: res.data?.hasStoredPassword ? res.data.password : null,
      }));
    } catch (err) {
      alert(err.response?.data?.error || 'Could not retrieve password');
    } finally {
      setLoadingPassId(null);
    }
  };

  const copyPassword = async (uid, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(uid);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const filtered = users
    .filter(u => isSuperAdmin ? u.role !== 'superadmin' : u.role !== 'admin')
    .filter(u => {
      if (!isSuperAdmin) return true;
      if (companyFilter !== 'all' && u._id !== companyFilter && u.adminId !== companyFilter) {
        return false;
      }
      if (roleFilter !== 'all' && u.role !== roleFilter) {
        return false;
      }
      return true;
    })
    .filter(u =>
      (u.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.username || '').toLowerCase().includes(searchTerm.toLowerCase())
    )
    .sort((a, b) => {
      const order = { admin: 0, tl: 1, agent: 2 };
      return (order[a.role] ?? 3) - (order[b.role] ?? 3);
    });
 
  const openModal = (u = null) => {
    if (u) {
      setEditingUser(u);
      setFormData({ 
        name: u.name, 
        username: u.username, 
        password: '', 
        role: u.role, 
        active: u.active, 
        tlId: u.tlId || '',
        receiverMail: u.receiverMail || '',
        smtpGmail: u.smtpGmail || '',
        smtpPassword: ''
      });
    } else {
      setEditingUser(null);
      setFormData({ 
        name: '', 
        username: '', 
        password: '', 
        role: user?.role === 'superadmin' ? 'admin' : 'agent', 
        active: true, 
        tlId: '',
        receiverMail: '',
        smtpGmail: '',
        smtpPassword: ''
      });
    }
    setIsModalOpen(true);
  };
 
  const handleSubmit = async (e, forceDisposition = false, reactivateAction = null) => {
    if (e) e.preventDefault();
    if (isSaving) return;
 
    try {
      setIsSaving(true);
      if (editingUser) {
        // Special check for TL inactivation
        if (editingUser.role === 'tl' && formData.active === false && editingUser.active === true && !forceDisposition) {
          const agentsToHandle = agents.filter(a => a.tlId === editingUser._id);
          if (agentsToHandle.length > 0) {
            setAffectedAgentsCount(agentsToHandle.length);
            setShowActionModal(true);
            setIsSaving(false);
            return;
          }
        }
 
        // Special check for TL reactivation
        if (editingUser.role === 'tl' && formData.active === true && editingUser.active === false && reactivateAction === null) {
          const inactiveAgentsToHandle = agents.filter(a => a.tlId === editingUser._id && !a.active);
          if (inactiveAgentsToHandle.length > 0) {
            setAffectedAgentsCount(inactiveAgentsToHandle.length);
            setShowReactivateModal(true);
            setIsSaving(false);
            return;
          }
        }
 
        const payload = { 
          name: formData.name, 
          active: formData.active,
          receiverMail: formData.role === 'admin' ? formData.receiverMail : undefined,
          smtpGmail: formData.role === 'admin' ? formData.smtpGmail : undefined,
          smtpPassword: (formData.role === 'admin' && formData.smtpPassword) ? formData.smtpPassword : undefined
        };
        if (formData.password) payload.password = formData.password;
        if (formData.role === 'agent') payload.tlId = formData.tlId;
        
        if (forceDisposition) {
          payload.agentAction = dispositionData.action;
          if (dispositionData.action === 'reassign') {
            payload.newTlId = dispositionData.newTlId;
          }
        }
 
        if (reactivateAction !== null) {
          payload.reactivateAgents = reactivateAction;
        }
 
        await api.put(`/users/${editingUser._id}`, payload);
        if (payload.password) {
          setRevealedPasswords(prev => {
            const next = { ...prev };
            delete next[editingUser._id];
            return next;
          });
        }
      } else {
        await api.post('/users', formData);
      }
      setIsModalOpen(false);
      setShowActionModal(false);
      setShowReactivateModal(false);
      fetchUsers();
    } catch (err) {
      alert(err.response?.data?.error || 'Operation failed');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!formData.smtpGmail || !formData.smtpPassword || !formData.receiverMail) {
      alert('Please fill in SMTP Gmail, App Password, and Receiver Email before testing.');
      return;
    }
    try {
      setTestingConnection(true);
      await api.post('/mail/test-connection', {
        smtpGmail: formData.smtpGmail,
        smtpPassword: formData.smtpPassword,
        receiverMail: formData.receiverMail
      });
      alert('Test Email sent successfully! Check the receiver inbox.');
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.error || 'SMTP Test failed. Check credentials and App Password.');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleDelete = async (userId) => {
    if (window.confirm("Are you sure you want to delete this user? This action cannot be undone.")) {
      try {
        await api.delete(`/users/${userId}`);
        fetchUsers();
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to delete user');
      }
    }
  };

  const handleWipeUsers = async () => {
    const confirmation = window.prompt("WARNING: This will delete ALL users except SuperAdmin. Type 'DELETE' to confirm.");
    if (confirmation === 'DELETE') {
      try {
        await api.delete('/users/wipe');
        fetchUsers();
        alert('All other users have been deleted.');
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to wipe users');
      }
    }
  };

  const otherTls = tls.filter(t => t._id !== editingUser?._id && t.active);

  const roleStyles = {
    admin: { label: 'Admin',     cls: 'badge-primary' },
    tl:    { label: 'Team Lead', cls: 'badge-warning' },
    agent: { label: 'Agent',     cls: 'badge-success' },
  };

  if (!['superadmin', 'admin', 'tl'].includes(user?.role)) {
    return (
      <div className="glass-panel" style={{ padding: 60, textAlign: 'center' }}>
        <Shield size={48} style={{ opacity: 0.15, margin: '0 auto 16px', display: 'block' }} />
        <h3>Access Denied</h3>
        <p style={{ color: 'var(--text-muted)', marginTop: 8 }}>You do not have permission to view this page.</p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="User Management"
        actions={
          <>
            {isSuperAdmin && (
              <button className="btn btn-danger" onClick={handleWipeUsers} style={{ padding: '8px 14px', fontSize: '0.8rem' }}>
                <Trash2 size={15} /> Wipe All Users
              </button>
            )}
            {(isSuperAdmin || isAdmin) && (
              <button id="add-user-btn" className="btn btn-primary" onClick={() => openModal()} style={{ padding: '8px 14px', fontSize: '0.8rem' }}>
                <Plus size={15} /> {isSuperAdmin ? 'Add Admin' : 'Add User'}
              </button>
            )}
          </>
        }
      />

      <div className="grid-stats" style={{ marginBottom: 20 }}>
        {loading ? (
          Array.from({ length: isSuperAdmin ? 3 : 2 }).map((_, i) => (
            <div key={i} className="glass-panel" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="skeleton" style={{ width: 36, height: 36, borderRadius: 'var(--r-md)', flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <div className="skeleton" style={{ height: 22, width: 42, borderRadius: 6, marginBottom: 6 }} />
                <div className="skeleton" style={{ height: 10, width: 76, borderRadius: 5 }} />
              </div>
            </div>
          ))
        ) : (
          <>
            {isSuperAdmin && (
              <div className="glass-panel" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 36, height: 36, background: 'rgba(245,158,11,0.12)', color: '#f59e0b', borderRadius: 'var(--r-md)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Shield size={16} /></div>
                <div><div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)' }}>{admins.length}</div><div style={{ color: 'var(--text-muted)', fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase' }}>Admins</div></div>
              </div>
            )}
            <div className="glass-panel" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 36, height: 36, background: 'var(--primary-light)', color: 'var(--primary)', borderRadius: 'var(--r-md)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><UserCheck size={16} /></div>
              <div><div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)' }}>{tls.length}</div><div style={{ color: 'var(--text-muted)', fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase' }}>Team Leads</div></div>
            </div>
            <div className="glass-panel" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 36, height: 36, background: 'var(--success-light)', color: 'var(--success)', borderRadius: 'var(--r-md)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><UsersIcon size={16} /></div>
              <div><div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)' }}>{agents.length}</div><div style={{ color: 'var(--text-muted)', fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase' }}>Agents</div></div>
            </div>
          </>
        )}
      </div>

      <div className="glass-panel" style={{ marginBottom: 20, padding: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input type="text" className="input-field" placeholder="Search by name or username…" style={{ paddingLeft: 36, marginBottom: 0 }}
            value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
        </div>
        {isSuperAdmin && (
          <>
            <div style={{ position: 'relative', flex: '0 1 240px' }}>
              <Building2 size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <select
                className="input-field"
                style={{ paddingLeft: 34, marginBottom: 0 }}
                value={companyFilter}
                onChange={e => setCompanyFilter(e.target.value)}
              >
                <option value="all">All Companies (All Admins)</option>
                {admins.map(a => (
                  <option key={a._id} value={a._id}>{a.name} (@{a.username})</option>
                ))}
              </select>
            </div>
            <div style={{ flex: '0 1 160px' }}>
              <select
                className="input-field"
                style={{ marginBottom: 0 }}
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value)}
              >
                <option value="all">All Roles</option>
                <option value="admin">Admins</option>
                <option value="tl">Team Leads</option>
                <option value="agent">Agents</option>
              </select>
            </div>
          </>
        )}
      </div>

      {/* Table */}
      <div className="glass-panel" style={{ overflow: 'hidden' }}>
        <div className="table-responsive">
          <table className="crm-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Status</th>
                <th>{isSuperAdmin ? 'Company / Reports To' : 'Reports To'}</th>
                {isSuperAdmin && <th>Password</th>}
                {(isSuperAdmin || isAdmin) && <th style={{ textAlign: 'right' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div className="skeleton" style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0 }} />
                        <div>
                          <div className="skeleton" style={{ height: 13, width: 108, marginBottom: 5 }} />
                          <div className="skeleton" style={{ height: 10, width: 74 }} />
                        </div>
                      </div>
                    </td>
                    <td><div className="skeleton" style={{ height: 22, width: 72, borderRadius: 999 }} /></td>
                    <td><div className="skeleton" style={{ height: 22, width: 62, borderRadius: 999 }} /></td>
                    <td><div className="skeleton" style={{ height: 13, width: 128 }} /></td>
                    {isSuperAdmin && (
                      <td><div className="skeleton" style={{ height: 26, width: 110, borderRadius: 8 }} /></td>
                    )}
                    {(isSuperAdmin || isAdmin) && (
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <div className="skeleton" style={{ width: 30, height: 30, borderRadius: 8 }} />
                          <div className="skeleton" style={{ width: 30, height: 30, borderRadius: 8 }} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={isSuperAdmin ? 6 : isAdmin ? 5 : 4} style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>No users found</td></tr>
              ) : filtered.map(u => {
                const tl = tls.find(t => t._id === u.tlId);
                const admin = admins.find(a => a._id === u.adminId);
                const rs = roleStyles[u.role] || roleStyles.agent;
                const hasRevealed = revealedPasswords[u._id] !== undefined;
                const revealedVal = revealedPasswords[u._id];

                let reportsTo = '—';
                if (u.role === 'admin') reportsTo = 'Company Root (SuperAdmin)';
                else if (u.role === 'tl') reportsTo = admin?.name || 'Company Admin';
                else if (u.role === 'agent') reportsTo = isSuperAdmin && admin ? `${tl?.name || 'Unassigned'} · ${admin.name}` : (tl?.name || 'Unassigned');

                return (
                  <tr key={u._id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div className="avatar avatar-sm" style={{
                          background: u.role === 'admin' ? 'rgba(245,158,11,0.15)' : u.role === 'tl' ? 'var(--primary-light)' : 'var(--success-light)',
                          color: u.role === 'admin' ? '#f59e0b' : u.role === 'tl' ? 'var(--primary)' : 'var(--success)',
                        }}>
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: '0.82rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name}</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>@{u.username}</div>
                        </div>
                      </div>
                    </td>
                    <td><span className={`badge ${rs.cls}`}>{rs.label}</span></td>
                    <td><span className={`badge ${u.active ? 'badge-success' : 'badge-danger'}`}>{u.active ? 'Active' : 'Inactive'}</span></td>
                    <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{reportsTo}</td>
                    {isSuperAdmin && (
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {hasRevealed ? (
                            revealedVal ? (
                              <>
                                <code style={{ fontSize: '0.78rem', background: 'rgba(99,102,241,0.08)', padding: '3px 7px', borderRadius: 6, color: 'var(--text-primary)', fontWeight: 700 }}>
                                  {revealedVal}
                                </code>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-icon"
                                  style={{ width: 28, height: 28 }}
                                  onClick={() => copyPassword(u._id, revealedVal)}
                                  title="Copy Password"
                                >
                                  {copiedId === u._id ? <Check size={13} color="var(--success)" /> : <Copy size={13} />}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '3px 8px', fontSize: '0.7rem' }}
                                onClick={() => openModal(u)}
                                title="Legacy accounts use one-way hash until reset or next login"
                              >
                                Legacy hash · Set password
                              </button>
                            )
                          ) : u.hasViewablePassword === false ? (
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: '3px 8px', fontSize: '0.7rem', color: 'var(--text-muted)' }}
                              onClick={() => openModal(u)}
                              title="Older account password is one-way hashed. Set a new password or have user sign in once to record it."
                            >
                              Set to view (legacy)
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.82rem', letterSpacing: 2, color: 'var(--text-muted)' }}>••••••••</span>
                          )}
                          {u.hasViewablePassword !== false && (
                            <button
                              type="button"
                              className="btn btn-outline btn-icon"
                              style={{ width: 28, height: 28 }}
                              onClick={() => toggleRevealPassword(u._id)}
                              disabled={loadingPassId === u._id}
                              title={hasRevealed ? 'Hide Password' : 'View Password'}
                            >
                              {hasRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                    {(isSuperAdmin || isAdmin) && (
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
                          {isSuperAdmin && u.role === 'admin' && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: '4px 10px', fontSize: '0.73rem', gap: 5, fontWeight: 700, borderColor: 'var(--primary)', color: 'var(--primary)' }}
                              onClick={() => openFeatureConfigDrawer(u)}
                              title="Configure Admin Features & Workflow Behavior"
                            >
                              <Sliders size={13} /> Access & Rules
                            </button>
                          )}
                          <button className="btn btn-outline btn-icon" onClick={() => openModal(u)} title="Edit"><Edit2 size={15} /></button>
                          {isSuperAdmin && u.role !== 'superadmin' && (
                            <button className="btn btn-outline btn-icon" style={{ color: 'var(--danger)', borderColor: 'var(--danger-light)' }} onClick={() => handleDelete(u._id)} title="Delete User">
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit User Drawer */}
      <RightDrawer
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        disableClose={isSaving}
        title={editingUser ? 'Edit User' : 'Create New User'}
        icon={<UsersIcon size={20} />}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setIsModalOpen(false)} disabled={isSaving}>Cancel</button>
            <button type="submit" form="user-drawer-form" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Processing...' : editingUser ? 'Save Changes' : 'Create User'}
            </button>
          </>
        }
      >
        <form id="user-drawer-form" onSubmit={handleSubmit}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>Full Name *</label>
                  <input type="text" className="input-field" value={formData.name} onChange={e => setFormData(p => ({ ...p, name: e.target.value }))} required />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>Username *</label>
                  <input type="text" className="input-field" value={formData.username} onChange={e => setFormData(p => ({ ...p, username: e.target.value }))} disabled={!!editingUser} required />
                </div>
              </div>
              <div className="input-group" style={{ marginTop: 12 }}>
                <label>{editingUser ? 'New Password (blank = keep)' : 'Password *'}</label>
                <input type="password" className="input-field" value={formData.password} onChange={e => setFormData(p => ({ ...p, password: e.target.value }))} required={!editingUser} />
              </div>
              {!editingUser && (
                <div className="input-group">
                  <label>Role</label>
                  <select className="input-field" value={formData.role} onChange={e => setFormData(p => ({ ...p, role: e.target.value }))}>
                    {user?.role !== 'superadmin' && (
                      <>
                        <option value="agent">Agent</option>
                        <option value="tl">Team Lead</option>
                      </>
                    )}
                    {user?.role === 'superadmin' && (
                      <option value="admin">Admin</option>
                    )}
                  </select>
                </div>
              )}
              {editingUser && (
                <div className="input-group">
                  <label>Status</label>
                  <select className="input-field" value={formData.active} onChange={e => setFormData(p => ({ ...p, active: e.target.value === 'true' }))}>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </div>
              )}
              {formData.role === 'agent' && (
                <div className="input-group">
                  <label>Assign to Team Lead</label>
                  <select className="input-field" value={formData.tlId} onChange={e => setFormData(p => ({ ...p, tlId: e.target.value }))}>
                    <option value="">-- Select Team Lead --</option>
                    {tls.filter(t => !editingUser?.adminId || t.adminId === editingUser.adminId).map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
                  </select>
                </div>
              )}
              {formData.role === 'admin' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12, marginBottom: 12 }} className="animate-slide-up">
                  <div className="input-group" style={{ marginBottom: 0 }}>
                    <label>Receiver Email *</label>
                    <input 
                      type="email" 
                      className="input-field" 
                      value={formData.receiverMail} 
                      onChange={e => setFormData(p => ({ ...p, receiverMail: e.target.value }))} 
                      required 
                      placeholder="e.g. notification@company.com"
                    />
                  </div>
                  <div className="input-group" style={{ marginBottom: 0 }}>
                    <label>Admin SMTP Gmail (Sender) *</label>
                    <input 
                      type="email" 
                      className="input-field" 
                      value={formData.smtpGmail} 
                      onChange={e => setFormData(p => ({ ...p, smtpGmail: e.target.value }))} 
                      required 
                      placeholder="e.g. sender@gmail.com"
                    />
                  </div>
                  <div className="input-group" style={{ marginBottom: 0 }}>
                    <label>Gmail App Password {editingUser?.hasSmtpPassword ? '(blank = keep saved)' : '*'}</label>
                    <input 
                      type="password" 
                      className="input-field" 
                      value={formData.smtpPassword} 
                      onChange={e => setFormData(p => ({ ...p, smtpPassword: e.target.value }))} 
                      required={!editingUser || !editingUser.hasSmtpPassword} 
                      placeholder={editingUser?.hasSmtpPassword ? 'Saved (leave blank to keep)' : '16-character Gmail app password'}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: 6 }}>
                    <button 
                      type="button" 
                      className="btn" 
                      style={{ 
                        background: 'rgba(16,185,129,0.1)', 
                        color: '#10b981', 
                        border: '1px solid rgba(16,185,129,0.2)',
                        padding: '8px 16px',
                        fontSize: '0.85rem',
                        fontWeight: 700
                      }} 
                      onClick={handleTestConnection} 
                      disabled={testingConnection}
                    >
                      {testingConnection ? 'Testing SMTP Connection...' : 'Test SMTP Connection'}
                    </button>
                  </div>
                </div>
              )}
        </form>
      </RightDrawer>

      {/* Disposition Drawer (Sub-drawer for TL Inactivation) */}
      <RightDrawer
        isOpen={showActionModal}
        onClose={() => setShowActionModal(false)}
        disableClose={isSaving}
        zIndex={1000010}
        title="Handle Assigned Agents"
        panelStyle={{ borderLeft: '2px solid rgba(220, 38, 38, 0.35)' }}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setShowActionModal(false)} disabled={isSaving}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={isSaving || (dispositionData.action === 'reassign' && !dispositionData.newTlId)}
              onClick={() => handleSubmit(null, true)}
            >
              {isSaving ? 'Processing...' : 'Confirm & Inactivate TL'}
            </button>
          </>
        }
      >
              <div className="alert alert-warning" style={{ marginBottom: 20 }}>
                You are inactivating <strong>{editingUser?.name}</strong>. There are <strong>{affectedAgentsCount}</strong> agents assigned to them.
              </div>
              
              <div className="input-group">
                <label>What should happen to these agents?</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '12px', background: 'rgba(0,0,0,0.03)', borderRadius: 8 }}>
                    <input type="radio" name="disposition" value="reassign" checked={dispositionData.action === 'reassign'} 
                      onChange={e => setDispositionData(p => ({ ...p, action: e.target.value }))} disabled={isSaving} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Reassign to another Team Lead</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Move agents to a replacement lead</div>
                    </div>
                  </label>
                  
                  {dispositionData.action === 'reassign' && (
                    <div style={{ marginLeft: 30, marginTop: -4 }}>
                      {otherTls.length === 0 ? (
                        <div className="alert alert-danger" style={{ fontSize: '0.75rem', padding: '8px 12px' }}>
                          🚨 No other active Team Leaders available. Please create another Team Lead first!
                        </div>
                      ) : (
                        <select className="input-field" value={dispositionData.newTlId} 
                          onChange={e => setDispositionData(p => ({ ...p, newTlId: e.target.value }))}
                          disabled={isSaving}
                          style={{ fontSize: '0.8rem', padding: '8px 12px' }}>
                          <option value="">-- Choose New Team Lead --</option>
                          {otherTls.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
                        </select>
                      )}
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '12px', background: 'rgba(0,0,0,0.03)', borderRadius: 8 }}>
                    <input type="radio" name="disposition" value="inactivate" checked={dispositionData.action === 'inactivate'} 
                      onChange={e => setDispositionData(p => ({ ...p, action: e.target.value }))} disabled={isSaving} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Inactivate all assigned agents</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Set all {affectedAgentsCount} agents to inactive status</div>
                    </div>
                  </label>
                </div>
              </div>

      </RightDrawer>

      {/* Reactivation Drawer (Sub-drawer for TL Activation) */}
      <RightDrawer
        isOpen={showReactivateModal}
        onClose={() => setShowReactivateModal(false)}
        disableClose={isSaving}
        zIndex={1000010}
        title="Reactivate Agents?"
        panelStyle={{ borderLeft: '2px solid rgba(5, 150, 105, 0.35)' }}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => handleSubmit(null, false, false)} disabled={isSaving}>
              No, Keep Inactive
            </button>
            <button type="button" className="btn btn-success" onClick={() => handleSubmit(null, false, true)} disabled={isSaving}>
              {isSaving ? 'Activating...' : 'Yes, Activate All Agents'}
            </button>
          </>
        }
      >
        <div className="alert alert-success" style={{ marginBottom: 20 }}>
          You are reactivating <strong>{editingUser?.name}</strong>. There are <strong>{affectedAgentsCount}</strong> inactive agents assigned to them.
        </div>

        <p style={{ fontSize: '0.9rem', color: 'var(--text-primary)', marginBottom: 0 }}>
          Would you also like to set these <strong>{affectedAgentsCount}</strong> agents to <strong>Active</strong> status?
        </p>
      </RightDrawer>

      {/* SuperAdmin Feature & Lifecycle Config Drawer */}
      <RightDrawer
        isOpen={!!configAdmin}
        onClose={() => setConfigAdmin(null)}
        disableClose={savingConfig}
        wide
        title="Admin Access & Workflow Rules"
        subtitle={configAdmin ? `${configAdmin.name} (@${configAdmin.username})` : ''}
        icon={<Sliders size={18} color="var(--primary)" />}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setConfigAdmin(null)} disabled={savingConfig}>
              Cancel
            </button>
            <button type="submit" form="admin-feature-config-form" className="btn btn-primary" disabled={savingConfig}>
              {savingConfig ? 'Saving Rules...' : 'Save Configuration'}
            </button>
          </>
        }
      >
        {configAdmin && (
          <form id="admin-feature-config-form" onSubmit={handleSaveFeatureConfig} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'block', marginBottom: 8 }}>
                Connection / Access Level
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {[
                  { key: 'full', label: 'Full Access', desc: 'All CRM modules' },
                  { key: 'partial', label: 'Partial Access', desc: 'Core agent/ops only' },
                  { key: 'custom', label: 'Custom', desc: 'Fine-tuned toggles' },
                ].map((opt) => {
                  const active = featureForm.accessMode === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => applyAccessPreset(opt.key)}
                      style={{
                        padding: '10px 10px',
                        borderRadius: 10,
                        border: active ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                        background: active ? 'var(--primary-light)' : 'var(--bg-surface-2)',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.82rem', color: active ? 'var(--primary)' : 'var(--text-primary)' }}>{opt.label}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'block', marginBottom: 8 }}>
                Allowed Functionalities (Admin & Organization Staff)
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
                {FEATURE_MODULE_LABELS.map((item) => {
                  const enabled = featureForm.modules?.[item.key] !== false;
                  return (
                    <label
                      key={item.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '9px 12px',
                        borderRadius: 10,
                        border: '1px solid var(--border)',
                        background: enabled ? 'rgba(16,185,129,0.06)' : 'var(--bg-surface-2)',
                        cursor: 'pointer',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                      }}
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => toggleFeatureModule(item.key)}
                        style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-surface-2)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-primary)' }}>
                Callback & Appointment Data Behavior
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label>Callbacks Lifecycle Rule</label>
                <select
                  className="input-field"
                  value={featureForm.behavior?.callbackPolicy || 'default'}
                  onChange={(e) => setFeatureForm((p) => ({ ...p, behavior: { ...p.behavior, callbackPolicy: e.target.value } }))}
                  style={{ marginBottom: 0 }}
                >
                  <option value="default">Standard (Stay on retry/workflow, remove when completed)</option>
                  <option value="delete_on_call_or_workflow">Delete from Callbacks after making Call or Adding to Workflow</option>
                  <option value="retain_after_complete">Keep / Retain in Callbacks even after completing disposition</option>
                </select>
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label>Appointments Lifecycle Rule</label>
                <select
                  className="input-field"
                  value={featureForm.behavior?.appointmentPolicy || 'default'}
                  onChange={(e) => setFeatureForm((p) => ({ ...p, behavior: { ...p.behavior, appointmentPolicy: e.target.value } }))}
                  style={{ marginBottom: 0 }}
                >
                  <option value="default">Standard (Stay on retry/workflow, remove when completed)</option>
                  <option value="delete_on_call_or_workflow">Delete from Appointments after making Call or Adding to Workflow</option>
                  <option value="retain_after_complete">Keep / Retain in Appointments even after completing disposition</option>
                </select>
              </div>
            </div>
          </form>
        )}
      </RightDrawer>
    </div>
  );
};

export default Users;
