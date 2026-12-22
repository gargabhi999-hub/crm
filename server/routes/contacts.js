const router = require('express').Router();
const { prisma } = require('../shared/db');
const { authorize, verify } = require('../shared/authMiddleware');
const { resolveUserNamesForRecords } = require('../shared/userResolver');
const { consolidateCallbacks, cleanupAllCallbacks, normalizePhone } = require('../shared/callbackUtils');
const { broadcast } = require('../shared/notificationClient');
const { triggerConversionEmail } = require('../shared/triggerConversionEmail');
const { getCache, setCache, invalidateCrmCaches } = require('../shared/redis');
const {
  formatDateTimeIST,
  formatTimeOnlyIST,
  formatRemarkTimestampIST,
  getISTDateRangeBounds,
  getISTTodayBounds,
  parseRemarkDateIST,
} = require('../shared/timeUtils');
const {
  resolveAdminFeatureConfigByAdminId,
  resolveUserFeatureConfig,
} = require('../shared/adminConfig');
const { recordCallLog, countCallsInRange, getAgentCallSummaryRows } = require('../shared/callLogHelper');

async function getTlAgentIds(tlUser) {
  const tlId = tlUser._id || tlUser.id;
  const agents = await prisma.user.findMany({
    where: {
      role: 'agent',
      tlId,
      ...(tlUser.adminId ? { adminId: tlUser.adminId } : {}),
    },
    select: { id: true },
  });
  return agents.map((a) => a.id);
}

async function canAccessContactRecord(user, record) {
  if (!user || !record) return false;
  if (user.role === 'superadmin') return true;
  const uid = user._id || user.id;
  if (user.role === 'admin') {
    return record.adminId === uid;
  }
  if (user.role === 'tl') {
    if (user.adminId && record.adminId && record.adminId !== user.adminId) return false;
    const tlAgentIds = await getTlAgentIds(user);
    return tlAgentIds.includes(record.assignedTo);
  }
  if (user.role === 'agent') {
    return record.assignedTo === uid;
  }
  return false;
}

async function getAccessibleContactsQuery(user, filters = {}, includeDeleted = false) {
  let where = { ...filters };
  if (!includeDeleted && user?.role !== 'superadmin') where.isDeleted = false;

  if (!user || !user.role) {
    where.id = 'non-existent-id-prevent-access';
    return where;
  }

  if (user.role === 'agent') {
    where.assignedTo = user._id || user.id;
  } else if (user.role === 'tl') {
    if (user.adminId) where.adminId = user.adminId;
    const agentIds = await getTlAgentIds(user);
    if (filters.assignedTo) {
      where.assignedTo = agentIds.includes(filters.assignedTo) ? filters.assignedTo : '__no_match__';
    } else {
      where.assignedTo = { in: agentIds };
    }
  } else if (user.role === 'admin') {
    const adminUid = user._id || user.id;
    where.adminId = adminUid;
    if (filters.tlId) {
      const agents = await prisma.user.findMany({
        where: { role: 'agent', tlId: filters.tlId, adminId: adminUid },
        select: { id: true },
      });
      const tlAgentIds = agents.map((a) => a.id);
      if (filters.assignedTo) {
        where.assignedTo = tlAgentIds.includes(filters.assignedTo) ? filters.assignedTo : '__no_match__';
      } else {
        where.assignedTo = { in: tlAgentIds };
      }
      delete where.tlId;
    }
  }
  return where;
}

function buildSqlWhere(whereQuery, params = []) {
  const clauses = [];
  
  for (const [key, value] of Object.entries(whereQuery)) {
    if (value === undefined) continue;

    let colName = key;
    if (key === 'isDeleted') colName = 'is_deleted';
    else if (key === 'assignedTo') colName = 'assigned_to';
    else if (key === 'adminId') colName = 'admin_id';
    else if (key === 'batchId') colName = 'batch_id';
    else if (key === 'disposition') colName = 'disposition';

    if (value === null) {
      clauses.push(`${colName} IS NULL`);
    } else if (typeof value === 'object' && value !== null) {
      if (value.in) {
        if (value.in.length === 0) {
          clauses.push('1 = 0');
        } else {
          const placeHolders = value.in.map(v => {
            params.push(v);
            return `$${params.length}`;
          }).join(', ');
          clauses.push(`${colName} IN (${placeHolders})`);
        }
      } else if (value.not !== undefined) {
        if (value.not === null) {
          clauses.push(`${colName} IS NOT NULL`);
        } else {
          params.push(value.not);
          clauses.push(`${colName} <> $${params.length}`);
        }
      }
    } else {
      params.push(value);
      clauses.push(`${colName} = $${params.length}`);
    }
  }

  return {
    clause: clauses.length > 0 ? clauses.join(' AND ') : '1 = 1',
    params
  };
}

router.get('/', verify, authorize(['superadmin', 'admin', 'tl', 'agent']), async (req, res) => {
  try {
    const { disposition, agentId, tlId, search, batchId, page, limit } = req.query;

    let isPhoneSearchInvalid = false;
    if (search && search.trim()) {
      const q = search.trim();
      const isPhoneLike = /^[0-9\s+\-()]+$/.test(q);
      const digitCount = (q.match(/\d/g) || []).length;
      if (isPhoneLike && digitCount > 0 && digitCount < 5) {
        isPhoneSearchInvalid = true;
      }
    }

    // Restrict agents from viewing all contacts directly without search term or with invalid short phone search
    if (req.user.role === 'agent' && (!disposition || disposition === 'all') && (!search || !search.trim() || isPhoneSearchInvalid)) {
      if (page) {
        return res.json({
          contacts: [],
          total: 0,
          page: parseInt(page) || 1,
          limit: parseInt(limit) || 50,
          pages: 0,
          totalLeadValue: 0
        });
      } else {
        return res.json([]);
      }
    }
    const filters = {};
    if (disposition === 'pending') filters.disposition = null;
    else if (disposition) filters.disposition = disposition;
    if (batchId) filters.batchId = batchId;

    if (req.user.role !== 'agent' && agentId) {
      filters.assignedTo = agentId;
    }
    if (req.user.role === 'admin' && tlId) filters.tlId = tlId;
    
    let whereQuery = await getAccessibleContactsQuery(req.user, filters);

    if (search && search.trim()) {
      const q = search.trim();
      const sqlParams = [];
      const { clause: baseClause, params } = buildSqlWhere(whereQuery, sqlParams);
      
      params.push(`%${q}%`);
      const searchParamIdx = params.length;
      
      const whereClause = `${baseClause} AND (
        remarks ILIKE $${searchParamIdx} 
        OR agent_name ILIKE $${searchParamIdx} 
        OR fields::text ILIKE $${searchParamIdx}
      )`;

      // Count total matches
      const countSql = `SELECT COUNT(*)::int as count FROM contacts WHERE ${whereClause}`;
      const countResult = await prisma.$queryRawUnsafe(countSql, ...params);
      const total = countResult[0]?.count || 0;

      let contacts = [];
      const pageNum = parseInt(page) || 1;
      const limitNum = parseInt(limit) || 50;
      const skipNum = (pageNum - 1) * limitNum;

      if (page) {
        const queryParams = [...params];
        queryParams.push(limitNum);
        const limitParamIdx = queryParams.length;
        queryParams.push(skipNum);
        const offsetParamIdx = queryParams.length;

        const selectSql = `
          SELECT _id as id FROM contacts 
          WHERE ${whereClause} 
          ORDER BY created_at DESC 
          LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}
        `;
        const idsResult = await prisma.$queryRawUnsafe(selectSql, ...queryParams);
        const ids = idsResult.map(item => item.id);

        if (ids.length > 0) {
          contacts = await prisma.contact.findMany({
            where: { id: { in: ids } },
            orderBy: { createdAt: 'desc' }
          });
        }
      } else {
        const selectSql = `
          SELECT _id as id FROM contacts 
          WHERE ${whereClause} 
          ORDER BY created_at DESC
          LIMIT 500
        `;
        const idsResult = await prisma.$queryRawUnsafe(selectSql, ...params);
        const ids = idsResult.map(item => item.id);

        if (ids.length > 0) {
          contacts = await prisma.contact.findMany({
            where: { id: { in: ids } },
            orderBy: { createdAt: 'desc' }
          });
        }
      }

      const userMap = await resolveUserNamesForRecords(contacts);
      
      contacts = contacts.map(c => {
        const agent = c.assignedTo ? userMap[c.assignedTo] : null;
        const tl = agent?.tlId ? userMap[agent.tlId] : null;
        const admin = agent?.adminId ? userMap[agent.adminId] : (c.adminId ? userMap[c.adminId] : null);
        
        return {
          ...c, _id: c.id,
          agentName: agent ? agent.name : 'Unassigned',
          tlName: tl ? tl.name : 'N/A',
          adminName: admin ? admin.name : 'N/A'
        };
      });

      if (page) {
        let totalLeadValue = 0;
        if (disposition === 'Lead') {
          const sumSql = `SELECT SUM(lead_amount)::float as sum FROM contacts WHERE ${whereClause}`;
          const sumResult = await prisma.$queryRawUnsafe(sumSql, ...params);
          totalLeadValue = sumResult[0]?.sum || 0;
        }

        return res.json({ 
          contacts, 
          total, 
          page: pageNum, 
          limit: limitNum, 
          pages: Math.ceil(total / limitNum), 
          totalLeadValue 
        });
      } else {
        return res.json(contacts);
      }
    }

    if (page) {
      const pageNum = parseInt(page) || 1;
      const limitNum = parseInt(limit) || 50;
      const skipNum = (pageNum - 1) * limitNum;

      const [total, contactsRaw] = await Promise.all([
        prisma.contact.count({ where: whereQuery }),
        prisma.contact.findMany({
          where: whereQuery,
          orderBy: { createdAt: 'desc' },
          skip: skipNum,
          take: limitNum
        })
      ]);
      let contacts = contactsRaw;
      const userMap = await resolveUserNamesForRecords(contacts);

      contacts = contacts.map(c => {
        const agent = c.assignedTo ? userMap[c.assignedTo] : null;
        const tl = agent?.tlId ? userMap[agent.tlId] : null;
        const admin = agent?.adminId ? userMap[agent.adminId] : (c.adminId ? userMap[c.adminId] : null);
        
        return {
          ...c, _id: c.id,
          agentName: agent ? agent.name : 'Unassigned',
          tlName: tl ? tl.name : 'N/A',
          adminName: admin ? admin.name : 'N/A'
        };
      });

      let totalLeadValue = 0;
      if (disposition === 'Lead') {
        const agg = await prisma.contact.aggregate({
          where: whereQuery,
          _sum: { leadAmount: true }
        });
        totalLeadValue = agg._sum.leadAmount || 0;
      }

      return res.json({ contacts, total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum), totalLeadValue });
    } else {
      const contactsRaw = await prisma.contact.findMany({ where: whereQuery, orderBy: { createdAt: 'desc' }, take: 500 });
      let contacts = contactsRaw;
      const userMap = await resolveUserNamesForRecords(contacts);

      contacts = contacts.map(c => {
        const agent = c.assignedTo ? userMap[c.assignedTo] : null;
        const tl = agent?.tlId ? userMap[agent.tlId] : null;
        const admin = agent?.adminId ? userMap[agent.adminId] : (c.adminId ? userMap[c.adminId] : null);
        
        return {
          ...c, _id: c.id,
          agentName: agent ? agent.name : 'Unassigned',
          tlName: tl ? tl.name : 'N/A',
          adminName: admin ? admin.name : 'N/A'
        };
      });
      return res.json(contacts);
    }
  } catch (err) {
    console.error('Fetch contacts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:id/dispose', verify, authorize(['superadmin', 'admin', 'tl', 'agent']), async (req, res) => {
  try {
    const { disposition, remarks, appointmentDt, leadAmount, callBackDt, status, statusDetails, transactionId, callSource } = req.body;
    const contact = await prisma.contact.findFirst({
      where: { id: req.params.id, isDeleted: false }
    });

    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const orgConfig = contact.adminId
      ? await resolveAdminFeatureConfigByAdminId(contact.adminId)
      : await resolveUserFeatureConfig(req.user);

    if (callSource === 'contacts' && req.user.role !== 'superadmin' && orgConfig.modules?.allContactsCallDispose === false) {
      return res.status(403).json({ error: 'All Contacts Call & Disposition is disabled by Super Admin.' });
    }

    const apptPolicy = orgConfig.behavior?.appointmentPolicy || 'default';
    const cbPolicy = orgConfig.behavior?.callbackPolicy || 'default';

    const DISP_LABELS = {
      'Lead': 'Lead', 'Appointment': 'Appointment', 'CallNotAnswered': 'Call Not Answered',
      'HungUp': 'Hung Up', 'Invalid': 'Invalid / Wrong No.', 'DoNotCall': 'Do Not Call', 'CallBack': 'Call Back',
      'NotInterested': 'Not Interested', 'LanguageBarrier': 'Language Barrier'
    };
    
    const dispositionLabel = DISP_LABELS[disposition] || disposition;
    const dateStr = formatRemarkTimestampIST(new Date());
    const agentName = req.user.name || req.user.username || 'Agent';
    const newRemarkEntry = `[${dispositionLabel} by ${agentName} on ${dateStr}]: ${remarks || ''}`;
    const updatedRemarks = contact.remarks ? `${contact.remarks} | ${newRemarkEntry}` : newRemarkEntry;

    // Check if this contact is an Appointment or Callback child
    const [existingAppt, existingCb] = await Promise.all([
      prisma.appointment.findFirst({ where: { contactId: req.params.id } }),
      prisma.callback.findFirst({ where: { contactId: req.params.id } })
    ]);
    const isApptChild = !!existingAppt || contact.disposition === 'Appointment' || !!contact.appointmentDt;
    const isCbChild = !isApptChild && (!!existingCb || contact.disposition === 'CallBack' || !!contact.callBackDt);

    const callerId = req.user._id || req.user.id;
    const actorAgentId = req.user.role === 'agent' ? callerId : (contact.assignedTo || callerId);
    const effectiveAdminId = contact.adminId || req.user.adminId || (req.user.role === 'admin' ? callerId : null);
    const effectiveSource = callSource || (isApptChild ? 'appointments' : isCbChild ? 'callbacks' : 'workflow');

    // Only retry outcomes (CallNotAnswered / HungUp) keep the parent Appointment or Callback active,
    // UNLESS Admin configured "delete_on_call_or_workflow".
    const RETAIN_ON_RETRY = new Set(['CallNotAnswered', 'HungUp']);
    const shouldRetainAppt = RETAIN_ON_RETRY.has(disposition) && apptPolicy !== 'delete_on_call_or_workflow';
    const shouldRetainCb = RETAIN_ON_RETRY.has(disposition) && cbPolicy !== 'delete_on_call_or_workflow';

    // Non-terminal retry on an Appointment child: keep in appointments, update remarks
    if (isApptChild && shouldRetainAppt) {
      // Determine target appointment date:
      // 1. If agent explicitly selected/rescheduled appointmentDt in req.body, use it
      // 2. Otherwise retain the contact's existing appointment date, or existingAppt date, or fallback to now
      let targetApptDt;
      if (appointmentDt && !isNaN(new Date(appointmentDt).getTime())) {
        targetApptDt = new Date(appointmentDt);
      } else if (existingAppt?.appointmentDt) {
        targetApptDt = new Date(existingAppt.appointmentDt);
      } else if (contact.appointmentDt) {
        targetApptDt = new Date(contact.appointmentDt);
      } else {
        targetApptDt = new Date();
      }

      if (existingAppt) {
        await prisma.appointment.update({
          where: { id: existingAppt.id },
          data: {
            remarks: updatedRemarks,
            appointmentDt: targetApptDt,
            lastModified: new Date()
          }
        });
      } else {
        await prisma.appointment.create({
          data: {
            contactId: contact.id,
            fields: contact.fields || {},
            batchId: contact.batchId,
            assignedTo: contact.assignedTo || req.user._id || req.user.id,
            agentName: req.user.name,
            appointmentDt: targetApptDt,
            remarks: updatedRemarks,
            adminId: contact.adminId,
            lastModified: new Date()
          }
        });
      }

      await prisma.contact.update({
        where: { id: req.params.id },
        data: {
          disposition: 'Appointment',
          subDisposition: disposition,
          remarks: updatedRemarks,
          appointmentDt: targetApptDt,
          lastCallAttempt: new Date(),
          callAttempts: (contact.callAttempts || 0) + 1,
          rechurnCount: (contact.rechurnCount || 0) + 1,
          disposedBy: req.user._id || req.user.id,
          disposedAt: new Date(),
          lastModified: new Date(),
          queueOrder: 999999
        }
      });

      await recordCallLog({
        contactId: req.params.id,
        agentId: actorAgentId,
        adminId: effectiveAdminId,
        source: effectiveSource,
        disposition,
        status: 'Retained Appointment',
        remarks,
      });

      await invalidateCrmCaches();
      broadcast('contact_disposed', { contactId: req.params.id, disposition, agentName: req.user.name });
      broadcast('dashboard_update');
      broadcast('contacts_updated');
      return res.json({ success: true, isChildRetained: true, retainedType: 'appointment' });
    }

    // Non-terminal retry on a Callback child: keep in callbacks, update remarks
    if (isCbChild && shouldRetainCb) {
      // Determine target callback date:
      // 1. If agent explicitly selected/rescheduled callBackDt in req.body, use it
      // 2. Otherwise retain the contact's existing callback date, or existingCb date, or fallback to now
      let targetCbDt;
      if (callBackDt && !isNaN(new Date(callBackDt).getTime())) {
        targetCbDt = new Date(callBackDt);
      } else if (existingCb?.callBackDt) {
        targetCbDt = new Date(existingCb.callBackDt);
      } else if (contact.callBackDt) {
        targetCbDt = new Date(contact.callBackDt);
      } else {
        targetCbDt = new Date();
      }

      if (existingCb) {
        await prisma.callback.update({
          where: { id: existingCb.id },
          data: {
            remarks: updatedRemarks,
            callBackDt: targetCbDt,
            status: 'Call Back',
            lastModified: new Date()
          }
        });
      } else {
        await prisma.callback.create({
          data: {
            contactId: contact.id,
            fields: contact.fields || {},
            batchId: contact.batchId,
            assignedTo: contact.assignedTo || req.user._id || req.user.id,
            agentName: req.user.name,
            callBackDt: targetCbDt,
            remarks: updatedRemarks,
            adminId: contact.adminId,
            status: 'Call Back',
            source: 'workflow',
            lastModified: new Date()
          }
        });
      }

      await prisma.contact.update({
        where: { id: req.params.id },
        data: {
          disposition: 'CallBack',
          status: 'Call Back',
          subDisposition: disposition,
          remarks: updatedRemarks,
          callBackDt: targetCbDt,
          lastCallAttempt: new Date(),
          callAttempts: (contact.callAttempts || 0) + 1,
          rechurnCount: (contact.rechurnCount || 0) + 1,
          disposedBy: req.user._id || req.user.id,
          disposedAt: new Date(),
          lastModified: new Date(),
          queueOrder: 999999
        }
      });

      await recordCallLog({
        contactId: req.params.id,
        agentId: actorAgentId,
        adminId: effectiveAdminId,
        source: effectiveSource,
        disposition,
        status: 'Call Back',
        remarks,
      });

      await invalidateCrmCaches();
      broadcast('contact_disposed', { contactId: req.params.id, disposition, agentName: req.user.name });
      broadcast('dashboard_update');
      broadcast('contacts_updated');
      return res.json({ success: true, isChildRetained: true, retainedType: 'callback' });
    }

    const isLeadCallback = disposition === 'Lead' && (status === 'Call Back' || status === 'CallBack');
    const update = {
      disposition,
      subDisposition: null,
      remarks: updatedRemarks,
      disposedBy: req.user._id || req.user.id,
      disposedAt: new Date(),
      lastCallAttempt: new Date(),
      callAttempts: (contact.callAttempts || 0) + 1,
      lastModified: new Date(),
      lateNotified: false,
    };

    if (disposition !== 'Appointment') {
      update.appointmentDt = null;
      update.appointmentStatus = null;
      update.reminderSent = false;
    }
    if (disposition !== 'CallBack' && !isLeadCallback) {
      update.callBackDt = null;
      update.cbReminderSent = false;
      if (contact.status === 'Call Back' || contact.status === 'CallBack' || contact.disposition === 'CallBack') {
        update.status = null;
      }
    }

    if (disposition === 'Lead') {
      update.leadAmount = parseFloat(leadAmount) || 0;
      update.conversionDate = new Date();
      update.queueOrder = 999999;
      if (status) update.status = status;
      if (transactionId) update.transactionId = transactionId;
      if (req.body.utrCharity !== undefined) update.utrCharity = req.body.utrCharity;
      if (req.body.charityAmount !== undefined) update.charityAmount = parseFloat(req.body.charityAmount) || 0;
      if (req.body.isCharityConfirmed !== undefined) update.isCharityConfirmed = Boolean(req.body.isCharityConfirmed);
      if (callBackDt) { update.callBackDt = new Date(callBackDt); update.cbReminderSent = false; update.lateNotified = false; }
      if (appointmentDt) { update.appointmentDt = new Date(appointmentDt); update.reminderSent = false; update.lateNotified = false; }
    } else if (disposition === 'Appointment') {
      update.appointmentDt = appointmentDt ? new Date(appointmentDt) : null;
      update.reminderSent = false;
      update.lateNotified = false;
      update.queueOrder = 999999;
    } else if (disposition === 'CallBack') {
      update.callBackDt = callBackDt ? new Date(callBackDt) : null;
      update.cbReminderSent = false;
      update.lateNotified = false;
      update.queueOrder = 999999; update.status = 'Call Back';
    } else if (disposition === 'CallNotAnswered' || disposition === 'HungUp') {
      update.rechurnCount = (contact.rechurnCount || 0) + 1;
      update.lastCallAttempt = new Date();
      if (update.rechurnCount >= 3) {
        update.queueOrder = 999999;
      } else {
        const maxOrderContact = await prisma.contact.findFirst({
          where: { assignedTo: req.user._id || req.user.id, queueOrder: { lt: 999999 } },
          orderBy: { queueOrder: 'desc' }
        });
        update.queueOrder = maxOrderContact ? (maxOrderContact.queueOrder + 1) : 1;
      }
    } else {
      update.queueOrder = 999999;
    }

    await prisma.contact.update({ where: { id: req.params.id }, data: update });

    const fields = contact.fields || {};
    const phoneNum = fields.Phone || fields.phone || fields.Mobile;
    const isRetryDisp = RETAIN_ON_RETRY.has(disposition);

    if (disposition !== 'Appointment') {
      if (apptPolicy === 'retain_after_complete' && (existingAppt || isApptChild) && !isRetryDisp) {
        const completedStatus = `Completed (${dispositionLabel})`;
        if (existingAppt) {
          await prisma.appointment.update({
            where: { id: existingAppt.id },
            data: { status: completedStatus, remarks: updatedRemarks, lastModified: new Date() },
          });
        } else {
          await prisma.appointment.create({
            data: {
              contactId: contact.id,
              fields: contact.fields || {},
              batchId: contact.batchId,
              assignedTo: contact.assignedTo || callerId,
              agentName: contact.agentName || req.user.name,
              adminId: contact.adminId,
              appointmentDt: contact.appointmentDt || new Date(),
              status: completedStatus,
              remarks: updatedRemarks,
              lastModified: new Date(),
            },
          });
        }
      } else {
        await prisma.appointment.deleteMany({ where: { contactId: req.params.id } });
      }
    }

    if (disposition !== 'CallBack' && !isLeadCallback) {
      if (cbPolicy === 'retain_after_complete' && (existingCb || isCbChild) && !isRetryDisp) {
        const completedStatus = `Completed (${dispositionLabel})`;
        if (existingCb) {
          await prisma.callback.update({
            where: { id: existingCb.id },
            data: { status: completedStatus, remarks: updatedRemarks, lastModified: new Date() },
          });
        } else {
          await prisma.callback.create({
            data: {
              contactId: contact.id,
              fields: contact.fields || {},
              batchId: contact.batchId,
              assignedTo: contact.assignedTo || callerId,
              agentName: contact.agentName || req.user.name,
              adminId: contact.adminId,
              callBackDt: contact.callBackDt || new Date(),
              status: completedStatus,
              source: 'workflow',
              remarks: updatedRemarks,
              lastModified: new Date(),
            },
          });
        }
      } else {
        await prisma.callback.deleteMany({ where: { contactId: req.params.id } });
        if (phoneNum) {
          await cleanupAllCallbacks(phoneNum, contact.adminId || null, { excludeContactId: req.params.id });
        }
      }

      await prisma.lead.updateMany({
        where: {
          contactId: req.params.id,
          status: { in: ['Call Back', 'CallBack'] },
        },
        data: {
          status: disposition === 'NotInterested' ? 'Not Interested' : disposition,
          remarks: updatedRemarks,
          lastModified: new Date(),
        },
      });
    }

    let emailResult = null;
    if (disposition === 'Lead') {
      await prisma.lead.create({
        data: {
          contactId: req.params.id, fields: contact.fields || {}, batchId: contact.batchId,
          assignedTo: req.user._id || req.user.id, agentName: req.user.name,
          leadAmount: parseFloat(leadAmount) || 0, status: status || 'Pending',
          remarks: remarks || '',
          adminId: contact.adminId,
          transactionId: transactionId,
          utrCharity: req.body.utrCharity || null,
          charityAmount: req.body.charityAmount ? parseFloat(req.body.charityAmount) : null,
          isCharityConfirmed: Boolean(req.body.isCharityConfirmed),
          conversionDate: status === 'Converted' ? new Date() : null
        }
      });
      if (status === 'Converted') {
        triggerConversionEmail(req.params.id, req.body.receiptImage).then(emailResult => {
            broadcast('email_status', {
                agentId: req.user._id || req.user.id,
                success: emailResult.success,
                reason: emailResult.reason
            });
        }).catch(err => {
            broadcast('email_status', {
                agentId: req.user._id || req.user.id,
                success: false,
                reason: err.message
            });
        });
      }
    } else if (disposition === 'Appointment') {
      if (apptPolicy === 'delete_on_call_or_workflow') {
        await prisma.appointment.deleteMany({ where: { contactId: req.params.id } });
      }
      await prisma.appointment.create({
        data: {
          contactId: req.params.id, fields: contact.fields || {}, batchId: contact.batchId,
          assignedTo: req.user._id || req.user.id, agentName: req.user.name,
          appointmentDt: appointmentDt ? new Date(appointmentDt) : new Date(),
          remarks: updatedRemarks || remarks || '', adminId: contact.adminId
        }
      });
    } else if (disposition === 'CallBack') {
      if (cbPolicy === 'delete_on_call_or_workflow') {
        await prisma.callback.deleteMany({ where: { contactId: req.params.id } });
      }
      await prisma.callback.create({
        data: {
          contactId: req.params.id, fields: contact.fields || {}, batchId: contact.batchId,
          assignedTo: contact.assignedTo || req.user._id || req.user.id, agentName: contact.agentName || req.user.name,
          callBackDt: callBackDt ? new Date(callBackDt) : new Date(),
          remarks: updatedRemarks, adminId: contact.adminId, status: 'Call Back', source: callSource || 'workflow'
        }
      });
      if (phoneNum && cbPolicy !== 'delete_on_call_or_workflow') {
        await consolidateCallbacks(phoneNum, contact.adminId || null);
      }
    }

    await recordCallLog({
      contactId: req.params.id,
      agentId: actorAgentId,
      adminId: effectiveAdminId,
      source: effectiveSource,
      disposition,
      status: update.status || null,
      remarks,
    });

    await invalidateCrmCaches();
    broadcast('contact_disposed', { contactId: req.params.id, disposition, status: update.status, agentName: req.user.name });
    broadcast('dashboard_update');
    broadcast('contacts_updated');
    res.json({ success: true, emailResult });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:id/confirm-charity', verify, authorize(['superadmin', 'admin', 'tl', 'agent']), async (req, res) => {
  try {
    const contactId = req.params.id;
    const { utrCharity, charityAmount } = req.body;

    if (!utrCharity || charityAmount === undefined || charityAmount === null || charityAmount === '') {
      return res.status(400).json({ error: 'Both UTR-Charity and Charity Amount are required' });
    }

    const numAmount = parseFloat(charityAmount);
    if (isNaN(numAmount) || numAmount < 0) {
      return res.status(400).json({ error: 'Please provide a valid Charity Amount' });
    }

    const now = new Date();
    const confirmedBy = req.user.name || req.user.username || 'Agent';

    const charityData = {
      utrCharity: String(utrCharity).trim(),
      charityAmount: numAmount,
      isCharityConfirmed: true,
      charityConfirmedAt: now,
      charityConfirmedBy: confirmedBy
    };

    // Update Contact
    await prisma.contact.update({
      where: { id: contactId },
      data: charityData
    }).catch(e => console.warn('Charity confirm contact update note:', e.message));

    // Update Lead(s)
    await prisma.lead.updateMany({
      where: {
        OR: [
          { id: contactId },
          { contactId }
        ]
      },
      data: charityData
    }).catch(e => console.warn('Charity confirm lead update note:', e.message));

    broadcast('lead_updated', {
      contactId,
      leadId: contactId,
      data: charityData,
      agentId: req.user._id || req.user.id,
      agentName: req.user.name
    });
    broadcast('dashboard_update');
    broadcast('contacts_updated');

    res.json({
      success: true,
      message: 'Lead confirmed by charity successfully',
      data: charityData
    });
  } catch (err) {
    console.error('Confirm charity error:', err);
    res.status(500).json({ error: 'Failed to confirm lead by charity' });
  }
});

router.get('/notifications', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const now = new Date();
    const fiveMinLater = new Date(now.getTime() + 5 * 60 * 1000);
    const userId = req.user._id || req.user.id;
    const contactQuery = { assignedTo: userId, isDeleted: false };
    const notifications = [];
    const seen = new Set(); // Prevent duplicates across contacts and dedicated tables

    const getName = (f = {}) => f?.Name || f?.name || f?.['Customer Name'] || 'Unknown';
    const getPhone = (f = {}) => f?.Phone || f?.phone || f?.Mobile || f?.mobile || '';

    // --- Upcoming within 5 min: Appointments & Callbacks ---
    const [upcomingAppts, upcomingCbs] = await Promise.all([
      prisma.contact.findMany({
        where: { ...contactQuery, disposition: 'Appointment', appointmentDt: { gte: now, lte: fiveMinLater } },
        orderBy: { appointmentDt: 'asc' },
        take: 10,
      }),
      prisma.contact.findMany({
        where: {
          ...contactQuery,
          OR: [{ disposition: 'CallBack' }, { status: 'Call Back' }],
          callBackDt: { gte: now, lte: fiveMinLater },
        },
        orderBy: { callBackDt: 'asc' },
        take: 10,
      }),
    ]);

    upcomingAppts.forEach((a) => {
      const key = `up_appt_${a.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const mins = Math.max(1, Math.round((new Date(a.appointmentDt) - now) / 60000));
      const phone = getPhone(a.fields);
      notifications.push({
        contactId: a.id,
        phone,
        scheduledAt: a.appointmentDt,
        breached: false,
        type: 'appointment',
        title: `Appointment in ${mins} Min`,
        message: `${getName(a.fields)}${phone ? ` (${phone})` : ''} at ${formatTimeOnlyIST(a.appointmentDt)}`,
        path: '/appointments',
      });
    });

    upcomingCbs.forEach((c) => {
      const key = `up_cb_${c.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const mins = Math.max(1, Math.round((new Date(c.callBackDt) - now) / 60000));
      const phone = getPhone(c.fields);
      notifications.push({
        contactId: c.id,
        phone,
        scheduledAt: c.callBackDt,
        breached: false,
        type: 'callback',
        title: `Callback in ${mins} Min`,
        message: `${getName(c.fields)}${phone ? ` (${phone})` : ''} at ${formatTimeOnlyIST(c.callBackDt)}`,
        path: '/callbacks',
      });
    });

    // --- Past-due Callbacks from contacts table ---
    const pastDueCallbackContacts = await prisma.contact.findMany({
      where: { ...contactQuery, disposition: 'CallBack', callBackDt: { lt: now } },
      orderBy: { callBackDt: 'desc' }, take: 20
    });
    pastDueCallbackContacts.forEach(c => {
      const key = `cb_contact_${c.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const phone = getPhone(c.fields);
      notifications.push({
        contactId: c.id, phone, scheduledAt: c.callBackDt, breached: true,
        type: 'callback', title: '⚠️ Callback Breached',
        message: `${getName(c.fields)}${phone ? ` (${phone})` : ''} — was due at ${c.callBackDt ? formatDateTimeIST(c.callBackDt) : ''}`,
        path: '/callbacks'
      });
    });

    // --- Past-due Callbacks from callbacks table ---
    const pastDueCallbackRecords = await prisma.callback.findMany({
      where: {
        assignedTo: userId,
        callBackDt: { lt: now },
        OR: [{ status: null }, { NOT: { status: { startsWith: 'Completed' } } }],
      },
      orderBy: { callBackDt: 'desc' }, take: 20
    });
    pastDueCallbackRecords.forEach(cb => {
      const key = `cb_record_${cb.contactId || cb.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const phone = getPhone(cb.fields);
      notifications.push({
        contactId: cb.contactId || cb.id, phone, scheduledAt: cb.callBackDt, breached: true,
        type: 'callback', title: '⚠️ Callback Breached',
        message: `${getName(cb.fields)}${phone ? ` (${phone})` : ''} — was due at ${cb.callBackDt ? formatDateTimeIST(cb.callBackDt) : ''}`,
        path: '/callbacks'
      });
    });

    // --- Past-due Appointments from contacts table ---
    const pastDueAppointmentContacts = await prisma.contact.findMany({
      where: { ...contactQuery, disposition: 'Appointment', appointmentDt: { lt: now } },
      orderBy: { appointmentDt: 'desc' }, take: 20
    });
    pastDueAppointmentContacts.forEach(c => {
      const key = `appt_contact_${c.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const phone = getPhone(c.fields);
      notifications.push({
        contactId: c.id, phone, scheduledAt: c.appointmentDt, breached: true,
        type: 'appointment', title: '⚠️ Appointment Breached',
        message: `${getName(c.fields)}${phone ? ` (${phone})` : ''} — was due at ${c.appointmentDt ? formatDateTimeIST(c.appointmentDt) : ''}`,
        path: '/appointments'
      });
    });

    // --- Past-due Appointments from appointments table ---
    const pastDueAppointmentRecords = await prisma.appointment.findMany({
      where: {
        assignedTo: userId,
        appointmentDt: { lt: now },
        OR: [{ status: null }, { NOT: { status: { startsWith: 'Completed' } } }],
      },
      orderBy: { appointmentDt: 'desc' }, take: 20
    });
    pastDueAppointmentRecords.forEach(appt => {
      const key = `appt_record_${appt.contactId || appt.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      const phone = getPhone(appt.fields);
      notifications.push({
        contactId: appt.contactId || appt.id, phone, scheduledAt: appt.appointmentDt, breached: true,
        type: 'appointment', title: '⚠️ Appointment Breached',
        message: `${getName(appt.fields)}${phone ? ` (${phone})` : ''} — was due at ${appt.appointmentDt ? formatDateTimeIST(appt.appointmentDt) : ''}`,
        path: '/appointments'
      });
    });

    // Limit to 20 total notifications
    res.json(notifications.slice(0, 20));
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/admin-stats', verify, authorize(['superadmin']), async (req, res) => {
  try {
    const { fromDate, toDate } = req.query;
    const admins = await prisma.user.findMany({ where: { role: 'admin', isDeleted: false } });
    
    let queryText = `
      SELECT 
        admin_id as "adminId",
        COUNT(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN 1 END)::int as leads,
        COUNT(CASE WHEN disposition = 'Appointment' THEN 1 END)::int as appointments,
        COUNT(CASE WHEN disposition = 'CallBack' THEN 1 END)::int as callbacks,
        COALESCE(SUM(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN lead_amount END), 0)::float as "totalLeadAmount"
      FROM contacts
      WHERE is_deleted = false AND admin_id IS NOT NULL
    `;
    
    const params = [];
    let paramCount = 1;
    if (fromDate || toDate) {
      const { start, end } = getISTDateRangeBounds(fromDate, toDate);
      if (start) {
        queryText += ` AND disposed_at >= $${paramCount++}`;
        params.push(start);
      }
      if (end) {
        queryText += ` AND disposed_at <= $${paramCount++}`;
        params.push(end);
      }
    }
    
    queryText += ` GROUP BY admin_id`;
    
    const rawStats = await prisma.$queryRawUnsafe(queryText, ...params);

    const statsMap = {};
    rawStats.forEach(s => {
      statsMap[s.adminId] = s;
    });

    const stats = admins.map(a => {
      const s = statsMap[a.id] || { leads: 0, appointments: 0, callbacks: 0, totalLeadAmount: 0 };
      return {
        adminId: a.id,
        name: a.name,
        username: a.username,
        leads: s.leads,
        appointments: s.appointments,
        callbacks: s.callbacks,
        totalLeadAmount: s.totalLeadAmount
      };
    });
    res.json(stats);
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ error: 'Failed to fetch admin stats' });
  }
});

router.get('/stats', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const userId = req.user._id || req.user.id;
    const { agentId, fromDate, toDate, adminId, refresh } = req.query;
    const statsCacheKey = `crm:contacts_stats:v2:${userId}_${req.user.role}_${agentId || ''}_${fromDate || ''}_${toDate || ''}_${adminId || 'all'}`;
    if (refresh !== 'true') {
      const cachedStats = await getCache(statsCacheKey);
      if (cachedStats) {
        return res.json(cachedStats);
      }
    }

    let conditions = ["c.is_deleted = false"];
    let params = [];
    let paramCount = 1;

    if (req.user.role === 'agent') {
      conditions.push(`c.assigned_to = $${paramCount++}`);
      params.push(userId);
    } else if (req.user.role === 'tl') {
      const agents = await prisma.user.findMany({ where: { tlId: userId }, select: { id: true } });
      const agentIds = agents.map(a => a.id);
      if (agentIds.length === 0) {
        const totalAdmins = await prisma.user.count({ where: { role: 'admin', isDeleted: false } });
        return res.json({
          total: 0, pending: 0, lead: 0, appointment: 0, callBack: 0, invalid: 0, hungUp: 0, doNotCall: 0,
          notInterested: 0, languageBarrier: 0,
          totalLeadAmount: 0, totalAdmins, allLead: 0, allLeadAmount: 0, todayCalls: 0,
          convertedLeads: 0, notInterestedLeads: 0, dncLeads: 0, callbackLeads: 0, otherLeads: 0
        });
      }
      if (agentId && agentIds.includes(agentId)) {
        conditions.push(`c.assigned_to = $${paramCount++}`);
        params.push(agentId);
      } else {
        const placeholders = agentIds.map(() => `$${paramCount++}`).join(',');
        conditions.push(`c.assigned_to IN (${placeholders})`);
        params.push(...agentIds);
      }
    } else if (req.user.role === 'admin') {
      const orgUsers = await prisma.user.findMany({
        where: { OR: [{ id: userId }, { adminId: userId }] },
        select: { id: true }
      });
      const orgUserIds = orgUsers.map(u => u.id);
      if (agentId) {
        if (orgUserIds.includes(agentId)) {
          conditions.push(`c.assigned_to = $${paramCount++}`);
          params.push(agentId);
        } else {
          conditions.push('1 = 0');
        }
      } else if (orgUserIds.length > 0) {
        const adminIdx = paramCount++;
        const placeholders = orgUserIds.map(() => `$${paramCount++}`).join(',');
        conditions.push(`(c.admin_id = $${adminIdx} OR c.assigned_to IN (${placeholders}))`);
        params.push(userId, ...orgUserIds);
      } else {
        conditions.push(`c.admin_id = $${paramCount++}`);
        params.push(userId);
      }
    } else { // superadmin
      if (adminId && adminId !== 'all') {
        conditions.push(`c.admin_id = $${paramCount++}`);
        params.push(adminId);
      }
      if (agentId) {
        conditions.push(`c.assigned_to = $${paramCount++}`);
        params.push(agentId);
      }
    }

    if (fromDate || toDate) {
      const { start, end } = getISTDateRangeBounds(fromDate, toDate);
      if (start && end) {
        conditions.push(`(
          (c.disposed_at >= $${paramCount++} AND c.disposed_at <= $${paramCount++})
          OR
          ((c.disposition IS NULL OR c.disposition = '') AND c.created_at >= $${paramCount++} AND c.created_at <= $${paramCount++})
        )`);
        params.push(start, end, start, end);
      } else if (start) {
        conditions.push(`(
          c.disposed_at >= $${paramCount++}
          OR
          ((c.disposition IS NULL OR c.disposition = '') AND c.created_at >= $${paramCount++})
        )`);
        params.push(start, start);
      } else if (end) {
        conditions.push(`(
          c.disposed_at <= $${paramCount++}
          OR
          ((c.disposition IS NULL OR c.disposition = '') AND c.created_at <= $${paramCount++})
        )`);
        params.push(end, end);
      }
    }

    const queryText = `
      SELECT 
        COUNT(*)::int as total,
        COUNT(CASE WHEN c.disposition IS NULL OR c.disposition = '' THEN 1 END)::int as pending,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) = 'Converted' THEN 1 END)::int as lead,
        COUNT(CASE WHEN c.disposition = 'Appointment' THEN 1 END)::int as appointment,
        COUNT(CASE WHEN c.disposition = 'CallBack' THEN 1 END)::int as callback,
        COUNT(CASE WHEN c.disposition = 'Invalid' THEN 1 END)::int as invalid,
        COUNT(CASE WHEN c.disposition = 'HungUp' THEN 1 END)::int as hungup,
        COUNT(CASE WHEN c.disposition = 'CallNotAnswered' THEN 1 END)::int as callnotanswered,
        COUNT(CASE WHEN c.disposition = 'DoNotCall' THEN 1 END)::int as donotcall,
        COUNT(CASE WHEN c.disposition = 'NotInterested' THEN 1 END)::int as notinterested,
        COUNT(CASE WHEN c.disposition = 'LanguageBarrier' THEN 1 END)::int as languagebarrier,
        COALESCE(SUM(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) = 'Converted' THEN COALESCE(c.charity_amount, l.charity_amount, l.lead_amount, c.lead_amount) END), 0)::float as totalleadamount,
        COUNT(CASE WHEN c.disposition = 'Lead' THEN 1 END)::int as alllead,
        COALESCE(SUM(CASE WHEN c.disposition = 'Lead' THEN COALESCE(c.charity_amount, l.charity_amount, l.lead_amount, c.lead_amount) END), 0)::float as allleadamount,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) = 'Converted' THEN 1 END)::int as convertedleads,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) = 'Not Interested' THEN 1 END)::int as notinterestedleads,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) IN ('DNC/DND', 'DNC', 'DND', 'Do Not Call') THEN 1 END)::int as dncleads,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status) IN ('Call Back', 'CallBack') THEN 1 END)::int as callbackleads,
        COUNT(CASE WHEN c.disposition = 'Lead' AND COALESCE(l.status, c.status, '') NOT IN ('Converted', 'Not Interested', 'DNC/DND', 'DNC', 'DND', 'Do Not Call', 'Call Back', 'CallBack') THEN 1 END)::int as otherleads
      FROM contacts c
      LEFT JOIN LATERAL (
        SELECT status, lead_amount, charity_amount
        FROM leads l
        WHERE c.disposition = 'Lead' AND l.contact_id = c._id
        ORDER BY COALESCE(l.last_modified, l.created_at) DESC NULLS LAST
        LIMIT 1
      ) l ON true
      WHERE ${conditions.join(' AND ')}
    `;

    const statsArray = await prisma.$queryRawUnsafe(queryText, ...params);
    const s = statsArray[0] || {};
    const totalAdmins = await prisma.user.count({ where: { role: 'admin', isDeleted: false } });

    // Calculate total calls done today in IST (Asia/Kolkata) across ALL sources (workflow, contacts, leads, callbacks, appointments)
    const { start: todayStart, end: todayEnd } = getISTTodayBounds();
    let roleScopedAgentIds = null;
    if (req.user.role === 'tl') {
      const tlAgents = await prisma.user.findMany({ where: { tlId: userId }, select: { id: true } });
      roleScopedAgentIds = tlAgents.map((a) => a.id);
    } else if (req.user.role === 'admin') {
      const orgUsers = await prisma.user.findMany({
        where: { OR: [{ id: userId }, { adminId: userId }] },
        select: { id: true },
      });
      roleScopedAgentIds = orgUsers.map((u) => u.id);
    }

    const todayCallsCount = await countCallsInRange({
      role: req.user.role,
      userId,
      agentId,
      adminId,
      agentIds: roleScopedAgentIds,
      start: todayStart,
      end: todayEnd,
    });

    const result = {
      total: s.total || 0,
      pending: s.pending || 0,
      lead: s.lead || 0,
      appointment: s.appointment || 0,
      callBack: s.callback || 0,
      invalid: s.invalid || 0,
      hungUp: s.hungup || 0,
      callNotAnswered: s.callnotanswered || 0,
      doNotCall: s.donotcall || 0,
      notInterested: s.notinterested || 0,
      languageBarrier: s.languagebarrier || 0,
      totalLeadAmount: s.totalleadamount || 0,
      totalAdmins,
      allLead: s.alllead || 0,
      allLeadAmount: s.allleadamount || 0,
      convertedLeads: s.convertedleads || 0,
      notInterestedLeads: s.notinterestedleads || 0,
      dncLeads: s.dncleads || 0,
      callbackLeads: s.callbackleads || 0,
      otherLeads: s.otherleads || 0,
      todayCalls: todayCallsCount || 0
    };
    await setCache(statsCacheKey, result, 25);
    res.json(result);
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

router.get('/agent-calls-summary', verify, authorize(['superadmin', 'admin', 'tl']), async (req, res) => {
  try {
    const userId = req.user._id || req.user.id;
    const { fromDate, toDate } = req.query;

    const userQuery = { role: 'agent', isDeleted: false };
    if (req.user.role === 'tl') userQuery.tlId = userId;
    if (req.user.role === 'admin') userQuery.adminId = userId;

    const agents = await prisma.user.findMany({
      where: userQuery,
      select: { id: true, name: true },
    });
    const agentIds = agents.map((a) => a.id);
    if (agentIds.length === 0) return res.json([]);

    const summaryMap = await getAgentCallSummaryRows({ agentIds, fromDate, toDate });
    const result = agents.map((a) => {
      const entry = summaryMap.get(a.id);
      return {
        agentId: a.id,
        name: a.name || 'Unknown',
        callsCount: entry?.callsCount || 0,
        todayCalls: entry?.todayCalls || 0,
        breakdown: entry?.breakdown || {
          workflow: 0,
          contacts: 0,
          leads: 0,
          callbacks: 0,
          appointments: 0,
        },
      };
    });

    res.json(result);
  } catch (err) {
    console.error('Agent calls summary error:', err);
    res.status(500).json({ error: 'Failed to fetch agent calls summary' });
  }
});

router.get('/agent-queues', verify, authorize(['superadmin', 'admin', 'tl']), async (req, res) => {
  try {
    const userQuery = { role: 'agent', isDeleted: false };
    if (req.user.role === 'tl') userQuery.tlId = req.user._id || req.user.id;
    if (req.user.role === 'admin') userQuery.adminId = req.user._id || req.user.id;
    const agents = await prisma.user.findMany({ where: userQuery });
    const agentIds = agents.map(a => a.id);

    if (agentIds.length === 0) return res.json([]);

    const queuePlaceholders = agentIds.map((_, i) => `$${i + 1}`).join(',');
    const rawQueues = await prisma.$queryRawUnsafe(`
      SELECT 
        assigned_to as "agentId",
        COUNT(*)::int as total,
        COUNT(CASE WHEN disposition IS NULL OR disposition = '' THEN 1 END)::int as pending,
        COUNT(CASE WHEN disposition = 'Lead' THEN 1 END)::int as "allLead",
        COUNT(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN 1 END)::int as lead,
        COUNT(CASE WHEN disposition = 'Appointment' THEN 1 END)::int as appointment,
        COALESCE(SUM(CASE WHEN disposition = 'Lead' THEN COALESCE(charity_amount, lead_amount) END), 0)::float as "allLeadAmount",
        COALESCE(SUM(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN COALESCE(charity_amount, lead_amount) END), 0)::float as "totalLeadAmount"
      FROM contacts
      WHERE is_deleted = false AND assigned_to IN (${queuePlaceholders})
      GROUP BY assigned_to
    `, ...agentIds);

    const queueMap = {};
    rawQueues.forEach(q => {
      queueMap[q.agentId] = q;
    });

    const tls = await prisma.user.findMany({ where: { role: 'tl', isDeleted: false } });
    const tlMap = {};
    tls.forEach(t => tlMap[t.id] = t);

    const result = agents.map(a => {
      const q = queueMap[a.id] || { total: 0, pending: 0, allLead: 0, lead: 0, appointment: 0, allLeadAmount: 0, totalLeadAmount: 0 };
      const tl = a.tlId ? tlMap[a.tlId] : null;
      return {
        agent: { _id: a.id, name: a.name },
        tlName: tl ? tl.name : '—',
        active: a.active,
        total: q.total,
        pending: q.pending,
        allLead: q.allLead || 0,
        lead: q.lead || 0,
        appointment: q.appointment,
        disposed: q.total - q.pending,
        allLeadAmount: q.allLeadAmount || 0,
        totalLeadAmount: q.totalLeadAmount || 0
      };
    });

    res.json(result);
  } catch (err) {
    console.error('Queue error:', err);
    res.status(500).json({ error: 'Failed to fetch queues' });
  }
});

router.get('/queue', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const agentId = req.user._id || req.user.id;
    const now = new Date();
    
    const [total, pending] = await Promise.all([
      prisma.contact.count({ where: { assignedTo: agentId, isDeleted: false } }),
      prisma.contact.count({ 
        where: { 
          assignedTo: agentId, isDeleted: false,
          OR: [
            { disposition: null }, { disposition: '' },
            { disposition: { in: ['CallNotAnswered', 'HungUp'] }, queueOrder: { lt: 999999 } }
          ]
        }
      })
    ]);

    const disposed = total - pending;
    let contact = null;
    let type = 'regular';
    let rechurnNum = 1;
    
    if (req.query.contactId) {
      const targetContact = await prisma.contact.findFirst({
        where: { id: req.query.contactId, assignedTo: agentId, isDeleted: false }
      });
      if (targetContact) {
        const isScheduledTask =
          targetContact.disposition === 'CallBack' ||
          targetContact.disposition === 'Appointment' ||
          targetContact.status === 'Call Back' ||
          targetContact.status === 'CallBack';
        const isDisposed = ['Lead', 'Invalid', 'DoNotCall', 'NotInterested', 'LanguageBarrier'].includes(targetContact.disposition) ||
                           ((targetContact.disposition === 'CallNotAnswered' || targetContact.disposition === 'HungUp') && (targetContact.queueOrder === 999999 || targetContact.rechurnCount >= 3));
        if (isScheduledTask || !isDisposed) {
          contact = targetContact;
        }
      }
    }
    
    if (!contact) {
      const dueCallbacks = await prisma.contact.findMany({
        where: { assignedTo: agentId, disposition: 'CallBack', callBackDt: { lte: now }, queueOrder: { lt: 999999 }, isDeleted: false },
        orderBy: { callBackDt: 'asc' }, take: 1
      });
      
      if (dueCallbacks.length > 0) {
        contact = dueCallbacks[0];
        await prisma.contact.update({ 
          where: { id: contact.id }, 
          data: { queueOrder: -10, callBackDt: null, disposition: null } 
        });
        type = 'callback_due';
      } else {
        const standardPending = await prisma.contact.findMany({
          where: {
            assignedTo: agentId, isDeleted: false,
            OR: [
              { disposition: null }, { disposition: '' },
              { disposition: { in: ['CallNotAnswered', 'HungUp'] }, queueOrder: { lt: 999999 } }
            ]
          },
          orderBy: [{ queueOrder: 'asc' }, { createdAt: 'asc' }], take: 1
        });
        contact = standardPending[0] || null;
      }
    }
    
    if (contact && type !== 'callback_due') {
      if (contact.disposition === 'CallNotAnswered' || contact.disposition === 'HungUp') {
        type = 'rechurn'; rechurnNum = (contact.rechurnCount || 0) + 1;
      } else if (contact.queueOrder === -10) {
        type = 'callback_due';
      }
    }
    
    res.json({
      contact: contact ? { ...contact, _id: contact.id } : null,
      total, pending, disposed, remaining: pending, type, rechurnNum
    });
  } catch (err) {
    console.error('Queue route error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/export-delete-pending', verify, authorize(['superadmin', 'admin']), async (req, res) => {
  try {
    const { agentId } = req.body;
    if (!agentId) {
      return res.status(400).json({ error: 'Agent ID is required.' });
    }

    // Verify agent exists and role is agent
    const agent = await prisma.user.findFirst({
      where: { id: agentId, role: 'agent', isDeleted: false }
    });
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found.' });
    }

    // If logged-in user is admin, make sure the agent belongs to this admin
    if (req.user.role === 'admin') {
      const loggedInAdminId = req.user._id || req.user.id;
      if (agent.adminId !== loggedInAdminId) {
        return res.status(403).json({ error: 'Unauthorized: Agent does not belong to your admin account.' });
      }
    }

    // Fetch the pending contacts for this agent
    const contacts = await prisma.contact.findMany({
      where: {
        assignedTo: agentId,
        OR: [
          { disposition: null },
          { disposition: '' }
        ]
      },
      orderBy: { createdAt: 'desc' }
    });

    if (contacts.length === 0) {
      return res.status(400).json({ error: 'No pending contacts found for this agent.' });
    }

    // Generate CSV contents
    const fieldCols = [...new Set(contacts.flatMap(c => Object.keys(c.fields || {})))];
    const rows = contacts.map((c, index) => {
      const row = {
        'S.No.': index + 1,
        'Contact ID': c.id,
        'Batch ID': c.batchId || '',
        'Agent Name': agent.name || 'Unknown',
        'Created At': c.createdAt ? formatDateTimeIST(c.createdAt) : '',
        'Remarks': c.remarks || ''
      };
      fieldCols.forEach(col => {
        row[col] = c.fields?.[col] || '';
      });
      return row;
    });

    const headers = rows.length ? Object.keys(rows[0]) : [];
    const escapeValue = v => {
      const s = String(v ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const csv = [
      headers.map(escapeValue).join(','),
      ...rows.map(r => headers.map(h => escapeValue(r[h])).join(','))
    ].join('\n');

    // Perform permanent deletion from database
    await prisma.contact.deleteMany({
      where: {
        assignedTo: agentId,
        OR: [
          { disposition: null },
          { disposition: '' }
        ]
      }
    });

    const safeAgentName = (agent.name || 'agent').replace(/[^a-zA-Z0-9]/g, '_');
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="pending_contacts_${safeAgentName}_${Date.now()}.csv"`,
      'Access-Control-Expose-Headers': 'Content-Disposition'
    });

    return res.send(csv);
  } catch (err) {
    console.error('Export and delete pending contacts error:', err);
    res.status(500).json({ error: 'Internal server error during export and delete' });
  }
});

router.delete('/batch/:batchId', verify, authorize(['superadmin', 'admin']), async (req, res) => {
  try {
    const contactWhere = { batchId: req.params.batchId };
    const batchWhere = { id: req.params.batchId };
    if (req.user.role === 'admin') {
      const adminId = req.user._id || req.user.id;
      contactWhere.adminId = adminId;
      batchWhere.adminId = adminId;
    }
    await Promise.all([
      prisma.contact.deleteMany({ where: contactWhere }),
      prisma.batch.deleteMany({ where: batchWhere }),
    ]);
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.post('/bulk-delete', verify, authorize(['superadmin', 'admin']), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !ids.length) return res.status(400).json({ error: 'No IDs provided' });
    const where = { id: { in: ids } };
    if (req.user.role === 'admin') {
      where.adminId = req.user._id || req.user.id;
    }
    await prisma.contact.deleteMany({ where });
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/wipe', verify, authorize(['superadmin']), async (req, res) => {
  try {
    await prisma.contact.deleteMany({});
    await prisma.batch.deleteMany({});
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/wipe/hungup', verify, authorize(['superadmin']), async (req, res) => {
  try {
    await prisma.contact.deleteMany({ where: { disposition: 'HungUp' } });
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:id', verify, authorize(['superadmin', 'admin']), async (req, res) => {
  try {
    const existing = await prisma.contact.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Contact not found' });
    if (req.user.role === 'admin' && existing.adminId !== (req.user._id || req.user.id)) {
      return res.status(403).json({ error: 'Access denied: contact belongs to another company.' });
    }
    await prisma.contact.delete({ where: { id: req.params.id } });
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.post('/bulk-delete-batches', verify, authorize(['superadmin', 'admin']), async (req, res) => {
  try {
    const { batchIds } = req.body;
    if (!batchIds || !batchIds.length) return res.status(400).json({ error: 'No batch IDs provided' });
    const contactWhere = { batchId: { in: batchIds } };
    const batchWhere = { id: { in: batchIds } };
    if (req.user.role === 'admin') {
      const adminId = req.user._id || req.user.id;
      contactWhere.adminId = adminId;
      batchWhere.adminId = adminId;
    }
    await Promise.all([
      prisma.contact.deleteMany({ where: contactWhere }),
      prisma.batch.deleteMany({ where: batchWhere })
    ]);
    await invalidateCrmCaches();
    broadcast('contacts_updated');
    broadcast('dashboard_update');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.get('/:id', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const contact = await prisma.contact.findFirst({ where: { id: req.params.id, isDeleted: false } });
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    res.json({ ...contact, _id: contact.id });
  } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

router.get('/:id/check-callback', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const contactId = req.params.id;
    const contact = await prisma.contact.findUnique({ where: { id: contactId } });
    if (contact && !(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    const orgConfig = contact?.adminId
      ? await resolveAdminFeatureConfigByAdminId(contact.adminId)
      : await resolveUserFeatureConfig(req.user);
    if (orgConfig?.behavior?.callbackPolicy === 'delete_on_call_or_workflow') {
      return res.json({ exists: false });
    }

    const existingCallback = await prisma.callback.findFirst({ where: { contactId } });
    if (existingCallback) {
      if (!contact && !(await canAccessContactRecord(req.user, existingCallback))) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      return res.json({ exists: true, callback: { ...existingCallback, _id: existingCallback.id } });
    }

    if (contact && contact.disposition === 'CallBack' && contact.callBackDt) {
      return res.json({
        exists: true,
        callback: { _id: contact.id, contactId: contact.id, callBackDt: contact.callBackDt, remarks: contact.remarks || '' }
      });
    }

    res.json({ exists: false });
  } catch (err) {
    console.error('Check callback error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/:id/status', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const contact = await prisma.contact.findUnique({ where: { id: req.params.id } });
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    
    if (contact.status === 'Converted' && req.body.status && req.body.status !== 'Converted') {
      return res.status(400).json({ error: 'Cannot change status of a successfully converted lead' });
    }

    const { status, remarks, callBackDt, appointmentDt, leadAmount, recordCall, callSource } = req.body;
    const callerId = req.user._id || req.user.id;
    const update = { 
      status: status || contact.status,
      disposedAt: new Date(),
      disposedBy: callerId,
      lastCallAttempt: new Date(),
      callAttempts: (contact.callAttempts || 0) + 1,
    };

    if (remarks !== undefined) {
      const dateStr = formatRemarkTimestampIST(new Date());
      const updaterName = req.user.name || req.user.username || 'Staff';
      const actionLabel = status ? `Status: ${status}` : 'Status Update';
      const newRemarkEntry = `[${actionLabel} by ${updaterName} on ${dateStr}]: ${remarks}`;
      update.remarks = contact.remarks ? `${contact.remarks} | ${newRemarkEntry}` : newRemarkEntry;
    }

    if (status === 'Call Back') {
      update.disposition = 'Lead';
      update.cbReminderSent = false;
      update.lateNotified = false;
      update.callBackDt = callBackDt ? new Date(callBackDt) : (contact.callBackDt || new Date());
      
      await prisma.lead.updateMany({
        where: { contactId: contact.id },
        data: {
          status: 'Call Back',
          remarks: remarks || 'Status updated to Call Back',
          lastModified: new Date()
        }
      });
      const existingCb = await prisma.callback.findFirst({ where: { contactId: contact.id } });
      if (existingCb) {
        await prisma.callback.update({
          where: { id: existingCb.id },
          data: {
            callBackDt: update.callBackDt,
            remarks: update.remarks || remarks || 'Status updated to Call Back',
            status: 'Call Back',
            lastModified: new Date(),
          }
        });
      } else {
        await prisma.callback.create({
          data: {
            contactId: contact.id,
            fields: contact.fields || {},
            batchId: contact.batchId,
            assignedTo: contact.assignedTo,
            agentName: contact.agentName || req.user.name,
            adminId: contact.adminId,
            callBackDt: update.callBackDt,
            remarks: update.remarks || remarks || 'Status updated to Call Back',
            status: 'Call Back',
            source: 'lead',
          }
        });
      }
      
      const fields = contact.fields || {};
      const phoneNum = fields.Phone || fields.phone || fields.Mobile;
      if (phoneNum) await consolidateCallbacks(phoneNum, contact.adminId || null);

    } else if (status === 'Appointment') {
      update.disposition = 'Appointment';
      update.appointmentDt = appointmentDt ? new Date(appointmentDt) : (contact.appointmentDt || new Date());
      update.callBackDt = null;
      update.cbReminderSent = false;
      update.lateNotified = false;
      
      await prisma.callback.deleteMany({ where: { contactId: contact.id } });
      await prisma.appointment.deleteMany({ where: { contactId: contact.id } });
      await prisma.appointment.create({
        data: {
          contactId: contact.id, fields: contact.fields || {}, batchId: contact.batchId,
          assignedTo: contact.assignedTo, agentName: contact.agentName || req.user.name,
          appointmentDt: update.appointmentDt, remarks: remarks || 'Status updated to Appointment',
          adminId: contact.adminId
        }
      });

    } else if (status === 'Lead') {
      update.disposition = 'Lead';
      update.leadAmount = parseFloat(leadAmount) || contact.leadAmount || 0;
      update.conversionDate = new Date();
      update.callBackDt = null;
      update.cbReminderSent = false;
      update.lateNotified = false;
      if (req.body.transactionId !== undefined) update.transactionId = req.body.transactionId;
      if (req.body.status === 'Converted') update.status = 'Converted';

      await prisma.callback.deleteMany({ where: { contactId: contact.id } });
      await prisma.lead.deleteMany({ where: { contactId: contact.id } });
      await prisma.lead.create({
        data: {
          contactId: contact.id, fields: contact.fields || {}, batchId: contact.batchId,
          assignedTo: contact.assignedTo, agentName: contact.agentName || req.user.name,
          leadAmount: update.leadAmount, status: update.status || 'Lead', adminId: contact.adminId,
          transactionId: req.body.transactionId
        }
      });
      if (req.body.status === 'Converted') {
        triggerConversionEmail(contact.id, req.body.receiptImage).then(emailResult => {
            broadcast('email_status', {
                agentId: req.user._id || req.user.id,
                success: emailResult.success,
                reason: emailResult.reason
            });
        }).catch(err => {
            broadcast('email_status', {
                agentId: req.user._id || req.user.id,
                success: false,
                reason: err.message
            });
        });
      }
    } else if (status) {
      update.callBackDt = null;
      update.cbReminderSent = false;
      update.lateNotified = false;
      await prisma.callback.deleteMany({ where: { contactId: contact.id } });
      await prisma.lead.updateMany({
        where: { contactId: contact.id },
        data: {
          status,
          ...(update.remarks !== undefined ? { remarks: update.remarks } : {}),
          lastModified: new Date(),
        },
      });
      const fields = contact.fields || {};
      const phoneNum = fields.Phone || fields.phone || fields.Mobile;
      if (phoneNum) await cleanupAllCallbacks(phoneNum, contact.adminId || null, { excludeContactId: contact.id });
    }

    await prisma.contact.update({ where: { id: contact.id }, data: update });
    if (recordCall !== false) {
      await recordCallLog({
        contactId: contact.id,
        agentId: req.user.role === 'agent' ? callerId : (contact.assignedTo || callerId),
        adminId: contact.adminId || req.user.adminId || (req.user.role === 'admin' ? callerId : null),
        source: callSource || 'leads',
        disposition: update.disposition || contact.disposition || 'Lead',
        status: update.status || null,
        remarks,
      });
    }
    await invalidateCrmCaches();
    broadcast('lead_updated', {
      contactId: contact.id,
      leadId: contact.id,
      data: update,
      agentId: req.user._id || req.user.id,
      agentName: req.user.name
    });
    broadcast('dashboard_update');
    broadcast('contacts_updated');

    res.json({ success: true, contact: { ...contact, ...update, _id: contact.id } });
  } catch (err) {
    console.error('Update contact status error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/requeue', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const contact = await prisma.contact.findUnique({ where: { id: req.params.id } });
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const orgConfig = contact.adminId
      ? await resolveAdminFeatureConfigByAdminId(contact.adminId)
      : await resolveUserFeatureConfig(req.user);
    const apptPolicy = orgConfig.behavior?.appointmentPolicy || 'default';
    const cbPolicy = orgConfig.behavior?.callbackPolicy || 'default';

    const [hasAppt, hasCb] = await Promise.all([
      prisma.appointment.findFirst({ where: { contactId: contact.id } }),
      prisma.callback.findFirst({ where: { contactId: contact.id } })
    ]);
    const isAppt = !!hasAppt || contact.disposition === 'Appointment';
    const isCb = !!hasCb || contact.disposition === 'CallBack';
    const isApptOrCb = isAppt || isCb;

    const shouldDeleteAppt = isAppt && apptPolicy === 'delete_on_call_or_workflow';
    const shouldDeleteCb = isCb && cbPolicy === 'delete_on_call_or_workflow';

    const nowStr = formatRemarkTimestampIST(new Date());
    if (isApptOrCb && !shouldDeleteAppt && !shouldDeleteCb) {
      // PRESERVE appointment/callback child state! Only set queueOrder to -10 so it appears first in calling workflow
      await prisma.contact.update({
        where: { id: contact.id },
        data: {
          queueOrder: -10,
          remarks: contact.remarks ? `${contact.remarks} | [Opened in Workflow at ${nowStr}]` : `[Opened in Workflow at ${nowStr}]`
        }
      });
    } else if (shouldDeleteAppt || shouldDeleteCb) {
      const clearUpdate = {
        queueOrder: -10,
        disposition: null,
        remarks: contact.remarks ? `${contact.remarks} | [Moved to Workflow at ${nowStr}]` : `[Moved to Workflow at ${nowStr}]`,
      };
      if (shouldDeleteAppt) {
        clearUpdate.appointmentDt = null;
        clearUpdate.appointmentStatus = null;
      }
      if (shouldDeleteCb) {
        clearUpdate.callBackDt = null;
        clearUpdate.status = null;
      }
      await Promise.all([
        prisma.contact.update({ where: { id: contact.id }, data: clearUpdate }),
        shouldDeleteAppt ? prisma.appointment.deleteMany({ where: { contactId: contact.id } }) : Promise.resolve(),
        shouldDeleteCb ? prisma.callback.deleteMany({ where: { contactId: contact.id } }) : Promise.resolve(),
      ]);
    } else {
      const update = {
        disposition: null, status: null, leadAmount: null, appointmentDt: null, callBackDt: null,
        remarks: contact.remarks ? `${contact.remarks} | [Requeued at ${nowStr}]` : `[Requeued at ${nowStr}]`,
        queueOrder: -10
      };

      await Promise.all([
        prisma.contact.update({ where: { id: contact.id }, data: update }),
        prisma.lead.deleteMany({ where: { contactId: contact.id } }),
        prisma.appointment.deleteMany({ where: { contactId: contact.id } }),
        prisma.callback.deleteMany({ where: { contactId: contact.id } })
      ]);
    }

    await invalidateCrmCaches();
    broadcast('dashboard_update');
    broadcast('contacts_updated');

    res.json({ success: true });
  } catch (err) {
    console.error('Requeue error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/schedule-called', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const contact = await prisma.contact.findFirst({ where: { id: req.params.id, isDeleted: false } });
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!(await canAccessContactRecord(req.user, contact))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const { type = 'callback', skipLog = false } = req.body || {};
    const orgConfig = contact.adminId
      ? await resolveAdminFeatureConfigByAdminId(contact.adminId)
      : await resolveUserFeatureConfig(req.user);
    const apptPolicy = orgConfig.behavior?.appointmentPolicy || 'default';
    const cbPolicy = orgConfig.behavior?.callbackPolicy || 'default';

    const callerId = req.user._id || req.user.id;
    const actorAgentId = req.user.role === 'agent' ? callerId : (contact.assignedTo || callerId);
    const effectiveAdminId = contact.adminId || req.user.adminId || (req.user.role === 'admin' ? callerId : null);

    let deletedRecord = false;
    if (type === 'appointment' && apptPolicy === 'delete_on_call_or_workflow') {
      await Promise.all([
        prisma.appointment.deleteMany({ where: { contactId: contact.id } }),
        prisma.contact.update({
          where: { id: contact.id },
          data: {
            disposition: null,
            appointmentDt: null,
            appointmentStatus: null,
            lastCallAttempt: new Date(),
            callAttempts: (contact.callAttempts || 0) + 1,
            disposedAt: new Date(),
            disposedBy: callerId,
          },
        }),
      ]);
      deletedRecord = true;
    } else if (type === 'callback' && cbPolicy === 'delete_on_call_or_workflow') {
      await Promise.all([
        prisma.callback.deleteMany({ where: { contactId: contact.id } }),
        prisma.contact.update({
          where: { id: contact.id },
          data: {
            disposition: null,
            callBackDt: null,
            status: contact.status === 'Call Back' ? null : contact.status,
            lastCallAttempt: new Date(),
            callAttempts: (contact.callAttempts || 0) + 1,
            disposedAt: new Date(),
            disposedBy: callerId,
          },
        }),
      ]);
      deletedRecord = true;
    }

    if (!skipLog) {
      await recordCallLog({
        contactId: contact.id,
        agentId: actorAgentId,
        adminId: effectiveAdminId,
        source: type === 'appointment' ? 'appointments' : 'callbacks',
        disposition: contact.disposition || (type === 'appointment' ? 'Appointment' : 'CallBack'),
        remarks: `Initiated call from ${type}`,
      });
    }

    await invalidateCrmCaches();
    broadcast('dashboard_update');
    broadcast('contacts_updated');
    res.json({ success: true, deletedRecord });
  } catch (err) {
    console.error('Schedule called error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/bulk-requeue', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !ids.length) {
      return res.status(400).json({ error: 'No IDs provided' });
    }

    const orgConfig = await resolveUserFeatureConfig(req.user);
    const apptPolicy = orgConfig.behavior?.appointmentPolicy || 'default';
    const cbPolicy = orgConfig.behavior?.callbackPolicy || 'default';

    const nowStr = formatRemarkTimestampIST(new Date());
    const remarkToAppend = ` | [Requeued at ${nowStr}]`;

    // Determine which appointment/callback contacts should be deleted vs preserved
    const apptCbContacts = await prisma.contact.findMany({
      where: {
        id: { in: ids },
        OR: [
          { disposition: 'Appointment' },
          { disposition: 'CallBack' }
        ]
      },
      select: { id: true, disposition: true }
    });
    const preserveIds = [];
    const deleteApptIds = [];
    const deleteCbIds = [];

    for (const c of apptCbContacts) {
      if (c.disposition === 'Appointment') {
        if (apptPolicy === 'delete_on_call_or_workflow') deleteApptIds.push(c.id);
        else preserveIds.push(c.id);
      } else if (c.disposition === 'CallBack') {
        if (cbPolicy === 'delete_on_call_or_workflow') deleteCbIds.push(c.id);
        else preserveIds.push(c.id);
      }
    }

    const handledIds = new Set(apptCbContacts.map(c => c.id));
    const nonApptCbIds = ids.filter(id => !handledIds.has(id));

    if (preserveIds.length > 0) {
      const placeholders = preserveIds.map((_, i) => `$${i + 1}`).join(', ');
      await prisma.$executeRawUnsafe(
        `UPDATE contacts 
         SET queue_order = -10,
             remarks = COALESCE(remarks, '') || $${preserveIds.length + 1}
         WHERE _id IN (${placeholders})`,
        ...preserveIds,
        remarkToAppend
      );
    }

    if (deleteApptIds.length > 0) {
      const ph = deleteApptIds.map((_, i) => `$${i + 1}`).join(', ');
      await Promise.all([
        prisma.$executeRawUnsafe(
          `UPDATE contacts SET disposition = NULL, appointment_dt = NULL, appointment_status = NULL, queue_order = -10, remarks = COALESCE(remarks, '') || $${deleteApptIds.length + 1} WHERE _id IN (${ph})`,
          ...deleteApptIds,
          remarkToAppend
        ),
        prisma.appointment.deleteMany({ where: { contactId: { in: deleteApptIds } } }),
      ]);
    }

    if (deleteCbIds.length > 0) {
      const ph = deleteCbIds.map((_, i) => `$${i + 1}`).join(', ');
      await Promise.all([
        prisma.$executeRawUnsafe(
          `UPDATE contacts SET disposition = NULL, status = NULL, call_back_dt = NULL, queue_order = -10, remarks = COALESCE(remarks, '') || $${deleteCbIds.length + 1} WHERE _id IN (${ph})`,
          ...deleteCbIds,
          remarkToAppend
        ),
        prisma.callback.deleteMany({ where: { contactId: { in: deleteCbIds } } }),
      ]);
    }

    if (nonApptCbIds.length > 0) {
      const placeholders = nonApptCbIds.map((_, i) => `$${i + 1}`).join(', ');
      await prisma.$executeRawUnsafe(
        `UPDATE contacts 
         SET disposition = NULL, 
             status = NULL, 
             lead_amount = NULL, 
             appointment_dt = NULL, 
             call_back_dt = NULL, 
             queue_order = -10,
             remarks = COALESCE(remarks, '') || $${nonApptCbIds.length + 1}
         WHERE _id IN (${placeholders})`,
        ...nonApptCbIds,
        remarkToAppend
      );

      await Promise.all([
        prisma.lead.deleteMany({ where: { contactId: { in: nonApptCbIds } } }),
        prisma.appointment.deleteMany({ where: { contactId: { in: nonApptCbIds } } }),
        prisma.callback.deleteMany({ where: { contactId: { in: nonApptCbIds } } })
      ]);
    }

    await invalidateCrmCaches();
    broadcast('dashboard_update');
    broadcast('contacts_updated');

    res.json({ success: true });
  } catch (err) {
    console.error('Bulk requeue error:', err);
    res.status(500).json({ error: 'Server error during bulk requeue' });
  }
});


router.get('/customer-360/:phone', verify, authorize(['superadmin', 'agent', 'tl', 'admin']), async (req, res) => {
  try {
    const phoneParam = req.params.phone;
    if (!phoneParam) return res.status(400).json({ error: 'Phone parameter is required' });

    const targetNorm = normalizePhone(phoneParam);
    if (!targetNorm) {
      return res.json({
        phone: phoneParam,
        normalizedPhone: null,
        hasConvertedLead: false,
        convertedLeads: [],
        timeline: [],
        contactsCount: 0,
        leadsCount: 0,
        callbacksCount: 0,
        appointmentsCount: 0
      });
    }

    const likePattern = `%${targetNorm}`;
    const sqlScopeParams = [likePattern];
    let scopeSql = '';
    const callerId = req.user._id || req.user.id;
    if (req.user.role === 'admin') {
      sqlScopeParams.push(callerId);
      scopeSql = ` AND admin_id = $${sqlScopeParams.length}`;
    } else if (req.user.role === 'tl') {
      const tlAgentIds = await getTlAgentIds(req.user);
      if (req.user.adminId) {
        sqlScopeParams.push(req.user.adminId);
        scopeSql += ` AND admin_id = $${sqlScopeParams.length}`;
      }
      if (tlAgentIds.length === 0) {
        scopeSql += ' AND 1 = 0';
      } else {
        const ph = tlAgentIds.map((aid) => {
          sqlScopeParams.push(aid);
          return `$${sqlScopeParams.length}`;
        }).join(', ');
        scopeSql += ` AND assigned_to IN (${ph})`;
      }
    } else if (req.user.role === 'agent') {
      if (req.user.adminId) {
        sqlScopeParams.push(req.user.adminId);
        scopeSql = ` AND admin_id = $${sqlScopeParams.length}`;
      } else {
        sqlScopeParams.push(callerId);
        scopeSql = ` AND assigned_to = $${sqlScopeParams.length}`;
      }
    }

    const [rawContacts, rawLeads, rawCallbacks, rawAppointments] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT _id as id, fields, remarks, status, disposition, 
               lead_amount as "leadAmount", transaction_id as "transactionId", 
               created_at as "createdAt", disposed_at as "disposedAt", 
               last_modified as "lastModified", assigned_to as "assignedTo", 
               agent_name as "agentName", conversion_date as "conversionDate"
        FROM contacts
        WHERE is_deleted = false${scopeSql} AND (
          regexp_replace(fields->>'Phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'Mobile', '\\D', '', 'g') LIKE $1
        )
        LIMIT 100
      `, ...sqlScopeParams),
      prisma.$queryRawUnsafe(`
        SELECT _id as id, contact_id as "contactId", fields, remarks, status, 
               lead_amount as "leadAmount", transaction_id as "transactionId", 
               created_at as "createdAt", last_modified as "lastModified", 
               assigned_to as "assignedTo", agent_name as "agentName"
        FROM leads
        WHERE 1 = 1${scopeSql} AND (
          regexp_replace(fields->>'Phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'Mobile', '\\D', '', 'g') LIKE $1
        )
        LIMIT 100
      `, ...sqlScopeParams),
      prisma.$queryRawUnsafe(`
        SELECT _id as id, contact_id as "contactId", fields, remarks, 
               call_back_dt as "callBackDt", created_at as "createdAt", 
               assigned_to as "assignedTo", agent_name as "agentName"
        FROM callbacks
        WHERE 1 = 1${scopeSql} AND (
          regexp_replace(fields->>'Phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'Mobile', '\\D', '', 'g') LIKE $1
        )
        LIMIT 100
      `, ...sqlScopeParams),
      prisma.$queryRawUnsafe(`
        SELECT _id as id, contact_id as "contactId", fields, remarks, 
               appointment_dt as "appointmentDt", created_at as "createdAt", 
               assigned_to as "assignedTo", agent_name as "agentName"
        FROM appointments
        WHERE 1 = 1${scopeSql} AND (
          regexp_replace(fields->>'Phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'phone', '\\D', '', 'g') LIKE $1 OR
          regexp_replace(fields->>'Mobile', '\\D', '', 'g') LIKE $1
        )
        LIMIT 100
      `, ...sqlScopeParams)
    ]);

    const allRecords = [...rawContacts, ...rawLeads, ...rawCallbacks, ...rawAppointments];
    const assignedToIds = [...new Set(allRecords.map(r => r.assignedTo).filter(Boolean))];
    const resolvedUsers = assignedToIds.length > 0 ? await prisma.user.findMany({
      where: { id: { in: assignedToIds } },
      select: { id: true, name: true, username: true }
    }) : [];
    const userMap = {};
    resolvedUsers.forEach(u => {
      userMap[u.id] = u.name || u.username || 'System';
    });

    const matchingContacts = rawContacts.filter(c => {
      const f = c.fields || {};
      const p = f.Phone || f.phone || f.Mobile;
      return p && normalizePhone(p) === targetNorm;
    });

    const matchingLeads = rawLeads.filter(l => {
      const f = l.fields || {};
      const p = f.Phone || f.phone || f.Mobile;
      return p && normalizePhone(p) === targetNorm;
    });

    const matchingCallbacks = rawCallbacks.filter(cb => {
      const f = cb.fields || {};
      const p = f.Phone || f.phone || f.Mobile;
      return p && normalizePhone(p) === targetNorm;
    });

    const matchingAppointments = rawAppointments.filter(appt => {
      const f = appt.fields || {};
      const p = f.Phone || f.phone || f.Mobile;
      return p && normalizePhone(p) === targetNorm;
    });

    const convertedLeads = [];
    const seenContactIds = new Set();
    const seenTransactionIds = new Set();

    // 1. Process matchingLeads first
    matchingLeads.forEach(l => {
      if (l.status === 'Converted') {
        const txId = (l.transactionId || '').trim();
        if (txId && seenTransactionIds.has(txId)) return; // skip duplicate TxID
        
        if (txId) seenTransactionIds.add(txId);
        if (l.contactId) seenContactIds.add(l.contactId);
        
        convertedLeads.push({
          id: l.id,
          contactId: l.contactId,
          leadAmount: l.leadAmount,
          transactionId: l.transactionId,
          agentName: l.agentName || userMap[l.assignedTo] || 'Agent',
          createdAt: l.createdAt,
          remarks: l.remarks
        });
      }
    });

    // 2. Process matchingContacts, skipping any already represented
    matchingContacts.forEach(c => {
      if (c.status === 'Converted' && c.disposition === 'Lead') {
        if (seenContactIds.has(c.id)) return; // already added from leads table
        
        const txId = (c.transactionId || '').trim();
        if (txId && seenTransactionIds.has(txId)) return; // skip duplicate TxID
        
        seenContactIds.add(c.id);
        if (txId) seenTransactionIds.add(txId);

        convertedLeads.push({
          id: c.id,
          contactId: c.id,
          leadAmount: c.leadAmount,
          transactionId: c.transactionId,
          agentName: c.agentName || userMap[c.assignedTo] || 'Agent',
          createdAt: c.conversionDate || c.disposedAt || c.createdAt,
          remarks: c.remarks
        });
      }
    });

    const parseRemark = (remarkStr) => {
      const requeueRegex = /^\[Requeued by (.+?) on (.+?)\]$/;
      const standardRegex = /^\[(.+?) by (.+?) on (.+?)\]:\s*(.*)$/;
      const cbRegex = /^\[Later CB Remark:\s*(.*)\]$/;
      const oldRequeueRegex = /^Requeued by (.+)$/;
      const requeuedAtRegex = /^\[Requeued at (.+?)\]$/;

      if (requeueRegex.test(remarkStr)) {
        const [_, name, date] = remarkStr.match(requeueRegex);
        return { type: 'requeue', label: 'Requeued', agent: name, date: parseRemarkDateIST(date), content: 'Contact was returned to the active calling queue.' };
      }
      if (requeuedAtRegex.test(remarkStr)) {
        const [_, date] = remarkStr.match(requeuedAtRegex);
        return { type: 'requeue', label: 'Requeued', date: parseRemarkDateIST(date), content: 'Contact was returned to the active calling queue.' };
      }
      if (standardRegex.test(remarkStr)) {
        const [_, disposal, agent, date, content] = remarkStr.match(standardRegex);
        return { type: 'disposal', label: disposal, agent, date: parseRemarkDateIST(date), content };
      }
      if (cbRegex.test(remarkStr)) {
        const [_, content] = remarkStr.match(cbRegex);
        return { type: 'callback', label: 'Callback', content };
      }
      if (oldRequeueRegex.test(remarkStr)) {
        const [_, name] = remarkStr.match(oldRequeueRegex);
        return { type: 'requeue', label: 'Requeued', agent: name, content: 'Contact was returned to the active calling queue.' };
      }
      return { type: 'legacy', content: remarkStr };
    };

    const timelineEntries = [];
    const seenRemarks = new Set();

    const addRemarkToTimeline = (remarkStr, recordDate) => {
      const trimmed = remarkStr.trim();
      if (!trimmed || seenRemarks.has(trimmed)) return;
      seenRemarks.add(trimmed);

      const parsed = parseRemark(trimmed);
      let entryDate = recordDate || new Date();
      if (parsed.date && !isNaN(parsed.date.getTime())) {
        entryDate = parsed.date;
      }
      
      timelineEntries.push({
        ...parsed,
        date: entryDate.toISOString(),
        originalRemark: trimmed
      });
    };

    matchingContacts.forEach(c => {
      if (c.remarks) {
        c.remarks.split(' | ').forEach(r => {
          addRemarkToTimeline(r, c.disposedAt || c.lastModified || c.createdAt);
        });
      }
    });

    matchingLeads.forEach(l => {
      if (l.remarks) {
        l.remarks.split(' | ').forEach(r => {
          addRemarkToTimeline(r, l.createdAt || l.lastModified);
        });
      }
    });

    matchingCallbacks.forEach(cb => {
      const agentName = cb.agentName || userMap[cb.assignedTo] || 'Agent';
      const callbackDate = cb.callBackDt ? formatDateTimeIST(cb.callBackDt) : 'N/A';
      const entryText = `[Callback Scheduled by ${agentName} for ${callbackDate}]: ${cb.remarks || ''}`;
      addRemarkToTimeline(entryText, cb.createdAt);
    });

    matchingAppointments.forEach(appt => {
      const agentName = appt.agentName || userMap[appt.assignedTo] || 'Agent';
      const apptDate = appt.appointmentDt ? formatDateTimeIST(appt.appointmentDt) : 'N/A';
      const entryText = `[Appointment Scheduled by ${agentName} for ${apptDate}]: ${appt.remarks || ''}`;
      addRemarkToTimeline(entryText, appt.createdAt);
    });

    timelineEntries.sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json({
      phone: phoneParam,
      normalizedPhone: targetNorm,
      hasConvertedLead: convertedLeads.length > 0,
      convertedLeads,
      timeline: timelineEntries,
      contactsCount: matchingContacts.length,
      leadsCount: matchingLeads.length,
      callbacksCount: matchingCallbacks.length,
      appointmentsCount: matchingAppointments.length
    });
  } catch (err) {
    console.error('Customer 360 fetch failed:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
