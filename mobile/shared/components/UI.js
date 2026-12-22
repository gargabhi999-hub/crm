import React, { useEffect, useRef, createContext, useContext } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  Linking,
  Alert,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, GRADIENTS, SHADOWS } from '../theme';
import { Bell, Menu } from 'lucide-react-native';

export function getNameInitials(name) {
  const clean = String(name || 'User').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export const CRM_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toISTShiftedDate(d) {
  return new Date(d.getTime() + IST_OFFSET_MS);
}

export function getISTYmd(val = new Date()) {
  const d = val instanceof Date ? val : new Date(val);
  const safe = isNaN(d.getTime()) ? new Date() : d;
  try {
    const out = safe.toLocaleDateString('en-CA', { timeZone: CRM_TIMEZONE });
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // Fallback below
  }
  const shifted = toISTShiftedDate(safe);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString('en-IN', {
      timeZone: CRM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    const s = toISTShiftedDate(d);
    const dd = String(s.getUTCDate()).padStart(2, '0');
    const mon = SHORT_MONTHS[s.getUTCMonth()];
    let hrs = s.getUTCHours();
    const mins = String(s.getUTCMinutes()).padStart(2, '0');
    const ampm = hrs >= 12 ? 'pm' : 'am';
    hrs = hrs % 12 || 12;
    return `${dd} ${mon}, ${String(hrs).padStart(2, '0')}:${mins} ${ampm}`;
  }
}

export function formatDateOnly(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleDateString('en-GB', {
      timeZone: CRM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    const s = toISTShiftedDate(d);
    const dd = String(s.getUTCDate()).padStart(2, '0');
    const mon = SHORT_MONTHS[s.getUTCMonth()];
    return `${dd} ${mon} ${s.getUTCFullYear()}`;
  }
}

export function getContactField(fields = {}, candidates = []) {
  if (!fields || typeof fields !== 'object') return '';
  for (const key of candidates) {
    if (fields[key] !== undefined && fields[key] !== null && String(fields[key]).trim() !== '') {
      return String(fields[key]).trim();
    }
  }
  const lowerKeys = Object.keys(fields);
  for (const c of candidates) {
    const match = lowerKeys.find((k) => k.toLowerCase() === c.toLowerCase());
    if (match && fields[match]) return String(fields[match]).trim();
  }
  return '';
}

export function getContactName(fields) {
  return getContactField(fields, ['Name', 'name', 'Full Name', 'full_name', 'Client', 'Donor']) || 'Contact';
}

export function getContactPhone(fields) {
  return getContactField(fields, ['Phone', 'phone', 'Mobile', 'mobile', 'Phone Number', 'Contact', 'WhatsApp']);
}

export function getContactEmail(fields) {
  return getContactField(fields, ['Email', 'email', 'E-mail', 'Mail']);
}

export async function openDialer(phone) {
  if (!phone) {
    Alert.alert('No Phone Number', 'This contact does not have a phone number.');
    return;
  }
  const cleaned = String(phone).replace(/[^\d+]/g, '');
  const url = `tel:${cleaned}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Dialer Error', 'Unable to open phone dialer on this device.');
  }
}

let whatsAppPickerHandler = null;

export function registerWhatsAppPickerHandler(handler) {
  whatsAppPickerHandler = handler;
  return () => {
    if (whatsAppPickerHandler === handler) {
      whatsAppPickerHandler = null;
    }
  };
}

export async function openWhatsAppDirect(phone, message = '') {
  if (!phone) {
    Alert.alert('No Phone Number', 'This contact does not have a phone number.');
    return;
  }
  let digits = String(phone).replace(/\D/g, '');
  if (!digits) {
    Alert.alert('No Phone Number', 'Invalid phone number.');
    return;
  }
  if (digits.length === 10) digits = `91${digits}`;
  const encoded = message ? `&text=${encodeURIComponent(message)}` : '';
  const nativeUrl = `whatsapp://send?phone=${digits}${encoded}`;
  const webUrl = `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
  try {
    const canNative = await Linking.canOpenURL(nativeUrl).catch(() => false);
    if (canNative) {
      await Linking.openURL(nativeUrl);
      return;
    }
    await Linking.openURL(webUrl);
  } catch {
    try {
      await Linking.openURL(webUrl);
    } catch {
      Alert.alert('WhatsApp Error', 'Unable to open WhatsApp on this device.');
    }
  }
}

export async function openWhatsApp(phone, optionsOrMessage = '') {
  if (!phone) {
    Alert.alert('No Phone Number', 'This contact does not have a phone number.');
    return;
  }
  const meta =
    optionsOrMessage && typeof optionsOrMessage === 'object'
      ? optionsOrMessage
      : { initialMessage: typeof optionsOrMessage === 'string' ? optionsOrMessage : '' };

  if (whatsAppPickerHandler && !meta.direct) {
    whatsAppPickerHandler({ phone, ...meta });
    return;
  }
  return openWhatsAppDirect(phone, meta.initialMessage || '');
}

export const GlassCard = ({ children, style }) => (
  <View style={[styles.glassCard, style]}>{children}</View>
);

export const StatCard = ({ title, value, subtext, icon: Icon, accent = COLORS.primary, style }) => (
  <View style={[styles.statCard, style]}>
    <View style={styles.statTextWrap}>
      <Text style={styles.statTitle} numberOfLines={1}>{title}</Text>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{String(value ?? 0)}</Text>
      {!!subtext && <Text style={styles.statSubtext} numberOfLines={1}>{subtext}</Text>}
    </View>
    {Icon && (
      <View style={[styles.statIconBox, { backgroundColor: `${accent}18` }]}>
        <Icon size={20} color={accent} strokeWidth={2.2} />
      </View>
    )}
  </View>
);

export const GradientButton = ({
  title,
  onPress,
  loading = false,
  disabled = false,
  colors = GRADIENTS.primaryCta,
  icon: Icon,
  style,
}) => (
  <TouchableOpacity
    activeOpacity={0.85}
    onPress={onPress}
    disabled={disabled || loading}
    style={[{ borderRadius: 12, overflow: 'hidden', opacity: disabled ? 0.6 : 1 }, SHADOWS.primary, style]}
  >
    <LinearGradient
      colors={colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.ctaGradient}
    >
      {loading ? (
        <ActivityIndicator color="#ffffff" size="small" />
      ) : (
        <View style={styles.ctaRow}>
          {Icon && <Icon size={17} color="#ffffff" />}
          <Text style={styles.ctaText}>{title}</Text>
        </View>
      )}
    </LinearGradient>
  </TouchableOpacity>
);

export const Badge = ({ label, color = COLORS.primary, bg = COLORS.primaryLight, style }) => (
  <View style={[styles.badge, { backgroundColor: bg, borderColor: `${color}30` }, style]}>
    <Text style={[styles.badgeText, { color }]}>{label}</Text>
  </View>
);

export const EmptyState = ({ icon: Icon, title, subtitle, action }) => (
  <GlassCard style={styles.emptyCard}>
    {Icon && <Icon size={44} color={COLORS.textMuted} style={{ opacity: 0.4, marginBottom: 12 }} />}
    <Text style={styles.emptyTitle}>{title}</Text>
    {!!subtitle && <Text style={styles.emptySubtitle}>{subtitle}</Text>}
    {action}
  </GlassCard>
);

export const AppTopBar = ({
  title = 'Dashboard',
  unreadCount = 0,
  onPressBell,
  onPressMenu,
}) => {
  return (
    <LinearGradient
      colors={['#070d1f', '#0b224f', '#0c4d78']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={styles.topBar}
    >
      <View style={styles.topBarLeft}>
        {onPressMenu && (
          <TouchableOpacity
            onPress={onPressMenu}
            style={styles.menuBtn}
            accessibilityLabel="Open navigation menu"
          >
            <Menu size={20} color="#e0f2fe" strokeWidth={2.3} />
          </TouchableOpacity>
        )}
        <View style={styles.breadcrumbWrap}>
          <Text style={styles.topBarPrefix}>Nexus/</Text>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {title}
          </Text>
        </View>
      </View>

      <View style={styles.topBarActions}>
        {onPressBell && (
          <TouchableOpacity onPress={onPressBell} style={styles.iconBtn} accessibilityLabel="Notifications">
            <Bell size={19} color={unreadCount > 0 ? '#22d3ee' : '#e2e8f0'} />
            {unreadCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}
      </View>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  glassCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  statCard: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    ...SHADOWS.card,
  },
  statTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  statTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  statValue: {
    fontSize: 21,
    fontWeight: '900',
    color: COLORS.textPrimary,
  },
  statSubtext: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  statIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaGradient: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ctaText: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '700',
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyCard: {
    paddingVertical: 36,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  topBar: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(56, 189, 248, 0.22)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  topBarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(103, 232, 249, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  breadcrumbWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    minWidth: 0,
  },
  topBarPrefix: {
    fontSize: 16,
    fontWeight: '800',
    color: '#22d3ee',
  },
  topBarTitle: {
    flexShrink: 1,
    fontSize: 16.5,
    fontWeight: '900',
    color: '#ffffff',
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(103, 232, 249, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bellBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  skelCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  skelStatCard: {
    width: '48.3%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  skelRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  skelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});

const SkeletonPulseContext = createContext(null);

function usePulseOpacity(externalPulse) {
  const localAnim = useRef(externalPulse || new Animated.Value(0.48)).current;

  useEffect(() => {
    if (externalPulse) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(localAnim, {
          toValue: 0.92,
          duration: 680,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(localAnim, {
          toValue: 0.44,
          duration: 680,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [externalPulse, localAnim]);

  return externalPulse || localAnim;
}

export const SkeletonContainer = ({ children, style }) => {
  const pulse = usePulseOpacity(null);
  return (
    <SkeletonPulseContext.Provider value={pulse}>
      <View style={style}>{children}</View>
    </SkeletonPulseContext.Provider>
  );
};

export const SkeletonBox = ({
  width = '100%',
  height = 14,
  borderRadius = 8,
  color = '#dbeafe',
  style,
}) => {
  const sharedPulse = useContext(SkeletonPulseContext);
  const opacity = usePulseOpacity(sharedPulse);
  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: color,
          opacity,
        },
        style,
      ]}
    />
  );
};

export const SkeletonStatGrid = ({ count = 4, style }) => {
  const items = Array.from({ length: count });
  return (
    <SkeletonContainer style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, style]}>
      {items.map((_, idx) => (
        <View key={idx} style={styles.skelStatCard}>
          <View style={styles.skelRowBetween}>
            <View style={{ flex: 1, gap: 8 }}>
              <SkeletonBox width="64%" height={10} borderRadius={5} color="#dbeafe" />
              <SkeletonBox width="48%" height={20} borderRadius={7} color="#bfdbfe" />
              <SkeletonBox width="72%" height={10} borderRadius={5} color="#eff6ff" />
            </View>
            <SkeletonBox width={38} height={38} borderRadius={12} color="#e0ecff" />
          </View>
        </View>
      ))}
    </SkeletonContainer>
  );
};

export const SkeletonCardList = ({ count = 5, compact = false, style }) => {
  const items = Array.from({ length: count });
  return (
    <SkeletonContainer style={style}>
      {items.map((_, idx) => (
        <View key={idx} style={styles.skelCard}>
          <View style={styles.skelRowBetween}>
            <View style={[styles.skelRow, { flex: 1 }]}>
              <SkeletonBox width={38} height={38} borderRadius={12} color="#eef2ff" />
              <View style={{ flex: 1, gap: 7 }}>
                <SkeletonBox width={idx % 2 === 0 ? '68%' : '56%'} height={14} borderRadius={7} />
                <SkeletonBox width="46%" height={11} borderRadius={6} />
              </View>
            </View>
            <SkeletonBox width={68} height={24} borderRadius={12} color="#f1f5f9" />
          </View>
          {!compact && (
            <>
              <SkeletonBox width="88%" height={11} borderRadius={6} style={{ marginTop: 12 }} />
              <View style={[styles.skelRowBetween, { marginTop: 12 }]}>
                <SkeletonBox width="42%" height={30} borderRadius={10} color="#f1f5f9" />
                <SkeletonBox width="42%" height={30} borderRadius={10} color="#eef2ff" />
              </View>
            </>
          )}
        </View>
      ))}
    </SkeletonContainer>
  );
};

export const SkeletonDashboard = () => (
  <SkeletonContainer style={{ padding: 14, paddingBottom: 32 }}>
    <View style={[styles.skelCard, { backgroundColor: '#0b224f', borderColor: 'rgba(56, 189, 248, 0.25)', padding: 18 }]}>
      <View style={styles.skelRowBetween}>
        <View style={{ flex: 1, gap: 8 }}>
          <SkeletonBox width="45%" height={11} borderRadius={6} color="rgba(56, 189, 248, 0.28)" />
          <SkeletonBox width="68%" height={20} borderRadius={8} color="rgba(224, 242, 254, 0.35)" />
          <SkeletonBox width="52%" height={12} borderRadius={6} color="rgba(186, 230, 253, 0.25)" />
        </View>
        <SkeletonBox width={58} height={28} borderRadius={14} color="rgba(56, 189, 248, 0.24)" />
      </View>
    </View>

    <View style={styles.skelCard}>
      <SkeletonBox width="40%" height={13} borderRadius={6} style={{ marginBottom: 12 }} color="#dbeafe" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <SkeletonBox width={72} height={30} borderRadius={12} color="#dbeafe" />
        <SkeletonBox width={72} height={30} borderRadius={12} color="#eff6ff" />
        <SkeletonBox width={84} height={30} borderRadius={12} color="#eff6ff" />
      </View>
    </View>

    <SkeletonBox width="38%" height={13} borderRadius={6} style={{ marginBottom: 10, marginTop: 4 }} color="#bfdbfe" />
    <SkeletonStatGrid count={4} style={{ marginBottom: 14 }} />

    <SkeletonBox width="44%" height={13} borderRadius={6} style={{ marginBottom: 10 }} color="#bfdbfe" />
    <SkeletonStatGrid count={4} style={{ marginBottom: 14 }} />

    <View style={styles.skelCard}>
      <SkeletonBox width="50%" height={14} borderRadius={7} style={{ marginBottom: 14 }} color="#dbeafe" />
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ marginBottom: 12 }}>
          <View style={[styles.skelRowBetween, { marginBottom: 6 }]}>
            <SkeletonBox width="34%" height={11} borderRadius={6} color="#dbeafe" />
            <SkeletonBox width="18%" height={11} borderRadius={6} color="#e0ecff" />
          </View>
          <SkeletonBox width="100%" height={9} borderRadius={5} color="#eff6ff" />
        </View>
      ))}
    </View>
  </SkeletonContainer>
);

export const SkeletonWorkflow = () => (
  <SkeletonContainer style={{ padding: 14, paddingBottom: 32 }}>
    <View style={[styles.skelCard, { padding: 14 }]}>
      <View style={styles.skelRowBetween}>
        <SkeletonBox width="46%" height={14} borderRadius={7} />
        <SkeletonBox width={78} height={22} borderRadius={11} color="#eef2ff" />
      </View>
      <SkeletonBox width="100%" height={8} borderRadius={4} style={{ marginTop: 12 }} color="#f1f5f9" />
    </View>

    <View style={[styles.skelCard, { padding: 18 }]}>
      <View style={styles.skelRow}>
        <SkeletonBox width={48} height={48} borderRadius={16} color="#eef2ff" />
        <View style={{ flex: 1, gap: 8 }}>
          <SkeletonBox width="62%" height={18} borderRadius={8} />
          <SkeletonBox width="44%" height={13} borderRadius={6} />
        </View>
      </View>
      <SkeletonBox width="78%" height={12} borderRadius={6} style={{ marginTop: 16 }} />
      <SkeletonBox width="58%" height={12} borderRadius={6} style={{ marginTop: 8 }} />
      <View style={[styles.skelRowBetween, { marginTop: 18 }]}>
        <SkeletonBox width="48%" height={44} borderRadius={14} color="#eef2ff" />
        <SkeletonBox width="48%" height={44} borderRadius={14} color="#f1f5f9" />
      </View>
    </View>

    <View style={styles.skelCard}>
      <SkeletonBox width="48%" height={14} borderRadius={7} style={{ marginBottom: 12 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SkeletonBox key={i} width="48%" height={38} borderRadius={12} color="#f1f5f9" />
        ))}
      </View>
    </View>
  </SkeletonContainer>
);

export const SkeletonCustomer360 = () => (
  <SkeletonContainer style={{ paddingVertical: 12, gap: 10 }}>
    <View style={[styles.skelRow, { gap: 8 }]}>
      <SkeletonBox width="31%" height={54} borderRadius={12} color="#f1f5f9" />
      <SkeletonBox width="31%" height={54} borderRadius={12} color="#f1f5f9" />
      <SkeletonBox width="31%" height={54} borderRadius={12} color="#f1f5f9" />
    </View>
    {[0, 1].map((i) => (
      <View key={i} style={[styles.skelCard, { marginBottom: 0, padding: 12 }]}>
        <View style={styles.skelRowBetween}>
          <SkeletonBox width="42%" height={12} borderRadius={6} />
          <SkeletonBox width={64} height={20} borderRadius={10} color="#eef2ff" />
        </View>
        <SkeletonBox width="80%" height={10} borderRadius={5} style={{ marginTop: 8 }} />
      </View>
    ))}
  </SkeletonContainer>
);

export const SkeletonProfile = () => (
  <SkeletonContainer style={{ padding: 14, paddingBottom: 32 }}>
    <View style={[styles.skelCard, { padding: 18 }]}>
      <View style={styles.skelRow}>
        <SkeletonBox width={64} height={64} borderRadius={20} color="#dbeafe" />
        <View style={{ flex: 1, gap: 8 }}>
          <SkeletonBox width="58%" height={18} borderRadius={8} color="#bfdbfe" />
          <SkeletonBox width="40%" height={12} borderRadius={6} color="#dbeafe" />
          <SkeletonBox width="48%" height={11} borderRadius={6} color="#eff6ff" />
        </View>
      </View>
    </View>

    <SkeletonStatGrid count={4} style={{ marginBottom: 12 }} />

    <View style={styles.skelCard}>
      <SkeletonBox width="46%" height={14} borderRadius={7} style={{ marginBottom: 14 }} color="#dbeafe" />
      <View style={[styles.skelRowBetween, { alignItems: 'flex-end', height: 96, paddingTop: 12 }]}>
        {[46, 72, 54, 88, 66, 92, 60].map((h, i) => (
          <SkeletonBox key={i} width={22} height={h} borderRadius={6} color="#dbeafe" />
        ))}
      </View>
    </View>

    <View style={styles.skelCard}>
      <SkeletonBox width="52%" height={14} borderRadius={7} style={{ marginBottom: 12 }} color="#dbeafe" />
      <SkeletonBox width="100%" height={44} borderRadius={12} color="#eff6ff" />
      <SkeletonBox width="100%" height={44} borderRadius={12} color="#eff6ff" style={{ marginTop: 8 }} />
    </View>
  </SkeletonContainer>
);
