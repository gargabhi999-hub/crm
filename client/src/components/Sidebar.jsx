import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import ChangePasswordModal from './ChangePasswordModal';
import {
  LayoutDashboard, Users, Upload, Database, Star, Calendar,
  LogOut, PhoneCall, BarChart2, PhoneOff, Clock, X, Activity, KeyRound
} from 'lucide-react';

const Sidebar = ({ isOpen, onClose }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const role = user?.role || 'agent';

  const expanded = isOpen || isHovered;
  const sidebarWidth = expanded ? '252px' : '74px';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  };

  const navItems = [
    { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { path: '/workflow', icon: PhoneCall, label: 'Agent Workflow', roles: ['agent'] },
    { path: '/users', icon: Users, label: 'User Management', roles: ['admin', 'tl'] },
    { path: '/upload', icon: Upload, label: 'Data Import', roles: ['admin', 'tl'] },
    { path: '/contacts', icon: Database, label: 'All Contacts', roles: ['admin', 'tl', 'agent'] },
    { path: '/leads', icon: Star, label: 'Lead Tracking' },
    { path: '/appointments', icon: Calendar, label: 'Appointments' },
    { path: '/callbacks', icon: Clock, label: 'Callbacks' },
    { path: '/hungup', icon: PhoneOff, label: 'Hung Up Calls', roles: ['admin', 'tl'] },
    { path: '/reports', icon: BarChart2, label: 'Reports', roles: ['superadmin', 'admin', 'tl'] },
    { path: '/agent-logs', icon: Activity, label: 'Agent Logs', roles: ['admin', 'tl'] },
  ];

  const filteredItems = navItems.filter(item => !item.roles || item.roles.includes(role) || (role === 'superadmin' && item.roles.includes('admin')));

  return (
    <>
      {/* Backdrop for mobile devices */}
      {isOpen && (
        <div
          className="mobile-backdrop"
          onClick={onClose}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1099
          }}
        />
      )}

      <aside
        className={`simple-sidebar ${isOpen ? 'open' : ''}`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          width: sidebarWidth,
          height: '100vh',
          background: '#ffffff',
          borderRight: '1px solid #e5e7eb',
          boxShadow: isHovered && !isOpen ? '10px 0 30px rgba(15, 23, 42, 0.10)' : 'none',
          position: 'fixed',
          left: 0,
          top: 0,
          zIndex: 1100,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transition: 'width 0.22s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.22s ease, transform 0.3s ease',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: expanded ? '18px 20px' : '18px 0',
            borderBottom: '1px solid #f3f4f6',
            display: 'flex',
            justifyContent: expanded ? 'space-between' : 'center',
            alignItems: 'center',
            minHeight: 68,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '1rem',
                flexShrink: 0,
                letterSpacing: '-0.03em',
              }}
            >
              N
            </div>
            {expanded && (
              <h2 style={{ fontSize: '1.2rem', fontWeight: 900, color: '#111827', margin: 0, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>
                NEXUS
              </h2>
            )}
          </div>
          {isOpen && (
            <button className="mobile-close-btn" onClick={onClose} style={{ display: 'none', background: 'none', border: 'none', cursor: 'pointer' }}>
              <X size={20} />
            </button>
          )}
        </div>

        {/* User Info */}
        <div
          style={{
            padding: expanded ? '14px 18px' : '14px 0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: expanded ? 'flex-start' : 'center',
            gap: 12,
            background: '#f9fafb',
            borderBottom: '1px solid #f3f4f6',
          }}
        >
          <div
            title={!expanded ? `${user?.name || 'User'} (${role === 'superadmin' ? 'Super Admin' : role})` : undefined}
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              background: '#6366f1',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '0.85rem',
              flexShrink: 0,
            }}
          >
            {getInitials(user?.name)}
          </div>
          {expanded && (
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.name}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#6b7280', textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
                {role === 'superadmin' ? 'Super Admin' : role}
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav
          className="simple-nav-scroll"
          style={{
            flex: 1,
            padding: expanded ? '12px 10px' : '12px 10px',
            overflowY: 'auto',
            overflowX: 'hidden',
          }}
        >
          {filteredItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                title={!expanded ? item.label : undefined}
                onClick={() => { if (window.innerWidth <= 1024) onClose(); }}
                className={({ isActive }) => `simple-nav-link ${isActive ? 'active' : ''}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: expanded ? 'flex-start' : 'center',
                  gap: expanded ? 12 : 0,
                  padding: expanded ? '11px 14px' : '11px 0',
                  borderRadius: '10px',
                  textDecoration: 'none',
                  color: '#4b5563',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  marginBottom: '4px',
                  whiteSpace: 'nowrap',
                  transition: 'background 0.18s ease, color 0.18s ease, padding 0.18s ease',
                }}
              >
                <Icon size={20} style={{ flexShrink: 0 }} />
                {expanded && <span style={{ whiteSpace: 'nowrap' }}>{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Change Password & Logout Buttons */}
        <div
          style={{
            padding: expanded ? '14px 16px' : '14px 10px',
            borderTop: '1px solid #f3f4f6',
            display: 'flex',
            flexDirection: 'column',
            alignItems: expanded ? 'stretch' : 'center',
            gap: 8,
          }}
        >
          <button
            onClick={() => setChangePassOpen(true)}
            title={!expanded ? 'Change Password' : undefined}
            style={{
              width: expanded ? '100%' : 44,
              height: 40,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: expanded ? 10 : 0,
              padding: expanded ? '0 12px' : 0,
              borderRadius: '10px',
              background: '#f3f4f6',
              color: '#1f2937',
              border: '1px solid #e5e7eb',
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: '0.85rem',
              whiteSpace: 'nowrap',
            }}
          >
            <KeyRound size={16} style={{ flexShrink: 0 }} />
            {expanded && <span>Change Password</span>}
          </button>
          <button
            onClick={handleLogout}
            title={!expanded ? 'Logout' : undefined}
            style={{
              width: expanded ? '100%' : 44,
              height: 42,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: expanded ? 10 : 0,
              padding: expanded ? '0 12px' : 0,
              borderRadius: '10px',
              background: '#ef4444',
              color: '#fff',
              border: 'none',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 4px 6px -1px rgba(239, 68, 68, 0.15)',
              whiteSpace: 'nowrap',
            }}
          >
            <LogOut size={17} style={{ flexShrink: 0 }} />
            {expanded && <span>Logout</span>}
          </button>
        </div>
      </aside>
      <ChangePasswordModal isOpen={changePassOpen} onClose={() => setChangePassOpen(false)} />

      <style>{`
        .simple-nav-scroll::-webkit-scrollbar {
          width: 4px;
        }
        .simple-nav-scroll::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.35);
          border-radius: 4px;
        }
        .simple-nav-link:hover {
          background: #f3f4f6;
          color: #111827;
        }
        .simple-nav-link.active {
          background: #6366f1;
          color: #ffffff !important;
        }
        @media (max-width: 1024px) {
          .simple-sidebar {
            width: 260px !important;
            transform: translateX(-100%);
          }
          .simple-sidebar.open {
            transform: translateX(0);
          }
          .mobile-close-btn {
            display: block !important;
          }
        }
      `}</style>
    </>
  );
};

export default Sidebar;
