const express = require('express');
const bcrypt = require('bcryptjs');
const { createAdminCrudRouter } = require('../utils/crudFactory');
const { protect, authorize, requirePermission } = require('../middlewares/authMiddleware');
const Role = require('../models/roleModel');
const User = require('../models/userModel');

const router = express.Router();

/*
 * Team members (QA 123): a role on its own is only a set of permissions, so "Create" now also
 * lets a Super Administrator add a person who signs in to the admin panel with an email and
 * password and gets that role. Only Super Administrators ('all') may list or add members.
 */
const superOnly = [protect, authorize('admin'), requirePermission('all')];
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

router.get('/members', ...superOnly, async (req, res) => {
  try {
    const rows = await User.find({ role: 'admin' }).select('name email adminRole isActive createdAt').populate('adminRole', 'name').sort({ createdAt: -1 }).lean();
    res.json({
      success: true,
      data: rows.map((u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.adminRole?.name || 'No role', roleId: u.adminRole?._id || null, isActive: u.isActive !== false, createdAt: u.createdAt })),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/members', ...superOnly, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const roleId = req.body?.roleId;
    if (name.length < 2) return res.status(400).json({ success: false, message: 'Enter the person\'s name.' });
    if (!validEmail(email)) return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return res.status(400).json({ success: false, message: 'Password must be at least 10 characters with letters and numbers.' });
    }
    const role = roleId ? await Role.findById(roleId).lean().catch(() => null) : null;
    if (!role) return res.status(400).json({ success: false, message: 'Choose a role for this person.' });
    if (await User.exists({ email })) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    }
    const user = await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 10),
      role: 'admin',
      adminRole: role._id,
      isActive: true,
    });
    res.status(201).json({ success: true, data: { id: String(user._id), name, email, role: role.name } });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    res.status(500).json({ success: false, message: error.message });
  }
});

router.use('/', createAdminCrudRouter(Role, { searchFields: ['name', 'description'] }));

module.exports = router;
