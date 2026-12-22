import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  LayoutDashboard, Users, Upload, Database, Star, Calendar,
  LogOut, PhoneCall, BarChart2, PhoneOff, Clock, X, Activity, MessageCircle
} from 'lucide-react';

const Sidebar = ({ isOpen, onClose }) => {
  const { user, logout, hasFeature } = useAuth();
  const navigate = useNavigate();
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
    { path: '/workflow', icon: PhoneCall, label: 'Agent Workflow', roles: ['agent'], featureKey: 'agentWorkflow' },
    { path: '/users', icon: Users, label: 'User Management', roles: ['admin', 'tl'], featureKey: 'userManagement' },
    { path: '/upload', icon: Upload, label: 'Data Import', roles: ['admin', 'tl'], featureKey: 'dataImport' },
    { path: '/contacts', icon: Database, label: 'All Contacts', roles: ['admin', 'tl', 'agent'], featureKey: 'allContacts' },
    { path: '/leads', icon: Star, label: 'Lead Tracking', featureKey: 'leadTracking' },
    { path: '/appointments', icon: Calendar, label: 'Appointments', featureKey: 'appointments' },
    { path: '/callbacks', icon: Clock, label: 'Callbacks', featureKey: 'callbacks' },
    { path: '/hungup', icon: PhoneOff, label: 'Hung Up Calls', roles: ['admin', 'tl'], featureKey: 'hungUpCalls' },
    { path: '/whatsapp-templates', icon: MessageCircle, label: 'WhatsApp Templates', roles: ['admin'], featureKey: 'whatsappTemplates' },
    { path: '/reports', icon: BarChart2, label: 'Reports', roles: ['superadmin', 'admin', 'tl'], featureKey: 'reports' },
    { path: '/agent-logs', icon: Activity, label: 'Agent Logs', roles: ['admin', 'tl'], featureKey: 'agentLogs' },
  ];

  const filteredItems = navItems.filter((item) => {
    const roleMatch = !item.roles || item.roles.includes(role) || (role === 'superadmin' && item.roles.includes('admin'));
    if (!roleMatch) return false;
    if (role !== 'superadmin' && item.featureKey && !hasFeature(item.featureKey)) return false;
    return true;
  });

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
          height: '100dvh',
          maxHeight: '100%',
          background: 'linear-gradient(180deg, #070d1f 0%, #0b224f 42%, #0c4d78 82%, #172554 100%)',
          borderRight: '1px solid rgba(56, 189, 248, 0.20)',
          boxShadow: isHovered && !isOpen ? '12px 0 34px rgba(7, 13, 31, 0.34)' : '4px 0 18px rgba(7, 13, 31, 0.14)',
          position: 'fixed',
          left: 0,
          top: 0,
          bottom: 0,
          zIndex: 1100,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transition: 'width 0.22s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.22s ease, transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: expanded ? 'calc(14px + env(safe-area-inset-top, 0px)) 18px 14px' : 'calc(14px + env(safe-area-inset-top, 0px)) 0 14px',
            borderBottom: '1px solid rgba(148, 163, 184, 0.16)',
            display: 'flex',
            justifyContent: expanded ? 'space-between' : 'center',
            alignItems: 'center',
            minHeight: 64,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="/nexus-logo.png"
              alt="Nexus Logo"
              draggable={false}
              style={{
                width: 38,
                height: 38,
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
                userSelect: 'none',
                filter: 'drop-shadow(0 4px 12px rgba(34, 211, 238, 0.28))',
              }}
            />
            {expanded && (
              <h2 style={{ fontSize: '1.2rem', fontWeight: 900, color: '#ffffff', margin: 0, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>
                NEXUS
              </h2>
            )}
          </div>
          {isOpen && (
            <button
              className="mobile-close-btn"
              onClick={onClose}
              aria-label="Close sidebar"
              style={{
                display: 'none',
                background: 'rgba(255,255,255,0.1)',
                border: '1px solid rgba(148,163,184,0.22)',
                borderRadius: 8,
                width: 32,
                height: 32,
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#e2e8f0',
              }}
            >
              <X size={18} />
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
            background: 'rgba(255, 255, 255, 0.06)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
            flexShrink: 0,
          }}
        >
          <div
            title={!expanded ? `${user?.name || 'User'} (${role === 'superadmin' ? 'Super Admin' : role})` : undefined}
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)',
              border: '1.5px solid rgba(103, 232, 249, 0.45)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '0.85rem',
              flexShrink: 0,
            }}
          >
            {getInitials(user?.name)}
          </div>
          {expanded && (
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.name}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#93c5fd', textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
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
            minHeight: 0,
            padding: '10px',
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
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
                  color: '#cbd5e1',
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

        {/* Logout Button */}
        <div
          className="sidebar-logout-footer"
          style={{
            padding: expanded ? '12px 16px calc(14px + env(safe-area-inset-bottom, 0px))' : '12px 10px calc(14px + env(safe-area-inset-bottom, 0px))',
            borderTop: '1px solid rgba(148, 163, 184, 0.16)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: expanded ? 'stretch' : 'center',
            gap: 8,
            flexShrink: 0,
            background: 'rgba(7, 13, 31, 0.28)',
          }}
        >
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
              background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
              color: '#fff',
              border: 'none',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(239, 68, 68, 0.32)',
              whiteSpace: 'nowrap',
            }}
          >
            <LogOut size={17} style={{ flexShrink: 0 }} />
            {expanded && <span>Logout</span>}
          </button>
        </div>
      </aside>

      <style>{`
        .simple-nav-scroll::-webkit-scrollbar {
          width: 4px;
        }
        .simple-nav-scroll::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.35);
          border-radius: 4px;
        }
        .simple-nav-link:hover {
          background: rgba(255, 255, 255, 0.11);
          color: #ffffff;
        }
        .simple-nav-link.active {
          background: linear-gradient(135deg, #0284c7 0%, #2563eb 100%);
          color: #ffffff !important;
          box-shadow: 0 4px 14px rgba(14, 165, 233, 0.34);
        }
        @media (max-width: 1024px) {
          .simple-sidebar {
            width: min(272px, 82vw) !important;
            height: 100vh !important;
            height: 100dvh !important;
            max-height: 100% !important;
            transform: translate3d(-100%, 0, 0);
          }
          .simple-sidebar.open {
            transform: translate3d(0, 0, 0);
          }
          .mobile-close-btn {
            display: inline-flex !important;
          }
          .sidebar-logout-footer {
            padding-bottom: calc(18px + env(safe-area-inset-bottom, 0px)) !important;
          }
        }
      `}</style>
    </>
  );
};

export default Sidebar;
