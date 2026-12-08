const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const Vendor = require('../models/vendorModel');
const { jwtSecret } = require('../utils/jwtSecret');

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, jwtSecret());

      // Get user from the token based on role
      if (decoded.role === 'vendor') {
        req.user = await Vendor.findById(decoded.id).select('-password');
      } else {
        req.user = await User.findById(decoded.id).select('-password');
      }

      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Not authorized, user not found' });
      }
      // A blocked customer or vendor loses access at once, not when the token expires.
      if (req.user.isBlocked) {
        return res.status(403).json({ success: false, message: 'Your account has been blocked by the admin.' });
      }
      // Which kind of session this is (used e.g. to file push devices per role).
      req.authRole = decoded.role === 'vendor' ? 'vendor' : req.user.role === 'admin' ? 'admin' : 'user';

      next();
    } catch (error) {
      console.error(error);
      res.status(401).json({ success: false, message: 'Not authorized, token failed' });
    }
  } else {
    res.status(401).json({ success: false, message: 'Not authorized, no token' });
  }
};

const optionalProtect = async (req, res, next) => {
  if (!(req.headers.authorization && req.headers.authorization.startsWith('Bearer'))) {
    return next();
  }
  try {
    const token = req.headers.authorization.split(' ')[1];
    const decoded = jwt.verify(token, jwtSecret());
    if (decoded.role === 'vendor') {
      req.user = await Vendor.findById(decoded.id).select('-password');
    } else {
      req.user = await User.findById(decoded.id).select('-password');
    }
    if (req.user?.isBlocked) req.user = null;
  } catch {
    req.user = null;
  }
  next();
};

/*
 * Push-only token for a seller waiting for approval.
 *
 * A new seller cannot sign in until an admin approves them, so no device of theirs is
 * registered for push and the "approved" notification could not reach them. Registration
 * returns this token; it does exactly one thing: register the device for push
 * (POST /api/notifications/devices and its legacy aliases, through protectDevice).
 *
 * It is NOT a login. Its role 'vendor-push' is unknown to protect()/optionalProtect(),
 * which look such ids up as Users, find none and refuse. It stops working once the
 * seller is approved or blocked (they then sign in normally), and after 14 days.
 */
const PENDING_VENDOR_PUSH_ROLE = 'vendor-push';
const signPendingVendorPushToken = (vendorId) =>
  jwt.sign({ id: String(vendorId), role: PENDING_VENDOR_PUSH_ROLE }, jwtSecret(), { expiresIn: '14d' });

/** protect() for the device-registration routes, which also accept the pending push token. */
const protectDevice = async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer')) {
    let decoded = null;
    try {
      decoded = jwt.verify(header.split(' ')[1], jwtSecret());
    } catch {
      decoded = null; // protect() below answers with the usual 401
    }
    if (decoded?.role === PENDING_VENDOR_PUSH_ROLE) {
      const vendor = await Vendor.findById(decoded.id).select('-password');
      if (!vendor || vendor.isBlocked || vendor.isApproved) {
        return res.status(401).json({ success: false, message: 'Please sign in to turn on notifications.' });
      }
      req.user = vendor;
      req.authRole = 'vendor';
      return next();
    }
  }
  return protect(req, res, next);
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role ${req.user?.role} is not authorized to access this route`
      });
    }
    next();
  };
};

/**
 * Finer-grained check on top of authorize('admin') — looks up the admin's
 * assigned Role and requires `key` in its permissions ('all' bypasses this
 * entirely, i.e. Super Administrator). An admin with no adminRole assigned
 * is denied, not silently let through, so this fails closed.
 * Use after protect + authorize('admin'): [protect, authorize('admin'), requirePermission('manage_users')]
 */
const requirePermission = (key) => {
  return async (req, res, next) => {
    try {
      if (!req.user?.adminRole) {
        return res.status(403).json({ success: false, message: 'No role assigned — contact a Super Administrator.' });
      }
      const Role = require('../models/roleModel');
      const role = await Role.findById(req.user.adminRole).lean();
      if (!role) {
        return res.status(403).json({ success: false, message: 'Assigned role not found.' });
      }
      if (role.permissions.includes('all') || role.permissions.includes(key)) {
        return next();
      }
      return res.status(403).json({ success: false, message: `Missing permission: ${key}` });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  };
};

module.exports = { protect, protectDevice, signPendingVendorPushToken, PENDING_VENDOR_PUSH_ROLE, authorize, optionalProtect, requirePermission };
