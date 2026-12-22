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
  StyleSheet,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../services/api';
import { COLORS } from '../theme';
import { GlassCard, Badge, GradientButton, EmptyState, SkeletonCardList } from '../components/UI';
import { KeyboardSafeModalSheet, KeyboardSafeScrollView } from '../components/KeyboardSafe';
import { MessageCircle, Plus, Search, Edit2, Trash2, X } from 'lucide-react-native';

const CATEGORIES = ['General', 'Follow-up', 'Appointment', 'Receipt / Payment', 'Greeting', 'Offer'];
const PLACEHOLDERS = ['{{name}}', '{{phone}}', '{{agent}}', '{{amount}}'];

const WhatsappTemplatesScreen = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const isSuperAdmin = user?.role === 'superadmin';

  const [templates, setTemplates] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [companyFilter, setCompanyFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'General',
    content: '',
    isActive: true,
    adminId: '',
  });

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ includeInactive: 'true' });
      if (isSuperAdmin && companyFilter !== 'all') params.append('adminId', companyFilter);
      const res = await api.get(`/whatsapp-templates?${params.toString()}`);
      setTemplates(res.data || []);
    } catch {
      // Keep previous list
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, companyFilter]);

  useEffect(() => {
    if (isSuperAdmin) {
      api.get('/reports/companies').then((r) => setCompanies(r.data || [])).catch(() => {});
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  useEffect(() => {
    if (!socket) return;
    const h = () => fetchTemplates();
    socket.on('whatsapp_templates_updated', h);
    return () => socket.off('whatsapp_templates_updated', h);
  }, [socket, fetchTemplates]);

  const openModal = (tpl = null) => {
    if (tpl) {
      setEditing(tpl);
      setForm({
        name: tpl.name || '',
        category: tpl.category || 'General',
        content: tpl.content || '',
        isActive: tpl.isActive !== false,
        adminId: tpl.adminId || '',
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        category: 'General',
        content: '',
        isActive: true,
        adminId: isSuperAdmin && companyFilter !== 'all' ? companyFilter : '',
      });
    }
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.content.trim()) {
      return Alert.alert('Required', 'Template name and message content are required.');
    }
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/whatsapp-templates/${editing.id || editing._id}`, {
          name: form.name,
          category: form.category,
          content: form.content,
          isActive: form.isActive,
        });
      } else {
        await api.post('/whatsapp-templates', form);
      }
      setModalOpen(false);
      fetchTemplates();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.error || 'Could not save template.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (tpl) => {
    Alert.alert('Delete Template', `Delete "${tpl.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/whatsapp-templates/${tpl.id || tpl._id}`);
            fetchTemplates();
          } catch (err) {
            Alert.alert('Error', err.response?.data?.error || 'Delete failed.');
          }
        },
      },
    ]);
  };

  const filtered = templates.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (t.name || '').toLowerCase().includes(q) ||
      (t.category || '').toLowerCase().includes(q) ||
      (t.content || '').toLowerCase().includes(q)
    );
  });

  return (
    <View style={styles.container}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id || item._id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchTemplates} />}
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 10 }}>
            <View style={styles.searchRow}>
              <View style={styles.searchWrap}>
                <Search size={16} color={COLORS.textMuted} style={{ marginRight: 8 }} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search WhatsApp templates..."
                  placeholderTextColor="#94a3b8"
                  style={styles.searchInput}
                />
              </View>
              <TouchableOpacity onPress={() => openModal()} style={styles.addBtn}>
                <Plus size={20} color="#fff" />
              </TouchableOpacity>
            </View>

            {isSuperAdmin && companies.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <TouchableOpacity
                  onPress={() => setCompanyFilter('all')}
                  style={[styles.pill, companyFilter === 'all' && styles.pillActive]}
                >
                  <Text style={[styles.pillTxt, companyFilter === 'all' && styles.pillTxtActive]}>All Companies</Text>
                </TouchableOpacity>
                {companies.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => setCompanyFilter(c.id)}
                    style={[styles.pill, companyFilter === c.id && styles.pillActive]}
                  >
                    <Text style={[styles.pillTxt, companyFilter === c.id && styles.pillTxtActive]}>{c.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonCardList count={4} />
          ) : (
            <EmptyState
              icon={MessageCircle}
              title="No WhatsApp Templates"
              subtitle="Tap + above to create a reusable WhatsApp template for your agents."
            />
          )
        }
        renderItem={({ item }) => {
          const active = item.isActive !== false;
          return (
            <GlassCard style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    <Badge label={item.category || 'General'} color={COLORS.primary} bg={COLORS.primaryLight} />
                    <Badge
                      label={active ? 'Active' : 'Inactive'}
                      color={active ? COLORS.success : COLORS.danger}
                      bg={active ? COLORS.successLight : COLORS.dangerLight}
                    />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity onPress={() => openModal(item)} style={styles.iconBtn}>
                    <Edit2 size={15} color={COLORS.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDelete(item)} style={[styles.iconBtn, { backgroundColor: COLORS.dangerLight }]}>
                    <Trash2 size={15} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              </View>
              <Text style={styles.cardContent}>{item.content}</Text>
            </GlassCard>
          );
        }}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardSafeModalSheet overlayStyle={styles.modalOverlay} sheetStyle={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{editing ? 'Edit Template' : 'New WhatsApp Template'}</Text>
            <TouchableOpacity onPress={() => setModalOpen(false)}><X size={20} color={COLORS.textMuted} /></TouchableOpacity>
          </View>
          <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>TEMPLATE NAME *</Text>
            <TextInput
              value={form.name}
              onChangeText={(v) => setForm((p) => ({ ...p, name: v }))}
              placeholder="e.g., Callback Reminder"
              placeholderTextColor="#94a3b8"
              style={styles.input}
            />

            <Text style={styles.label}>CATEGORY</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }} contentContainerStyle={{ gap: 6 }}>
              {CATEGORIES.map((cat) => (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setForm((p) => ({ ...p, category: cat }))}
                  style={[styles.pill, form.category === cat && styles.pillActive]}
                >
                  <Text style={[styles.pillTxt, form.category === cat && styles.pillTxtActive]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.label}>INSERT VARIABLE</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {PLACEHOLDERS.map((tok) => (
                <TouchableOpacity
                  key={tok}
                  onPress={() => setForm((p) => ({ ...p, content: p.content ? `${p.content} ${tok}` : tok }))}
                  style={styles.tokenChip}
                >
                  <Text style={styles.tokenTxt}>+ {tok}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>MESSAGE CONTENT *</Text>
            <TextInput
              multiline
              numberOfLines={5}
              value={form.content}
              onChangeText={(v) => setForm((p) => ({ ...p, content: v }))}
              placeholder="Hello {{name}}, following up on your request..."
              placeholderTextColor="#94a3b8"
              style={[styles.input, { height: 115, textAlignVertical: 'top', paddingTop: 10 }]}
            />

            <GradientButton
              title={editing ? 'Update Template' : 'Create Template'}
              onPress={handleSave}
              loading={saving}
              style={{ marginTop: 6 }}
            />
          </KeyboardSafeScrollView>
        </KeyboardSafeModalSheet>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgBase },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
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
  addBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#16a34a', alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.borderSlate },
  pillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  pillTxtActive: { color: '#fff' },
  card: { marginBottom: 10, gap: 10 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  cardContent: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19, backgroundColor: '#f8fafc', padding: 10, borderRadius: 10 },
  iconBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', padding: 18 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 6, marginTop: 4 },
  input: {
    height: 44,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  tokenChip: { backgroundColor: COLORS.primaryLight, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  tokenTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
});

export default WhatsappTemplatesScreen;
