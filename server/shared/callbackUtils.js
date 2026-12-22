const { prisma } = require('./db');

function normalizePhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

async function findMatchingCallbacks(normalized, adminId = null) {
  const params = [`%${normalized}`];
  let adminClause = '';
  if (adminId) {
    params.push(adminId);
    adminClause = ` AND admin_id = $${params.length}`;
  }

  const allCallbacks = await prisma.$queryRawUnsafe(`
    SELECT _id as id, contact_id as "contactId", admin_id as "adminId", fields, remarks, 
           call_back_dt as "callBackDt", created_at as "createdAt", 
           assigned_to as "assignedTo", agent_name as "agentName"
    FROM callbacks
    WHERE (
      regexp_replace(fields->>'Phone', '\\D', '', 'g') LIKE $1 OR
      regexp_replace(fields->>'phone', '\\D', '', 'g') LIKE $1 OR
      regexp_replace(fields->>'Mobile', '\\D', '', 'g') LIKE $1
    )${adminClause}
    ORDER BY created_at DESC
  `, ...params);

  return allCallbacks.filter(cb => {
    const f = cb.fields || {};
    const p = f.Phone || f.phone || f.Mobile;
    if (!p) return false;
    return normalizePhone(p) === normalized;
  });
}

async function consolidateCallbacks(phoneNum, adminId = null) {
  if (!phoneNum) return;
  const normalized = normalizePhone(phoneNum);
  if (!normalized) return;

  try {
    const matchingCallbacks = await findMatchingCallbacks(normalized, adminId);

    if (matchingCallbacks.length <= 1) return;

    const newestCb = matchingCallbacks[0];
    const olderCbs = matchingCallbacks.slice(1);

    let mergedRemarks = newestCb.remarks || '';
    for (const cb of olderCbs) {
      if (cb.remarks && !mergedRemarks.includes(cb.remarks)) {
        mergedRemarks += ` | [Older CB Remark: ${cb.remarks}]`;
      }
    }

    await prisma.callback.update({
      where: { id: newestCb.id },
      data: { remarks: mergedRemarks, lastModified: new Date() }
    });

    if (newestCb.contactId) {
      await prisma.contact.updateMany({
        where: { id: newestCb.contactId },
        data: { remarks: mergedRemarks, lastModified: new Date() }
      });
    }

    const callbackIdsToDelete = olderCbs.map(cb => cb.id);
    if (callbackIdsToDelete.length > 0) {
      await prisma.callback.deleteMany({ where: { id: { in: callbackIdsToDelete } } });
    }
  } catch (error) {
    console.error(`[CONSOLIDATE] Error:`, error);
  }
}

async function cleanupAllCallbacks(phoneNum, adminId = null, options = {}) {
  if (!phoneNum) return;
  const normalized = normalizePhone(phoneNum);
  if (!normalized) return;

  try {
    const matchingCallbacks = await findMatchingCallbacks(normalized, adminId);
    const excludeContactId = options?.excludeContactId || null;

    if (matchingCallbacks.length > 0) {
      const callbackIds = matchingCallbacks.map(cb => cb.id);
      await prisma.callback.deleteMany({ where: { id: { in: callbackIds } } });

      const otherContactIds = matchingCallbacks
        .map(cb => cb.contactId)
        .filter(id => id && (!excludeContactId || String(id) !== String(excludeContactId)));

      if (otherContactIds.length > 0) {
        // Clear stale callback schedule without deleting contact history
        await prisma.contact.updateMany({
          where: {
            id: { in: otherContactIds },
            ...(adminId ? { adminId } : {}),
            disposition: 'CallBack'
          },
          data: {
            callBackDt: null,
            cbReminderSent: false,
            lateNotified: false,
            status: null,
            lastModified: new Date()
          }
        });
      }
    }
  } catch (error) {
    console.error(`[CLEANUP] Error:`, error);
  }
}

module.exports = {
  normalizePhone,
  consolidateCallbacks,
  cleanupAllCallbacks
};
