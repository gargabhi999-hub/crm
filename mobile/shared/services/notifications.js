import { Platform, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';

export const NEXUS_CHANNEL_ID = 'nexus-alerts-v2';

const recentNotificationKeys = new Map();
const DEDUPE_WINDOW_MS = 90 * 1000;

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
} catch {
  // Ignore if running in unsupported environment
}

function isDuplicateNotification(dedupeKey) {
  if (!dedupeKey) return false;
  const now = Date.now();
  for (const [k, ts] of recentNotificationKeys.entries()) {
    if (now - ts > DEDUPE_WINDOW_MS) {
      recentNotificationKeys.delete(k);
    }
  }
  const prev = recentNotificationKeys.get(dedupeKey);
  if (prev && now - prev < DEDUPE_WINDOW_MS) {
    return true;
  }
  recentNotificationKeys.set(dedupeKey, now);
  return false;
}

export function formatReminderClock(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const tz = 'Asia/Kolkata';
  const istMs = 5.5 * 60 * 60 * 1000;
  let dateYmd;
  let nowYmd;
  let timePart;
  let monDay;
  try {
    dateYmd = d.toLocaleDateString('en-CA', { timeZone: tz });
    nowYmd = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    timePart = d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true });
    monDay = d.toLocaleDateString('en-GB', { timeZone: tz, day: 'numeric', month: 'short' });
  } catch {
    const s = new Date(d.getTime() + istMs);
    const ns = new Date(Date.now() + istMs);
    dateYmd = `${s.getUTCFullYear()}-${s.getUTCMonth()}-${s.getUTCDate()}`;
    nowYmd = `${ns.getUTCFullYear()}-${ns.getUTCMonth()}-${ns.getUTCDate()}`;
    let hrs = s.getUTCHours();
    const mins = String(s.getUTCMinutes()).padStart(2, '0');
    const ampm = hrs >= 12 ? 'PM' : 'AM';
    hrs = hrs % 12 || 12;
    timePart = `${hrs}:${mins} ${ampm}`;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    monDay = `${s.getUTCDate()} ${months[s.getUTCMonth()]}`;
  }
  if (dateYmd === nowYmd) return timePart;
  return `${monDay}, ${timePart}`;
}

export async function ensureNotificationChannel() {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(NEXUS_CHANNEL_ID, {
      name: 'Nexus CRM Real-Time Alerts',
      importance: Notifications.AndroidImportance?.MAX ?? Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 300, 180, 300],
      lightColor: '#2563eb',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility?.PUBLIC,
      bypassDnd: true,
    });
  } catch {
    // Non-blocking
  }
}

export async function getPhoneNotificationPermission() {
  try {
    const settings = await Notifications.getPermissionsAsync();
    const granted =
      settings.granted ||
      settings.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;
    return {
      granted: Boolean(granted),
      status: settings.status,
      canAskAgain: settings.canAskAgain !== false,
    };
  } catch {
    return { granted: false, status: 'undetermined', canAskAgain: true };
  }
}

export async function requestPhoneNotificationPermission() {
  try {
    await ensureNotificationChannel();
    const current = await Notifications.getPermissionsAsync();
    if (
      current.granted ||
      current.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL
    ) {
      return { granted: true, status: current.status, canAskAgain: true };
    }

    const asked = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });

    const granted =
      asked.granted ||
      asked.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;

    return {
      granted: Boolean(granted),
      status: asked.status,
      canAskAgain: asked.canAskAgain !== false,
    };
  } catch {
    return { granted: false, status: 'denied', canAskAgain: false };
  }
}

export async function openAppNotificationSettings() {
  try {
    await Linking.openSettings();
  } catch {
    // Ignore
  }
}

export async function sendLocalPhoneNotification({ title, body, subtitle, data = {}, dedupeKey }) {
  try {
    if (isDuplicateNotification(dedupeKey)) return false;
    const perm = await getPhoneNotificationPermission();
    if (!perm.granted) return false;
    await ensureNotificationChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: title || 'Nexus CRM',
        body: body || '',
        ...(subtitle ? { subtitle } : {}),
        data,
        sound: 'default',
        color: '#2563eb',
        priority: Notifications.AndroidNotificationPriority?.MAX || 'max',
        ...(Platform.OS === 'android' ? { channelId: NEXUS_CHANNEL_ID } : {}),
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

function getContactLabel(fields = {}) {
  return (
    fields.Name ||
    fields.name ||
    fields['Customer Name'] ||
    fields['Client Name'] ||
    fields['Full Name'] ||
    'Client'
  );
}

function getContactMobile(fields = {}) {
  return (
    fields.Phone ||
    fields.phone ||
    fields.Mobile ||
    fields.mobile ||
    fields['Phone Number'] ||
    fields['Mobile Number'] ||
    ''
  );
}

export async function cancelAllScheduledReminders() {
  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const ours = (existing || []).filter((n) => String(n?.identifier || '').startsWith('nexus_rem_'));
    await Promise.all(
      ours.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
    );
  } catch {
    // Ignore unsupported platforms
  }
}

/**
 * Schedules native OS notifications 5 minutes BEFORE every saved appointment/callback
 * and at exact due time so reminders fire even when the app is backgrounded or closed.
 */
export async function syncScheduledReminders({ appointments = [], callbacks = [] }) {
  try {
    const perm = await getPhoneNotificationPermission();
    if (!perm.granted) return { scheduled: 0 };
    await ensureNotificationChannel();
    await cancelAllScheduledReminders();

    const nowMs = Date.now();
    const maxHorizonMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    const tasks = [];

    const enqueue = (items, kind) => {
      for (const item of items) {
        const rawDt = kind === 'appointment' ? item.appointmentDt : item.callBackDt;
        if (!rawDt) continue;
        const dt = new Date(rawDt);
        const dueMs = dt.getTime();
        if (isNaN(dueMs) || dueMs <= nowMs + 4000 || dueMs > maxHorizonMs) continue;

        const cid = item.contactId || item._id || item.id;
        if (!cid) continue;
        const name = getContactLabel(item.fields);
        const phone = getContactMobile(item.fields);
        const timeStr = formatReminderClock(dt);
        const phoneSuffix = phone ? ` (${phone})` : '';

        const fiveMinMs = dueMs - 5 * 60 * 1000;
        if (fiveMinMs > nowMs + 4000) {
          tasks.push({
            identifier: `nexus_rem_${kind}_5m_${cid}_${dueMs}`,
            triggerDate: new Date(fiveMinMs),
            content: {
              title: kind === 'appointment' ? 'Appointment in 5 Min' : 'Callback in 5 Min',
              body: `${name}${phoneSuffix} scheduled at ${timeStr}`,
              sound: 'default',
              color: '#2563eb',
              priority: Notifications.AndroidNotificationPriority?.MAX || 'max',
              data: {
                route: 'Schedule',
                contactId: cid,
                stage: '5min_warning',
                type: kind,
                scheduledAt: dt.toISOString(),
              },
              ...(Platform.OS === 'android' ? { channelId: NEXUS_CHANNEL_ID } : {}),
            },
          });
        }

        tasks.push({
          identifier: `nexus_rem_${kind}_due_${cid}_${dueMs}`,
          triggerDate: dt,
          content: {
            title: kind === 'appointment' ? 'Appointment Due Now' : 'Callback Due Now',
            body: `${name}${phoneSuffix} is due now (${timeStr})`,
            sound: 'default',
            color: '#2563eb',
            priority: Notifications.AndroidNotificationPriority?.MAX || 'max',
            data: {
              route: 'Schedule',
              contactId: cid,
              stage: 'due_now',
              type: kind,
              scheduledAt: dt.toISOString(),
            },
            ...(Platform.OS === 'android' ? { channelId: NEXUS_CHANNEL_ID } : {}),
          },
        });
      }
    };

    enqueue(appointments, 'appointment');
    enqueue(callbacks, 'callback');

    tasks.sort((a, b) => a.triggerDate.getTime() - b.triggerDate.getTime());
    const capped = tasks.slice(0, 40);
    const triggerType = Notifications.SchedulableTriggerInputTypes?.DATE || 'date';

    await Promise.all(
      capped.map((t) =>
        Notifications.scheduleNotificationAsync({
          identifier: t.identifier,
          content: t.content,
          trigger: {
            type: triggerType,
            date: t.triggerDate,
            ...(Platform.OS === 'android' ? { channelId: NEXUS_CHANNEL_ID } : {}),
          },
        }).catch(() => {})
      )
    );

    return { scheduled: capped.length };
  } catch {
    return { scheduled: 0 };
  }
}

export function addNotificationResponseListener(handler) {
  try {
    return Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data || {};
      if (handler) handler(data);
    });
  } catch {
    return { remove: () => {} };
  }
}
