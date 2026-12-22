import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  StyleSheet,
} from 'react-native';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { COLORS, DISPOSITIONS, LEAD_STATUS_OPTIONS } from '../theme';
import {
  GradientButton,
  SkeletonCustomer360,
  getContactName,
  getContactPhone,
  openDialer,
  openWhatsApp,
  formatDateTime,
  formatCurrency,
} from './UI';
import DateTimeField from './DateTimeField';
import { KeyboardSafeModalSheet, KeyboardSafeScrollView } from './KeyboardSafe';
import { pickAndExtractReceipt } from './ReceiptModals';
import {
  PhoneCall,
  MessageCircle,
  X,
  Camera,
  Image as ImageIcon,
  TrendingUp,
  AlertCircle,
} from 'lucide-react-native';

const INITIAL_FORM = {
  disposition: '',
  remarks: '',
  appointmentDt: '',
  callBackDt: '',
  leadAmount: '',
  status: 'Converted',
  transactionId: '',
  receiptImage: '',
};

const CallDispositionModal = ({
  visible,
  contact,
  onClose,
  onDisposed,
  required = false,
  callSource = 'workflow',
}) => {
  const { user, hasFeature } = useAuth();
  const [form, setForm] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [customer360, setCustomer360] = useState(null);
  const [loading360, setLoading360] = useState(false);

  const canWhatsApp = user?.role === 'superadmin' || hasFeature('whatsappMessaging');
  const cbPolicy = user?.featureConfig?.behavior?.callbackPolicy || 'default';

  const contactId = contact?.contactId || contact?._id || contact?.id;
  const contactName = getContactName(contact?.fields);
  const contactPhone = getContactPhone(contact?.fields);

  useEffect(() => {
    if (!visible || !contact) {
      setForm(INITIAL_FORM);
      setCustomer360(null);
      return;
    }
    setForm({
      disposition: '',
      remarks: '',
      appointmentDt: contact.appointmentDt ? new Date(contact.appointmentDt).toISOString() : '',
      callBackDt: contact.callBackDt ? new Date(contact.callBackDt).toISOString() : '',
      leadAmount: contact.leadAmount ? String(contact.leadAmount) : '',
      status: contact.status || 'Converted',
      transactionId: contact.transactionId || '',
      receiptImage: '',
    });

    if (contactPhone) {
      setLoading360(true);
      api
        .get(`/contacts/customer-360/${encodeURIComponent(contactPhone)}`)
        .then((res) => setCustomer360(res.data))
        .catch(() => setCustomer360(null))
        .finally(() => setLoading360(false));
    } else {
      setCustomer360(null);
    }
  }, [visible, contact, contactPhone]);

  const handleReceiptScan = async (useCamera) => {
    const picked = await pickAndExtractReceipt(useCamera);
    if (!picked) return;
    setForm((p) => ({ ...p, receiptImage: picked.base64DataUrl }));
    setScanningReceipt(true);
    try {
      const res = await api.post('/leads/extract-transaction', { imageBase64: picked.base64DataUrl });
      if (res.data?.success && res.data.transactionId && res.data.transactionId !== 'NOT_FOUND') {
        setForm((p) => ({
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

  const handleSave = async () => {
    if (!contactId || !form.disposition) {
      return Alert.alert('Required', 'Please select a disposition.');
    }
    const now = new Date();
    if (!form.remarks.trim()) {
      return Alert.alert('Required', 'Remarks are mandatory.');
    }
    if (form.disposition === 'CallBack') {
      if (!form.callBackDt) return Alert.alert('Required', 'Callback Date & Time is required.');
      if (new Date(form.callBackDt) < now) return Alert.alert('Invalid Date', 'Callback cannot be in the past.');
    }
    if (form.disposition === 'Appointment') {
      if (!form.appointmentDt) return Alert.alert('Required', 'Appointment Date & Time is required.');
      if (new Date(form.appointmentDt) < now) return Alert.alert('Invalid Date', 'Appointment cannot be in the past.');
    }
    if (form.disposition === 'Lead') {
      if (!form.leadAmount || !form.status) return Alert.alert('Required', 'Lead Amount and Status are required.');
      if (form.status === 'Converted' && !form.transactionId.trim()) {
        return Alert.alert('Required', 'Transaction ID / UTR is required for Converted leads.');
      }
      if (form.status === 'Call Back') {
        if (!form.callBackDt) return Alert.alert('Required', 'Callback Date & Time is required.');
        if (new Date(form.callBackDt) < now) return Alert.alert('Invalid Date', 'Callback cannot be in the past.');
      }
    }

    const payload = {
      ...form,
      callSource,
      ...(form.leadAmount ? { leadAmount: parseFloat(form.leadAmount) } : {}),
    };

    setSaving(true);
    try {
      // If policy is NOT delete_on_call_or_workflow, keep existing callback edit prompt
      if (form.disposition === 'CallBack' && cbPolicy !== 'delete_on_call_or_workflow') {
        const chk = await api.get(`/contacts/${contactId}/check-callback`).catch(() => ({ data: { exists: false } }));
        if (chk.data?.exists) {
          const existing = chk.data.callback;
          setSaving(false);
          Alert.alert(
            'Existing Callback Found',
            `Scheduled for ${formatDateTime(existing.callBackDt)}.`,
            [
              {
                text: 'Edit Existing',
                onPress: async () => {
                  setSaving(true);
                  try {
                    await api.put(`/leads/callbacks/${existing._id}`, {
                      callBackDt: payload.callBackDt,
                      remarks: payload.remarks,
                    });
                    if (onDisposed) onDisposed({ updatedExistingCallback: true });
                  } catch (e) {
                    Alert.alert('Error', e.response?.data?.error || 'Failed to update callback.');
                  } finally {
                    setSaving(false);
                  }
                },
              },
              {
                text: 'Create New',
                onPress: async () => {
                  setSaving(true);
                  try {
                    const r = await api.post(`/contacts/${contactId}/dispose`, payload);
                    if (onDisposed) onDisposed(r.data);
                  } catch (e) {
                    Alert.alert('Error', e.response?.data?.error || 'Failed to dispose.');
                  } finally {
                    setSaving(false);
                  }
                },
              },
            ]
          );
          return;
        }
      }

      const res = await api.post(`/contacts/${contactId}/dispose`, payload);
      setForm(INITIAL_FORM);
      if (onDisposed) onDisposed(res.data);
    } catch (err) {
      Alert.alert('Update Error', err.response?.data?.error || 'Failed to update disposition.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={Boolean(visible && contact)}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!required && !saving && onClose) onClose();
      }}
    >
      <KeyboardSafeModalSheet overlayStyle={styles.overlay} sheetStyle={styles.sheet}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{required ? 'Required Call Disposition' : 'Dispose Call'}</Text>
            {!!contact && (
              <Text style={styles.sub} numberOfLines={1}>
                {contactName} {contactPhone ? `• ${contactPhone}` : ''}
              </Text>
            )}
          </View>
          {!required && (
            <TouchableOpacity onPress={onClose} disabled={saving}>
              <X size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
          {required && (
            <View style={styles.requiredBanner}>
              <AlertCircle size={15} color="#b45309" />
              <Text style={styles.requiredTxt}>
                Disposition is required after this call. Submit below to continue (selecting Call Back will create a new callback).
              </Text>
            </View>
          )}

          {!!contactPhone && (
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <TouchableOpacity
                onPress={() => openDialer(contactPhone)}
                style={[styles.actionBtn, { flex: 1, justifyContent: 'center', backgroundColor: COLORS.success, paddingVertical: 9 }]}
              >
                <PhoneCall size={14} color="#fff" />
                <Text style={[styles.actionTxt, { color: '#fff' }]}>Call Dialer</Text>
              </TouchableOpacity>
              {canWhatsApp && (
                <TouchableOpacity
                  onPress={() => openWhatsApp(contactPhone, { name: contactName, amount: contact?.leadAmount, fields: contact?.fields })}
                  style={[styles.actionBtn, { flex: 1, justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 9 }]}
                >
                  <MessageCircle size={14} color="#fff" />
                  <Text style={[styles.actionTxt, { color: '#fff' }]}>WhatsApp</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <Text style={styles.label}>SELECT DISPOSITION *</Text>
          <View style={styles.chipGrid}>
            {DISPOSITIONS.map((d) => {
              const active = form.disposition === d.key;
              return (
                <TouchableOpacity
                  key={d.key}
                  onPress={() => setForm((p) => ({ ...p, disposition: d.key }))}
                  style={[styles.chip, active && { backgroundColor: d.color, borderColor: d.color }]}
                >
                  <Text style={[styles.chipText, active && { color: '#fff' }]}>{d.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {form.disposition === 'CallBack' && (
            <>
              <Text style={styles.label}>CALLBACK DATE & TIME *</Text>
              <DateTimeField
                value={form.callBackDt}
                onChange={(v) => setForm((p) => ({ ...p, callBackDt: v }))}
                minimumDate={new Date()}
                placeholder="Pick callback date & time"
              />
            </>
          )}

          {form.disposition === 'Appointment' && (
            <>
              <Text style={styles.label}>APPOINTMENT DATE & TIME *</Text>
              <DateTimeField
                value={form.appointmentDt}
                onChange={(v) => setForm((p) => ({ ...p, appointmentDt: v }))}
                minimumDate={new Date()}
                placeholder="Pick appointment date & time"
              />
            </>
          )}

          {form.disposition === 'Lead' && (
            <>
              <Text style={styles.label}>SCAN PAYMENT RECEIPT (OPTIONAL)</Text>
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

              <Text style={styles.label}>LEAD AMOUNT (₹) *</Text>
              <TextInput
                keyboardType="numeric"
                value={form.leadAmount}
                onChangeText={(v) => setForm((p) => ({ ...p, leadAmount: v }))}
                placeholder="Amount"
                placeholderTextColor="#94a3b8"
                style={styles.input}
              />

              <Text style={styles.label}>LEAD STATUS *</Text>
              <View style={styles.chipGrid}>
                {LEAD_STATUS_OPTIONS.map((st) => (
                  <TouchableOpacity
                    key={st}
                    onPress={() => setForm((p) => ({ ...p, status: st }))}
                    style={[styles.chip, form.status === st && { backgroundColor: COLORS.primary, borderColor: COLORS.primary }]}
                  >
                    <Text style={[styles.chipText, form.status === st && { color: '#fff' }]}>{st}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {form.status === 'Converted' && (
                <>
                  <Text style={styles.label}>TRANSACTION ID / UTR *</Text>
                  <TextInput
                    value={form.transactionId}
                    onChangeText={(v) => setForm((p) => ({ ...p, transactionId: v }))}
                    placeholder="UTR / Reference"
                    placeholderTextColor="#94a3b8"
                    style={styles.input}
                  />
                </>
              )}

              {form.status === 'Call Back' && (
                <>
                  <Text style={styles.label}>CALLBACK DATE & TIME *</Text>
                  <DateTimeField
                    value={form.callBackDt}
                    onChange={(v) => setForm((p) => ({ ...p, callBackDt: v }))}
                    minimumDate={new Date()}
                    placeholder="Pick callback date & time"
                  />
                </>
              )}
            </>
          )}

          <Text style={styles.label}>REMARKS *</Text>
          <TextInput
            multiline
            numberOfLines={3}
            value={form.remarks}
            onChangeText={(v) => setForm((p) => ({ ...p, remarks: v }))}
            placeholder="Enter call notes..."
            placeholderTextColor="#94a3b8"
            style={[styles.input, { height: 78, textAlignVertical: 'top', paddingTop: 10 }]}
          />
          <GradientButton title="Save Disposition" onPress={handleSave} loading={saving} />

          {/* Customer 360 Preview */}
          <View style={styles.c360Section}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <TrendingUp size={15} color={COLORS.primary} />
              <Text style={[styles.label, { marginTop: 0, marginBottom: 0 }]}>CUSTOMER 360 TIMELINE</Text>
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
                  <View key={idx} style={styles.c360Item}>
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
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '90%', padding: 18 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  requiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  requiredTxt: { flex: 1, fontSize: 12, fontWeight: '700', color: '#92400e', lineHeight: 17 },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 6, marginTop: 6 },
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
  input: {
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
  c360Section: { marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  c360Item: { padding: 9, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
});

export default CallDispositionModal;
