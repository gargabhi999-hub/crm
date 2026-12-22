import React, { useState, useEffect } from 'react';
import { Plus, Calendar, MessageSquare, CreditCard, RotateCw, User, Phone, Mail, Award, DollarSign } from 'lucide-react';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import RightDrawer from './RightDrawer';
import { getISTDateTimeLocalValue, parseISTDateTimeLocalToISO } from '../utils/dateTime';

const CreateLeadModal = ({ onClose, onSave, submitting }) => {
  const { user } = useAuth();
  const [agents, setAgents] = useState([]);
  const [loadingAgents, setLoadingAgents] = useState(false);
  
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    leadAmount: '',
    status: 'Converted',
    remarks: '',
    transactionId: '',
    callBackDt: '',
    createdAt: getISTDateTimeLocalValue(),
    assignedTo: user?._id || user?.id || ''
  });

  useEffect(() => {
    // Fetch agents if the user is a Team Leader, Admin, or Super Admin
    if (['tl', 'admin', 'superadmin'].includes(user?.role)) {
      const fetchAgents = async () => {
        try {
          setLoadingAgents(true);
          const endpoint = user.role === 'tl' ? '/users/my-agents' : '/users';
          const res = await api.get(endpoint);
          
          // Filter only active agents (and include themselves in the choices)
          const teamAgents = res.data.filter(u => u.active && u.role === 'agent');
          setAgents(teamAgents);
        } catch (err) {
          console.error('Failed to fetch team agents', err);
        } finally {
          setLoadingAgents(false);
        }
      };
      fetchAgents();
    }
  }, [user]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.name || !formData.phone) {
      alert('Name and Phone are required.');
      return;
    }
    
    const payload = { ...formData };
    
    // Convert dates to proper ISO formats (IST +05:30)
    if (payload.createdAt) {
      payload.createdAt = parseISTDateTimeLocalToISO(payload.createdAt);
    }
    if (payload.status === 'Call Back' && payload.callBackDt) {
      payload.callBackDt = parseISTDateTimeLocalToISO(payload.callBackDt);
    }

    onSave(payload);
  };

  return (
    <RightDrawer
      isOpen={true}
      onClose={onClose}
      disableClose={submitting}
      title="Create New Lead"
      subtitle="Manually insert a successful conversion or callback"
      icon={<Plus size={22} />}
    >
      <form onSubmit={handleSubmit}>
          
          {/* Main Fields Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div className="input-group" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="leadName" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <User size={14} /> Contact Name *
              </label>
              <input 
                id="leadName"
                type="text" 
                className="input-field" 
                value={formData.name} 
                onChange={e => setFormData(p => ({ ...p, name: e.target.value }))}
                required
                placeholder="Enter client's full name..."
                autoFocus
              />
            </div>

            <div className="input-group">
              <label htmlFor="leadPhone" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Phone size={14} /> Contact Phone *
              </label>
              <input 
                id="leadPhone"
                type="tel" 
                className="input-field" 
                value={formData.phone} 
                onChange={e => setFormData(p => ({ ...p, phone: e.target.value }))}
                required
                placeholder="Mobile number..."
              />
            </div>

            <div className="input-group">
              <label htmlFor="leadEmail" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={14} /> Email Address
              </label>
              <input 
                id="leadEmail"
                type="email" 
                className="input-field" 
                value={formData.email} 
                onChange={e => setFormData(p => ({ ...p, email: e.target.value }))}
                placeholder="client@example.com"
              />
            </div>

            <div className="input-group">
              <label htmlFor="leadAmount" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <DollarSign size={14} /> Lead Value (₹) *
              </label>
              <input 
                id="leadAmount"
                type="number" 
                className="input-field" 
                value={formData.leadAmount} 
                onChange={e => setFormData(p => ({ ...p, leadAmount: e.target.value }))}
                required
                min="0"
                placeholder="Amount in Rupees..."
              />
            </div>

            <div className="input-group">
              <label htmlFor="leadStatus" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Award size={14} /> Initial Status *
              </label>
              <select 
                id="leadStatus"
                className="input-field" 
                value={formData.status} 
                onChange={e => setFormData(p => ({ ...p, status: e.target.value }))}
                required
              >
                <option value="Converted">Converted</option>
                <option value="Call Back">Call Back</option>
                <option value="Not Interested">Not Interested</option>
                <option value="DNC/DND">DNC/DND</option>
                <option value="Others">Others</option>
              </select>
            </div>
          </div>

          {/* Conditional Input Groups based on status */}
          {formData.status === 'Converted' && (
            <div className="input-group" style={{ marginTop: '4px' }}>
              <label htmlFor="leadTransactionId" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CreditCard size={14} className="text-success" /> Transaction ID / UTR *
              </label>
              <input 
                id="leadTransactionId"
                type="text" 
                className="input-field" 
                value={formData.transactionId} 
                onChange={e => setFormData(p => ({ ...p, transactionId: e.target.value }))}
                required
                placeholder="Enter unique payment transaction reference..."
              />
            </div>
          )}

          {formData.status === 'Call Back' && (
            <div className="input-group" style={{ marginTop: '4px' }}>
              <label htmlFor="leadCallBackDt" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Calendar size={14} className="text-cyan" /> Next Callback Date & Time *
              </label>
              <input 
                id="leadCallBackDt"
                type="datetime-local" 
                className="input-field" 
                value={formData.callBackDt} 
                min={new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                onChange={e => setFormData(p => ({ ...p, callBackDt: e.target.value }))}
                required
              />
            </div>
          )}

          {/* Lead Creation Date & Time (for custom date override and duplicate check mapping) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginTop: '4px' }}>
            <div className="input-group" style={{ gridColumn: 'span 2' }}>
              <label htmlFor="leadCreatedAt" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Calendar size={14} /> Lead Date & Time (Created At) *
              </label>
              <input 
                id="leadCreatedAt"
                type="datetime-local" 
                className="input-field" 
                value={formData.createdAt} 
                onChange={e => setFormData(p => ({ ...p, createdAt: e.target.value }))}
                required
              />
            </div>
          </div>

          {/* Agent Assignment dropdown (Visible only to TL, Admin, Superadmin) */}
          {['tl', 'admin', 'superadmin'].includes(user?.role) && (
            <div className="input-group" style={{ marginTop: '4px' }}>
              <label htmlFor="leadAssignment" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <User size={14} /> Assign Lead to Agent *
              </label>
              {loadingAgents ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  <RotateCw className="animate-spin" size={14} /> Loading team agents...
                </div>
              ) : (
                <select 
                  id="leadAssignment"
                  className="input-field" 
                  value={formData.assignedTo} 
                  onChange={e => setFormData(p => ({ ...p, assignedTo: e.target.value }))}
                  required
                >
                  <option value={user?._id || user?.id}>{user?.name} (TL - Self)</option>
                  {agents.map(a => (
                    <option key={a.id} value={a.id}>{a.name} ({a.username})</option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="input-group" style={{ marginTop: '4px' }}>
            <label htmlFor="leadRemarks" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <MessageSquare size={14} /> Remarks & Client Notes
            </label>
            <textarea 
              id="leadRemarks"
              className="input-field" 
              rows="3"
              value={formData.remarks} 
              onChange={e => setFormData(p => ({ ...p, remarks: e.target.value }))}
              placeholder="Enter client conversation details or payment notes..."
            />
          </div>

          <div style={{ marginTop: 20, display: 'flex', gap: 12, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <button type="button" onClick={onClose} className="btn btn-outline" disabled={submitting}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? <RotateCw className="animate-spin" size={18} /> : 'Create Lead'}
            </button>
          </div>
        </form>
    </RightDrawer>
  );
};

export default CreateLeadModal;
