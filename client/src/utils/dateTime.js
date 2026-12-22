export const CRM_TIMEZONE = 'Asia/Kolkata';

function toValidDate(val) {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTimeIST(val, options = {}) {
  const d = toValidDate(val);
  if (!d) return '—';
  try {
    return d.toLocaleString('en-IN', {
      timeZone: CRM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      ...options,
    });
  } catch {
    return d.toLocaleString();
  }
}

export function formatDateOnlyIST(val, options = {}) {
  const d = toValidDate(val);
  if (!d) return '—';
  try {
    return d.toLocaleDateString('en-GB', {
      timeZone: CRM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...options,
    });
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatTimeOnlyIST(val, options = {}) {
  const d = toValidDate(val);
  if (!d) return '—';
  try {
    return d.toLocaleTimeString('en-IN', {
      timeZone: CRM_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      ...options,
    });
  } catch {
    return d.toLocaleTimeString();
  }
}

export function getISTYmd(val = new Date()) {
  const d = toValidDate(val) || new Date();
  try {
    return d.toLocaleDateString('en-CA', { timeZone: CRM_TIMEZONE });
  } catch {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}

export function getISTDateTimeLocalValue(val = new Date()) {
  const d = toValidDate(val) || new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CRM_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const map = {};
    parts.forEach((p) => {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    const hh = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day}T${hh}:${map.minute}`;
  } catch {
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
}

/**
 * Converts a YYYY-MM-DDTHH:mm string entered by the user as IST (+05:30) into UTC ISO string.
 */
export function parseISTDateTimeLocalToISO(localStr) {
  if (!localStr) return '';
  const raw = String(localStr).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const d = new Date(`${raw}+05:30`);
    return Number.isNaN(d.getTime()) ? new Date(raw).toISOString() : d.toISOString();
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
