const express = require('express');
const { prisma } = require('../shared/db');
const { verify, authorize } = require('../shared/authMiddleware');
const {
  validatePasswordStrength,
  hashPassword,
  encryptSecret,
  decryptSecret,
} = require('../shared/passwordService');
const {
  normalizeEmail,
  normalizeIdentifier,
  normalizeName,
  SAFE_USER_SELECT,
  sanitizeUser,
} = require('../shared/validation');
const { getCache, setCache, isRedisConnected, invalidateCrmCaches } = require('../shared/redis');
const {
  normalizeFeatureConfig,
  resolveUserFeatureConfig,
  requireFeature,
} = require('../shared/adminConfig');

const ADMIN_ALLOWED_CREATE_ROLES = new Set(['agent', 'tl']);

function createUsersRouter(io) {
  const router = express.Router();

  // GET /api/users/profile - live staff profile, org info, recent work logs & daily trend (Redis-cached)
  router.get('/profile', verify, async (req, res) => {
    try {
      const userId = req.user._id || req.user.id;
      const requestedDays = parseInt(req.query.trendDays, 10);
      const trendDays = Number.isFinite(requestedDays) ? Math.min(30, Math.max(7, requestedDays)) : 7;
      const forceRefresh = req.query.refresh === 'true';
      const profileCacheKey = `crm:profile:${userId}:${trendDays}`;

      if (!forceRefresh) {
        const cached = await getCache(profileCacheKey);
        if (cached) {
          return res.json({
            ...cached,
            connectivity: {
              database: 'connected',
              redis: isRedisConnected() ? 'connected' : 'fallback-memory',
              cacheHit: true,
              syncedAt: new Date().toISOString(),
            },
          });
        }
      }

      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
        select: SAFE_USER_SELECT,
      });
      if (!currentUser || currentUser.isDeleted) {
        return res.status(404).json({ error: 'User not found' });
      }

      const [tlUser, adminUser, workLogs] = await Promise.all([
        currentUser.tlId
          ? prisma.user.findUnique({ where: { id: currentUser.tlId }, select: { id: true, name: true, username: true, email: true } })
          : null,
        currentUser.adminId
          ? prisma.user.findUnique({ where: { id: currentUser.adminId }, select: { id: true, name: true, username: true } })
          : null,
        prisma.agentWorkLog.findMany({
          where: { userId },
          orderBy: { loginAt: 'desc' },
          take: 7,
        }),
      ]);

      // Build daily trend scoped by role aligned to Asia/Kolkata timezone
      const istTodayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const windowStart = new Date(`${istTodayStr}T00:00:00+05:30`);
      windowStart.setDate(windowStart.getDate() - (trendDays - 1));

      let scopeClause = 'is_deleted = false AND disposed_at >= $1';
      const scopeParams = [windowStart];
      if (currentUser.role === 'agent') {
        scopeClause += ' AND assigned_to = $2';
        scopeParams.push(userId);
      } else if (currentUser.role === 'tl') {
        const tlAgents = await prisma.user.findMany({ where: { tlId: userId }, select: { id: true } });
        const ids = tlAgents.map((a) => a.id);
        if (ids.length > 0) {
          const ph = ids.map((_, idx) => `$${idx + 2}`).join(',');
          scopeClause += ` AND assigned_to IN (${ph})`;
          scopeParams.push(...ids);
        } else {
          scopeClause += ' AND 1 = 0';
        }
      } else if (currentUser.role === 'admin') {
        scopeClause += ' AND admin_id = $2';
        scopeParams.push(userId);
      }

      const trendRows = await prisma.$queryRawUnsafe(
        `SELECT
          TO_CHAR(DATE(disposed_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') as day,
          COUNT(*)::int as calls,
          COUNT(CASE WHEN disposition = 'Lead' THEN 1 END)::int as leads,
          COUNT(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN 1 END)::int as converted,
          COALESCE(SUM(CASE WHEN disposition = 'Lead' AND status = 'Converted' THEN COALESCE(charity_amount, lead_amount) END), 0)::float as revenue
        FROM contacts
        WHERE ${scopeClause}
        GROUP BY 1
        ORDER BY 1 ASC`,
        ...scopeParams
      ).catch(() => []);

      const trendMap = new Map(trendRows.map((r) => [r.day, r]));
      const dailyTrend = [];
      let totalCalls = 0;
      let totalLeads = 0;
      let totalConverted = 0;
      let totalRevenue = 0;

      for (let i = trendDays - 1; i >= 0; i -= 1) {
        const d = new Date(`${istTodayStr}T12:00:00+05:30`);
        d.setDate(d.getDate() - i);
        const key = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const [, mm, dd] = key.split('-');
        const row = trendMap.get(key) || {};
        const calls = Number(row.calls || 0);
        const leads = Number(row.leads || 0);
        const converted = Number(row.converted || 0);
        const revenue = Number(row.revenue || 0);

        totalCalls += calls;
        totalLeads += leads;
        totalConverted += converted;
        totalRevenue += revenue;

        dailyTrend.push({
          day: key,
          label: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
          shortDate: `${dd}/${mm}`,
          calls,
          leads,
          converted,
          revenue,
        });
      }

      const payload = {
        user: sanitizeUser({
          ...currentUser,
          featureConfig: await resolveUserFeatureConfig(currentUser),
        }),
        organization: {
          tlName: tlUser ? (tlUser.name || tlUser.username) : null,
          tlEmail: tlUser?.email || null,
          adminName: adminUser ? (adminUser.name || adminUser.username) : null,
        },
        workLogs,
        dailyTrend,
        trendSummary: {
          days: trendDays,
          totalCalls,
          totalLeads,
          totalConverted,
          totalRevenue,
        },
      };

      await setCache(profileCacheKey, payload, 25);

      return res.json({
        ...payload,
        connectivity: {
          database: 'connected',
          redis: isRedisConnected() ? 'connected' : 'fallback-memory',
          cacheHit: false,
          syncedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('Fetch profile error:', err.message);
      return res.status(500).json({ error: 'Failed to load profile' });
    }
  });

  // PUT /api/users/profile - allow logged-in user to update own safe profile fields (name, email)
  router.put('/profile', verify, async (req, res) => {
    try {
      const userId = req.user._id || req.user.id;
      const { name, email } = req.body || {};
      const updateData = {};

      if (name !== undefined) {
        const normalizedName = normalizeName(name);
        if (!normalizedName) {
          return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
        }
        const existingName = await prisma.user.findFirst({
          where: {
            name: { equals: normalizedName, mode: 'insensitive' },
            isDeleted: false,
            id: { not: userId },
          },
          select: { id: true },
        });
        if (existingName) {
          return res.status(409).json({ error: 'Name already exists. Please choose another name.' });
        }
        updateData.name = normalizedName;
      }

      if (email !== undefined && String(email).trim() !== '') {
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
          return res.status(400).json({ error: 'Please provide a valid email address.' });
        }
        const existingEmail = await prisma.user.findFirst({
          where: {
            email: { equals: normalizedEmail, mode: 'insensitive' },
            id: { not: userId },
          },
          select: { id: true },
        });
        if (existingEmail) {
          return res.status(409).json({ error: 'Email is already in use by another account.' });
        }
        updateData.email = normalizedEmail;
      }

      if (Object.keys(updateData).length === 0) {
        return res.status(400).json({ error: 'No profile fields provided to update.' });
      }

      const updated = await prisma.user.update({
        where: { id: userId },
        data: updateData,
        select: SAFE_USER_SELECT,
      });

      await invalidateCrmCaches();
      if (io) io.emit('users_updated', { userId });
      return res.json({ success: true, user: sanitizeUser(updated) });
    } catch (err) {
      console.error('Update profile error:', err.message);
      return res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  // GET /api/users - scoped strictly by role and tenant
  router.get('/', verify, authorize(['superadmin', 'admin', 'tl']), async (req, res) => {
    try {
      const { adminId, role } = req.query;
      const where = { isDeleted: false };
      if (req.user.role === 'superadmin') {
        if (adminId && adminId !== 'all') {
          where.OR = [
            { id: adminId },
            { adminId },
          ];
        }
        if (role && ['admin', 'tl', 'agent'].includes(role)) {
          where.role = role;
        }
      } else if (req.user.role === 'admin') {
        where.OR = [
          { id: req.user.id },
          { adminId: req.user.id },
        ];
      } else if (req.user.role === 'tl') {
        if (req.user.adminId) {
          where.adminId = req.user.adminId;
          where.role = { in: ['agent', 'tl'] };
        } else {
          where.OR = [
            { id: req.user.id },
            { tlId: req.user.id },
          ];
        }
      }

      const users = await prisma.user.findMany({
        where,
        select: {
          ...SAFE_USER_SELECT,
          smtpPassword: true, // Used only internally inside sanitizeUser -> hasSmtpPassword boolean
          ...(req.user.role === 'superadmin' ? { encryptedPassword: true } : {}),
        },
        orderBy: { name: 'asc' },
      });

      return res.json(users.map((u) => {
        const sanitized = sanitizeUser(u);
        if (sanitized.role === 'admin') {
          sanitized.featureConfig = normalizeFeatureConfig(sanitized.featureConfig);
        }
        return sanitized;
      }));
    } catch (err) {
      console.error('Fetch users error:', err.message);
      return res.status(500).json({ error: 'Server error' });
    }
  });

  // GET /api/users/:id/feature-config - SuperAdmin or the Admin themselves
  router.get('/:id/feature-config', verify, authorize(['superadmin', 'admin']), async (req, res) => {
    try {
      const targetId = req.params.id;
      if (req.user.role === 'admin' && targetId !== (req.user._id || req.user.id)) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      const target = await prisma.user.findFirst({
        where: { id: targetId, isDeleted: false },
        select: { id: true, name: true, username: true, role: true, featureConfig: true },
      });
      if (!target) {
        return res.status(404).json({ error: 'Admin user not found.' });
      }
      return res.json({
        userId: target.id,
        name: target.name || target.username,
        role: target.role,
        featureConfig: normalizeFeatureConfig(target.featureConfig),
      });
    } catch (err) {
      console.error('Fetch feature config error:', err.message);
      return res.status(500).json({ error: 'Failed to load admin configuration.' });
    }
  });

  // PUT /api/users/:id/feature-config - SuperAdmin ONLY configures Admin feature access & lifecycle behavior
  router.put('/:id/feature-config', verify, authorize(['superadmin']), async (req, res) => {
    try {
      const targetId = req.params.id;
      const target = await prisma.user.findFirst({
        where: { id: targetId, role: 'admin', isDeleted: false },
        select: { id: true, name: true, username: true, role: true },
      });
      if (!target) {
        return res.status(404).json({ error: 'Target Admin account not found.' });
      }

      const normalizedConfig = normalizeFeatureConfig(req.body);
      await prisma.user.update({
        where: { id: target.id },
        data: { featureConfig: normalizedConfig },
      });

      await invalidateCrmCaches();
      if (io) {
        io.emit('feature_config_updated', { adminId: target.id, featureConfig: normalizedConfig });
        io.emit('users_updated', { userId: target.id });
      }

      return res.json({
        success: true,
        userId: target.id,
        featureConfig: normalizedConfig,
      });
    } catch (err) {
      console.error('Update feature config error:', err.message);
      return res.status(500).json({ error: 'Failed to update admin configuration.' });
    }
  });

  // GET /api/users/:id/password - SuperAdmin only: reveal recoverable user password
  router.get('/:id/password', verify, authorize(['superadmin']), async (req, res) => {
    try {
      const target = await prisma.user.findFirst({
        where: { id: req.params.id, isDeleted: false },
        select: { id: true, name: true, username: true, role: true, encryptedPassword: true },
      });
      if (!target) {
        return res.status(404).json({ error: 'User not found' });
      }
      const password = target.encryptedPassword ? decryptSecret(target.encryptedPassword) : null;
      return res.json({
        userId: target.id,
        password: password || null,
        hasStoredPassword: Boolean(password),
      });
    } catch (err) {
      console.error('Reveal password error:', err.message);
      return res.status(500).json({ error: 'Failed to retrieve password' });
    }
  });

  // GET /api/users/my-agents - TL only
  router.get('/my-agents', verify, authorize('tl'), async (req, res) => {
    try {
      const agents = await prisma.user.findMany({
        where: {
          role: 'agent',
          tlId: req.user.id,
          isDeleted: false,
        },
        select: SAFE_USER_SELECT,
      });

      return res.json(agents.map(sanitizeUser));
    } catch {
      return res.status(500).json({ error: 'Server error' });
    }
  });

  // POST /api/users - create user (superadmin creates admin; admin creates tl/agent)
  router.post('/', verify, authorize(['superadmin', 'admin']), requireFeature('userManagement'), async (req, res) => {
    try {
      const { username, email, password, name, role, tlId, receiverMail, smtpGmail, smtpPassword } = req.body;

      const normalizedUsername = normalizeIdentifier(username || email);
      const normalizedEmail = normalizeEmail(email || (username && username.includes('@') ? username : null));
      const normalizedName = normalizeName(name);

      if (!normalizedUsername) {
        return res.status(400).json({ error: 'A valid username or email is required.' });
      }
      if (!normalizedName) {
        return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      }

      if (req.user.role === 'superadmin') {
        if (role !== 'admin') {
          return res.status(403).json({ error: 'Super Admin can only create Admin users from the dashboard.' });
        }
      } else {
        if (!ADMIN_ALLOWED_CREATE_ROLES.has(role)) {
          return res.status(403).json({ error: 'Invalid role. Admins can only create Team Leads or Agents.' });
        }
      }

      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        return res.status(400).json({ error: strength.message });
      }

      const existingUser = await prisma.user.findFirst({
        where: {
          OR: [
            { username: { equals: normalizedUsername, mode: 'insensitive' } },
            ...(normalizedEmail ? [{ email: { equals: normalizedEmail, mode: 'insensitive' } }] : []),
          ],
        },
        select: { id: true },
      });
      if (existingUser) {
        return res.status(409).json({ error: 'Username or email already exists.' });
      }

      const existingName = await prisma.user.findFirst({
        where: {
          name: { equals: normalizedName, mode: 'insensitive' },
          isDeleted: false,
        },
        select: { id: true },
      });
      if (existingName) {
        return res.status(409).json({ error: 'Name already exists. Please use a unique name.' });
      }

      let validTlId = null;
      if (role === 'agent' && tlId) {
        const tlUser = await prisma.user.findFirst({
          where: { id: tlId, role: 'tl', adminId: req.user.id, isDeleted: false },
          select: { id: true },
        });
        if (!tlUser) {
          return res.status(400).json({ error: 'Selected Team Lead does not belong to your organization.' });
        }
        validTlId = tlUser.id;
      }

      const passwordHash = await hashPassword(password);
      const userData = {
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
        encryptedPassword: encryptSecret(password),
        name: normalizedName,
        role,
        tlId: validTlId,
        adminId: req.user.role === 'admin' ? req.user.id : null,
        active: true,
        isDeleted: false,
        passwordChangedAt: new Date(),
      };

      if (role === 'admin') {
        userData.receiverMail = receiverMail ? receiverMail.trim() : null;
        userData.smtpGmail = smtpGmail ? smtpGmail.trim() : null;
        userData.smtpPassword = smtpPassword ? encryptSecret(smtpPassword) : null;
      }

      const result = await prisma.user.create({
        data: userData,
        select: {
          ...SAFE_USER_SELECT,
          smtpPassword: true,
        },
      });

      if (io) io.emit('users_updated');
      return res.status(201).json(sanitizeUser(result));
    } catch (err) {
      if (err?.code === 'P2002') {
        return res.status(409).json({ error: 'Username or email already exists.' });
      }
      console.error('Create user error:', err.message);
      return res.status(500).json({ error: 'Server error' });
    }
  });

  // PUT /api/users/:id - strict tenant ownership check and mass-assignment prevention
  router.put('/:id', verify, authorize(['superadmin', 'admin']), async (req, res) => {
    try {
      const { name, password, active, tlId, agentAction, newTlId, reactivateAgents, receiverMail, smtpGmail, smtpPassword } = req.body;
      const userId = req.params.id;
      if (req.user.role === 'admin' && userId !== req.user.id) {
        const cfg = req.user.featureConfig || (await resolveUserFeatureConfig(req.user));
        if (cfg?.modules?.userManagement === false) {
          return res.status(403).json({ error: 'User Management is disabled for your organization by Super Admin.' });
        }
      }

      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          role: true,
          active: true,
          adminId: true,
          isDeleted: true,
        },
      });
      if (!existingUser || existingUser.isDeleted) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Enforce strict tenant isolation for Admins
      if (req.user.role === 'admin') {
        const isSelf = existingUser.id === req.user.id;
        const isManagedSubordinate = existingUser.adminId === req.user.id && ['agent', 'tl'].includes(existingUser.role);
        if (!isSelf && !isManagedSubordinate) {
          return res.status(403).json({ error: 'Access denied. You can only manage users within your organization.' });
        }
      }

      const updateData = {};
      if (name !== undefined && name !== '') {
        const normalizedName = normalizeName(name);
        if (!normalizedName) {
          return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
        }
        const existingName = await prisma.user.findFirst({
          where: {
            name: { equals: normalizedName, mode: 'insensitive' },
            isDeleted: false,
            id: { not: userId },
          },
          select: { id: true },
        });
        if (existingName) {
          return res.status(409).json({ error: 'Name already exists. Please use a unique name.' });
        }
        updateData.name = normalizedName;
      }

      if (active !== undefined) {
        if (userId === req.user.id && !active) {
          return res.status(400).json({ error: 'You cannot deactivate your own account.' });
        }
        updateData.active = Boolean(active);
        if (!active) {
          updateData.tokenVersion = { increment: 1 };
        }
      }

      if (tlId !== undefined && existingUser.role === 'agent') {
        if (tlId) {
          const tlWhere = { id: tlId, role: 'tl', isDeleted: false };
          if (req.user.role === 'admin') tlWhere.adminId = req.user.id;
          const tlUser = await prisma.user.findFirst({ where: tlWhere, select: { id: true } });
          if (!tlUser) {
            return res.status(400).json({ error: 'Invalid Team Lead selection.' });
          }
          updateData.tlId = tlUser.id;
        } else {
          updateData.tlId = null;
        }
      }

      let passwordWasUpdated = false;
      if (password) {
        const strength = validatePasswordStrength(password);
        if (!strength.valid) {
          return res.status(400).json({ error: strength.message });
        }
        updateData.passwordHash = await hashPassword(password);
        updateData.encryptedPassword = encryptSecret(password);
        updateData.passwordChangedAt = new Date();
        updateData.tokenVersion = { increment: 1 };
        passwordWasUpdated = true;
      }

      if (existingUser.role === 'admin') {
        if (receiverMail !== undefined) updateData.receiverMail = receiverMail.trim() || null;
        if (smtpGmail !== undefined) updateData.smtpGmail = smtpGmail.trim() || null;
        if (smtpPassword !== undefined && String(smtpPassword).trim() !== '') {
          updateData.smtpPassword = encryptSecret(smtpPassword);
        }
      }

      if (existingUser.role === 'tl' && Boolean(active) === false && existingUser.active === true) {
        const agentsUnderTL = await prisma.user.findMany({
          where: { role: 'agent', tlId: userId, isDeleted: false },
          select: { id: true },
        });

        if (agentsUnderTL.length > 0) {
          if (agentAction === 'inactivate') {
            await prisma.user.updateMany({
              where: { role: 'agent', tlId: userId, isDeleted: false },
              data: { active: false, tokenVersion: { increment: 1 } },
            });
          } else if (agentAction === 'reassign' && newTlId) {
            const replacementWhere = { id: newTlId, role: 'tl', isDeleted: false };
            if (req.user.role === 'admin') replacementWhere.adminId = req.user.id;
            const validReplacement = await prisma.user.findFirst({ where: replacementWhere, select: { id: true } });
            if (!validReplacement) {
              return res.status(400).json({ error: 'Invalid replacement Team Lead.' });
            }
            await prisma.user.updateMany({
              where: { role: 'agent', tlId: userId, isDeleted: false },
              data: { tlId: validReplacement.id },
            });
          } else {
            return res.status(400).json({
              error: 'Disposition required',
              needsAction: true,
              agentCount: agentsUnderTL.length,
            });
          }
        }
      }

      if (existingUser.role === 'tl' && Boolean(active) === true && existingUser.active === false) {
        if (reactivateAgents === true) {
          await prisma.user.updateMany({
            where: { role: 'agent', tlId: userId, active: false, isDeleted: false },
            data: { active: true },
          });
        }
      }

      await prisma.user.update({
        where: { id: userId },
        data: updateData,
      });

      if (passwordWasUpdated || updateData.active === false) {
        await prisma.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      if (io) io.emit('users_updated');
      return res.json({ success: true });
    } catch (err) {
      console.error('Update user error:', err.message);
      return res.status(500).json({ error: 'Server error' });
    }
  });

  // DELETE /api/users/wipe - superadmin only
  router.delete('/wipe', verify, authorize(['superadmin']), async (req, res) => {
    try {
      await prisma.user.deleteMany({
        where: { role: { not: 'superadmin' } },
      });
      return res.json({ success: true });
    } catch (err) {
      console.error('Wipe users error:', err.message);
      return res.status(500).json({ error: 'Server error' });
    }
  });

  // DELETE /api/users/:id - superadmin only
  router.delete('/:id', verify, authorize(['superadmin']), async (req, res) => {
    try {
      const userId = req.params.id;
      if (userId === req.user.id) {
        return res.status(400).json({ error: 'Cannot delete your own superadmin account.' });
      }
      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: { isDeleted: true, active: false, tokenVersion: { increment: 1 } },
        }),
        prisma.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      if (io) io.emit('users_updated');
      return res.json({ success: true });
    } catch (err) {
      console.error('Delete user error:', err.message);
      return res.status(500).json({ error: 'Server error' });
    }
  });

  return router;
}

module.exports = { createUsersRouter };
