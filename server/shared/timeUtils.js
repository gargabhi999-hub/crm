const CRM_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toValidDate(dt) {
  if (!dt) return null;
  const d = dt instanceof Date ? dt : new Date(dt);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateTimeIST(dt) {
  const d = toValidDate(dt);
  if (!d) return '';
  try {
    return d.toLocaleString('en-IN', { timeZone: CRM_TIMEZONE });
  } catch {
    return '';
  }
}

function formatDateOnlyIST(dt) {
  const d = toValidDate(dt);
  if (!d) return '';
  try {
    return d.toLocaleDateString('en-GB', {
      timeZone: CRM_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatTimeOnlyIST(dt) {
  const d = toValidDate(dt);
  if (!d) return '';
  try {
    return d.toLocaleTimeString('en-IN', {
      timeZone: CRM_TIMEZONE,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

function formatRemarkTimestampIST(dt = new Date()) {
  const d = toValidDate(dt) || new Date();
  return d.toLocaleString('en-US', {
    timeZone: CRM_TIMEZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function getISTYmd(dt = new Date()) {
  const d = toValidDate(dt) || new Date();
  return d.toLocaleDateString('en-CA', { timeZone: CRM_TIMEZONE });
}

function parseISTStart(dateInput) {
  if (!dateInput) return null;
  const raw = String(dateInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00.000+05:30`);
  }
  const d = toValidDate(raw);
  if (!d) return null;
  if (raw.includes('T')) return d;
  return new Date(`${getISTYmd(d)}T00:00:00.000+05:30`);
}

function parseISTEnd(dateInput) {
  if (!dateInput) return null;
  const raw = String(dateInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T23:59:59.999+05:30`);
  }
  const d = toValidDate(raw);
  if (!d) return null;
  return new Date(`${getISTYmd(d)}T23:59:59.999+05:30`);
}

function getISTDateRangeBounds(fromDate, toDate) {
  return {
    start: parseISTStart(fromDate),
    end: parseISTEnd(toDate),
  };
}

function getISTTodayBounds() {
  const todayYmd = getISTYmd(new Date());
  return {
    start: new Date(`${todayYmd}T00:00:00.000+05:30`),
    end: new Date(`${todayYmd}T23:59:59.999+05:30`),
  };
}

/**
 * Parses remark timestamps such as "12/22/2026, 11:18:58 AM" or "22/12/2026, 11:18:58 am"
 * as Asia/Kolkata (+05:30) when no explicit timezone offset is present.
 */
function parseRemarkDateIST(dateText) {
  if (!dateText) return null;
  const raw = String(dateText).trim();
  if (!raw) return null;

  if (/(Z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(raw)) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  // Match numeric date/time: M/D/YYYY or D/M/YYYY with optional time + AM/PM
  const m = raw.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i
  );
  if (m) {
    let p1 = parseInt(m[1], 10);
    let p2 = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    let hour = parseInt(m[4], 10);
    const minute = parseInt(m[5], 10);
    const second = m[6] ? parseInt(m[6], 10) : 0;
    const mer = m[7] ? m[7].toLowerCase() : null;

    // Our formatRemarkTimestampIST uses en-US (M/D/YYYY); if p1 > 12 it is D/M/YYYY
    let month = p1;
    let day = p2;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    }

    if (mer === 'pm' && hour < 12) hour += 12;
    else if (mer === 'am' && hour === 12) hour = 0;

    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - IST_OFFSET_MS;
    const result = new Date(utcMs);
    return Number.isNaN(result.getTime()) ? null : result;
  }

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

module.exports = {
  CRM_TIMEZONE,
  formatDateTimeIST,
  formatDateOnlyIST,
  formatTimeOnlyIST,
  formatRemarkTimestampIST,
  getISTYmd,
  parseISTStart,
  parseISTEnd,
  getISTDateRangeBounds,
  getISTTodayBounds,
  parseRemarkDateIST,
};
