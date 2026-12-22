const { prisma } = require('./db');
const { getISTTodayBounds, getISTDateRangeBounds } = require('./timeUtils');

const VALID_SOURCES = new Set(['workflow', 'contacts', 'leads', 'callbacks', 'appointments', 'due_task', 'other']);

function normalizeCallSource(source) {
  if (!source) return 'workflow';
  const s = String(source).trim().toLowerCase();
  if (VALID_SOURCES.has(s)) return s;
  if (s === 'lead') return 'leads';
  if (s === 'callback') return 'callbacks';
  if (s === 'appointment') return 'appointments';
  if (s === 'all_contacts' || s === 'all-contacts' || s === 'contact') return 'contacts';
  return 'other';
}

async function recordCallLog({
  contactId = null,
  agentId,
  adminId = null,
  source = 'workflow',
  disposition = null,
  status = null,
  remarks = null,
  calledAt = new Date(),
}) {
  if (!agentId) return null;
  try {
    return await prisma.callLog.create({
      data: {
        contactId: contactId || null,
        agentId,
        adminId: adminId || null,
        source: normalizeCallSource(source),
        disposition: disposition || null,
        status: status || null,
        remarks: remarks ? String(remarks).slice(0, 1000) : null,
        calledAt,
      },
    });
  } catch (err) {
    console.warn('⚠️ Failed to write CallLog:', err.message);
    return null;
  }
}

/**
 * Counts calls made in a date range (defaults to today IST), combining immutable `call_logs`
 * with any legacy `contacts.disposed_at` rows in that range that do not have a matching `call_logs` entry.
 */
async function countCallsInRange({ role, userId, agentId, adminId, agentIds = null, start, end }) {
  const { start: todayStart, end: todayEnd } = getISTTodayBounds();
  const rangeStart = start || todayStart;
  const rangeEnd = end || todayEnd;

  const logParams = [rangeStart, rangeEnd];
  const logWhere = [`cl.called_at >= $1`, `cl.called_at <= $2`];

  const legacyParams = [rangeStart, rangeEnd];
  const legacyWhere = [
    `c.is_deleted = false`,
    `c.disposed_at >= $1`,
    `c.disposed_at <= $2`,
    `NOT EXISTS (
      SELECT 1 FROM call_logs cl2
      WHERE cl2.contact_id = c._id
        AND cl2.called_at >= $1
        AND cl2.called_at <= $2
    )`,
  ];

  const pushBoth = (clauseBuilder) => {
    const { lSql, cSql, val } = clauseBuilder(logParams.length + 1, legacyParams.length + 1);
    if (lSql) {
      logParams.push(val);
      logWhere.push(lSql);
    }
    if (cSql) {
      legacyParams.push(val);
      legacyWhere.push(cSql);
    }
  };

  if (role === 'agent') {
    pushBoth((lp, cp) => ({ lSql: `cl.agent_id = $${lp}`, cSql: `c.assigned_to = $${cp}`, val: userId }));
  } else if (role === 'tl') {
    const targetIds = Array.isArray(agentIds) ? agentIds : [];
    if (targetIds.length === 0) return 0;
    if (agentId && targetIds.includes(agentId)) {
      pushBoth((lp, cp) => ({ lSql: `cl.agent_id = $${lp}`, cSql: `c.assigned_to = $${cp}`, val: agentId }));
    } else {
      const lPh = targetIds.map((id) => { logParams.push(id); return `$${logParams.length}`; }).join(',');
      const cPh = targetIds.map((id) => { legacyParams.push(id); return `$${legacyParams.length}`; }).join(',');
      logWhere.push(`cl.agent_id IN (${lPh})`);
      legacyWhere.push(`c.assigned_to IN (${cPh})`);
    }
  } else if (role === 'admin') {
    const orgIds = Array.isArray(agentIds) ? agentIds : [];
    if (agentId) {
      if (orgIds.length > 0 && !orgIds.includes(agentId)) return 0;
      pushBoth((lp, cp) => ({ lSql: `cl.agent_id = $${lp}`, cSql: `c.assigned_to = $${cp}`, val: agentId }));
    } else if (orgIds.length > 0) {
      logParams.push(userId);
      const lAdminIdx = logParams.length;
      const lPh = orgIds.map((id) => { logParams.push(id); return `$${logParams.length}`; }).join(',');
      logWhere.push(`(cl.admin_id = $${lAdminIdx} OR cl.agent_id IN (${lPh}))`);

      legacyParams.push(userId);
      const cAdminIdx = legacyParams.length;
      const cPh = orgIds.map((id) => { legacyParams.push(id); return `$${legacyParams.length}`; }).join(',');
      legacyWhere.push(`(c.admin_id = $${cAdminIdx} OR c.assigned_to IN (${cPh}))`);
    } else {
      pushBoth((lp, cp) => ({ lSql: `cl.admin_id = $${lp}`, cSql: `c.admin_id = $${cp}`, val: userId }));
    }
  } else {
    // superadmin
    if (adminId && adminId !== 'all') {
      pushBoth((lp, cp) => ({ lSql: `cl.admin_id = $${lp}`, cSql: `c.admin_id = $${cp}`, val: adminId }));
    }
    if (agentId) {
      pushBoth((lp, cp) => ({ lSql: `cl.agent_id = $${lp}`, cSql: `c.assigned_to = $${cp}`, val: agentId }));
    }
  }

  const [logRes, legacyRes] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT COUNT(*)::int as cnt FROM call_logs cl WHERE ${logWhere.join(' AND ')}`, ...logParams),
    prisma.$queryRawUnsafe(`SELECT COUNT(*)::int as cnt FROM contacts c WHERE ${legacyWhere.join(' AND ')}`, ...legacyParams),
  ]);

  return (logRes[0]?.cnt || 0) + (legacyRes[0]?.cnt || 0);
}

async function getAgentCallSummaryRows({ agentIds, fromDate, toDate }) {
  if (!agentIds || agentIds.length === 0) return new Map();

  const hasRange = Boolean(fromDate || toDate);
  const { start, end } = hasRange ? getISTDateRangeBounds(fromDate, toDate) : { start: null, end: null };
  const { start: todayStart, end: todayEnd } = getISTTodayBounds();

  const params = [...agentIds, todayStart, todayEnd];
  const ph = agentIds.map((_, i) => `$${i + 1}`).join(',');
  const tsIdx = `$${agentIds.length + 1}`;
  const teIdx = `$${agentIds.length + 2}`;

  const logConds = [`agent_id IN (${ph})`];
  const legConds = [`c.is_deleted = false`, `c.assigned_to IN (${ph})`, `c.disposed_at IS NOT NULL`];

  let startParamIdx = null;
  let endParamIdx = null;
  if (start) {
    params.push(start);
    startParamIdx = `$${params.length}`;
    logConds.push(`called_at >= ${startParamIdx}`);
    legConds.push(`c.disposed_at >= ${startParamIdx}`);
  }
  if (end) {
    params.push(end);
    endParamIdx = `$${params.length}`;
    logConds.push(`called_at <= ${endParamIdx}`);
    legConds.push(`c.disposed_at <= ${endParamIdx}`);
  }

  // Legacy fallback excludes contacts that already have call_logs in the same window
  let notExistsCond = `NOT EXISTS (SELECT 1 FROM call_logs cl2 WHERE cl2.contact_id = c._id`;
  if (startParamIdx) notExistsCond += ` AND cl2.called_at >= ${startParamIdx}`;
  if (endParamIdx) notExistsCond += ` AND cl2.called_at <= ${endParamIdx}`;
  notExistsCond += ')';
  legConds.push(notExistsCond);

  const [logRows, legRows] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT
        agent_id as "agentId",
        COUNT(*)::int as "totalCalls",
        COUNT(CASE WHEN called_at >= ${tsIdx} AND called_at <= ${teIdx} THEN 1 END)::int as "todayCalls",
        COUNT(CASE WHEN source = 'workflow' THEN 1 END)::int as "workflowCalls",
        COUNT(CASE WHEN source = 'contacts' THEN 1 END)::int as "contactsCalls",
        COUNT(CASE WHEN source = 'leads' THEN 1 END)::int as "leadsCalls",
        COUNT(CASE WHEN source = 'callbacks' THEN 1 END)::int as "callbacksCalls",
        COUNT(CASE WHEN source = 'appointments' THEN 1 END)::int as "appointmentsCalls"
      FROM call_logs
      WHERE ${logConds.join(' AND ')}
      GROUP BY agent_id`,
      ...params
    ),
    prisma.$queryRawUnsafe(
      `SELECT
        c.assigned_to as "agentId",
        COUNT(*)::int as "legacyCalls",
        COUNT(CASE WHEN c.disposed_at >= ${tsIdx} AND c.disposed_at <= ${teIdx} THEN 1 END)::int as "legacyTodayCalls"
      FROM contacts c
      WHERE ${legConds.join(' AND ')}
      GROUP BY c.assigned_to`,
      ...params
    ),
  ]);

  const map = new Map();
  for (const r of logRows) {
    map.set(r.agentId, {
      callsCount: r.totalCalls || 0,
      todayCalls: r.todayCalls || 0,
      breakdown: {
        workflow: r.workflowCalls || 0,
        contacts: r.contactsCalls || 0,
        leads: r.leadsCalls || 0,
        callbacks: r.callbacksCalls || 0,
        appointments: r.appointmentsCalls || 0,
      },
    });
  }
  for (const l of legRows) {
    const cur = map.get(l.agentId) || {
      callsCount: 0,
      todayCalls: 0,
      breakdown: { workflow: 0, contacts: 0, leads: 0, callbacks: 0, appointments: 0 },
    };
    cur.callsCount += l.legacyCalls || 0;
    cur.todayCalls += l.legacyTodayCalls || 0;
    cur.breakdown.workflow += l.legacyCalls || 0;
    map.set(l.agentId, cur);
  }
  return map;
}

module.exports = {
  normalizeCallSource,
  recordCallLog,
  countCallsInRange,
  getAgentCallSummaryRows,
};
