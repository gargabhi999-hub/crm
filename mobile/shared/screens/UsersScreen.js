import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  Modal,
  ScrollView,
  RefreshControl,
  Alert,
  Platform,
  StyleSheet,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../services/api';
import { COLORS } from '../theme';
import { GlassCard, StatCard, Badge, GradientButton, EmptyState, SkeletonCardList } from '../components/UI';
import { KeyboardSafeModalSheet, KeyboardSafeScrollView } from '../components/KeyboardSafe';
import { Users as UsersIcon, Shield, UserCheck, Search, Plus, Edit2, Trash2, X, Eye, EyeOff, Copy, Check, Sliders } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';

const MODULE_ITEMS = [
  { key: 'agentWorkflow', label: 'Agent Workflow Queue' },
  { key: 'allContacts', label: 'All Contacts' },
  { key: 'allContactsCallDispose', label: 'All Contacts Call & Dispose' },
  { key: 'leadTracking', label: 'Lead Tracking' },
  { key: 'appointments', label: 'Appointments' },
  { key: 'callbacks', label: 'Callbacks' },
  { key: 'hungUpCalls', label: 'Hung Up Calls' },
  { key: 'dataImport', label: 'Data Import' },
  { key: 'reports', label: 'Reports' },
  { key: 'reportsDownload', label: 'Report Downloads' },
  { key: 'agentLogs', label: 'Agent Logs' },
  { key: 'userManagement', label: 'User Management' },
  { key: 'whatsappTemplates', label: 'WhatsApp Templates' },
  { key: 'whatsappMessaging', label: 'WhatsApp Messaging' },
];
const FULL_MODULES = Object.fromEntries(MODULE_ITEMS.map((m) => [m.key, true]));
const PARTIAL_MODULES = {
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

const UsersScreen = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const isSuperAdmin = user?.role === 'superadmin';
  const isAdmin = user?.role === 'admin';
  const isTl = user?.role === 'tl';

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [loadingPassId, setLoadingPassId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  const [tlActionModal, setTlActionModal] = useState(false);
  const [tlDisposition, setTlDisposition] = useState({ action: 'reassign', newTlId: '' });

  const [configAdmin, setConfigAdmin] = useState(null);
  const [featureForm, setFeatureForm] = useState({
    accessMode: 'full',
    modules: { ...FULL_MODULES },
    behavior: { callbackPolicy: 'default', appointmentPolicy: 'default' },
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const openFeatureConfig = async (adminUser) => {
    setConfigAdmin(adminUser);
    const existing = adminUser.featureConfig || {};
    setFeatureForm({
      accessMode: existing.accessMode || 'full',
      modules: { ...FULL_MODULES, ...(existing.modules || {}) },
      behavior: {
        callbackPolicy: existing.behavior?.callbackPolicy || 'default',
        appointmentPolicy: existing.behavior?.appointmentPolicy || 'default',
      },
    });
    try {
      const uid = adminUser._id || adminUser.id;
      const res = await api.get(`/users/${uid}/feature-config`, { forceRefresh: true });
      if (res.data?.featureConfig) {
        const fc = res.data.featureConfig;
        setFeatureForm({
          accessMode: fc.accessMode || 'full',
          modules: { ...FULL_MODULES, ...(fc.modules || {}) },
          behavior: {
            callbackPolicy: fc.behavior?.callbackPolicy || 'default',
            appointmentPolicy: fc.behavior?.appointmentPolicy || 'default',
          },
        });
      }
    } catch {
      // Ignore fallback
    }
  };

  const saveFeatureConfig = async () => {
    if (!configAdmin) return;
    const uid = configAdmin._id || configAdmin.id;
    setSavingConfig(true);
    try {
      await api.put(`/users/${uid}/feature-config`, featureForm);
      setConfigAdmin(null);
      fetchUsers();
      Alert.alert('Saved', 'Admin permissions & workflow rules updated.');
    } catch (err) {
      Alert.alert('Error', err.response?.data?.error || 'Could not update settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role: 'agent',
    active: true,
    tlId: '',
    receiverMail: '',
    smtpGmail: '',
    smtpPassword: '',
  });

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/users');
      setUsers(res.data || []);
    } catch {
      // Keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    if (!socket) return;
    socket.on('users_updated', fetchUsers);
    return () => socket.off('users_updated', fetchUsers);
  }, [socket, fetchUsers]);

  const tls = users.filter((u) => u.role === 'tl');
  const admins = users.filter((u) => u.role === 'admin');
  const agents = users.filter((u) => u.role === 'agent');

  const toggleRevealPassword = async (uid) => {
    if (!isSuperAdmin) return;
    if (revealedPasswords[uid] !== undefined) {
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
      return;
    }
    try {
      setLoadingPassId(uid);
      const res = await api.get(`/users/${uid}/password`, { forceRefresh: true });
      setRevealedPasswords((prev) => ({
        ...prev,
        [uid]: res.data?.hasStoredPassword ? res.data.password : null,
      }));
    } catch (err) {
      Alert.alert('Password Error', err.response?.data?.error || 'Could not load password.');
    } finally {
      setLoadingPassId(null);
    }
  };

  const handleCopyPassword = async (uid, value) => {
    if (!value) return;
    await Clipboard.setStringAsync(String(value)).catch(() => {});
    setCopiedId(uid);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const filtered = users
    .filter((u) => (isSuperAdmin ? u.role !== 'superadmin' : u.role !== 'admin'))
    .filter((u) => {
      if (!isSuperAdmin) return true;
      const uid = u._id || u.id;
      if (companyFilter !== 'all' && uid !== companyFilter && u.adminId !== companyFilter) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      return true;
    })
    .filter(
      (u) =>
        (u.name || '').toLowerCase().includes(search.toLowerCase()) ||
        (u.username || '').toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => {
      const order = { admin: 0, tl: 1, agent: 2 };
      return (order[a.role] ?? 3) - (order[b.role] ?? 3);
    });

  const openModal = (u = null) => {
    if (u) {
      setEditing(u);
      setForm({
        name: u.name || '',
        username: u.username || '',
        password: '',
        role: u.role,
        active: Boolean(u.active),
        tlId: u.tlId || '',
        receiverMail: u.receiverMail || '',
        smtpGmail: u.smtpGmail || '',
        smtpPassword: '',
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        username: '',
        password: '',
        role: isSuperAdmin ? 'admin' : 'agent',
        active: true,
        tlId: '',
        receiverMail: '',
        smtpGmail: '',
        smtpPassword: '',
      });
    }
    setModalOpen(true);
  };

  const submitUser = async (forceDisposition = false) => {
    if (!form.name.trim() || (!editing && !form.username.trim())) {
      Alert.alert('Required', 'Full name and username/email are required.');
      return;
    }
    if (!editing && !form.password) {
      Alert.alert('Required', 'Password is required when creating a user.');
      return;
    }

    if (editing && editing.role === 'tl' && form.active === false && editing.active === true && !forceDisposition) {
      const assignedCount = agents.filter((a) => a.tlId === (editing._id || editing.id)).length;
      if (assignedCount > 0) {
        setTlActionModal(true);
        return;
      }
    }

    setSaving(true);
    try {
      if (editing) {
        const uid = editing._id || editing.id;
        const payload = {
          name: form.name.trim(),
          active: form.active,
          ...(form.password ? { password: form.password } : {}),
          ...(form.role === 'agent' ? { tlId: form.tlId } : {}),
          ...(form.role === 'admin'
            ? {
                receiverMail: form.receiverMail,
                smtpGmail: form.smtpGmail,
                ...(form.smtpPassword ? { smtpPassword: form.smtpPassword } : {}),
              }
            : {}),
          ...(forceDisposition
            ? {
                agentAction: tlDisposition.action,
                ...(tlDisposition.action === 'reassign' ? { newTlId: tlDisposition.newTlId } : {}),
              }
            : {}),
        };
        await api.put(`/users/${uid}`, payload);
        if (form.password) {
          setRevealedPasswords((prev) => {
            const next = { ...prev };
            delete next[uid];
            return next;
          });
        }
      } else {
        await api.post('/users', form);
      }
      setModalOpen(false);
      setTlActionModal(false);
      fetchUsers();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.error || 'Could not save user.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!form.smtpGmail || !form.smtpPassword || !form.receiverMail) {
      Alert.alert('Required', 'Fill in SMTP Gmail, App Password, and Receiver Email.');
      return;
    }
    setTestingSmtp(true);
    try {
      await api.post('/mail/test-connection', {
        smtpGmail: form.smtpGmail,
        smtpPassword: form.smtpPassword,
        receiverMail: form.receiverMail,
      });
      Alert.alert('Success', 'Test email sent successfully!');
    } catch (err) {
      Alert.alert('SMTP Error', err.response?.data?.error || 'Connection test failed.');
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleDelete = (u) => {
    const uid = u._id || u.id;
    Alert.alert('Delete User', `Delete ${u.name || u.username}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/users/${uid}`);
            fetchUsers();
          } catch (err) {
            Alert.alert('Error', err.response?.data?.error || 'Delete failed.');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item._id || item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchUsers} />}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 10 }}>
            <View style={styles.statsRow}>
              {isSuperAdmin && <StatCard title="Admins" value={admins.length} icon={Shield} accent="#f59e0b" />}
              <StatCard title="Team Leads" value={tls.length} icon={UserCheck} accent="#2563eb" />
              <StatCard title="Agents" value={agents.length} icon={UsersIcon} accent="#059669" />
            </View>

            <View style={styles.searchRow}>
              <View style={styles.searchWrap}>
                <Search size={16} color={COLORS.textMuted} style={{ marginRight: 8 }} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search users by name or email..."
                  placeholderTextColor="#94a3b8"
                  style={styles.searchInput}
                />
              </View>
              {(isSuperAdmin || isAdmin) && (
                <TouchableOpacity onPress={() => openModal()} style={styles.addBtn}>
                  <Plus size={20} color="#fff" />
                </TouchableOpacity>
              )}
            </View>

            {isSuperAdmin && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setCompanyFilter('all')}
                    style={[styles.chip, companyFilter === 'all' && styles.chipActive, { marginBottom: 0 }]}
                  >
                    <Text style={[styles.chipText, companyFilter === 'all' && styles.chipTextActive]}>
                      All Companies
                    </Text>
                  </TouchableOpacity>
                  {admins.map((a) => {
                    const aid = a._id || a.id;
                    const active = companyFilter === aid;
                    return (
                      <TouchableOpacity
                        key={aid}
                        onPress={() => setCompanyFilter(aid)}
                        style={[styles.chip, active && styles.chipActive, { marginBottom: 0 }]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {a.name || a.username}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {[
                    { key: 'all', label: 'All Roles' },
                    { key: 'admin', label: 'Admins' },
                    { key: 'tl', label: 'Team Leads' },
                    { key: 'agent', label: 'Agents' },
                  ].map((r) => (
                    <TouchableOpacity
                      key={r.key}
                      onPress={() => setRoleFilter(r.key)}
                      style={[styles.chip, roleFilter === r.key && styles.chipActive, { marginBottom: 0 }]}
                    >
                      <Text style={[styles.chipText, roleFilter === r.key && styles.chipTextActive]}>{r.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonCardList count={5} compact />
          ) : (
            <EmptyState icon={UsersIcon} title="No Users Found" />
          )
        }
        renderItem={({ item }) => {
          const uid = item._id || item.id;
          const itemAdmin = admins.find((a) => (a._id || a.id) === item.adminId);
          const itemTl = tls.find((t) => (t._id || t.id) === item.tlId);
          const hasRevealed = revealedPasswords[uid] !== undefined;
          const revealedVal = revealedPasswords[uid];

          return (
            <GlassCard style={styles.userCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.userName}>{item.name || item.username}</Text>
                <Text style={styles.userMeta}>
                  @{item.username}
                  {isSuperAdmin && item.role !== 'admin' && itemAdmin ? ` • ${itemAdmin.name || itemAdmin.username}` : ''}
                  {item.role === 'agent' && itemTl ? ` • TL: ${itemTl.name}` : ''}
                </Text>
                <View style={styles.badges}>
                  <Badge label={item.role.toUpperCase()} color={COLORS.primary} bg={COLORS.primaryLight} />
                  <Badge
                    label={item.active ? 'Active' : 'Inactive'}
                    color={item.active ? COLORS.success : COLORS.danger}
                    bg={item.active ? COLORS.successLight : COLORS.dangerLight}
                  />
                </View>

                {isSuperAdmin && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    {item.hasViewablePassword === false && !hasRevealed ? (
                      <TouchableOpacity
                        onPress={() => openModal(item)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 8,
                          backgroundColor: '#f1f5f9',
                        }}
                      >
                        <Edit2 size={12} color={COLORS.textSecondary} />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary }}>
                          Legacy hash · Set password to view
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <>
                        <TouchableOpacity
                          onPress={() => toggleRevealPassword(uid)}
                          disabled={loadingPassId === uid}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 8,
                            backgroundColor: COLORS.primaryLight,
                          }}
                        >
                          {hasRevealed ? <EyeOff size={13} color={COLORS.primary} /> : <Eye size={13} color={COLORS.primary} />}
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.primary }}>
                            {loadingPassId === uid
                              ? 'Loading...'
                              : hasRevealed
                              ? (revealedVal || 'Set password to record')
                              : 'View Password'}
                          </Text>
                        </TouchableOpacity>

                        {hasRevealed && !!revealedVal && (
                          <TouchableOpacity
                            onPress={() => handleCopyPassword(uid, revealedVal)}
                            style={{ padding: 5, borderRadius: 8, backgroundColor: '#f1f5f9' }}
                          >
                            {copiedId === uid ? <Check size={13} color={COLORS.success} /> : <Copy size={13} color={COLORS.textSecondary} />}
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                  </View>
                )}
              </View>
              {(isSuperAdmin || (isAdmin && !isTl)) && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {isSuperAdmin && item.role === 'admin' && (
                    <TouchableOpacity onPress={() => openFeatureConfig(item)} style={styles.iconAction}>
                      <Sliders size={16} color="#0284c7" />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => openModal(item)} style={styles.iconAction}>
                    <Edit2 size={16} color={COLORS.primary} />
                  </TouchableOpacity>
                  {isSuperAdmin && item.role !== 'superadmin' && (
                    <TouchableOpacity onPress={() => handleDelete(item)} style={[styles.iconAction, { backgroundColor: COLORS.dangerLight }]}>
                      <Trash2 size={16} color={COLORS.danger} />
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </GlassCard>
          );
        }}
      />

      {/* Create / Edit User Modal */}
      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardSafeModalSheet overlayStyle={styles.overlay} sheetStyle={styles.sheet}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editing ? 'Edit User' : 'Create User'}</Text>
            <TouchableOpacity onPress={() => setModalOpen(false)}><X size={20} color={COLORS.textMuted} /></TouchableOpacity>
          </View>
          <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.label}>FULL NAME *</Text>
              <TextInput value={form.name} onChangeText={(v) => setForm((p) => ({ ...p, name: v }))} style={styles.input} />

              <Text style={styles.label}>USERNAME / EMAIL *</Text>
              <TextInput
                value={form.username}
                onChangeText={(v) => setForm((p) => ({ ...p, username: v }))}
                editable={!editing}
                autoCapitalize="none"
                style={[styles.input, editing && { opacity: 0.6 }]}
              />

              <Text style={styles.label}>{editing ? 'NEW PASSWORD (BLANK = KEEP)' : 'PASSWORD (8+ CHARS, AA1!) *'}</Text>
              <TextInput
                value={form.password}
                onChangeText={(v) => setForm((p) => ({ ...p, password: v }))}
                secureTextEntry
                style={styles.input}
              />

              {!editing && (
                <>
                  <Text style={styles.label}>ROLE</Text>
                  <View style={styles.chipRow}>
                    {(isSuperAdmin ? ['admin'] : ['agent', 'tl']).map((r) => (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setForm((p) => ({ ...p, role: r }))}
                        style={[styles.chip, form.role === r && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, form.role === r && styles.chipTextActive]}>{r.toUpperCase()}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              {editing && (
                <>
                  <Text style={styles.label}>ACCOUNT STATUS</Text>
                  <View style={styles.chipRow}>
                    {[true, false].map((val) => (
                      <TouchableOpacity
                        key={String(val)}
                        onPress={() => setForm((p) => ({ ...p, active: val }))}
                        style={[styles.chip, form.active === val && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, form.active === val && styles.chipTextActive]}>
                          {val ? 'Active' : 'Inactive'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              {form.role === 'agent' && tls.length > 0 && (
                <>
                  <Text style={styles.label}>ASSIGN TEAM LEAD</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                    <TouchableOpacity onPress={() => setForm((p) => ({ ...p, tlId: '' }))} style={[styles.chip, !form.tlId && styles.chipActive]}>
                      <Text style={[styles.chipText, !form.tlId && styles.chipTextActive]}>Unassigned</Text>
                    </TouchableOpacity>
                    {tls.map((t) => {
                      const tid = t._id || t.id;
                      return (
                        <TouchableOpacity key={tid} onPress={() => setForm((p) => ({ ...p, tlId: tid }))} style={[styles.chip, form.tlId === tid && styles.chipActive]}>
                          <Text style={[styles.chipText, form.tlId === tid && styles.chipTextActive]}>{t.name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </>
              )}

              {form.role === 'admin' && (
                <>
                  <Text style={styles.label}>RECEIVER EMAIL *</Text>
                  <TextInput value={form.receiverMail} onChangeText={(v) => setForm((p) => ({ ...p, receiverMail: v }))} autoCapitalize="none" style={styles.input} />
                  <Text style={styles.label}>ADMIN SMTP GMAIL *</Text>
                  <TextInput value={form.smtpGmail} onChangeText={(v) => setForm((p) => ({ ...p, smtpGmail: v }))} autoCapitalize="none" style={styles.input} />
                  <Text style={styles.label}>GMAIL APP PASSWORD {editing?.hasSmtpPassword ? '(BLANK = KEEP)' : '*'}</Text>
                  <TextInput value={form.smtpPassword} onChangeText={(v) => setForm((p) => ({ ...p, smtpPassword: v }))} secureTextEntry style={styles.input} />
                  <TouchableOpacity onPress={handleTestSmtp} disabled={testingSmtp} style={styles.testSmtpBtn}>
                    <Text style={{ color: COLORS.success, fontWeight: '700', fontSize: 13 }}>
                      {testingSmtp ? 'Testing SMTP...' : 'Test SMTP Connection'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

            <GradientButton title={editing ? 'Save Changes' : 'Create User'} onPress={() => submitUser(false)} loading={saving} />
          </KeyboardSafeScrollView>
        </KeyboardSafeModalSheet>
      </Modal>

      {/* TL Inactivation Agent Disposition Modal */}
      <Modal visible={tlActionModal} transparent animationType="fade" onRequestClose={() => setTlActionModal(false)}>
        <View style={styles.centerOverlay}>
          <View style={styles.centerBox}>
            <Text style={[styles.modalTitle, { color: COLORS.danger, marginBottom: 8 }]}>Handle Assigned Agents</Text>
            <View style={styles.chipRow}>
              <TouchableOpacity
                onPress={() => setTlDisposition((p) => ({ ...p, action: 'reassign' }))}
                style={[styles.chip, tlDisposition.action === 'reassign' && styles.chipActive]}
              >
                <Text style={[styles.chipText, tlDisposition.action === 'reassign' && styles.chipTextActive]}>Reassign to TL</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setTlDisposition((p) => ({ ...p, action: 'inactivate' }))}
                style={[styles.chip, tlDisposition.action === 'inactivate' && styles.chipActive]}
              >
                <Text style={[styles.chipText, tlDisposition.action === 'inactivate' && styles.chipTextActive]}>Inactivate Agents</Text>
              </TouchableOpacity>
            </View>
            {tlDisposition.action === 'reassign' && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {tls.filter((t) => (t._id || t.id) !== (editing?._id || editing?.id) && t.active).map((t) => {
                  const tid = t._id || t.id;
                  return (
                    <TouchableOpacity
                      key={tid}
                      onPress={() => setTlDisposition((p) => ({ ...p, newTlId: tid }))}
                      style={[styles.chip, tlDisposition.newTlId === tid && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, tlDisposition.newTlId === tid && styles.chipTextActive]}>{t.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <GradientButton title="Confirm & Save" onPress={() => submitUser(true)} loading={saving} />
          </View>
        </View>
      </Modal>

      {/* SuperAdmin Feature & Lifecycle Rules Modal */}
      <Modal visible={!!configAdmin} transparent animationType="slide" onRequestClose={() => setConfigAdmin(null)}>
        <KeyboardSafeModalSheet overlayStyle={styles.overlay} sheetStyle={styles.sheet}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Admin Access & Rules</Text>
              {!!configAdmin && <Text style={{ fontSize: 12, color: COLORS.textMuted }}>{configAdmin.name} (@{configAdmin.username})</Text>}
            </View>
            <TouchableOpacity onPress={() => setConfigAdmin(null)}><X size={20} color={COLORS.textMuted} /></TouchableOpacity>
          </View>
          <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>ACCESS MODE</Text>
            <View style={styles.chipRow}>
              {[
                { key: 'full', label: 'Full Access' },
                { key: 'partial', label: 'Partial Access' },
                { key: 'custom', label: 'Custom' },
              ].map((m) => (
                <TouchableOpacity
                  key={m.key}
                  onPress={() =>
                    setFeatureForm((p) => ({
                      ...p,
                      accessMode: m.key,
                      modules: m.key === 'full' ? { ...FULL_MODULES } : m.key === 'partial' ? { ...PARTIAL_MODULES } : p.modules,
                    }))
                  }
                  style={[styles.chip, featureForm.accessMode === m.key && styles.chipActive]}
                >
                  <Text style={[styles.chipText, featureForm.accessMode === m.key && styles.chipTextActive]}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>ALLOWED MODULES (TAP TO TOGGLE)</Text>
            <View style={styles.chipRow}>
              {MODULE_ITEMS.map((item) => {
                const enabled = featureForm.modules?.[item.key] !== false;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() =>
                      setFeatureForm((p) => ({
                        ...p,
                        accessMode: 'custom',
                        modules: { ...p.modules, [item.key]: !enabled },
                      }))
                    }
                    style={[
                      styles.chip,
                      enabled && { backgroundColor: COLORS.successLight, borderColor: COLORS.success },
                    ]}
                  >
                    <Text style={[styles.chipText, enabled && { color: COLORS.success }]}>
                      {enabled ? '✓ ' : '✕ '}
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>CALLBACKS LIFECYCLE RULE</Text>
            <View style={styles.chipRow}>
              {[
                { key: 'default', label: 'Standard' },
                { key: 'delete_on_call_or_workflow', label: 'Delete on Call / Workflow' },
                { key: 'retain_after_complete', label: 'Keep After Complete' },
              ].map((p) => (
                <TouchableOpacity
                  key={p.key}
                  onPress={() => setFeatureForm((prev) => ({ ...prev, behavior: { ...prev.behavior, callbackPolicy: p.key } }))}
                  style={[styles.chip, featureForm.behavior?.callbackPolicy === p.key && styles.chipActive]}
                >
                  <Text style={[styles.chipText, featureForm.behavior?.callbackPolicy === p.key && styles.chipTextActive]}>{p.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>APPOINTMENTS LIFECYCLE RULE</Text>
            <View style={styles.chipRow}>
              {[
                { key: 'default', label: 'Standard' },
                { key: 'delete_on_call_or_workflow', label: 'Delete on Call / Workflow' },
                { key: 'retain_after_complete', label: 'Keep After Complete' },
              ].map((p) => (
                <TouchableOpacity
                  key={p.key}
                  onPress={() => setFeatureForm((prev) => ({ ...prev, behavior: { ...prev.behavior, appointmentPolicy: p.key } }))}
                  style={[styles.chip, featureForm.behavior?.appointmentPolicy === p.key && styles.chipActive]}
                >
                  <Text style={[styles.chipText, featureForm.behavior?.appointmentPolicy === p.key && styles.chipTextActive]}>{p.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <GradientButton title="Save Configuration" onPress={saveFeatureConfig} loading={savingConfig} />
          </KeyboardSafeScrollView>
        </KeyboardSafeModalSheet>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgBase },
  statsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  searchRow: { flexDirection: 'row', gap: 10 },
  searchWrap: {
    flex: 1,
    height: 44,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: { flex: 1, fontSize: 13.5, color: COLORS.textPrimary },
  addBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  userCard: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  userName: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  userMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, marginBottom: 6 },
  badges: { flexDirection: 'row', gap: 6 },
  iconAction: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', padding: 18 },
  centerOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'center', padding: 20 },
  centerBox: { backgroundColor: '#fff', borderRadius: 20, padding: 18 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  label: { fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary, letterSpacing: 0.6, marginBottom: 5 },
  input: { height: 42, backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, fontSize: 13.5, marginBottom: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', marginRight: 6 },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTextActive: { color: '#fff' },
  testSmtpBtn: { paddingVertical: 10, alignItems: 'center', borderRadius: 10, backgroundColor: COLORS.successLight, marginBottom: 12 },
});

export default UsersScreen;
