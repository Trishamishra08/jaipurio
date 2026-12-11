const mongoose = require('mongoose');

const paymentTransactionSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
    /** The customer who started this payment — a payment can only be completed by the same user. */
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    orderNumber: { type: String, default: '' },
    gateway: { type: String, enum: ['razorpay', 'cod', 'stripe', 'paypal', 'paystack', 'cashfree', 'bank_transfer', 'other'], default: 'razorpay' },
    gatewayOrderId: { type: String, default: '', index: true },
    gatewayPaymentId: { type: String, default: '', index: true },
    amount: { type: Number, default: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['initiated', 'processing', 'success', 'failed', 'refunded'],
      default: 'initiated',
      index: true,
    },
    method: { type: String, default: '' }, // e.g. card, upi, netbanking (from gateway response)
    errorMessage: { type: String, default: '' },
    rawResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    /** What the checkout was for (saved from 11 Dec 2026): shown on "Incomplete orders". */
    items: [{
      _id: false,
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
      name: String,
      qty: Number,
      lineTotal: Number,
      vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
    }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('PaymentTransaction', paymentTransactionSchema);
