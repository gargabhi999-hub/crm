import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { COLORS, GRADIENTS } from '../theme';
import {
  GradientButton,
  Badge,
  registerWhatsAppPickerHandler,
  openWhatsAppDirect,
} from './UI';
import { KeyboardSafeModalSheet, KeyboardSafeScrollView } from './KeyboardSafe';
import { MessageCircle, Search, X, Send, CheckCircle2 } from 'lucide-react-native';

function renderTemplateText(templateText = '', ctx = {}) {
  const { name = '', phone = '', agent = '', amount = '', fields = {} } = ctx;
  const resolvedName = name || fields?.Name || fields?.name || fields?.['Customer Name'] || 'Customer';
  const resolvedPhone = phone || fields?.Phone || fields?.phone || fields?.Mobile || '';
  const resolvedAmount =
    amount !== undefined && amount !== null && amount !== '' ? String(amount) : '';

  return String(templateText)
    .replace(/\{\{\s*name\s*\}\}/gi, resolvedName)
    .replace(/\{\{\s*customer_?name\s*\}\}/gi, resolvedName)
    .replace(/\{\{\s*phone\s*\}\}/gi, resolvedPhone)
    .replace(/\{\{\s*agent\s*\}\}/gi, agent || '')
    .replace(/\{\{\s*amount\s*\}\}/gi, resolvedAmount);
}

const WhatsAppTemplatePickerModal = () => {
  const { user, hasFeature } = useAuth();
  const { socket } = useSocket();
  const [payload, setPayload] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [messageText, setMessageText] = useState('');
  const cacheRef = useRef(null);

  const loadTemplates = useCallback(async () => {
    if (!user) {
      cacheRef.current = null;
      return [];
    }
    try {
      const res = await api.get('/whatsapp-templates');
      const list = Array.isArray(res.data) ? res.data : [];
      cacheRef.current = list;
      setTemplates(list);
      return list;
    } catch {
      return cacheRef.current || [];
    }
  }, [user]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!socket) return;
    const h = () => loadTemplates();
    socket.on('whatsapp_templates_updated', h);
    return () => socket.off('whatsapp_templates_updated', h);
  }, [socket, loadTemplates]);

  useEffect(() => {
    const unregister = registerWhatsAppPickerHandler(async (detail) => {
      if (user?.role !== 'superadmin' && !hasFeature('whatsappMessaging')) {
        return;
      }

      const showPickerWithList = (list) => {
        setPayload(detail);
        setTemplates(list);
        setSearch('');
        if (!detail.initialMessage) {
          const first = list[0];
          setSelectedId(first.id || first._id);
          setMessageText(
            renderTemplateText(first.content, {
              ...detail,
              agent: user?.name || user?.username || '',
            })
          );
        } else {
          setSelectedId('');
          setMessageText(detail.initialMessage);
        }
      };

      if (Array.isArray(cacheRef.current)) {
        if (cacheRef.current.length === 0) {
          await openWhatsAppDirect(detail.phone, detail.initialMessage || '');
          return;
        }
        showPickerWithList(cacheRef.current);
        loadTemplates();
        return;
      }

      setLoading(true);
      const list = await loadTemplates();
      setLoading(false);

      if (!list || list.length === 0) {
        await openWhatsAppDirect(detail.phone, detail.initialMessage || '');
        return;
      }
      showPickerWithList(list);
    });
    return unregister;
  }, [user, hasFeature, loadTemplates]);

  const handleSelect = (tpl) => {
    const tid = tpl.id || tpl._id;
    setSelectedId(tid);
    setMessageText(
      renderTemplateText(tpl.content, {
        ...payload,
        agent: user?.name || user?.username || '',
      })
    );
  };

  const handleSend = async () => {
    if (!payload?.phone) return;
    const phone = payload.phone;
    const msg = messageText.trim();
    setPayload(null);
    await openWhatsAppDirect(phone, msg);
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

  const displayName =
    payload?.name || payload?.fields?.Name || payload?.fields?.name || 'Customer';

  return (
    <Modal visible={!!payload} transparent animationType="slide" onRequestClose={() => setPayload(null)}>
      <KeyboardSafeModalSheet overlayStyle={styles.overlay} sheetStyle={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={styles.iconCircle}>
              <MessageCircle size={18} color="#16a34a" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>WhatsApp Template</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {displayName} • {payload?.phone || ''}
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => setPayload(null)} style={styles.closeBtn}>
            <X size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>

        <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.searchWrap}>
            <Search size={15} color={COLORS.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search templates..."
              placeholderTextColor="#94a3b8"
              style={styles.searchInput}
            />
          </View>

          {loading ? (
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
              <ActivityIndicator color="#16a34a" />
            </View>
          ) : filtered.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTxt}>
                No saved templates yet. You can type a custom message below and send via WhatsApp.
              </Text>
            </View>
          ) : (
            <ScrollView style={{ maxHeight: 200, marginBottom: 12 }} nestedScrollEnabled>
              {filtered.map((tpl) => {
                const tid = tpl.id || tpl._id;
                const active = selectedId === tid;
                return (
                  <TouchableOpacity
                    key={tid}
                    activeOpacity={0.8}
                    onPress={() => handleSelect(tpl)}
                    style={[styles.tplCard, active && styles.tplCardActive]}
                  >
                    <View style={styles.tplTop}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        {active && <CheckCircle2 size={15} color="#16a34a" />}
                        <Text style={styles.tplName} numberOfLines={1}>
                          {tpl.name}
                        </Text>
                      </View>
                      <Badge label={tpl.category || 'General'} color={COLORS.primary} bg={COLORS.primaryLight} />
                    </View>
                    <Text style={styles.tplPreview} numberOfLines={2}>
                      {tpl.content}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <Text style={styles.label}>MESSAGE TO SEND (EDITABLE)</Text>
          <TextInput
            multiline
            numberOfLines={4}
            value={messageText}
            onChangeText={setMessageText}
            placeholder="Tap a template above or type message..."
            placeholderTextColor="#94a3b8"
            style={styles.textArea}
          />

          <GradientButton
            title="Open WhatsApp"
            icon={Send}
            colors={GRADIENTS.successCta}
            onPress={handleSend}
            style={{ marginBottom: 8 }}
          />
        </KeyboardSafeScrollView>
      </KeyboardSafeModalSheet>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconCircle: { width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(22,163,74,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16.5, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  closeBtn: { padding: 4 },
  searchWrap: {
    height: 40,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: COLORS.textPrimary },
  emptyBox: { padding: 12, backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  emptyTxt: { fontSize: 12.5, color: COLORS.textSecondary, lineHeight: 18 },
  tplCard: {
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    marginBottom: 8,
  },
  tplCardActive: {
    borderColor: '#16a34a',
    backgroundColor: 'rgba(22,163,74,0.08)',
  },
  tplTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  tplName: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  tplPreview: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 17 },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, marginBottom: 6 },
  textArea: {
    minHeight: 90,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    textAlignVertical: 'top',
    marginBottom: 14,
  },
});

export default WhatsAppTemplatePickerModal;
