import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AppState, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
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
  syncScheduledReminders,
  cancelAllScheduledReminders,
  formatReminderClock,
  addNotificationResponseListener,
} from '../shared/services/notifications';
import { COLORS } from '../shared/theme';
import { AppTopBar } from '../shared/components/UI';
import AnimatedSplash from '../shared/components/AnimatedSplash';
import SideDrawer from '../shared/components/SideDrawer';
import BreakTimerOverlay from '../shared/components/BreakTimerOverlay';
import NotificationsModal from '../shared/components/NotificationsModal';
import DueTaskModal from '../shared/components/DueTaskModal';
import WhatsAppTemplatePickerModal from '../shared/components/WhatsAppTemplatePickerModal';
import LoginScreen from '../shared/screens/LoginScreen';
import DashboardScreen from '../shared/screens/DashboardScreen';
import WorkflowScreen from '../shared/screens/WorkflowScreen';
import MyLeadsScreen from '../shared/screens/MyLeadsScreen';
import ContactsScreen from '../shared/screens/ContactsScreen';
import ScheduleScreen from '../shared/screens/ScheduleScreen';
import UploadScreen from '../shared/screens/UploadScreen';
import ReportsScreen from '../shared/screens/ReportsScreen';
import UsersScreen from '../shared/screens/UsersScreen';
import AgentLogsScreen from '../shared/screens/AgentLogsScreen';
import ProfileScreen from '../shared/screens/ProfileScreen';
import {
  LayoutDashboard,
  PhoneCall,
  Star,
  Calendar,
  Database,
  UploadCloud,
  BarChart2,
  UserCircle,
  Users,
  Activity,
} from 'lucide-react-native';

const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef();
const STAFF_LOGO = require('./assets/nexus-logo.png');

SplashScreen.preventAutoHideAsync().catch(() => {});

const TLToolsScreen = ({ activeSubTab }) => {
  const [subTab, setSubTab] = useState(activeSubTab || 'upload');

  useEffect(() => {
    if (activeSubTab) setSubTab(activeSubTab);
  }, [activeSubTab]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgBase }}>
      <View style={styles.subTabBar}>
        <TouchableOpacity
          onPress={() => setSubTab('upload')}
          style={[styles.subTabBtn, subTab === 'upload' && styles.subTabActive]}
        >
          <UploadCloud size={14} color={subTab === 'upload' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'upload' && styles.subTabTxtActive]}>Import</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('reports')}
          style={[styles.subTabBtn, subTab === 'reports' && styles.subTabActive]}
        >
          <BarChart2 size={14} color={subTab === 'reports' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'reports' && styles.subTabTxtActive]}>Reports</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('users')}
          style={[styles.subTabBtn, subTab === 'users' && styles.subTabActive]}
        >
          <Users size={14} color={subTab === 'users' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'users' && styles.subTabTxtActive]}>Team</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('logs')}
          style={[styles.subTabBtn, subTab === 'logs' && styles.subTabActive]}
        >
          <Activity size={14} color={subTab === 'logs' ? '#fff' : COLORS.textSecondary} />
          <Text style={[styles.subTabTxt, subTab === 'logs' && styles.subTabTxtActive]}>Logs</Text>
        </TouchableOpacity>
      </View>
      {subTab === 'upload' ? (
        <UploadScreen />
      ) : subTab === 'reports' ? (
        <ReportsScreen />
      ) : subTab === 'users' ? (
        <UsersScreen />
      ) : (
        <AgentLogsScreen />
      )}
    </View>
  );
};

const StaffShell = () => {
  const { user, logout, activeBreak, setActiveBreak, recordActivity, refreshUser, hasFeature } = useAuth();
  const { socket } = useSocket();
  const insets = useSafeAreaInsets();

  const [activeRoute, setActiveRoute] = useState('Dashboard');
  const [activeTitle, setActiveTitle] = useState('Dashboard');
  const [targetContactId, setTargetContactId] = useState(null);
  const [tlSubTab, setTlSubTab] = useState('upload');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifPerm, setNotifPerm] = useState({ granted: true, canAskAgain: true });
  const [avatarRefreshKey, setAvatarRefreshKey] = useState(0);
  const initialNotifSentRef = useRef(false);
  const loginBannerSentRef = useRef(false);
  const isTl = user?.role === 'tl';

  const navigateTo = useCallback((routeName, subTab, contactId) => {
    if (subTab) setTlSubTab(subTab);
    if (contactId) setTargetContactId(contactId);
    if (navigationRef.isReady()) {
      navigationRef.navigate(routeName);
    }
  }, []);

  const syncStaffReminders = useCallback(async () => {
    if (!user) return;
    try {
      const [apptsRes, cbsRes] = await Promise.all([
        api.get('/leads/appointments?page=1&limit=40', { forceRefresh: true }).catch(() => ({ data: [] })),
        api.get('/leads/callbacks?page=1&limit=40', { forceRefresh: true }).catch(() => ({ data: [] })),
      ]);
      const appts = apptsRes.data?.appointments || (Array.isArray(apptsRes.data) ? apptsRes.data : []);
      const cbs = cbsRes.data?.callbacks || (Array.isArray(cbsRes.data) ? cbsRes.data : []);
      await syncScheduledReminders({ appointments: appts, callbacks: cbs });
    } catch {
      // Non-blocking reminder sync
    }
  }, [user]);

  // Request permission, sync local 5-minute alarms, and send shift login confirmation
  useEffect(() => {
    if (!user) return;
    let active = true;
    requestPhoneNotificationPermission().then((res) => {
      if (!active) return;
      setNotifPerm(res);
      syncStaffReminders();
    });

    if (!loginBannerSentRef.current) {
      loginBannerSentRef.current = true;
      const loginTime = formatReminderClock(new Date());
      const displayName = user.name || user.username || 'Staff';
      const title = 'Shift Session Active';
      const message = `Signed in as ${displayName} (${user.role?.toUpperCase()}) at ${loginTime}`;
      setNotifications((prev) => [
        {
          id: `login_${Date.now()}`,
          type: 'login',
          title,
          message,
          time: new Date(),
          path: 'Profile',
        },
        ...prev,
      ].slice(0, 25));
      sendLocalPhoneNotification({
        title,
        body: message,
        data: { route: 'Profile' },
        dedupeKey: `login_${user._id || user.id}_${Math.floor(Date.now() / 60000)}`,
      });
    }

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncStaffReminders();
      }
    });

    const sub = addNotificationResponseListener((data) => {
      if (data?.route) navigateTo(data.route, undefined, data.contactId);
    });
    return () => {
      active = false;
      appSub.remove();
      sub?.remove?.();
    };
  }, [user, navigateTo, syncStaffReminders]);

  const handleRequestPermission = async () => {
    const res = await requestPhoneNotificationPermission();
    setNotifPerm(res);
    if (res.granted) syncStaffReminders();
  };

  useEffect(() => {
    if (notifOpen) {
      getPhoneNotificationPermission().then((res) => setNotifPerm(res));
    }
  }, [notifOpen]);

  // Load initial past-due & upcoming 5m notifications
  useEffect(() => {
    if (!user) return;
    api.get('/contacts/notifications', { forceRefresh: true })
      .then((res) => {
        const past = (res.data || []).map((a, i) => ({
          id: `past_${Date.now()}_${i}`,
          type: a.breached ? 'breached' : a.type,
          title: a.title,
          message: a.message,
          time: new Date(),
          path: a.path === '/appointments' || a.path === '/callbacks' ? 'Schedule' : 'Dashboard',
          contactId: a.contactId,
        }));
        setNotifications((prev) => [...past, ...prev].slice(0, 25));

        if (past.length > 0 && !initialNotifSentRef.current) {
          initialNotifSentRef.current = true;
          sendLocalPhoneNotification({
            title: past.length === 1 ? past[0].title : `${past.length} CRM Schedule Alerts`,
            body: past.length === 1 ? past[0].message : `You have ${past.length} upcoming or due callbacks/appointments.`,
            data: { route: 'Schedule' },
            dedupeKey: `init_alerts_${user._id || user.id}_${past.length}`,
          });
        }
      })
      .catch(() => {});
  }, [user]);

  // Listen to real-time socket notifications and fire phone notifications + re-sync 5m triggers
  useEffect(() => {
    if (!socket || !user) return;
    const uid = user._id || user.id;

    const pushAndAlert = ({ idPrefix, type, title, message, path, dedupeKey, notifyPhone = true, contactId }) => {
      setNotifications((prev) => [
        {
          id: `${idPrefix}_${Date.now()}`,
          type,
          title,
          message,
          time: new Date(),
          path,
          contactId,
        },
        ...prev,
      ].slice(0, 25));
      if (notifyPhone) {
        sendLocalPhoneNotification({
          title,
          body: message,
          data: { route: path, contactId },
          dedupeKey,
        });
      }
    };

    const onAppt = (data) => {
      if (data.agentId !== uid) return;
      const mins = typeof data.minutesUntil === 'number' ? data.minutesUntil : 5;
      const timePart = data.appointmentTime ? ` at ${formatReminderClock(data.appointmentTime)}` : '';
      const phonePart = data.phone ? ` (${data.phone})` : '';
      const title = mins <= 0 ? 'Appointment Due Now' : `Appointment in ${mins} Min`;
      const message = `${data.contactName || 'Client'}${phonePart}${timePart}`;
      pushAndAlert({
        idPrefix: 'appt',
        type: 'appointment',
        title,
        message,
        path: 'Schedule',
        contactId: data.contactId || data.appointmentId,
        dedupeKey: `appt_${mins <= 0 ? 'due' : '5m'}_${data.contactId || data.appointmentId}`,
      });
    };

    const onApptBreached = (data) => {
      if (data.agentId !== uid) return;
      const timePart = data.appointmentTime ? ` (was ${formatReminderClock(data.appointmentTime)})` : '';
      const phonePart = data.phone ? ` (${data.phone})` : '';
      pushAndAlert({
        idPrefix: 'appt_b',
        type: 'breached',
        title: 'Appointment Breached',
        message: `${data.contactName || 'Client'}${phonePart}${timePart}`,
        path: 'Schedule',
        contactId: data.contactId || data.appointmentId,
        dedupeKey: `appt_breach_${data.contactId || data.appointmentId}`,
      });
    };

    const onCb = (data) => {
      if (data.agentId !== uid) return;
      const mins = typeof data.minutesUntil === 'number' ? data.minutesUntil : 0;
      const timePart = data.callbackTime ? ` at ${formatReminderClock(data.callbackTime)}` : '';
      const phonePart = data.phone ? ` (${data.phone})` : '';
      const title = mins <= 0 ? 'Callback Due Now' : `Callback in ${mins} Min`;
      const message = `${data.contactName || 'Client'}${phonePart}${timePart}`;
      pushAndAlert({
        idPrefix: 'cb',
        type: 'callback',
        title,
        message,
        path: 'Schedule',
        contactId: data.contactId || data.callbackId,
        dedupeKey: `cb_${mins <= 0 ? 'due' : '5m'}_${data.contactId || data.callbackId}`,
      });
    };

    const onCbBreached = (data) => {
      if (data.agentId !== uid) return;
      const timePart = data.callbackTime ? ` (was ${formatReminderClock(data.callbackTime)})` : '';
      const phonePart = data.phone ? ` (${data.phone})` : '';
      pushAndAlert({
        idPrefix: 'cb_b',
        type: 'breached',
        title: 'Callback Breached',
        message: `${data.contactName || 'Client'}${phonePart}${timePart}`,
        path: 'Schedule',
        contactId: data.contactId || data.callbackId,
        dedupeKey: `cb_breach_${data.contactId || data.callbackId}`,
      });
    };

    const onStaffLogin = (data) => {
      if (!data || data.userId === uid) return;
      if (!isTl || (data.tlId && data.tlId !== uid)) return;
      const loginClock = formatReminderClock(data.loginAt || new Date());
      pushAndAlert({
        idPrefix: 'slogin',
        type: 'login',
        title: 'Team Agent Logged In',
        message: `${data.name || data.username || 'Agent'} started shift at ${loginClock}`,
        path: 'Dashboard',
        dedupeKey: `staff_login_${data.userId}_${Math.floor(Date.now() / 60000)}`,
      });
    };

    const onAgentStatus = (data) => {
      if (!isTl || !data || data.userId === uid) return;
      const who = data.agentName || 'Team agent';
      const actionText =
        data.action === 'start-break'
          ? `started a ${data.activeBreakType || ''} break`
          : data.action === 'end-break'
          ? 'ended break and resumed work'
          : data.action === 'logout'
          ? 'signed out of shift'
          : 'updated session status';
      pushAndAlert({
        idPrefix: 'astatus',
        type: 'login',
        title: 'Team Status Update',
        message: `${who} ${actionText}.`,
        path: 'Dashboard',
        notifyPhone: data.action === 'logout',
        dedupeKey: `astatus_${data.userId}_${data.action}_${Math.floor(Date.now() / 30000)}`,
      });
    };

    const onBatch = (data) => {
      pushAndAlert({
        idPrefix: 'batch',
        type: 'workflow',
        title: 'New Calling Batch Assigned',
        message: data?.batchName ? `Batch "${data.batchName}" is ready` : 'New contacts added to your queue',
        path: isTl ? 'Dashboard' : 'Workflow',
        dedupeKey: `batch_${data?.batchId || data?.batchName || 'new'}`,
      });
    };

    const onScheduleMutated = () => {
      syncStaffReminders();
    };

    const onConfigUpdated = (payload) => {
      const myAdminId = user?.role === 'admin' ? (user._id || user.id) : user?.adminId;
      if (!payload?.adminId || payload.adminId === myAdminId) {
        refreshUser();
      }
    };

    socket.on('appointment_reminder', onAppt);
    socket.on('appointment_breached', onApptBreached);
    socket.on('callback_reminder', onCb);
    socket.on('callback_due', onCb);
    socket.on('callback_breached', onCbBreached);
    socket.on('staff_login', onStaffLogin);
    socket.on('agent_status_changed', onAgentStatus);
    socket.on('batch_uploaded', onBatch);
    socket.on('feature_config_updated', onConfigUpdated);
    ['contact_disposed', 'contacts_updated', 'lead_disposed', 'lead_updated', 'appointment_scheduled', 'appointment_cancelled'].forEach((ev) =>
      socket.on(ev, onScheduleMutated)
    );
    return () => {
      socket.off('appointment_reminder', onAppt);
      socket.off('appointment_breached', onApptBreached);
      socket.off('callback_reminder', onCb);
      socket.off('callback_due', onCb);
      socket.off('callback_breached', onCbBreached);
      socket.off('staff_login', onStaffLogin);
      socket.off('agent_status_changed', onAgentStatus);
      socket.off('batch_uploaded', onBatch);
      socket.off('feature_config_updated', onConfigUpdated);
      ['contact_disposed', 'contacts_updated', 'lead_disposed', 'lead_updated', 'appointment_scheduled', 'appointment_cancelled'].forEach((ev) =>
        socket.off(ev, onScheduleMutated)
      );
    };
  }, [socket, user, isTl, syncStaffReminders, refreshUser]);

  const handleEndBreak = async () => {
    try {
      await api.post('/agent-logs/end-break');
      setActiveBreak(null);
    } catch {
      setActiveBreak(null);
    }
  };

  const drawerItems = (isTl
    ? [
        { key: 'Dashboard', route: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { key: 'Contacts', route: 'Contacts', label: 'All Contacts', icon: Database, featureKey: 'allContacts' },
        { key: 'Leads', route: 'Leads', label: 'Leads', icon: Star, featureKey: 'leadTracking' },
        { key: 'Schedule', route: 'Schedule', label: 'Schedule & Hung Up', icon: Calendar, featureKey: 'appointments' },
        { key: 'Upload', route: 'Tools', subTab: 'upload', label: 'Data Import', icon: UploadCloud, featureKey: 'dataImport' },
        { key: 'Reports', route: 'Tools', subTab: 'reports', label: 'Reports', icon: BarChart2, featureKey: 'reports' },
        { key: 'Users', route: 'Tools', subTab: 'users', label: 'Team Users', icon: Users, featureKey: 'userManagement' },
        { key: 'Logs', route: 'Tools', subTab: 'logs', label: 'Agent Logs', icon: Activity, featureKey: 'agentLogs' },
        { key: 'Profile', route: 'Profile', label: 'My Profile & Stats', icon: UserCircle },
      ]
    : [
        { key: 'Dashboard', route: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { key: 'Workflow', route: 'Workflow', label: 'Workflow Queue', icon: PhoneCall, featureKey: 'agentWorkflow' },
        { key: 'Leads', route: 'Leads', label: 'My Leads', icon: Star, featureKey: 'leadTracking' },
        { key: 'Schedule', route: 'Schedule', label: 'Schedule', icon: Calendar, featureKey: 'appointments' },
        { key: 'Contacts', route: 'Contacts', label: 'Search Contacts', icon: Database, featureKey: 'allContacts' },
        { key: 'Profile', route: 'Profile', label: 'My Profile & Stats', icon: UserCircle },
      ]
  ).filter((item) => !item.featureKey || hasFeature(item.featureKey));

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
              },
            }}
            options={{
              tabBarLabel: 'Home',
              tabBarIcon: ({ color, size }) => <LayoutDashboard size={size} color={color} />,
            }}
          >
            {({ navigation }) => (
              <DashboardScreen onNavigate={(routeName) => navigation.navigate(routeName)} />
            )}
          </Tab.Screen>

          {!isTl ? (
            <Tab.Screen
              name="Workflow"
              listeners={{
                focus: () => {
                  setActiveRoute('Workflow');
                  setActiveTitle('Workflow');
                },
              }}
              options={{
                tabBarLabel: 'Workflow',
                tabBarIcon: ({ color, size }) => <PhoneCall size={size} color={color} />,
              }}
            >
              {() => (
                <WorkflowScreen
                  targetContactId={targetContactId}
                  onClearTargetContact={() => setTargetContactId(null)}
                />
              )}
            </Tab.Screen>
          ) : (
            <Tab.Screen
              name="Contacts"
              listeners={{
                focus: () => {
                  setActiveRoute('Contacts');
                  setActiveTitle('Contacts');
                },
              }}
              options={{
                tabBarLabel: 'Contacts',
                tabBarIcon: ({ color, size }) => <Database size={size} color={color} />,
              }}
              component={ContactsScreen}
            />
          )}

          <Tab.Screen
            name="Leads"
            listeners={{
              focus: () => {
                setActiveRoute('Leads');
                setActiveTitle('Leads');
              },
            }}
            options={{
              tabBarLabel: 'Leads',
              tabBarIcon: ({ color, size }) => <Star size={size} color={color} />,
            }}
            component={MyLeadsScreen}
          />

          <Tab.Screen
            name="Schedule"
            listeners={{
              focus: () => {
                setActiveRoute('Schedule');
                setActiveTitle('Schedule');
              },
            }}
            options={{
              tabBarLabel: 'Schedule',
              tabBarIcon: ({ color, size }) => <Calendar size={size} color={color} />,
            }}
          >
            {({ navigation }) => (
              <ScheduleScreen
                includeHungUp={isTl}
                onOpenWorkflow={(cid) => {
                  setTargetContactId(cid);
                  if (!isTl) navigation.navigate('Workflow');
                }}
              />
            )}
          </Tab.Screen>

          {!isTl ? (
            <Tab.Screen
              name="Contacts"
              listeners={{
                focus: () => {
                  setActiveRoute('Contacts');
                  setActiveTitle('Contacts');
                },
              }}
              options={{
                tabBarLabel: 'Search',
                tabBarIcon: ({ color, size }) => <Database size={size} color={color} />,
              }}
            >
              {({ navigation }) => (
                <ContactsScreen
                  onOpenWorkflow={(cid) => {
                    setTargetContactId(cid);
                    navigation.navigate('Workflow');
                  }}
                />
              )}
            </Tab.Screen>
          ) : (
            <Tab.Screen
              name="Tools"
              listeners={{
                focus: () => {
                  setActiveRoute('Tools');
                  setActiveTitle('Tools');
                },
              }}
              options={{
                tabBarLabel: 'Tools',
                tabBarIcon: ({ color, size }) => <BarChart2 size={size} color={color} />,
              }}
            >
              {() => <TLToolsScreen activeSubTab={tlSubTab} />}
            </Tab.Screen>
          )}

          {/* Hidden tab for Profile screen navigated via 3-bar drawer user avatar */}
          <Tab.Screen
            name="Profile"
            listeners={{
              focus: () => {
                setActiveRoute('Profile');
                setActiveTitle('Profile');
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
        onNavigate={navigateTo}
        onOpenProfile={() => navigateTo('Profile')}
        onLogout={() => {
          cancelAllScheduledReminders();
          logout();
        }}
        avatarRefreshKey={avatarRefreshKey}
      />

      <BreakTimerOverlay activeBreak={activeBreak} onEndBreak={handleEndBreak} />

      <NotificationsModal
        visible={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        onClear={() => setNotifications([])}
        onNavigate={(path) => navigateTo(path)}
        permissionGranted={notifPerm.granted}
        canAskPermission={notifPerm.canAskAgain}
        onRequestPermission={handleRequestPermission}
      />

      <DueTaskModal />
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
          logoSource={STAFF_LOGO}
          ready={!loading}
          onReadyToHide={() => SplashScreen.hideAsync().catch(() => {})}
          onFinish={() => setSplashDone(true)}
        />
      ) : isAuthenticated ? (
        <StaffShell />
      ) : (
        <LoginScreen appTitle="Nexus CRM." appBadge="STAFF APP • AGENT & TL" logoSource={STAFF_LOGO} />
      )}
    </View>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider
        allowedRoles={['agent', 'tl']}
        appName="Nexus Staff"
        wrongAppMessage="Admin and SuperAdmin accounts must sign in using the Nexus Admin app."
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
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.borderSlate,
  },
  subTabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  subTabTxt: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  subTabTxtActive: { color: '#fff' },
});
