import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Platform,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api from '../services/api';
import { COLORS } from '../theme';
import { GlassCard, StatCard, Badge, EmptyState, SkeletonCardList, formatDateTime } from '../components/UI';
import { Activity, Coffee, AlertTriangle, Clock, Search, Smartphone, Globe } from 'lucide-react-native';

const LIMITS = { lunch: 30 * 60, bio: 10 * 60, tea: 15 * 60 };

function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h > 0 ? `${h}h ` : ''}${m > 0 || h > 0 ? `${m}m ` : ''}${s}s`;
}

const AgentLogsScreen = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const isSuperAdmin = user?.role === 'superadmin';
  const [logs, setLogs] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [selectedAdmin, setSelectedAdmin] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    if (isSuperAdmin) {
      api.get('/reports/companies').then((res) => setCompanies(res.data || [])).catch(() => {});
    }
  }, [isSuperAdmin]);

  const fetchLogs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = isSuperAdmin && selectedAdmin ? `?adminId=${selectedAdmin}` : '';
      const res = await api.get(`/agent-logs/admin-logs${qs}`);
      setLogs(res.data || []);
      setNowTick(Date.now());
    } catch {
      // Keep previous logs
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, selectedAdmin]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const h = () => fetchLogs(true);
    const events = ['agent_status_changed', 'users_updated', 'dashboard_update'];
    events.forEach((e) => socket.on(e, h));
    return () => events.forEach((e) => socket.off(e, h));
  }, [socket, fetchLogs]);

  const activeCount = logs.filter((l) => !l.logoutAt).length;
  const breakCount = logs.filter((l) => !l.logoutAt && l.activeBreakType).length;
  const overtimeCount = logs.filter(
    (l) => l.lunchDuration > LIMITS.lunch || l.bioDuration > LIMITS.bio || l.teaDuration > LIMITS.tea
  ).length;

  const filtered = logs.filter((l) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const match =
        (l.agentName || '').toLowerCase().includes(q) ||
        (l.agentEmail || '').toLowerCase().includes(q) ||
        (l.tlName || '').toLowerCase().includes(q) ||
        (l.platform || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    if (isSuperAdmin && platformFilter !== 'all') {
      if ((l.platform || '').toLowerCase() !== platformFilter) return false;
    }
    const isActive = !l.logoutAt;
    if (statusFilter === 'active') return isActive && !l.activeBreakType;
    if (statusFilter === 'break') return isActive && Boolean(l.activeBreakType);
    if (statusFilter === 'overtime') {
      return l.lunchDuration > LIMITS.lunch || l.bioDuration > LIMITS.bio || l.teaDuration > LIMITS.tea;
    }
    return true;
  });

  const renderBreakBar = (label, duration, limit) => {
    const pct = Math.min(100, Math.round((duration / limit) * 100));
    const isOver = duration > limit;
    const color = isOver ? COLORS.danger : pct > 75 ? COLORS.warning : COLORS.success;
    return (
      <View style={{ flex: 1 }}>
        <Text style={styles.breakLabel}>
          {label}: <Text style={{ color }}>{fmtDuration(duration)}</Text>
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => fetchLogs(false)} />}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 10 }}>
            <View style={styles.statsRow}>
              <StatCard title="Active Now" value={activeCount} icon={Activity} accent={COLORS.success} />
              <StatCard title="On Break" value={breakCount} icon={Coffee} accent={COLORS.primary} />
              <StatCard title="Overtime" value={overtimeCount} icon={AlertTriangle} accent={COLORS.danger} />
            </View>

            <View style={styles.searchWrap}>
              <Search size={16} color={COLORS.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search agent or Team Lead..."
                placeholderTextColor="#94a3b8"
                style={styles.searchInput}
              />
            </View>

            <View style={styles.filterRow}>
              {[
                { key: 'all', label: 'All' },
                { key: 'active', label: 'Working' },
                { key: 'break', label: 'On Break' },
                { key: 'overtime', label: 'Overtime' },
              ].map((f) => (
                <TouchableOpacity
                  key={f.key}
                  onPress={() => setStatusFilter(f.key)}
                  style={[styles.pill, statusFilter === f.key && styles.pillActive]}
                >
                  <Text style={[styles.pillText, statusFilter === f.key && styles.pillTextActive]}>{f.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {isSuperAdmin && (
              <View style={styles.filterRow}>
                {[
                  { key: 'all', label: 'All Platforms' },
                  { key: 'app', label: 'App' },
                  { key: 'website', label: 'Website' },
                ].map((pf) => (
                  <TouchableOpacity
                    key={pf.key}
                    onPress={() => setPlatformFilter(pf.key)}
                    style={[styles.pill, platformFilter === pf.key && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, platformFilter === pf.key && styles.pillTextActive]}>{pf.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {isSuperAdmin && companies.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <TouchableOpacity
                  onPress={() => setSelectedAdmin('')}
                  style={[styles.pill, !selectedAdmin && styles.pillActive]}
                >
                  <Text style={[styles.pillText, !selectedAdmin && styles.pillTextActive]}>All Companies</Text>
                </TouchableOpacity>
                {companies.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => setSelectedAdmin(c.id)}
                    style={[styles.pill, selectedAdmin === c.id && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, selectedAdmin === c.id && styles.pillTextActive]}>{c.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonCardList count={5} compact />
          ) : (
            <EmptyState icon={Clock} title="No Work Logs Found" />
          )
        }
        renderItem={({ item }) => {
          const isOnline = !item.logoutAt;
          const gross = Math.max(
            0,
            Math.floor(((item.logoutAt ? new Date(item.logoutAt).getTime() : nowTick) - new Date(item.loginAt).getTime()) / 1000)
          );
          const netWork = item.logoutAt ? item.totalWorkTime : Math.max(0, gross - (item.lunchDuration + item.bioDuration + item.teaDuration));

          return (
            <GlassCard style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.agentName}>{item.agentName}</Text>
                  <Text style={styles.agentMeta}>TL: {item.tlName || 'None'} • Net Work: {fmtDuration(netWork)}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {isSuperAdmin && item.platform === 'app' && (
                    <Badge label="App" color="#4f46e5" bg="rgba(99,102,241,0.12)" />
                  )}
                  {isSuperAdmin && item.platform === 'website' && (
                    <Badge label="Website" color="#0284c7" bg="rgba(14,165,233,0.12)" />
                  )}
                  <Badge
                    label={item.activeBreakType ? `Break (${item.activeBreakType})` : isOnline ? 'Online' : 'Logged Out'}
                    color={item.activeBreakType ? COLORS.warning : isOnline ? COLORS.success : COLORS.textMuted}
                    bg={item.activeBreakType ? COLORS.warningLight : isOnline ? COLORS.successLight : '#f1f5f9'}
                  />
                </View>
              </View>

              <Text style={styles.sessionTimes}>
                In: {formatDateTime(item.loginAt)}  •  Out: {item.logoutAt ? formatDateTime(item.logoutAt) : 'Active'}
              </Text>

              <View style={styles.breaksRow}>
                {renderBreakBar('Lunch', item.lunchDuration || 0, LIMITS.lunch)}
                {renderBreakBar('Tea', item.teaDuration || 0, LIMITS.tea)}
                {renderBreakBar('Bio', item.bioDuration || 0, LIMITS.bio)}
              </View>
            </GlassCard>
          );
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgBase },
  statsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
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
  filterRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.borderSlate },
  pillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  pillTextActive: { color: '#fff' },
  card: { marginBottom: 10, gap: 8 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  agentName: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  agentMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  sessionTimes: { fontSize: 11.5, color: COLORS.textSecondary },
  breaksRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  breakLabel: { fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 },
  track: { height: 6, backgroundColor: '#e2e8f0', borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
});

export default AgentLogsScreen;
