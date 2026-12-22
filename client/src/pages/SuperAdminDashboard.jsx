import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../utils/api';
import {
  Users, PhoneCall, Star, Calendar, Clock,
  TrendingUp, Database, RefreshCw, PhoneOff,
  AlertCircle, Activity, Trash2, XCircle, Shield, BarChart2
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  LineChart, Line, AreaChart, Area
} from 'recharts';
import './SuperAdminDashboard.css';
import PageHeader from '../components/PageHeader';

/* ─────────────────────────────────────────
   SUPER SKELETON
───────────────────────────────────────── */
const SuperSkeleton = () => (
  <div className="sa-glass-card">
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="skeleton" style={{ height: 10, width: '58%', borderRadius: 5, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 28, width: '48%', borderRadius: 8, marginBottom: 10 }} />
        <div className="skeleton" style={{ height: 10, width: '68%', borderRadius: 5 }} />
      </div>
      <div className="skeleton" style={{ width: 40, height: 40, borderRadius: 12, flexShrink: 0 }} />
    </div>
  </div>
);

/* ─────────────────────────────────────────
   MODERN STAT CARD
───────────────────────────────────────── */
const SuperStatCard = ({ title, value, subtext, icon: Icon, accent, delay = 0, glow = false }) => {
  const valStr = String(value || '');
  const fontSize = valStr.length > 12 
    ? 'clamp(1.05rem, 2.2vw, 1.25rem)' 
    : valStr.length > 8 
      ? 'clamp(1.15rem, 2.5vw, 1.45rem)' 
      : undefined;

  return (
    <div className={`sa-glass-card sa-slide-up ${glow ? 'sa-glow' : ''}`} style={{ animationDelay: `${delay}ms`, '--card-accent': accent, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', position: 'relative', zIndex: 2, gap: 12 }}>
        <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
          <div className="sa-card-title">{title}</div>
          <div className="sa-card-value" style={fontSize ? { fontSize } : undefined}>{value}</div>
          <div className="sa-card-subtext">{subtext}</div>
        </div>
        <div className="sa-card-icon-wrapper" style={{ background: `${accent}15`, color: accent, flexShrink: 0 }}>
          <Icon size={20} strokeWidth={2.2} />
        </div>
      </div>
      <div className="sa-card-bg-blob" style={{ background: accent }} />
    </div>
  );
};

/* ─────────────────────────────────────────
   SUPERADMIN DASHBOARD
───────────────────────────────────────── */
const SuperAdminDashboard = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [adminStats, setAdminStats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchData = async (silent = false) => {
    if (!silent) setLoading(true); else setRefreshing(true);
    try {
      const [statsRes, adminStatsRes] = await Promise.all([
        api.get('/contacts/stats'),
        api.get('/contacts/admin-stats')
      ]);
      setStats({ ...statsRes.data, totalLeadValue: statsRes.data.totalLeadAmount || 0 });
      setAdminStats(adminStatsRes.data || []);
    } catch (err) {
      console.error('Superadmin Dashboard fetch failed:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (!socket) return;
    const events = ['contacts_updated', 'contact_disposed', 'lead_disposed', 'lead_created', 'lead_updated', 'dashboard_update', 'batch_uploaded', 'users_updated', 'appointment_scheduled', 'appointment_cancelled'];
    const handler = () => fetchData(true);
    events.forEach(e => socket.on(e, handler));
    return () => events.forEach(e => socket.off(e, handler));
  }, [socket, user]);

  const handleGlobalWipe = async () => {
    const confirmation = window.prompt("GLOBAL SYSTEM WIPE. This will delete EVERY record in the database except your superadmin account. Type 'DELETE' to confirm.");
    if (confirmation === 'DELETE') {
      try {
        await Promise.all([
          api.delete('/users/wipe'),
          api.delete('/contacts/wipe'),
          api.delete('/leads/wipe'),
          api.delete('/leads/appointments/wipe'),
          api.delete('/leads/callbacks/wipe')
        ]);
        alert('GLOBAL WIPE SUCCESSFUL. All data has been deleted.');
        window.location.reload();
      } catch (err) {
        alert('Failed during global wipe. Check console for details.');
        console.error(err);
      }
    }
  };

  const overviewCards = stats ? [
    { title: 'Total Contacts', value: stats.total || 0, subtext: 'In system', icon: Users, accent: '#6366f1' },
    { title: 'Pending Queue', value: stats.pending || 0, subtext: 'Awaiting disposition', icon: Clock, accent: '#f59e0b' },
    { title: 'Calls Today', value: stats.todayCalls || 0, subtext: 'Real-time calls today', icon: PhoneCall, accent: '#06b6d4' },
    { title: 'Total Admins', value: stats.totalAdmins || 0, subtext: 'Active admin accounts', icon: Shield, accent: '#ec4899' },
  ] : [];

  const revenueCards = stats ? [
    { title: 'Total Leads', value: stats.allLead || 0, subtext: 'All acquired leads', icon: Star, accent: '#3b82f6' },
    { title: 'Total Revenue', value: `₹${(stats.allLeadAmount || 0).toLocaleString()}`, subtext: 'Expected lead value', icon: TrendingUp, accent: '#0ea5e9' },
    { title: 'Converted Leads', value: stats.convertedLeads ?? stats.lead ?? 0, subtext: 'Successfully closed', icon: Star, accent: '#10b981', glow: true },
    { title: 'Converted Revenue', value: `₹${(stats.totalLeadValue || 0).toLocaleString()}`, subtext: 'Aggregate lead value', icon: TrendingUp, accent: '#8b5cf6', glow: true },
    { title: 'Not Interested Leads', value: stats.notInterestedLeads || 0, subtext: 'Declined lead offers', icon: XCircle, accent: '#ef4444' },
    { title: 'DNC Leads', value: stats.dncLeads || 0, subtext: 'DNC / DND leads', icon: XCircle, accent: '#64748b' },
    { title: 'Callback Leads', value: stats.callbackLeads || 0, subtext: 'Lead follow-up required', icon: PhoneCall, accent: '#06b6d4' },
    { title: 'Other Leads', value: stats.otherLeads || 0, subtext: 'Others / pending status', icon: Clock, accent: '#a855f7' },
  ] : [];

  // Data for chart
  const chartData = adminStats.map(a => ({
    name: a.name,
    Leads: a.leads,
    Revenue: a.totalLeadAmount
  }));

  return (
    <div className="sa-dashboard-container">
      <PageHeader
        title="Command Center"
        actions={
          <>
            <button onClick={handleGlobalWipe} className="sa-btn sa-btn-danger">
              <Trash2 size={14} /> Wipe System
            </button>
            <button onClick={() => fetchData(true)} disabled={refreshing || loading} className="sa-btn sa-btn-primary">
              <RefreshCw size={14} className={refreshing ? 'sa-spin' : ''} />
              Refresh
            </button>
          </>
        }
      />

      {loading ? (
        <div className="sa-main-content">
          <div className="sa-section-title">Platform Overview</div>
          <div className="sa-grid-4">
            {Array.from({ length: 4 }).map((_, i) => <SuperSkeleton key={`ov-${i}`} />)}
          </div>

          <div className="sa-section-title" style={{ marginTop: 32 }}>Revenue & Conversions</div>
          <div className="sa-grid-4">
            {Array.from({ length: 8 }).map((_, i) => <SuperSkeleton key={`rev-${i}`} />)}
          </div>

          <div className="sa-bento-layout" style={{ marginTop: 32 }}>
            <div className="sa-glass-card sa-chart-container">
              <div className="sa-card-header" style={{ marginBottom: 20 }}>
                <div className="skeleton" style={{ height: 16, width: 190, borderRadius: 6 }} />
                <div className="skeleton" style={{ height: 22, width: 78, borderRadius: 20 }} />
              </div>
              <div style={{ height: 300, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', gap: 16, padding: '20px 16px 8px', borderBottom: '1px solid var(--border)' }}>
                {[55, 82, 46, 92, 68, 76].map((h, idx) => (
                  <div key={idx} style={{ flex: 1, maxWidth: 46, display: 'flex', alignItems: 'flex-end', gap: 6, height: '100%' }}>
                    <div className="skeleton" style={{ flex: 1, height: `${h}%`, borderRadius: '6px 6px 0 0' }} />
                    <div className="skeleton" style={{ flex: 1, height: `${Math.max(24, h - 22)}%`, borderRadius: '6px 6px 0 0' }} />
                  </div>
                ))}
              </div>
            </div>

            <div className="sa-glass-card sa-table-container">
              <div className="sa-card-header" style={{ marginBottom: 16 }}>
                <div className="skeleton" style={{ height: 16, width: 140, borderRadius: 6 }} />
                <div className="skeleton" style={{ height: 32, width: 132, borderRadius: 8 }} />
              </div>
              <div className="sa-table-wrapper">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Admin Name</th>
                      <th>Conv. Leads</th>
                      <th>Appointments</th>
                      <th>Callbacks</th>
                      <th style={{ textAlign: 'right' }}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: 4 }).map((_, rIdx) => (
                      <tr key={rIdx}>
                        <td><div className="skeleton" style={{ height: 13, width: '78%' }} /></td>
                        <td><div className="skeleton" style={{ height: 24, width: 38, borderRadius: 6 }} /></td>
                        <td><div className="skeleton" style={{ height: 24, width: 38, borderRadius: 6 }} /></td>
                        <td><div className="skeleton" style={{ height: 24, width: 38, borderRadius: 6 }} /></td>
                        <td style={{ textAlign: 'right' }}><div className="skeleton" style={{ height: 14, width: 68, marginLeft: 'auto' }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="sa-main-content">
          {/* TOP CARDS */}
          <div className="sa-section-title">Platform Overview</div>
          <div className="sa-grid-4">
            {overviewCards.map((c, i) => <SuperStatCard key={i} {...c} delay={i * 50} />)}
          </div>

          <div className="sa-section-title" style={{ marginTop: 32 }}>Revenue & Conversions</div>
          <div className="sa-grid-4">
            {revenueCards.map((c, i) => <SuperStatCard key={i} {...c} delay={150 + i * 50} />)}
          </div>

          {/* CHARTS & TABLES */}
          <div className="sa-bento-layout" style={{ marginTop: 32 }}>
            
            {/* Admin Performance Chart */}
            <div className="sa-glass-card sa-chart-container sa-slide-up" style={{ animationDelay: '350ms' }}>
              <div className="sa-card-header">
                <h3>Admin Revenue Generation</h3>
                <div className="sa-badge">Real-time</div>
              </div>
              <div style={{ height: 300, width: '100%', marginTop: 20 }}>
                {adminStats.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis yAxisId="left" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v >= 1000 ? (v/1000).toFixed(1)+'k' : v}`} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <RechartsTooltip 
                        contentStyle={{ background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}
                        itemStyle={{ color: '#fff', fontSize: 14 }}
                      />
                      <Bar yAxisId="left" dataKey="Revenue" fill="url(#colorRevenue)" radius={[6, 6, 0, 0]} barSize={40} />
                      <Bar yAxisId="right" dataKey="Leads" fill="url(#colorLeads)" radius={[6, 6, 0, 0]} barSize={40} />
                      <defs>
                        <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#8b5cf6" stopOpacity={1}/>
                          <stop offset="95%" stopColor="#6366f1" stopOpacity={0.8}/>
                        </linearGradient>
                        <linearGradient id="colorLeads" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={1}/>
                          <stop offset="95%" stopColor="#34d399" stopOpacity={0.8}/>
                        </linearGradient>
                      </defs>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="sa-empty-state">No admin data available</div>
                )}
              </div>
            </div>

            {/* Detailed Admin Table */}
            <div className="sa-glass-card sa-table-container sa-slide-up" style={{ animationDelay: '400ms' }}>
              <div className="sa-card-header" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3>Admin Breakdown</h3>
                <button
                  className="btn btn-outline"
                  style={{ height: 32, fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6, borderRadius: 8, padding: '0 10px' }}
                  onClick={() => navigate('/reports')}
                  title="Open Reports Section"
                >
                  <BarChart2 size={14} /> Company Reports
                </button>
              </div>
              <div className="sa-table-wrapper">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Admin Name</th>
                      <th>Conv. Leads</th>
                      <th>Appointments</th>
                      <th>Callbacks</th>
                      <th style={{ textAlign: 'right' }}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminStats.length > 0 ? adminStats.map((a, i) => (
                      <tr key={i}>
                        <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{a.name}</td>
                        <td><div className="sa-stat-badge bg-emerald">{a.leads}</div></td>
                        <td><div className="sa-stat-badge bg-purple">{a.appointments}</div></td>
                        <td><div className="sa-stat-badge bg-blue">{a.callbacks}</div></td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-primary)' }}>₹{a.totalLeadAmount?.toLocaleString() || 0}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan="5" className="sa-empty-state">No records found</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            
          </div>
        </div>
      )}
    </div>
  );
};

export default SuperAdminDashboard;
