const Vendor = require('../models/vendorModel');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { notify } = require('../services/notify');
const { signPendingVendorPushToken } = require('../middlewares/authMiddleware');
const { sendToCrm } = require('../services/crm');

const { jwtSecret } = require('../utils/jwtSecret');
const { VENDOR_PLANS } = require('../constants/flow');

// Fields a seller may send on the public 5-step register form
// (frontend/src/components/vendor/VendorRegister.jsx). Everything else
// (role, isApproved, kycStatus, bankVerified, commissionRate, fcmTokens...) is set
// by the server or an admin only.
const REGISTER_FIELDS = [
  'fullName', 'email', 'mobile', 'password',
  'businessName', 'gstNumber', 'businessType', 'businessAddress', 'city', 'state',
  'accountHolderName', 'bankName', 'accountNumber', 'ifscCode', 'upiId',
  'storeName', 'storeDescription', 'categories', 'documents',
  'pickupAddress', 'preferredCourierPartner', 'orderProcessingTime',
];

const pickRegisterFields = (body = {}) => {
  const out = {};
  for (const k of REGISTER_FIELDS) if (body[k] !== undefined) out[k] = body[k];
  // Aliases some clients send.
  if (out.fullName === undefined && body.name !== undefined) out.fullName = body.name;
  if (out.mobile === undefined && body.phone !== undefined) out.mobile = body.phone;
  return out;
};

const generateToken = (id) => {
  return jwt.sign({ id, role: 'vendor' }, jwtSecret(), {
    expiresIn: '30d',
  });
};

// @desc    Register a new vendor
// @route   POST /api/vendors/register
// @access  Public
const registerVendor = async (req, res, next) => {
  try {
    const fields = pickRegisterFields(req.body);
    const { email, mobile, password } = fields;
    if (!email || !mobile || !password || typeof password !== 'string') {
      res.status(400);
      throw new Error('Email, mobile and password are required');
    }
    const plan = req.body.plan || 'Starter';
    if (typeof plan !== 'string' || !Object.prototype.hasOwnProperty.call(VENDOR_PLANS, plan)) {
      res.status(400);
      throw new Error(`Unknown plan. Choose one of: ${Object.keys(VENDOR_PLANS).join(', ')}`);
    }

    // GSTIN must be well-formed and registered in the business's own state.
    if (req.body.gstNumber) {
      const { validateGstin } = require('../utils/gstin');
      const gstError = validateGstin(req.body.gstNumber, req.body.state);
      if (gstError) {
        res.status(400);
        throw new Error(gstError);
      }
    }

    // Admin → Settings → Email rules: blocked (e.g. throw-away) email domains.
    if (await require('../utils/adminOptions').isBlockedEmailDomain(email)) {
      res.status(400);
      throw new Error('Please use a permanent email address. This email provider is not accepted.');
    }

    const vendorExists = await Vendor.findOne({ $or: [{ email: String(email) }, { mobile: String(mobile) }] });

    if (vendorExists) {
      res.status(400);
      throw new Error('Vendor with this email or mobile already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    let vendorReq;
    try {
      vendorReq = await Vendor.create({
        ...fields,
        password: hashedPassword,
        isApproved: false,
        kycStatus: 'Pending',
        plan,
        commissionRate: VENDOR_PLANS[plan].commissionRate,
      });
    } catch (err) {
      if (err && (err.name === 'ValidationError' || err.name === 'CastError' || err.code === 11000)) {
        res.status(400);
        throw new Error(err.code === 11000 ? 'Vendor with this email or mobile already exists' : err.message);
      }
      throw err;
    }

    if (vendorReq) {
      notify({
        event: 'admin.vendor_registered',
        to: { admins: true },
        data: { storeName: vendorReq.storeName || vendorReq.businessName || vendorReq.fullName, city: vendorReq.city },
        relatedId: vendorReq._id,
        relatedModel: 'Vendor',
      });
      sendToCrm({
        kind: 'franchise',
        name: vendorReq.fullName,
        phone: vendorReq.mobile,
        email: vendorReq.email,
        subject: `Seller application: ${vendorReq.storeName || vendorReq.businessName}`,
        message: vendorReq.storeDescription,
        ref: String(vendorReq._id),
        source: 'seller-application',
        forwarded: 'admin notification, admin vendor list',
        data: { businessName: vendorReq.businessName, businessType: vendorReq.businessType, city: vendorReq.city, state: vendorReq.state, categories: vendorReq.categories, plan: vendorReq.plan },
      }, req);
      res.status(201).json({
        success: true,
        message: 'Registration successful! Your application is pending admin approval.',
        // Lets this device register for push now, so the approval reaches it as a notification.
        // Not a login: see signPendingVendorPushToken in middlewares/authMiddleware.js.
        data: { pushToken: signPendingVendorPushToken(vendorReq._id) },
      });
    } else {
      res.status(400);
      throw new Error('Invalid vendor data');
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Login vendor
// @route   POST /api/vendors/login
// @access  Public
const loginVendor = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const vendor = await Vendor.findOne({ email });

    if (!vendor) {
      res.status(401);
      throw new Error('Invalid email or password');
    }

    if (vendor.isBlocked) {
      res.status(403);
      throw new Error('Your account has been blocked by the admin.');
    }

    if (!vendor.isApproved) {
      res.status(403);
      throw new Error('Your account is not approved or is pending admin approval.');
    }

    if (await bcrypt.compare(password, vendor.password)) {
      res.status(200).json({
        success: true,
        data: {
          _id: vendor.id,
          name: vendor.fullName,
          email: vendor.email,
          role: vendor.role,
          storeName: vendor.storeName,
          token: generateToken(vendor._id)
        }
      });
    } else {
      res.status(401);
      throw new Error('Invalid email or password');
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Get vendor profile
// @route   GET /api/vendors/profile
// @access  Private/Vendor
const getVendorProfile = async (req, res, next) => {
  try {
    const vendor = await Vendor.findById(req.user._id).select('-password');
    if (!vendor) {
      res.status(404);
      throw new Error('Vendor not found');
    }
    res.status(200).json({ success: true, data: { vendor } });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all pending vendors requests
// @route   GET /api/vendors/pending
// @access  Private/Admin
const getPendingVendors = async (req, res, next) => {
  try {
    // Newest request first, so a new sign-up is always at the top.
    const requests = await Vendor.find({ isApproved: false, isBlocked: { $ne: true } }).select('-password').sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: requests });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all approved vendors
// @route   GET /api/vendors/approved
// @access  Private/Admin
const getApprovedVendors = async (req, res, next) => {
  try {
    const vendors = await Vendor.find({ isApproved: true, isBlocked: { $ne: true } }).select('-password').sort({ createdAt: -1 }).lean();
    res.status(200).json({ success: true, data: vendors });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all blocked vendors
// @route   GET /api/vendors/blocked
// @access  Private/Admin
const getBlockedVendors = async (req, res, next) => {
  try {
    const vendors = await Vendor.find({ isBlocked: true }).select('-password').sort({ updatedAt: -1 }).lean();
    res.status(200).json({ success: true, data: vendors });
  } catch (error) {
    next(error);
  }
};

// @desc    Approve a vendor request
// @route   PUT /api/vendors/:id/approve
// @access  Private/Admin
const approveVendor = async (req, res, next) => {
  try {
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      res.status(404);
      throw new Error('Vendor not found');
    }

    // Claim the approval atomically: only the request that actually flips the seller to
    // approved sends "Seller account approved". Repeated clicks (8 arrived within 2 s on
    // 8 Dec 2026) used to send one notification each.
    const firstApproval = await Vendor.findOneAndUpdate(
      { _id: vendor._id, isApproved: { $ne: true } },
      { $set: { isApproved: true } },
      { new: false }
    );

    vendor.isApproved = true;
    vendor.kycStatus = 'Verified';
    vendor.bankVerified = true;
    if (!vendor.plan) vendor.plan = 'Starter';
    const { VENDOR_PLANS } = require('../constants/flow');
    vendor.commissionRate = (VENDOR_PLANS[vendor.plan] || VENDOR_PLANS.Starter).commissionRate;
    await vendor.save();

    // In-app inbox + Firebase push to the seller's devices (including the device they
    // registered on the sign-up screen with the pending push token). Once only.
    if (firstApproval) {
      notify({ event: 'vendor.approved', to: { vendorId: vendor._id }, relatedId: vendor._id, relatedModel: 'Vendor' });
      // And by email (QA 11 Dec 2026), so a seller without the app still hears about it.
      // Sent only when SMTP is set on the server; otherwise skipped quietly.
      if (vendor.email) {
        const { sendMail } = require('../utils/mailer');
        const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const name = esc(vendor.fullName || vendor.storeName || 'there');
        const store = esc(vendor.storeName || 'your store');
        sendMail({
          to: vendor.email,
          subject: 'Your Jaipurio seller account is approved',
          text: `Hello ${name},\n\nYour seller account for ${store} is approved. You can now sign in to the Jaipurio seller app or https://jaipurio.in/vendor/login, add products and receive orders.\n\nTeam Jaipurio`,
          html: `<p>Hello ${name},</p><p>Your seller account for <strong>${store}</strong> is approved. You can now sign in to the Jaipurio seller app or <a href="https://jaipurio.in/vendor/login">jaipurio.in/vendor/login</a>, add products and receive orders.</p><p>Team Jaipurio</p>`,
        }).catch((err) => console.warn('Approval email not sent:', err.message));
      }
    }

    res.status(200).json({
      success: true,
      message: 'Vendor approved successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Block a vendor
// @route   PUT /api/vendors/:id/block
// @access  Private/Admin
const blockVendor = async (req, res, next) => {
  try {
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      res.status(404);
      throw new Error('Vendor not found');
    }

    vendor.isBlocked = true;
    await vendor.save();

    notify({ event: 'vendor.suspended', to: { vendorId: vendor._id }, relatedId: vendor._id, relatedModel: 'Vendor' });

    res.status(200).json({
      success: true,
      message: 'Vendor blocked successfully'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Unblock a vendor
// @route   PUT /api/vendors/:id/unblock
// @access  Private/Admin
const unblockVendor = async (req, res, next) => {
  try {
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      res.status(404);
      throw new Error('Vendor not found');
    }

    vendor.isBlocked = false;
    await vendor.save();

    notify({ event: 'vendor.reactivated', to: { vendorId: vendor._id }, relatedId: vendor._id, relatedModel: 'Vendor' });

    res.status(200).json({
      success: true,
      message: 'Vendor unblocked successfully'
    });
  } catch (error) {
    next(error);
  }
};

const Earning = require('../models/earningModel');

// @desc    Get vendor earnings stats
// @route   GET /api/vendors/earnings
// @access  Private/Vendor
const getVendorEarnings = async (req, res, next) => {
  try {
    const vendorId = req.user._id;

    const earnings = await Earning.find({ vendor: vendorId }).populate('order');

    let totalNet = 0;
    let totalCommission = 0;
    let todayEarning = 0;
    let weeklyEarning = 0;
    let monthlyEarning = 0;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());

    const chartDataMap = {};

    let pendingBalance = 0;
    let clearedBalance = 0;
    let availableBalance = 0;

    earnings.forEach(e => {
      if (e.status !== 'Refunded' && e.status !== 'Reversed') {
        totalNet += e.netEarning;
        totalCommission += e.commissionAmount;

        if (e.status === 'Pending') {
          pendingBalance += e.netEarning;
        } else if (e.status === 'Available') {
          availableBalance += e.netEarning;
        } else if (e.status === 'Cleared') {
          clearedBalance += e.netEarning;
        }

        const eDate = new Date(e.createdAt);
        if (eDate >= today) todayEarning += e.netEarning;
        if (eDate >= weekAgo) weeklyEarning += e.netEarning;
        if (eDate >= monthAgo) monthlyEarning += e.netEarning;

        // Chart Data (last 7 days grouped)
        if (eDate >= weekAgo) {
          const dateStr = eDate.toISOString().split('T')[0];
          chartDataMap[dateStr] = (chartDataMap[dateStr] || 0) + e.netEarning;
        }
      }
    });

    const chartData = Object.keys(chartDataMap).sort().map(date => ({
      date,
      value: chartDataMap[date]
    }));

    // Fetch recent transactions for the details table
    const recentTransactions = earnings
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10)
      .map(e => ({
        _id: e._id,
        orderId: e.order?._id ? e.order._id.toString().substring(0, 8).toUpperCase() : 'UNKNOWN',
        productName: e.productName,
        totalAmount: e.totalAmount,
        commissionRate: e.commissionRate,
        commissionAmount: e.commissionAmount,
        netEarning: e.netEarning,
        status: e.status,
        date: new Date(e.createdAt).toLocaleDateString()
      }));

    res.status(200).json({
      success: true,
      data: {
        totalNet,
        totalCommission,
        todayEarning,
        weeklyEarning,
        monthlyEarning,
        pendingBalance,
        availableBalance,
        clearedBalance,
        chartData,
        recentTransactions
      }
    });
  } catch (error) {
    next(error);
  }
};

const Review = require('../models/reviewModel');

const getVendorReviews = async (req, res, next) => {
  try {
    const Product = require('../models/productModel');
    // Find all products uploaded by this vendor
    const vendorProducts = await Product.find({ vendor: req.user._id }).select('_id');
    const productIds = vendorProducts.map(p => p._id);

    // Find reviews for those products
    const reviews = await Review.find({ product: { $in: productIds } })
      .populate('product', 'name image images')
      .populate('user', 'name phone')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: { reviews }
    });
  } catch (error) {
    next(error);
  }
};

const Order = require('../models/orderModel');
const Product = require('../models/productModel');

const getVendorDashboardStats = async (req, res, next) => {
  try {
    const vendorId = req.user._id;

    // Get all products of this vendor
    console.time('stats-products');
    const vendorProducts = await Product.find({ vendor: vendorId }).select('_id name');
    const productIds = vendorProducts.map(p => p._id);
    console.timeEnd('stats-products');

    // 1. Total Sales & Orders from Earnings
    console.time('stats-earnings');
    const earnings = await Earning.find({ vendor: vendorId, status: { $ne: 'Refunded' } });
    console.timeEnd('stats-earnings');
    
    let totalSales = 0;
    let totalCommission = 0;
    let totalPayouts = 0;
    
    let currentMonthSales = 0;
    let lastMonthSales = 0;
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

    const uniqueOrdersSet = new Set();
    const currentMonthOrders = new Set();
    const lastMonthOrders = new Set();

    earnings.forEach(e => {
      totalSales += e.totalAmount;
      totalCommission += e.commissionAmount;
      if (e.status === 'Cleared') {
        totalPayouts += e.netEarning;
      }
      
      const isCurrentMonth = e.createdAt >= thirtyDaysAgo;
      const isLastMonth = e.createdAt >= sixtyDaysAgo && e.createdAt < thirtyDaysAgo;
      
      if (isCurrentMonth) currentMonthSales += e.totalAmount;
      if (isLastMonth) lastMonthSales += e.totalAmount;

      if (e.order) {
        const orderIdStr = e.order.toString();
        uniqueOrdersSet.add(orderIdStr);
        if (isCurrentMonth) currentMonthOrders.add(orderIdStr);
        if (isLastMonth) lastMonthOrders.add(orderIdStr);
      }
    });

    const totalOrders = uniqueOrdersSet.size;
    
    // Trend Calculations
    const calcTrend = (current, previous) => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return Number((((current - previous) / previous) * 100).toFixed(1));
    };
    
    const salesTrend = calcTrend(currentMonthSales, lastMonthSales);
    const ordersTrend = calcTrend(currentMonthOrders.size, lastMonthOrders.size);

    // 2. Total Customers from Orders
    console.time('stats-orders');
    const orders = await Order.find({ _id: { $in: Array.from(uniqueOrdersSet) } }).select('user createdAt');
    console.timeEnd('stats-orders');
    
    const currentMonthCustomers = new Set();
    const lastMonthCustomers = new Set();
    const uniqueCustomersSet = new Set();
    
    orders.forEach(o => {
      if (o.user) {
        const userIdStr = o.user.toString();
        uniqueCustomersSet.add(userIdStr);
        if (o.createdAt >= thirtyDaysAgo) currentMonthCustomers.add(userIdStr);
        if (o.createdAt >= sixtyDaysAgo && o.createdAt < thirtyDaysAgo) lastMonthCustomers.add(userIdStr);
      }
    });
    
    const totalCustomers = uniqueCustomersSet.size;
    const customersTrend = calcTrend(currentMonthCustomers.size, lastMonthCustomers.size);

    // 3. Average Store Rating
    console.time('stats-reviews');
    const reviews = await Review.find({ product: { $in: productIds } }).select('rating');
    console.timeEnd('stats-reviews');
    let storeRating = null; // no reviews yet: no rating (was a made-up 4.5)
    if (reviews.length > 0) {
      const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
      storeRating = (sum / reviews.length).toFixed(1);
    }

    // 4. Recent Orders
    console.time('stats-recentOrders');
    const recentOrders = await Order.find({ 'orderItems.product': { $in: productIds } })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('user', 'name');
    console.timeEnd('stats-recentOrders');

    const formattedOrders = recentOrders.map(o => {
      const vendorItems = o.orderItems.filter(item => productIds.some(pid => pid.toString() === item.product?.toString()));
      const vendorAmount = vendorItems.reduce((acc, item) => acc + (item.price * item.qty), 0);
      
      let status = 'Pending';
      if (o.isDelivered) status = 'Delivered';
      else if (o.isPaid) status = 'Processing';

      let statusColor = 'bg-[#FFF8E1] text-[#F9A825] border border-[#FFECB3]';
      if (status === 'Delivered') statusColor = 'bg-[#E8F5E9] text-[#2E7D32] border border-[#C8E6C9]';

      return {
        id: `#SB${o._id.toString().substring(18).toUpperCase()}`,
        customer: o.user?.name || 'Unknown',
        date: new Date(o.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        amount: `₹${vendorAmount}`,
        status,
        color: statusColor
      };
    });

    // 5. Top Selling Products
    console.time('stats-aggregate');
    const mongoose = require('mongoose');
    const topProductsRaw = await Earning.aggregate([
      { $match: { vendor: new mongoose.Types.ObjectId(vendorId.toString()), status: { $ne: 'Refunded' } } },
      { $group: { _id: '$productName', sales: { $sum: '$totalAmount' }, units: { $sum: 1 } } },
      { $sort: { units: -1 } },
      { $limit: 5 }
    ]);
    console.timeEnd('stats-aggregate');

    const topProducts = topProductsRaw.map(tp => ({
      name: tp._id || 'Unknown Product',
      sales: `₹${tp.sales}`,
      units: `${tp.units} Units`
    }));

    res.status(200).json({
      success: true,
      data: {
        totalSales: `₹${totalSales.toLocaleString('en-IN')}`,
        salesTrend,
        totalOrders,
        ordersTrend,
        totalCustomers,
        customersTrend,
        storeRating,
        ratingTrend: 0, // Mock rating trend
        recentOrders: formattedOrders,
        topProducts,
        commission: `₹${totalCommission.toLocaleString('en-IN')}`,
        payouts: `- ₹${totalPayouts.toLocaleString('en-IN')}`,
        availableBalance: `₹${(totalSales - totalCommission - totalPayouts).toLocaleString('en-IN')}`
      }
    });
  } catch (error) {
    next(error);
  }
};

const updateVendorProfile = async (req, res, next) => {
  try {
    const vendorId = req.user._id;
    const {
      storeName, fullName, email, phone, gstNumber, panNumber, fssaiLicense, aadharNumber,
      accountHolderName, bankName, accountNumber, ifscCode, upiId, plan, storeDescription,
      pickupAddress, preferredCourierPartner, orderProcessingTime,
    } = req.body;

    // Check if email is already taken by another vendor
    if (email) {
      const existingVendor = await Vendor.findOne({ email, _id: { $ne: vendorId } });
      if (existingVendor) {
        return res.status(400).json({ success: false, message: 'Email is already in use by another vendor.' });
      }
    }

    const current = await Vendor.findById(vendorId).select('accountNumber ifscCode plan');
    if (!current) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    // Only profile fields. plan, commissionRate, role, isApproved, kycStatus and
    // bankVerified are admin-only; the body cannot reach them.
    const update = {
      storeName,
      fullName,
      email,
      phone,
      gstNumber,
      panNumber,
      fssaiLicense,
      aadharNumber,
      accountHolderName,
      bankName,
      accountNumber,
      ifscCode,
      upiId,
      storeDescription,
      pickupAddress,
      preferredCourierPartner,
      orderProcessingTime,
    };
    // New bank account or IFSC must be verified again before payouts.
    const changed = (k) => update[k] !== undefined && String(update[k]) !== String(current[k] ?? '');
    if (changed('accountNumber') || changed('ifscCode')) update.bankVerified = false;
    // A plan change is only a request: it waits for an admin, commission stays as is.
    if (plan && plan !== current.plan && typeof plan === 'string' && Object.prototype.hasOwnProperty.call(VENDOR_PLANS, plan)) {
      update.pendingPlan = plan;
    }

    const updatedVendor = await Vendor.findByIdAndUpdate(
      vendorId,
      update,
      { new: true, runValidators: true }
    ).select('-password');

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: { vendor: updatedVendor }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    A seller's public store page: name, story, location and real stats (no private details)
// @route   GET /api/vendors/public/:id
// @access  Public
const getPublicVendor = async (req, res) => {
  try {
    const mongoose = require('mongoose');
    const Product = require('../models/productModel');
    const Review = require('../models/reviewModel');
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Store not found' });
    }
    const vendor = await Vendor.findOne({ _id: req.params.id, isApproved: true, isBlocked: { $ne: true } })
      .select('storeName storeDescription city state categories createdAt')
      .lean();
    if (!vendor) return res.status(404).json({ success: false, message: 'Store not found' });

    const published = { vendor: vendor._id, $or: [{ lifecycle: 'Published' }, { status: 'approved' }] };
    const productIds = await Product.find(published).distinct('_id');
    const [ratingRow] = productIds.length
      ? await Review.aggregate([
          { $match: { isApproved: true, product: { $in: productIds } } },
          { $group: { _id: null, sum: { $sum: '$rating' }, count: { $sum: 1 } } },
        ])
      : [];
    // Categories the seller actually has live products in (most products first).
    const liveCategories = await Product.aggregate([
      { $match: { ...published, category: { $nin: [null, ''] } } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 12 },
    ]);

    res.status(200).json({
      success: true,
      data: {
        _id: vendor._id,
        storeName: vendor.storeName,
        description: vendor.storeDescription || '',
        location: [vendor.city, vendor.state].filter(Boolean).join(', '),
        joinedAt: vendor.createdAt,
        productCount: productIds.length,
        rating: ratingRow ? Math.round((ratingRow.sum / ratingRow.count) * 10) / 10 : 0,
        reviewCount: ratingRow ? ratingRow.count : 0,
        categories: liveCategories.map((c) => ({ name: c._id, count: c.count })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getPublicVendor,
  registerVendor,
  loginVendor,
  getPendingVendors,
  getApprovedVendors,
  getBlockedVendors,
  approveVendor,
  blockVendor,
  unblockVendor,
  getVendorEarnings,
  getVendorReviews,
  getVendorDashboardStats,
  getVendorProfile,
  updateVendorProfile,
  pickRegisterFields,
};
