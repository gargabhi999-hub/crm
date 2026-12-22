import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ScrollView,
  Alert,
  Modal,
  Platform,
  AppState,
  StyleSheet,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../services/api';
import { COLORS, DISPOSITIONS, LEAD_STATUS_OPTIONS } from '../theme';
import {
  GlassCard,
  GradientButton,
  Badge,
  EmptyState,
  SkeletonCardList,
  SkeletonCustomer360,
  getContactName,
  getContactPhone,
  openDialer,
  openWhatsApp,
  formatDateTime,
  formatCurrency,
} from '../components/UI';
import DateTimeField from '../components/DateTimeField';
import { KeyboardSafeModalSheet, KeyboardSafeScrollView } from '../components/KeyboardSafe';
import { pickAndExtractReceipt } from '../components/ReceiptModals';
import { Database, Search, PhoneCall, MessageCircle, RotateCw, Trash2, Edit3, X, Camera, Image as ImageIcon, TrendingUp } from 'lucide-react-native';

const ContactsScreen = ({ onOpenWorkflow }) => {
  const { user, hasFeature } = useAuth();
  const { socket } = useSocket();
  const isAdmin = ['admin', 'superadmin'].includes(user?.role);
  const isAgent = user?.role === 'agent';
  const canCallAndDispose = user?.role === 'superadmin' || hasFeature('allContactsCallDispose');
  const canWhatsApp = user?.role === 'superadmin' || hasFeature('whatsappMessaging');

  const [contacts, setContacts] = useState([]);
  const [agents, setAgents] = useState([]);
  const [selectedAgent, setSelectedAgent] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [customer360, setCustomer360] = useState(null);
  const [loading360, setLoading360] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const pendingDialContactRef = useRef(null);
  const dialLaunchedAtRef = useRef(0);
  const [dispForm, setDispForm] = useState({
    disposition: '',
    remarks: '',
    appointmentDt: '',
    callBackDt: '',
    leadAmount: '',
    status: 'Converted',
    transactionId: '',
    receiptImage: '',
  });
  const [savingDisp, setSavingDisp] = useState(false);

  useEffect(() => {
    if (isAdmin) {
      api.get('/users').then((res) => {
        setAgents((res.data || []).filter((u) => u.role === 'agent'));
      }).catch(() => {});
    } else if (user?.role === 'tl') {
      api.get('/users/my-agents').then((res) => {
        setAgents(res.data || []);
      }).catch(() => {});
    }
  }, [isAdmin, user]);

  const trimmed = search.trim();
  const isPhoneLike = /^[0-9\s+\-()]+$/.test(trimmed);
  const digitCount = (trimmed.match(/\d/g) || []).length;
  const isShortPhone = isAgent && isPhoneLike && digitCount > 0 && digitCount < 5;

  const fetchContacts = useCallback(async () => {
    if ((isAdmin || isAgent) && !selectedAgent && (!trimmed || isShortPhone)) {
      setContacts([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: '1', limit: '50' });
      if (selectedAgent) params.append('agentId', selectedAgent);
      if (trimmed) params.append('search', trimmed);
      const res = await api.get(`/contacts?${params.toString()}`);
      setContacts(res.data?.contacts || (Array.isArray(res.data) ? res.data : []));
    } catch {
      // Keep previous list on transient error
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isAgent, selectedAgent, trimmed, isShortPhone]);

  useEffect(() => {
    const t = setTimeout(fetchContacts, 300);
    return () => clearTimeout(t);
  }, [fetchContacts]);

  useEffect(() => {
    if (!socket) return;
    const h = () => fetchContacts();
    ['contacts_updated', 'batch_uploaded'].forEach((e) => socket.on(e, h));
    return () => ['contacts_updated', 'batch_uploaded'].forEach((e) => socket.off(e, h));
  }, [socket, fetchContacts]);

  const handleRequeue = async (id) => {
    try {
      await api.post(`/contacts/${id}/requeue`);
      if (onOpenWorkflow) onOpenWorkflow(id);
      else Alert.alert('Queued', 'Contact moved to calling queue.');
    } catch {
      Alert.alert('Error', 'Unable to requeue contact.');
    }
  };

  const fetchCustomer360 = useCallback(async (phone) => {
    if (!phone) {
      setCustomer360(null);
      return;
    }
    setLoading360(true);
    try {
      const res = await api.get(`/contacts/customer-360/${encodeURIComponent(phone)}`);
      setCustomer360(res.data);
    } catch {
      setCustomer360(null);
    } finally {
      setLoading360(false);
    }
  }, []);

  const openDispositionModal = useCallback((contact) => {
    const phone = getContactPhone(contact?.fields);
    setEditingContact(contact);
    setDispForm({
      disposition: contact.disposition || '',
      remarks: '',
      appointmentDt: contact.appointmentDt ? new Date(contact.appointmentDt).toISOString() : '',
      callBackDt: contact.callBackDt ? new Date(contact.callBackDt).toISOString() : '',
      leadAmount: contact.leadAmount ? String(contact.leadAmount) : '',
      status: contact.status || 'Converted',
      transactionId: contact.transactionId || '',
      receiptImage: '',
    });
    fetchCustomer360(phone);
  }, [fetchCustomer360]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && pendingDialContactRef.current) {
        const contactToDispose = pendingDialContactRef.current;
        pendingDialContactRef.current = null;
        openDispositionModal(contactToDispose);
      }
    });
    return () => sub.remove();
  }, [openDispositionModal]);

  const handleCallContact = async (contact, phone) => {
    if (!phone) {
      Alert.alert('No Phone Number', 'This contact does not have a phone number.');
      return;
    }
    pendingDialContactRef.current = contact;
    dialLaunchedAtRef.current = Date.now();
    // Open disposition window immediately so when returning from dialer (or if OS keeps app visible), it is ready
    openDispositionModal(contact);
    await openDialer(phone);
  };

  const handleReceiptScan = async (useCamera) => {
    const picked = await pickAndExtractReceipt(useCamera);
    if (!picked) return;
    setDispForm((p) => ({ ...p, receiptImage: picked.base64DataUrl }));
    setScanningReceipt(true);
    try {
      const res = await api.post('/leads/extract-transaction', { imageBase64: picked.base64DataUrl });
      if (res.data?.success && res.data.transactionId && res.data.transactionId !== 'NOT_FOUND') {
        setDispForm((p) => ({
          ...p,
          disposition: 'Lead',
          status: 'Converted',
          transactionId: res.data.transactionId,
          leadAmount: res.data.amount ? String(res.data.amount) : p.leadAmount,
          remarks: p.remarks || `[Auto-converted via receipt scan] Transaction ID: ${res.data.transactionId}`,
        }));
        Alert.alert('UTR Detected', `Transaction ID: ${res.data.transactionId}`);
      } else {
        Alert.alert('Receipt Attached', 'Enter Transaction ID manually.');
      }
    } catch {
      Alert.alert('Receipt Attached', 'OCR unavailable. Please enter Transaction ID manually.');
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleSaveDisposition = async () => {
    if (!editingContact || !dispForm.disposition) {
      return Alert.alert('Required', 'Please select a disposition.');
    }
    const now = new Date();
    if (!dispForm.remarks.trim()) {
      return Alert.alert('Required', 'Remarks are mandatory.');
    }
    if (dispForm.disposition === 'CallBack') {
      if (!dispForm.callBackDt) return Alert.alert('Required', 'Callback Date & Time is required.');
      if (new Date(dispForm.callBackDt) < now) return Alert.alert('Invalid Date', 'Callback cannot be in the past.');
    }
    if (dispForm.disposition === 'Appointment') {
      if (!dispForm.appointmentDt) return Alert.alert('Required', 'Appointment Date & Time is required.');
      if (new Date(dispForm.appointmentDt) < now) return Alert.alert('Invalid Date', 'Appointment cannot be in the past.');
    }
    if (dispForm.disposition === 'Lead') {
      if (!dispForm.leadAmount || !dispForm.status) return Alert.alert('Required', 'Lead Amount and Status are required.');
      if (dispForm.status === 'Converted' && !dispForm.transactionId.trim()) {
        return Alert.alert('Required', 'Transaction ID / UTR is required for Converted leads.');
      }
      if (dispForm.status === 'Call Back') {
        if (!dispForm.callBackDt) return Alert.alert('Required', 'Callback Date & Time is required.');
        if (new Date(dispForm.callBackDt) < now) return Alert.alert('Invalid Date', 'Callback cannot be in the past.');
      }
    }

    const id = editingContact._id || editingContact.id;
    const payload = {
      ...dispForm,
      callSource: 'contacts',
      ...(dispForm.leadAmount ? { leadAmount: parseFloat(dispForm.leadAmount) } : {}),
    };

    setSavingDisp(true);
    try {
      if (dispForm.disposition === 'CallBack') {
        const chk = await api.get(`/contacts/${id}/check-callback`).catch(() => ({ data: { exists: false } }));
        if (chk.data?.exists) {
          const existing = chk.data.callback;
          setSavingDisp(false);
          Alert.alert(
            'Existing Callback Found',
            `Scheduled for ${formatDateTime(existing.callBackDt)}.`,
            [
              {
                text: 'Edit Existing',
                onPress: async () => {
                  setSavingDisp(true);
                  try {
                    await api.put(`/leads/callbacks/${existing._id}`, {
                      callBackDt: payload.callBackDt,
                      remarks: payload.remarks,
                    });
                    setEditingContact(null);
                    setCustomer360(null);
                    fetchContacts();
                  } catch (e) {
                    Alert.alert('Error', e.response?.data?.error || 'Failed to update callback.');
                  } finally {
                    setSavingDisp(false);
                  }
                },
              },
              {
                text: 'Create New',
                onPress: async () => {
                  setSavingDisp(true);
                  try {
                    await api.post(`/contacts/${id}/dispose`, payload);
                    setEditingContact(null);
                    setCustomer360(null);
                    fetchContacts();
                  } catch (e) {
                    Alert.alert('Error', e.response?.data?.error || 'Failed to dispose.');
                  } finally {
                    setSavingDisp(false);
                  }
                },
              },
            ]
          );
          return;
        }
      }

      await api.post(`/contacts/${id}/dispose`, payload);
      setEditingContact(null);
      setCustomer360(null);
      pendingDialContactRef.current = null;
      fetchContacts();
      Alert.alert('Saved', 'Contact disposed, Queue 360 & daily call count updated.');
    } catch (err) {
      Alert.alert('Update Error', err.response?.data?.error || 'Failed to update disposition.');
    } finally {
      setSavingDisp(false);
    }
  };

  const handleDelete = (id) => {
    Alert.alert('Delete Contact', 'Remove this contact?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/contacts/${id}`);
            fetchContacts();
          } catch {
            Alert.alert('Error', 'Delete failed.');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={contacts}
        keyExtractor={(item) => item._id || item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchContacts} />}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 10 }}>
            <View style={styles.searchWrap}>
              <Search size={16} color={COLORS.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={isAgent ? 'Search name or min 5 phone digits...' : 'Search name, phone, batch...'}
                placeholderTextColor="#94a3b8"
                style={styles.searchInput}
              />
            </View>

            {agents.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <TouchableOpacity
                  onPress={() => setSelectedAgent('')}
                  style={[styles.pill, !selectedAgent && styles.pillActive]}
                >
                  <Text style={[styles.pillText, !selectedAgent && styles.pillTextActive]}>All Agents</Text>
                </TouchableOpacity>
                {agents.map((a) => {
                  const aid = a._id || a.id;
                  const active = selectedAgent === aid;
                  return (
                    <TouchableOpacity
                      key={aid}
                      onPress={() => setSelectedAgent(aid)}
                      style={[styles.pill, active && styles.pillActive]}
                    >
                      <Text style={[styles.pillText, active && styles.pillTextActive]}>{a.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonCardList count={5} />
          ) : (
            <EmptyState
              icon={Database}
              title={
                isShortPhone
                  ? 'Enter at least 5 digits'
                  : (isAdmin || isAgent) && !selectedAgent && !trimmed
                  ? 'Search or Filter Contacts'
                  : 'No Matching Contacts'
              }
              subtitle={
                isAgent
                  ? 'For privacy, search by customer name or at least 5 phone digits.'
                  : 'Enter a search query or choose an agent filter above.'
              }
            />
          )
        }
        renderItem={({ item }) => {
          const id = item._id || item.id;
          const name = getContactName(item.fields);
          const phone = getContactPhone(item.fields);

          return (
            <GlassCard style={styles.card}>
              <View style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{name}</Text>
                  <Text style={styles.sub}>{phone || 'No Phone'} • {item.agentName || 'Unassigned'}</Text>
                </View>
                <Badge
                  label={item.disposition || 'Pending'}
                  color={item.disposition ? COLORS.primary : COLORS.warning}
                  bg={item.disposition ? COLORS.primaryLight : COLORS.warningLight}
                />
              </View>
              <View style={styles.actionsRow}>
                {!!phone && (
                  <>
                    {canCallAndDispose && (
                      <TouchableOpacity onPress={() => handleCallContact(item, phone)} style={[styles.actionBtn, { backgroundColor: COLORS.successLight }]}>
                        <PhoneCall size={14} color={COLORS.success} />
                        <Text style={[styles.actionTxt, { color: COLORS.success }]}>Call</Text>
                      </TouchableOpacity>
                    )}
                    {canWhatsApp && (
                      <TouchableOpacity
                        onPress={() => openWhatsApp(phone, { name, amount: item.leadAmount, fields: item.fields })}
                        style={styles.actionBtn}
                      >
                        <MessageCircle size={14} color="#16a34a" />
                        <Text style={[styles.actionTxt, { color: '#16a34a' }]}>WhatsApp</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
                {canCallAndDispose && (
                  <TouchableOpacity onPress={() => openDispositionModal(item)} style={[styles.actionBtn, { backgroundColor: COLORS.primaryLight }]}>
                    <Edit3 size={13} color={COLORS.primary} />
                    <Text style={[styles.actionTxt, { color: COLORS.primary }]}>Dispose</Text>
                  </TouchableOpacity>
                )}
                {isAgent && (
                  <TouchableOpacity onPress={() => handleRequeue(id)} style={styles.actionBtn}>
                    <RotateCw size={14} color={COLORS.primary} />
                    <Text style={[styles.actionTxt, { color: COLORS.primary }]}>Queue</Text>
                  </TouchableOpacity>
                )}
                {isAdmin && (
                  <TouchableOpacity onPress={() => handleDelete(id)} style={styles.actionBtn}>
                    <Trash2 size={14} color={COLORS.danger} />
                    <Text style={[styles.actionTxt, { color: COLORS.danger }]}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            </GlassCard>
          );
        }}
      />

      <Modal visible={!!editingContact} transparent animationType="slide" onRequestClose={() => { setEditingContact(null); setCustomer360(null); }}>
        <KeyboardSafeModalSheet overlayStyle={styles.modalOverlay} sheetStyle={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Call & Dispose Contact</Text>
              {!!editingContact && (
                <Text style={styles.modalSub}>
                  {getContactName(editingContact.fields)} • {getContactPhone(editingContact.fields) || 'No Phone'}
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={() => { setEditingContact(null); setCustomer360(null); }}><X size={20} color={COLORS.textMuted} /></TouchableOpacity>
          </View>
          <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
            {!!editingContact && !!getContactPhone(editingContact.fields) && (
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                <TouchableOpacity
                  onPress={() => openDialer(getContactPhone(editingContact.fields))}
                  style={[styles.actionBtn, { flex: 1, justifyContent: 'center', backgroundColor: COLORS.success, paddingVertical: 9 }]}
                >
                  <PhoneCall size={14} color="#fff" />
                  <Text style={[styles.actionTxt, { color: '#fff' }]}>Call Dialer</Text>
                </TouchableOpacity>
                {canWhatsApp && (
                  <TouchableOpacity
                    onPress={() => openWhatsApp(getContactPhone(editingContact.fields), {
                      name: getContactName(editingContact.fields),
                      amount: editingContact.leadAmount,
                      fields: editingContact.fields,
                    })}
                    style={[styles.actionBtn, { flex: 1, justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 9 }]}
                  >
                    <MessageCircle size={14} color="#fff" />
                    <Text style={[styles.actionTxt, { color: '#fff' }]}>WhatsApp</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <Text style={styles.modalLabel}>SELECT DISPOSITION *</Text>
            <View style={styles.chipGrid}>
              {DISPOSITIONS.map((d) => {
                const active = dispForm.disposition === d.key;
                return (
                  <TouchableOpacity
                    key={d.key}
                    onPress={() => setDispForm((p) => ({ ...p, disposition: d.key }))}
                    style={[styles.chip, active && { backgroundColor: d.color, borderColor: d.color }]}
                  >
                    <Text style={[styles.chipText, active && { color: '#fff' }]}>{d.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {dispForm.disposition === 'CallBack' && (
              <>
                <Text style={styles.modalLabel}>CALLBACK DATE & TIME *</Text>
                <DateTimeField
                  value={dispForm.callBackDt}
                  onChange={(v) => setDispForm((p) => ({ ...p, callBackDt: v }))}
                  minimumDate={new Date()}
                  placeholder="Pick callback date & time"
                />
              </>
            )}

            {dispForm.disposition === 'Appointment' && (
              <>
                <Text style={styles.modalLabel}>APPOINTMENT DATE & TIME *</Text>
                <DateTimeField
                  value={dispForm.appointmentDt}
                  onChange={(v) => setDispForm((p) => ({ ...p, appointmentDt: v }))}
                  minimumDate={new Date()}
                  placeholder="Pick appointment date & time"
                />
              </>
            )}

            {dispForm.disposition === 'Lead' && (
              <>
                <Text style={styles.modalLabel}>SCAN PAYMENT RECEIPT (OPTIONAL)</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <TouchableOpacity onPress={() => handleReceiptScan(true)} disabled={scanningReceipt} style={[styles.actionBtn, { flex: 1, justifyContent: 'center', paddingVertical: 9 }]}>
                    <Camera size={14} color={COLORS.primary} />
                    <Text style={[styles.actionTxt, { color: COLORS.primary }]}>{scanningReceipt ? 'Scanning...' : 'Camera'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleReceiptScan(false)} disabled={scanningReceipt} style={[styles.actionBtn, { flex: 1, justifyContent: 'center', paddingVertical: 9 }]}>
                    <ImageIcon size={14} color={COLORS.violet} />
                    <Text style={[styles.actionTxt, { color: COLORS.violet }]}>Gallery</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.modalLabel}>LEAD AMOUNT (₹) *</Text>
                <TextInput
                  keyboardType="numeric"
                  value={dispForm.leadAmount}
                  onChangeText={(v) => setDispForm((p) => ({ ...p, leadAmount: v }))}
                  placeholder="Amount"
                  placeholderTextColor="#94a3b8"
                  style={styles.modalInput}
                />
                <Text style={styles.modalLabel}>LEAD STATUS *</Text>
                <View style={styles.chipGrid}>
                  {LEAD_STATUS_OPTIONS.map((st) => (
                    <TouchableOpacity
                      key={st}
                      onPress={() => setDispForm((p) => ({ ...p, status: st }))}
                      style={[styles.chip, dispForm.status === st && { backgroundColor: COLORS.primary, borderColor: COLORS.primary }]}
                    >
                      <Text style={[styles.chipText, dispForm.status === st && { color: '#fff' }]}>{st}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {dispForm.status === 'Converted' && (
                  <>
                    <Text style={styles.modalLabel}>TRANSACTION ID / UTR *</Text>
                    <TextInput
                      value={dispForm.transactionId}
                      onChangeText={(v) => setDispForm((p) => ({ ...p, transactionId: v }))}
                      placeholder="UTR / Reference"
                      placeholderTextColor="#94a3b8"
                      style={styles.modalInput}
                    />
                  </>
                )}
                {dispForm.status === 'Call Back' && (
                  <>
                    <Text style={styles.modalLabel}>CALLBACK DATE & TIME *</Text>
                    <DateTimeField
                      value={dispForm.callBackDt}
                      onChange={(v) => setDispForm((p) => ({ ...p, callBackDt: v }))}
                      minimumDate={new Date()}
                      placeholder="Pick callback date & time"
                    />
                  </>
                )}
              </>
            )}

            <Text style={styles.modalLabel}>REMARKS *</Text>
            <TextInput
              multiline
              numberOfLines={3}
              value={dispForm.remarks}
              onChangeText={(v) => setDispForm((p) => ({ ...p, remarks: v }))}
              placeholder="Enter call notes..."
              placeholderTextColor="#94a3b8"
              style={[styles.modalInput, { height: 78, textAlignVertical: 'top', paddingTop: 10 }]}
            />
            <GradientButton title="Save Disposition" onPress={handleSaveDisposition} loading={savingDisp} />

            {/* Customer 360 Timeline Preview */}
            <View style={{ marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <TrendingUp size={15} color={COLORS.primary} />
                <Text style={[styles.modalLabel, { marginTop: 0, marginBottom: 0 }]}>CUSTOMER 360 TIMELINE</Text>
              </View>
              {loading360 ? (
                <SkeletonCustomer360 />
              ) : !customer360 ? (
                <Text style={{ fontSize: 12, color: COLORS.textMuted }}>No Customer 360 history found.</Text>
              ) : (
                <View style={{ gap: 8, paddingBottom: 10 }}>
                  {customer360.hasConvertedLead && (
                    <View style={{ padding: 10, borderRadius: 10, backgroundColor: 'rgba(16,185,129,0.12)' }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#059669' }}>
                        Converted Lead History ({customer360.convertedLeads?.length || 1}) • {formatCurrency(customer360.convertedLeads?.[0]?.leadAmount || 0)}
                      </Text>
                    </View>
                  )}
                  {(customer360.timeline || []).slice(0, 6).map((entry, idx) => (
                    <View key={idx} style={{ padding: 9, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.primary }}>
                        {entry.label || 'Note'} {entry.agent ? `by ${entry.agent}` : ''} {entry.date ? `• ${formatDateTime(entry.date)}` : ''}
                      </Text>
                      {!!entry.content && <Text style={{ fontSize: 12, color: COLORS.textPrimary, marginTop: 2 }}>{entry.content}</Text>}
                    </View>
                  ))}
                  {!(customer360.timeline || []).length && (
                    <Text style={{ fontSize: 12, color: COLORS.textMuted }}>No past remarks yet.</Text>
                  )}
                </View>
              )}
            </View>
          </KeyboardSafeScrollView>
        </KeyboardSafeModalSheet>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgBase },
  listContent: { padding: 14, paddingBottom: 32 },
  searchWrap: {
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
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.borderSlate,
    marginRight: 6,
  },
  pillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  pillTextActive: { color: '#fff' },
  card: { marginBottom: 10, gap: 10 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
  },
  actionTxt: { fontSize: 12, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '86%', padding: 18 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  modalSub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  modalLabel: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 6, marginTop: 6 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  modalInput: {
    height: 42,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
});

export default ContactsScreen;
