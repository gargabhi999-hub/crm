import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AuthProvider, useAuth } from '../shared/contexts/AuthContext';
import { SocketProvider, useSocket } from '../shared/contexts/SocketContext';
import api from '../shared/services/api';
import {
  requestPhoneNotificationPermission,
  getPhoneNotificationPermission,
  sendLocalPhoneNotification,
  addNotificationResponseListener,
} from '../shared/services/notifications';
import { COLORS } from '../shared/theme';
import { AppTopBar } from '../shared/components/UI';
import AnimatedSplash from '../shared/components/AnimatedSplash';
import SideDrawer from '../shared/components/SideDrawer';
import NotificationsModal from '../shared/components/NotificationsModal';
import LoginScreen from '../shared/screens/LoginScreen';
import DashboardScreen from '../shared/screens/DashboardScreen';
import UsersScreen from '../shared/screens/UsersScreen';
import MyLeadsScreen from '../shared/screens/MyLeadsScreen';
import ContactsScreen from '../shared/screens/ContactsScreen';
import ScheduleScreen from '../shared/screens/ScheduleScreen';
import AgentLogsScreen from '../shared/screens/AgentLogsScreen';
import UploadScreen from '../shared/screens/UploadScreen';
import ReportsScreen from '../shared/screens/ReportsScreen';
import ProfileScreen from '../shared/screens/ProfileScreen';
import WhatsappTemplatesScreen from '../shared/screens/WhatsappTemplatesScreen';
import WhatsAppTemplatePickerModal from '../shared/components/WhatsAppTemplatePickerModal';
import {
  LayoutDashboard,
  Users,
  Star,
  Database,
  Calendar,
  Activity,
  UploadCloud,
  BarChart2,
  UserCircle,
  MessageCircle,
} from 'lucide-react-native';

const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef();
const ADMIN_LOGO = require('./assets/nexus-logo.png');

SplashScreen.preventAutoHideAsync().catch(() => {});

const PIPELINE_LABELS = { leads: 'Leads', contacts: 'Contacts', schedule: 'Schedule' };
const PIPELINE_KEYS = { leads: 'Leads', contacts: 'Contacts', schedule: 'Schedule' };
const OPS_LABELS = { logs: 'Agent Logs', upload: 'Data Import', templates: 'WhatsApp Templates' };
const OPS_KEYS = { logs: 'Logs', upload: 'Upload', templates: 'Templates' };

const AdminPipelineHub = ({ activeSubTab, onSubTabChange }) => {
  const [subTab, setSubTab] = useState(activeSubTab || 'leads');
  useEffect(() => {
    if (activeSubTab) setSubTab(activeSubTab);
  }, [activeSubTab]);

  const handleSelect = (key) => {
    setSubTab(key);
    if (onSubTabChange) onSubTabChange(key);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgBase }}>
      <View style={styles.subTabBar}>
        {[
          { key: 'leads', label: 'Leads', Icon: Star },
          { key: 'contacts', label: 'Contacts', Icon: Database },
          { key: 'schedule', label: 'Schedule', Icon: Calendar },
        ].map(({ key, label, Icon }) => {
          const active = subTab === key;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => handleSelect(key)}
              style={[styles.subTabBtn, active && styles.subTabActive]}
            >
              <Icon size={14} color={active ? '#fff' : COLORS.textSecondary} />
              <Text style={[styles.subTabTxt, active && styles.subTabTxtActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {subTab === 'leads' ? (
        <MyLeadsScreen />
      ) : subTab === 'contacts' ? (
        <ContactsScreen />
      ) : (
        <ScheduleScreen includeHungUp />
      )}
    </View>
  );
};

const AdminOpsHub = ({ activeSubTab, onSubTabChange }) => {
  const [subTab, setSubTab] = useState(activeSubTab || 'logs');
  useEffect(() => {
    if (activeSubTab) setSubTab(activeSubTab);
  }, [activeSubTab]);

  const handleSelect = (key) => {
    setSubTab(key);
    if (onSubTabChange) onSubTabChange(key);
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgBase }}>
      <View style={styles.subTabBar}>
        <TouchableOpacity
          onPress={() => handleSelect('logs')}
          style={[styles.subTabBtn, subTab === 'logs' && styles.subTabActive]}
        >
          <Activity size={14} color={subTab === 'logs' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'logs' && styles.subTabTxtActive]}>Logs</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => handleSelect('upload')}
          style={[styles.subTabBtn, subTab === 'upload' && styles.subTabActive]}
        >
          <UploadCloud size={14} color={subTab === 'upload' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'upload' && styles.subTabTxtActive]}>Import</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => handleSelect('templates')}
          style={[styles.subTabBtn, subTab === 'templates' && styles.subTabActive]}
        >
          <MessageCircle size={14} color={subTab === 'templates' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'templates' && styles.subTabTxtActive]}>WA Templates</Text>
        </TouchableOpacity>
      </View>
      {subTab === 'logs' ? <AgentLogsScreen /> : subTab === 'upload' ? <UploadScreen /> : <WhatsappTemplatesScreen />}
    </View>
  );
};

const AdminShell = () => {
  const { user, logout, recordActivity, refreshUser, hasFeature } = useAuth();
  const { socket } = useSocket();
  const insets = useSafeAreaInsets();

  const [activeRoute, setActiveRoute] = useState('Dashboard');
  const [activeTitle, setActiveTitle] = useState('Dashboard');
  const [activeDrawerKey, setActiveDrawerKey] = useState('Dashboard');
  const [pipelineSubTab, setPipelineSubTab] = useState('leads');
  const [opsSubTab, setOpsSubTab] = useState('logs');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifPerm, setNotifPerm] = useState({ granted: true, canAskAgain: true });
  const [avatarRefreshKey, setAvatarRefreshKey] = useState(0);

  const navigateTo = (routeName, subTab) => {
    if (routeName === 'Pipeline' && subTab) {
      setPipelineSubTab(subTab);
      setActiveTitle(PIPELINE_LABELS[subTab] || 'Leads');
      setActiveDrawerKey(PIPELINE_KEYS[subTab] || 'Leads');
    } else if (routeName === 'Ops' && subTab) {
      setOpsSubTab(subTab);
      setActiveTitle(OPS_LABELS[subTab] || 'Agent Logs');
      setActiveDrawerKey(OPS_KEYS[subTab] || 'Logs');
    }
    if (navigationRef.isReady()) {
      navigationRef.navigate(routeName);
    }
  };

  useEffect(() => {
    if (!user) return;
    requestPhoneNotificationPermission().then((res) => setNotifPerm(res));
    const sub = addNotificationResponseListener((data) => {
      if (data?.route) navigateTo(data.route);
    });
    return () => sub?.remove?.();
  }, [user]);

  useEffect(() => {
    if (notifOpen) {
      getPhoneNotificationPermission().then((res) => setNotifPerm(res));
    }
  }, [notifOpen]);

  useEffect(() => {
    if (!user) return;
    api.get('/contacts/notifications')
      .then((res) => {
        const past = (res.data || []).map((a, i) => ({
          id: `past_${Date.now()}_${i}`,
          type: a.type,
          title: a.title,
          message: a.message,
          time: new Date(),
          path: 'Pipeline',
        }));
        setNotifications(past.slice(0, 25));
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!socket) return;
    const pushAlert = ({ idPrefix, type, title, message, path, notifyPhone = true }) => {
      setNotifications((prev) => [
        {
          id: `${idPrefix}_${Date.now()}`,
          type,
          title,
          message,
          time: new Date(),
          path,
        },
        ...prev,
      ].slice(0, 25));
      if (notifyPhone) {
        sendLocalPhoneNotification({ title, body: message, data: { route: path } });
      }
    };

    const onBatch = (data) =>
      pushAlert({
        idPrefix: 'batch',
        type: 'workflow',
        title: 'Batch Uploaded',
        message: data?.batchName ? `Imported ${data.batchName}` : 'New contact batch imported',
        path: 'Ops',
      });
    const onLeadCreated = (data) =>
      pushAlert({
        idPrefix: 'leadc',
        type: 'lead',
        title: 'New Lead Generated',
        message: data?.agentName ? `${data.agentName} generated a new lead.` : 'A new lead was created.',
        path: 'Pipeline',
      });
    const onLeadUpdated = (data) =>
      pushAlert({
        idPrefix: 'leadu',
        type: 'lead',
        title: 'Lead Activity',
        message: data?.agentName ? `${data.agentName} updated a lead.` : 'A lead or conversion was updated.',
        path: 'Pipeline',
      });
    const onContactDisposed = (data) =>
      pushAlert({
        idPrefix: 'disp',
        type: 'workflow',
        title: 'Call Disposed',
        message: `${data?.agentName || 'An agent'} marked a contact as ${data?.disposition || 'disposed'}.`,
        path: 'Pipeline',
        notifyPhone: false,
      });
    const onAgentStatus = (data) =>
      pushAlert({
        idPrefix: 'agent',
        type: 'workflow',
        title: 'Agent Status Updated',
        message:
          data?.action === 'start-break'
            ? `Agent started ${data.activeBreakType || ''} break.`
            : data?.action === 'end-break'
            ? 'Agent resumed work from break.'
            : 'Agent session status updated.',
        path: 'Ops',
        notifyPhone: false,
      });

    const onStaffLogin = (data) =>
      pushAlert({
        idPrefix: 'slogin',
        type: 'login',
        title: 'Staff Logged In',
        message: `${data?.name || data?.username || 'A staff member'} (${data?.role || 'staff'}) logged in.`,
        path: 'Ops',
        notifyPhone: true,
      });

    const onConfigUpdated = (payload) => {
      const myAdminId = user?.role === 'admin' ? (user._id || user.id) : user?.adminId;
      if (!payload?.adminId || payload.adminId === myAdminId) {
        refreshUser();
      }
    };

    socket.on('batch_uploaded', onBatch);
    socket.on('lead_created', onLeadCreated);
    socket.on('lead_disposed', onLeadUpdated);
    socket.on('lead_updated', onLeadUpdated);
    socket.on('contact_disposed', onContactDisposed);
    socket.on('agent_status_changed', onAgentStatus);
    socket.on('staff_login', onStaffLogin);
    socket.on('feature_config_updated', onConfigUpdated);
    return () => {
      socket.off('batch_uploaded', onBatch);
      socket.off('lead_created', onLeadCreated);
      socket.off('lead_disposed', onLeadUpdated);
      socket.off('lead_updated', onLeadUpdated);
      socket.off('contact_disposed', onContactDisposed);
      socket.off('agent_status_changed', onAgentStatus);
      socket.off('staff_login', onStaffLogin);
      socket.off('feature_config_updated', onConfigUpdated);
    };
  }, [socket, user, refreshUser]);

  const drawerItems = [
    { key: 'Dashboard', route: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'Users', route: 'Users', label: 'User Management', icon: Users, featureKey: 'userManagement' },
    { key: 'Leads', route: 'Pipeline', subTab: 'leads', label: 'Leads', icon: Star, featureKey: 'leadTracking' },
    { key: 'Contacts', route: 'Pipeline', subTab: 'contacts', label: 'Contacts', icon: Database, featureKey: 'allContacts' },
    { key: 'Schedule', route: 'Pipeline', subTab: 'schedule', label: 'Schedule', icon: Calendar, featureKey: 'appointments' },
    { key: 'Logs', route: 'Ops', subTab: 'logs', label: 'Agent Logs', icon: Activity, featureKey: 'agentLogs' },
    { key: 'Upload', route: 'Ops', subTab: 'upload', label: 'Data Import', icon: UploadCloud, featureKey: 'dataImport' },
    { key: 'Templates', route: 'Ops', subTab: 'templates', label: 'WhatsApp Templates', icon: MessageCircle, featureKey: 'whatsappTemplates' },
    { key: 'Reports', route: 'Reports', label: 'Reports & Export', icon: BarChart2, featureKey: 'reports' },
    { key: 'Profile', route: 'Profile', label: 'My Profile & Stats', icon: UserCircle },
  ].filter((item) => user?.role === 'superadmin' || !item.featureKey || hasFeature(item.featureKey));

  const bottomPadding = Math.max(insets.bottom, 10);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#070d1f' }} edges={['top']} onTouchStart={recordActivity}>
      <StatusBar style="light" />
      <AppTopBar
        title={activeTitle}
        unreadCount={notifications.length}
        onPressMenu={() => setDrawerOpen(true)}
        onPressBell={() => setNotifOpen(true)}
      />

      <NavigationContainer ref={navigationRef} onStateChange={recordActivity}>
        <Tab.Navigator
          screenOptions={{
            headerShown: false,
            lazy: true,
            freezeOnBlur: true,
            tabBarActiveTintColor: COLORS.primary,
            tabBarInactiveTintColor: COLORS.textMuted,
            tabBarHideOnKeyboard: true,
            tabBarStyle: {
              borderTopColor: COLORS.border,
              borderTopWidth: 1,
              backgroundColor: '#ffffff',
              height: 58 + bottomPadding,
              paddingBottom: bottomPadding,
              paddingTop: 6,
              elevation: 14,
              shadowColor: '#0f172a',
              shadowOffset: { width: 0, height: -4 },
              shadowOpacity: 0.06,
              shadowRadius: 10,
            },
            tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
          }}
        >
          <Tab.Screen
            name="Dashboard"
            listeners={{
              focus: () => {
                setActiveRoute('Dashboard');
                setActiveTitle('Dashboard');
                setActiveDrawerKey('Dashboard');
              },
            }}
            options={{
              tabBarLabel: 'Home',
              tabBarIcon: ({ color, size }) => <LayoutDashboard size={size} color={color} />,
            }}
          >
            {() => <DashboardScreen onNavigate={navigateTo} />}
          </Tab.Screen>

          <Tab.Screen
            name="Users"
            listeners={{
              focus: () => {
                setActiveRoute('Users');
                setActiveTitle('Users');
                setActiveDrawerKey('Users');
              },
            }}
            options={{
              tabBarLabel: 'Users',
              tabBarIcon: ({ color, size }) => <Users size={size} color={color} />,
            }}
            component={UsersScreen}
          />

          <Tab.Screen
            name="Pipeline"
            listeners={{
              focus: () => {
                setActiveRoute('Pipeline');
                setActiveTitle(PIPELINE_LABELS[pipelineSubTab] || 'Leads');
                setActiveDrawerKey(PIPELINE_KEYS[pipelineSubTab] || 'Leads');
              },
            }}
            options={{
              tabBarLabel: 'Pipeline',
              tabBarIcon: ({ color, size }) => <Star size={size} color={color} />,
            }}
          >
            {() => (
              <AdminPipelineHub
                activeSubTab={pipelineSubTab}
                onSubTabChange={(key) => {
                  setPipelineSubTab(key);
                  setActiveTitle(PIPELINE_LABELS[key] || 'Leads');
                  setActiveDrawerKey(PIPELINE_KEYS[key] || 'Leads');
                }}
              />
            )}
          </Tab.Screen>

          <Tab.Screen
            name="Ops"
            listeners={{
              focus: () => {
                setActiveRoute('Ops');
                setActiveTitle(OPS_LABELS[opsSubTab] || 'Agent Logs');
                setActiveDrawerKey(OPS_KEYS[opsSubTab] || 'Logs');
              },
            }}
            options={{
              tabBarLabel: 'Logs & Data',
              tabBarIcon: ({ color, size }) => <Activity size={size} color={color} />,
            }}
          >
            {() => (
              <AdminOpsHub
                activeSubTab={opsSubTab}
                onSubTabChange={(key) => {
                  setOpsSubTab(key);
                  setActiveTitle(OPS_LABELS[key] || 'Agent Logs');
                  setActiveDrawerKey(OPS_KEYS[key] || 'Logs');
                }}
              />
            )}
          </Tab.Screen>

          <Tab.Screen
            name="Reports"
            listeners={{
              focus: () => {
                setActiveRoute('Reports');
                setActiveTitle('Reports');
                setActiveDrawerKey('Reports');
              },
            }}
            options={{
              tabBarLabel: 'Reports',
              tabBarIcon: ({ color, size }) => <BarChart2 size={size} color={color} />,
            }}
            component={ReportsScreen}
          />

          <Tab.Screen
            name="Profile"
            listeners={{
              focus: () => {
                setActiveRoute('Profile');
                setActiveTitle('Profile');
                setActiveDrawerKey('Profile');
              },
            }}
            options={{
              tabBarButton: () => null,
              tabBarItemStyle: { display: 'none' },
            }}
          >
            {() => <ProfileScreen onAvatarChanged={() => setAvatarRefreshKey((k) => k + 1)} />}
          </Tab.Screen>
        </Tab.Navigator>
      </NavigationContainer>

      <SideDrawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        user={user}
        items={drawerItems}
        activeRoute={activeRoute}
        activeKey={activeDrawerKey}
        onNavigate={navigateTo}
        onOpenProfile={() => navigateTo('Profile')}
        onLogout={logout}
        avatarRefreshKey={avatarRefreshKey}
      />

      <NotificationsModal
        visible={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        onClear={() => setNotifications([])}
        onNavigate={(path) => navigateTo(path)}
        permissionGranted={notifPerm.granted}
        canAskPermission={notifPerm.canAskAgain}
        onRequestPermission={async () => {
          const res = await requestPhoneNotificationPermission();
          setNotifPerm(res);
        }}
      />

      <WhatsAppTemplatePickerModal />
    </SafeAreaView>
  );
};

const RootGate = () => {
  const { isAuthenticated, loading } = useAuth();
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#070d1f' }}>
      <StatusBar style="light" />
      {!splashDone ? (
        <AnimatedSplash
          logoSource={ADMIN_LOGO}
          ready={!loading}
          onReadyToHide={() => SplashScreen.hideAsync().catch(() => {})}
          onFinish={() => setSplashDone(true)}
        />
      ) : isAuthenticated ? (
        <AdminShell />
      ) : (
        <LoginScreen appTitle="Nexus CRM." appBadge="ADMIN CONSOLE • ADMIN & SUPERADMIN" logoSource={ADMIN_LOGO} />
      )}
    </View>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider
        allowedRoles={['admin', 'superadmin']}
        appName="Nexus Admin"
        wrongAppMessage="Agent and Team Leader accounts must sign in using the Nexus Staff app."
      >
        <SocketProvider>
          <RootGate />
        </SocketProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  subTabBar: { flexDirection: 'row', gap: 8, padding: 14, paddingBottom: 4 },
  subTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.borderSlate,
  },
  subTabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  subTabTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  subTabTxtActive: { color: '#fff' },
});
