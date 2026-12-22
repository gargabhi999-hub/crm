const router = require('express').Router();
const { prisma } = require('../shared/db');
const { verify, authorize } = require('../shared/authMiddleware');
const { requireFeature } = require('../shared/adminConfig');
const { broadcast } = require('../shared/notificationClient');

/**
 * GET /api/whatsapp-templates
 * Scoped strictly by organization:
 * - SuperAdmin: optional ?adminId=<id> (or 'all' for global view)
 * - Admin: only own templates (?includeInactive=true supported)
 * - TL / Agent: only active templates created by their Admin
 */
router.get('/', verify, authorize(['superadmin', 'admin', 'tl', 'agent']), async (req, res) => {
  try {
    const { adminId, includeInactive } = req.query;
    const callerId = req.user._id || req.user.id;
    const where = {};

    if (req.user.role === 'superadmin') {
      if (adminId && adminId !== 'all') where.adminId = adminId;
      if (includeInactive !== 'true') where.isActive = true;
    } else if (req.user.role === 'admin') {
      where.adminId = callerId;
      if (includeInactive !== 'true') where.isActive = true;
    } else {
      const orgAdminId = req.user.adminId;
      if (!orgAdminId) return res.json([]);
      where.adminId = orgAdminId;
      where.isActive = true;
    }

    const templates = await prisma.whatsappTemplate.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
    });

    return res.json(templates.map((t) => ({ ...t, _id: t.id })));
  } catch (err) {
    console.error('Fetch WhatsApp templates error:', err.message);
    return res.status(500).json({ error: 'Failed to load WhatsApp templates.' });
  }
});

/**
 * POST /api/whatsapp-templates
 * Admin or SuperAdmin creates a template for their organization
 */
router.post(
  '/',
  verify,
  authorize(['superadmin', 'admin']),
  requireFeature('whatsappTemplates'),
  async (req, res) => {
    try {
      const { name, category, content, isActive, adminId } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanContent = String(content || '').trim();
      const cleanCategory = String(category || 'General').trim() || 'General';

      if (!cleanName || cleanName.length > 100) {
        return res.status(400).json({ error: 'Template name is required (max 100 chars).' });
      }
      if (!cleanContent || cleanContent.length > 4000) {
        return res.status(400).json({ error: 'Template message content is required (max 4000 chars).' });
      }

      const targetAdminId =
        req.user.role === 'superadmin'
          ? (adminId && adminId !== 'all' ? adminId : null)
          : (req.user._id || req.user.id);

      const created = await prisma.whatsappTemplate.create({
        data: {
          adminId: targetAdminId,
          name: cleanName,
          category: cleanCategory,
          content: cleanContent,
          isActive: isActive !== undefined ? Boolean(isActive) : true,
          createdBy: req.user._id || req.user.id,
        },
      });

      broadcast('whatsapp_templates_updated', { adminId: targetAdminId });
      return res.status(201).json({ ...created, _id: created.id });
    } catch (err) {
      console.error('Create WhatsApp template error:', err.message);
      return res.status(500).json({ error: 'Failed to create template.' });
    }
  }
);

/**
 * PUT /api/whatsapp-templates/:id
 */
router.put(
  '/:id',
  verify,
  authorize(['superadmin', 'admin']),
  requireFeature('whatsappTemplates'),
  async (req, res) => {
    try {
      const existing = await prisma.whatsappTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!existing) {
        return res.status(404).json({ error: 'Template not found.' });
      }
      const callerId = req.user._id || req.user.id;
      if (req.user.role === 'admin' && existing.adminId !== callerId) {
        return res.status(403).json({ error: 'Access denied: template belongs to another organization.' });
      }

      const { name, category, content, isActive } = req.body || {};
      const data = {};
      if (name !== undefined) {
        const cleanName = String(name).trim();
        if (!cleanName || cleanName.length > 100) {
          return res.status(400).json({ error: 'Template name is required (max 100 chars).' });
        }
        data.name = cleanName;
      }
      if (category !== undefined) {
        data.category = String(category || 'General').trim() || 'General';
      }
      if (content !== undefined) {
        const cleanContent = String(content).trim();
        if (!cleanContent || cleanContent.length > 4000) {
          return res.status(400).json({ error: 'Template content is required (max 4000 chars).' });
        }
        data.content = cleanContent;
      }
      if (isActive !== undefined) {
        data.isActive = Boolean(isActive);
      }

      const updated = await prisma.whatsappTemplate.update({
        where: { id: req.params.id },
        data,
      });

      broadcast('whatsapp_templates_updated', { adminId: updated.adminId });
      return res.json({ ...updated, _id: updated.id });
    } catch (err) {
      console.error('Update WhatsApp template error:', err.message);
      return res.status(500).json({ error: 'Failed to update template.' });
    }
  }
);

/**
 * DELETE /api/whatsapp-templates/:id
 */
router.delete(
  '/:id',
  verify,
  authorize(['superadmin', 'admin']),
  requireFeature('whatsappTemplates'),
  async (req, res) => {
    try {
      const existing = await prisma.whatsappTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!existing) {
        return res.status(404).json({ error: 'Template not found.' });
      }
      const callerId = req.user._id || req.user.id;
      if (req.user.role === 'admin' && existing.adminId !== callerId) {
        return res.status(403).json({ error: 'Access denied: template belongs to another organization.' });
      }

      await prisma.whatsappTemplate.delete({ where: { id: req.params.id } });
      broadcast('whatsapp_templates_updated', { adminId: existing.adminId });
      return res.json({ success: true });
    } catch (err) {
      console.error('Delete WhatsApp template error:', err.message);
      return res.status(500).json({ error: 'Failed to delete template.' });
    }
  }
);

module.exports = router;
