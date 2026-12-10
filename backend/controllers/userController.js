const User = require('../models/userModel');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sendSmsOtp, STATIC_OTP, TEST_MOBILE, isStaticOtpMode } = require('../services/otpService');
const { verifyFirebasePhoneToken } = require('../services/firebasePhoneAuth');
const { jwtSecret } = require('../utils/jwtSecret');
const LoginActivity = require('../models/loginActivityModel');
const { extractClientIp } = require('../utils/geoip');
const { deviceLabelFromUserAgent } = require('../utils/deviceLabel');
const { generateSecret, verifyTotp, otpauthUrl } = require('../utils/totp');
const { notify } = require('../services/notify');

/** Tell the admins a customer account now exists (not sent for pending OTP sign-ups). */
const notifyCustomerRegistered = (user) =>
  notify({
    event: 'admin.customer_registered',
    to: { admins: true },
    data: { name: user.name, mobile: user.mobile, email: user.email, userId: String(user._id) },
    relatedId: user._id,
    relatedModel: 'User',
  });

const logLoginAttempt = (req, email, user, status, reason = '') => {
  LoginActivity.create({
    user: user?._id || null,
    email,
    ip: extractClientIp(req),
    device: deviceLabelFromUserAgent(req.headers['user-agent']),
    status,
    reason,
  }).catch(() => {});
};
// Generate JWT Token
const generateToken = (id, role) => {
  return jwt.sign({ id, role }, jwtSecret(), {
    expiresIn: '30d',
  });
};

// The customer details the app shows on the profile page. Never includes
// password, OTP or admin-only fields such as private notes.
const customerProfile = (user) => ({
  _id: user.id,
  name: user.name,
  email: user.email || '',
  gender: user.gender || '',
  mobile: user.mobile,
  dateOfBirth: user.dateOfBirth || null,
  profile: user.profile || '',
  addresses: user.addresses || [],
  role: user.role,
});

// @desc    Register a new Admin or Vendor
// @route   POST /api/users/signup
// @access  Public
const signup = async (req, res, next) => {
  try {
    const { 
      fullName, name, email, password, mobile,
    } = req.body;

    const actualName = fullName || name;
    // Public sign-up always makes a customer. A role sent in the body is ignored:
    // admins are made by an admin, vendors register through /api/vendors/register.
    const userRole = 'user';

    if (!actualName || !email || !password) {
      res.status(400);
      throw new Error('Please add all required fields (name, email, password)');
    }

    // Check if user exists
    const userExists = await User.findOne({ email });
    if (userExists) {
      res.status(400);
      throw new Error('User with this email already exists');
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create user
    const user = await User.create({
      name: actualName,
      email,
      password: hashedPassword,
      role: userRole,
      mobile,
    });

    if (user) {
      notifyCustomerRegistered(user);
      res.status(201).json({
        success: true,
        data: {
          _id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          token: generateToken(user._id, user.role)
        }
      });
    } else {
      res.status(400);
      throw new Error('Invalid user data');
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Login Admin or Vendor
// @route   POST /api/users/login
// @access  Public
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const emailNorm = String(email || '').trim().toLowerCase();

    if (!emailNorm || !password) {
      res.status(400);
      throw new Error('Email and password are required');
    }

    const user = await User.findOne({ email: emailNorm }).select(
      '+twoFactorSecret +twoFactorLastStep +twoFactorFails +twoFactorLockUntil'
    );

    if (!user) {
      logLoginAttempt(req, emailNorm, null, 'Blocked', 'No account with this email');
      res.status(401);
      throw new Error('Invalid email or password');
    }

    // Customers sign in with a mobile OTP only. Accounts made in Admin → Customers used to
    // get one shared default password, so a customer password must never open a session here.
    if (!['admin', 'vendor'].includes(user.role)) {
      logLoginAttempt(req, emailNorm, user, 'Blocked', 'Customer account: OTP login only');
      res.status(401);
      throw new Error('Invalid email or password');
    }

    if (user.isBlocked) {
      logLoginAttempt(req, emailNorm, user, 'Blocked', 'Account blocked');
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }

    if (user && user.password && (await bcrypt.compare(password, user.password))) {
      // Second factor — only for admins who turned it on. The password was
      // right at this point, so asking for the code reveals nothing new.
      if (user.role === 'admin' && user.twoFactorEnabled && user.twoFactorSecret) {
        const code = String(req.body.totp || '').trim();
        if (!code) {
          return res.status(401).json({
            success: false,
            requires2fa: true,
            message: 'Enter the 6-digit code from your authenticator app.',
          });
        }
        if (user.twoFactorLockUntil && user.twoFactorLockUntil > new Date()) {
          logLoginAttempt(req, emailNorm, user, 'Blocked', '2FA locked');
          return res.status(429).json({
            success: false,
            requires2fa: true,
            message: 'Too many wrong codes. Try again in a few minutes.',
          });
        }
        const step = verifyTotp(user.twoFactorSecret, code);
        // step must be newer than the last accepted one: a code works once.
        if (step === null || step <= (user.twoFactorLastStep || 0)) {
          user.twoFactorFails = (user.twoFactorFails || 0) + 1;
          if (user.twoFactorFails >= 5) {
            user.twoFactorLockUntil = new Date(Date.now() + 10 * 60 * 1000);
            user.twoFactorFails = 0;
          }
          await user.save();
          logLoginAttempt(req, emailNorm, user, 'Blocked', 'Wrong 2FA code');
          return res.status(401).json({
            success: false,
            requires2fa: true,
            message: 'Invalid authentication code.',
          });
        }
        user.twoFactorLastStep = step;
        user.twoFactorFails = 0;
        user.twoFactorLockUntil = undefined;
        await user.save();
      }
      logLoginAttempt(req, emailNorm, user, 'Success');
      res.status(200).json({
        success: true,
        data: {
          _id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          token: generateToken(user._id, user.role)
        }
      });
    } else {
      logLoginAttempt(req, emailNorm, user, 'Blocked', 'Incorrect password');
      res.status(401);
      throw new Error('Invalid email or password');
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Send OTP for new customer registration
// @route   POST /api/users/send-register-otp
// @access  Public
const sendRegisterOtp = async (req, res, next) => {
  try {
    const { mobile } = req.body;
    if (!mobile) {
      res.status(400);
      throw new Error('Please provide a mobile number');
    }

    // Same response whether or not the number is registered (no account enumeration).
    // If it is already registered, /register just signs the owner in after the OTP.
    let user = await User.findOne({ mobile });
    if (user?.isBlocked) {
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }

    if (!user) {
      user = await User.create({
        name: 'New Customer',
        mobile,
        role: 'user',
        isActive: false // pending verification
      });
    }

    const isDev = isStaticOtpMode(mobile);
    const otp = isDev ? STATIC_OTP : Math.floor(100000 + Math.random() * 900000).toString();
    const expiryMinutes = Number(process.env.OTP_EXPIRY_MINUTES) || 10;
    const expiry = new Date(Date.now() + expiryMinutes * 60 * 1000);

    user.otp = otp;
    user.otpExpiry = expiry;
    await user.save();

    const smsResult = await sendSmsOtp(mobile, otp);
    if (!smsResult.success) {
      console.warn(`Failed to send SMS to ${mobile}: ${smsResult.message}`);
      res.status(502);
      throw new Error(`Failed to send OTP SMS. Please try again. (${smsResult.message})`);
    }

    res.status(200).json({ 
      success: true, 
      message: isDev ? `Enter OTP ${STATIC_OTP} to continue` : 'OTP sent successfully',
      ...(isDev && { staticOtp: true })
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Complete Registration (Verify OTP & Save Data)
// @route   POST /api/users/register
// @access  Public
const register = async (req, res, next) => {
  try {
    const { name, gender, email, mobile, otp, firebaseToken } = req.body;
    
    if (!mobile || !(otp || firebaseToken) || !name || !email || !gender) {
      res.status(400);
      throw new Error('Please provide all required fields including OTP');
    }

    let user;
    if (firebaseToken) {
      // Firebase phone OTP: the number comes from Google's signed proof, not from the form.
      const verified = await firebasePhone(res, firebaseToken);
      if (verified.mobile !== String(mobile).replace(/\D/g, '').slice(-10)) {
        res.status(401);
        throw new Error('This OTP was for a different mobile number');
      }
      user = await User.findOne({ mobile: verified.mobile });
      if (!user) user = new User({ name: 'New Customer', mobile: verified.mobile, role: 'user', isActive: false });
      if (user.isBlocked) {
        res.status(403);
        throw new Error('Your account has been blocked by the admin.');
      }
    } else {
      user = await User.findOne({ mobile });
      if (!user || user.otp !== otp || user.otpExpiry < new Date()) {
        res.status(401);
        throw new Error('Invalid or expired OTP');
      }
    }

    // Only a pending sign-up gets the submitted details; an existing account
    // is just signed in (the OTP proves the number belongs to them).
    const isNewAccount = user.name === 'New Customer';
    if (isNewAccount) {
      user.name = name;
      user.gender = gender;
      user.email = email;
    }
    user.isActive = true;
    user.otp = undefined;
    user.otpExpiry = undefined;
    
    await user.save();
    if (isNewAccount) notifyCustomerRegistered(user);

    res.status(200).json({
      success: true,
      data: {
        ...customerProfile(user),
        token: generateToken(user._id, user.role)
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Send OTP for Login
// @route   POST /api/users/send-otp
// @access  Public
const sendOtp = async (req, res, next) => {
  try {
    const { mobile } = req.body;
    if (!mobile) {
      res.status(400);
      throw new Error('Please provide a mobile number');
    }

    let user = await User.findOne({ mobile });
    if (!user || user.name === 'New Customer') {
      if (String(mobile) === TEST_MOBILE && isStaticOtpMode(mobile)) {
        // Automatically create or activate the test account
        if (!user) {
          user = await User.create({
            name: 'Test Account',
            mobile,
            role: 'user',
            isActive: true
          });
        } else {
          user.name = 'Test Account';
          user.isActive = true;
          await user.save();
        }
      } else if (!user) {
        // Unknown number: create a pending sign-up and send the OTP anyway, so the
        // response never reveals whether a number is registered. After the OTP is
        // verified, /verify-otp tells the app to finish registration.
        user = await User.create({ name: 'New Customer', mobile, role: 'user', isActive: false });
      }
    }

    if (user.isBlocked) {
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }

    const isDev = isStaticOtpMode(mobile);
    const otp = isDev ? STATIC_OTP : Math.floor(100000 + Math.random() * 900000).toString();
    const expiryMinutes = Number(process.env.OTP_EXPIRY_MINUTES) || 10;
    const expiry = new Date(Date.now() + expiryMinutes * 60 * 1000);

    user.otp = otp;
    user.otpExpiry = expiry;
    await user.save();

    const smsResult = await sendSmsOtp(mobile, otp);
    if (!smsResult.success) {
      console.warn(`Failed to send SMS to ${mobile}: ${smsResult.message}`);
      res.status(502);
      throw new Error(`Failed to send OTP SMS. Please try again. (${smsResult.message})`);
    }

    res.status(200).json({ 
      success: true, 
      message: isDev ? `Enter OTP ${STATIC_OTP} to continue` : 'OTP sent to your mobile number',
      ...(isDev && { staticOtp: true })
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify OTP and Login Customer
// @route   POST /api/users/verify-otp
// @access  Public
const verifyOtp = async (req, res, next) => {
  try {
    const { mobile, otp } = req.body;
    if (!mobile || !otp) {
      res.status(400);
      throw new Error('Please provide mobile and OTP');
    }

    const user = await User.findOne({ mobile });
    if (!user || user.otp !== otp || user.otpExpiry < new Date()) {
      res.status(401);
      throw new Error('Invalid or expired OTP');
    }

    if (user.isBlocked) {
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }

    // Verified number with no finished account yet: keep the OTP valid so the
    // registration form can submit it, and ask the app to collect name/email.
    if (user.name === 'New Customer') {
      return res.status(200).json({
        success: true,
        needsRegistration: true,
        message: 'Number verified. Please complete your details to create your account.',
      });
    }

    user.otp = undefined;
    user.otpExpiry = undefined;
    await user.save();

    res.status(200).json({
      success: true,
      data: {
        ...customerProfile(user),
        token: generateToken(user._id, user.role)
      }
    });
  } catch (error) {
    next(error);
  }
};

/** Checks a Firebase phone-OTP proof; on failure sets the HTTP status and throws. */
const firebasePhone = async (res, token) => {
  try {
    return await verifyFirebasePhoneToken(token);
  } catch (err) {
    res.status(err.status || 401);
    throw err;
  }
};

// @desc    Sign a customer in with a Firebase phone OTP (same answers as /verify-otp)
// @route   POST /api/users/firebase-login
// @access  Public (rate limited, "auth" tier)
const firebaseLogin = async (req, res, next) => {
  try {
    const { mobile } = await firebasePhone(res, req.body?.idToken);

    let user = await User.findOne({ mobile });
    if (user?.isBlocked) {
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }
    // Verified number with no finished account yet: the app collects name/email next and
    // sends the same Firebase proof to /register.
    if (!user || user.name === 'New Customer') {
      if (!user) await User.create({ name: 'New Customer', mobile, role: 'user', isActive: false });
      return res.status(200).json({
        success: true,
        needsRegistration: true,
        message: 'Number verified. Please complete your details to create your account.',
      });
    }

    user.otp = undefined;
    user.otpExpiry = undefined;
    await user.save();

    res.status(200).json({
      success: true,
      data: {
        ...customerProfile(user),
        token: generateToken(user._id, user.role)
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all active customers
// @route   GET /api/users
// @access  Private/Admin
const getUsers = async (req, res, next) => {
  try {
    // Pending sign-ups ("New Customer": OTP asked, form not finished) are not customers yet.
    const users = await User.find({ role: 'user', isBlocked: { $ne: true }, name: { $ne: 'New Customer' } }).select('-password').lean();
    res.status(200).json({ success: true, data: users });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all blocked customers
// @route   GET /api/users/blocked
// @access  Private/Admin
const getBlockedUsers = async (req, res, next) => {
  try {
    const users = await User.find({ role: 'user', isBlocked: true }).select('-password').lean();
    res.status(200).json({ success: true, data: users });
  } catch (error) {
    next(error);
  }
};

// @desc    Block a customer
// @route   PUT /api/users/:id/block
// @access  Private/Admin
const blockUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    user.isBlocked = true;
    user.isActive = false;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Customer blocked successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Unblock a customer
// @route   PUT /api/users/:id/unblock
// @access  Private/Admin
const unblockUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    user.isBlocked = false;
    user.isActive = true;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Customer unblocked successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current logged in user
// @route   GET /api/users/me
// @access  Private
const getMe = async (req, res, next) => {
  try {
    // req.user comes without the password; also drop the OTP and its expiry.
    const user = req.user?.toObject ? req.user.toObject() : { ...req.user };
    delete user.otp;
    delete user.otpExpiry;
    delete user.fcmTokens;
    // Private notes are written by admins about a customer and are admin-only.
    if (user.role === 'user') delete user.privateNotes;
    res.status(200).json({
      success: true,
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user profile (Name, Email, Mobile)
// @route   PUT /api/users/profile
// @access  Private
const updateProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    user.name = req.body.name || user.name;
    user.email = req.body.email || user.email;
    user.mobile = req.body.mobile || req.body.phone || user.mobile;
    if (req.body.gender) user.gender = req.body.gender;
    if (req.body.username !== undefined) user.username = req.body.username;
    if (req.body.profile !== undefined) user.profile = req.body.profile;

    const updatedUser = await user.save();
    const safeUser = updatedUser.toObject();
    delete safeUser.password;
    delete safeUser.otp;
    res.status(200).json({ success: true, data: { user: safeUser } });
  } catch (error) {
    next(error);
  }
};

// @desc    Add a new address
// @route   POST /api/users/addresses
// @access  Private
const addAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    const newAddress = {
      title: req.body.title || 'Home',
      addressLine: req.body.addressLine,
      mobile: req.body.mobile,
      isDefault: req.body.isDefault || false
    };

    if (newAddress.isDefault) {
      user.addresses.forEach(addr => addr.isDefault = false);
    }

    user.addresses.push(newAddress);
    await user.save();

    res.status(201).json({ success: true, data: { addresses: user.addresses } });
  } catch (error) {
    next(error);
  }
};

// @desc    Update an address
// @route   PUT /api/users/addresses/:id
// @access  Private
const updateAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    const address = user.addresses.id(req.params.id);
    if (!address) {
      res.status(404);
      throw new Error('Address not found');
    }

    if (req.body.title !== undefined) address.title = req.body.title;
    if (req.body.addressLine !== undefined) address.addressLine = req.body.addressLine;
    if (req.body.mobile !== undefined) address.mobile = req.body.mobile;
    
    if (req.body.isDefault) {
      user.addresses.forEach(addr => addr.isDefault = false);
      address.isDefault = true;
    }

    await user.save();
    res.status(200).json({ success: true, data: { addresses: user.addresses } });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete an address
// @route   DELETE /api/users/addresses/:id
// @access  Private
const deleteAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    user.addresses = user.addresses.filter((addr) => addr._id.toString() !== req.params.id);

    await user.save();
    res.status(200).json({ success: true, data: { addresses: user.addresses } });
  } catch (error) {
    next(error);
  }
};

const updatePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      res.status(400);
      throw new Error('Please provide current and new password');
    }
    if (String(newPassword).length < 6) {
      res.status(400);
      throw new Error('New password must be at least 6 characters');
    }

    const user = await User.findById(req.user._id || req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }
    if (!user.password) {
      res.status(400);
      throw new Error('This account does not have a password set. Set one from signup/login first.');
    }

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) {
      res.status(401);
      throw new Error('Current password is incorrect');
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    res.status(200).json({ success: true, message: 'Password updated successfully' });
  } catch (error) {
    next(error);
  }
};

// @desc    Get the current user's login activity from the last 30 days
// @route   GET /api/users/login-activity
// @access  Private
const getLoginActivity = async (req, res, next) => {
  try {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const rows = await LoginActivity.find({ email: req.user.email, createdAt: { $gte: cutoff } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.status(200).json({
      success: true,
      data: rows.map((r) => ({ ...r, id: String(r._id) })),
    });
  } catch (error) {
    next(error);
  }
};


// ─── Admin two-factor (TOTP) ─────────────────────────────────────────────
// @route   GET /api/users/2fa/status
const twoFactorStatus = async (req, res) => {
  res.json({ success: true, data: { enabled: !!req.user.twoFactorEnabled } });
};

// Starts setup: makes a fresh secret (not active yet) for the admin to scan.
// @route   POST /api/users/2fa/setup
const twoFactorSetup = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+twoFactorSecret');
    if (user.twoFactorEnabled) {
      res.status(400);
      throw new Error('Two-factor is already on. Turn it off first to set it up again.');
    }
    const secret = generateSecret();
    user.twoFactorSecret = secret;
    await user.save();
    res.json({
      success: true,
      data: { secret, otpauthUrl: otpauthUrl({ secret, account: user.email || user.name }) },
    });
  } catch (error) {
    next(error);
  }
};

// Turns it on once the admin proves the app shows the right code.
// @route   POST /api/users/2fa/enable
const twoFactorEnable = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+twoFactorSecret +twoFactorLastStep');
    if (!user.twoFactorSecret) {
      res.status(400);
      throw new Error('Start setup first.');
    }
    const step = verifyTotp(user.twoFactorSecret, req.body.code);
    if (step === null) {
      res.status(400);
      throw new Error('That code is not right. Check the app and try again.');
    }
    user.twoFactorEnabled = true;
    user.twoFactorLastStep = step;
    await user.save();
    res.json({ success: true, message: 'Two-factor authentication is on.' });
  } catch (error) {
    next(error);
  }
};

// Needs the password AND a current code, so a stolen session can't switch it off.
// @route   POST /api/users/2fa/disable
const twoFactorDisable = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+twoFactorSecret +twoFactorLastStep');
    const okPassword = user.password && (await bcrypt.compare(String(req.body.password || ''), user.password));
    const step = verifyTotp(user.twoFactorSecret, req.body.code);
    if (!okPassword || step === null || step <= (user.twoFactorLastStep || 0)) {
      res.status(401);
      throw new Error('Password or code is incorrect.');
    }
    user.twoFactorEnabled = false;
    user.twoFactorSecret = undefined;
    user.twoFactorLastStep = 0;
    await user.save();
    res.json({ success: true, message: 'Two-factor authentication is off.' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  firebaseLogin,
  twoFactorStatus,
  twoFactorSetup,
  twoFactorEnable,
  twoFactorDisable,
  signup,
  login,
  sendRegisterOtp,
  register,
  sendOtp,
  verifyOtp,
  getMe,
  updateProfile,
  addAddress,
  updateAddress,
  deleteAddress,
  getUsers,
  getBlockedUsers,
  blockUser,
  unblockUser,
  updatePassword,
  getLoginActivity
};
