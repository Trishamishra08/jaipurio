const Order = require('../models/orderModel');
const { notify, orderRef } = require('../services/notify');
const shiprocketService = require('../services/shiprocket.service');
const crypto = require('crypto');

// Shiprocket sends the token set in its webhook panel in the x-api-key header.
// Token: env SHIPROCKET_WEBHOOK_TOKEN, else the admin/connector credential "shiprocket_webhook_token".
// Without either, production refuses every call; dev accepts.
const webhookTokenOk = async (req) => {
  let expected = process.env.SHIPROCKET_WEBHOOK_TOKEN || '';
  if (!expected) {
    try { expected = (await require('../mcp/store').credentialGet('shiprocket_webhook_token')) || ''; } catch { expected = ''; }
  }
  if (!expected) return process.env.NODE_ENV !== 'production';
  const got = String(req.headers['x-api-key'] || req.headers['x-webhook-token'] || '');
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Tracking: the customer who placed the order, a vendor with items in it, or the admin.
const canTrackOrder = (user, order) => {
  if (!user || !order) return false;
  const uid = String(user._id);
  if (user.role === 'admin') return true;
  if (user.role === 'vendor') return (order.orderItems || []).some((i) => i.vendor && String(i.vendor._id || i.vendor) === uid);
  return order.user != null && String(order.user._id || order.user) === uid;
};

// Generate a random string for order_id required by Shiprocket (has to be unique)
const generateShiprocketOrderId = (dbOrderId) => {
  return `${dbOrderId}_${Date.now()}`;
};

/**
 * Core logic to process an order via Shiprocket
 * @param {String} orderId 
 */
const processShiprocketOrder = async (orderId) => {
  try {
    if (!orderId) {
      throw new Error('Order ID is required');
    }

    const order = await Order.findById(orderId).populate('user');
    if (!order) {
      throw new Error('Order not found');
    }

    if (order.shiprocketOrderId) {
      throw new Error('Shipping already created for this order');
    }

    const srOrderId = generateShiprocketOrderId(order._id);

    // 1. Prepare Order Data for Shiprocket
    const orderItems = order.orderItems.map(item => ({
      name: item.name,
      sku: item.product.toString(), // Using Product ID as SKU
      units: item.qty,
      selling_price: item.price,
      discount: 0,
      tax: 0,
      hsn: 0
    }));

    const orderData = {
      order_id: srOrderId,
      order_date: new Date(order.createdAt).toISOString().split('T')[0],
      // Name of a pickup address that exists in the Shiprocket account (Settings → Pickup Addresses).
      pickup_location: process.env.SHIPROCKET_PICKUP_LOCATION || 'warehouse-1',
      billing_customer_name: (order.user?.name || 'Customer').split(' ')[0],
      billing_last_name: (order.user?.name || '').split(' ').slice(1).join(' ') || '',
      billing_address: order.shippingAddress.address,
      billing_city: order.shippingAddress.city,
      billing_pincode: order.shippingAddress.postalCode,
      // Checkout saves the state in shippingAddress.town (the schema has no "state" field).
      billing_state: order.shippingAddress.state || order.shippingAddress.town || order.shippingAddress.city,
      billing_country: order.shippingAddress.country || 'India',
      billing_email: order.user?.email || 'orders@jaipurio.in',
      billing_phone: order.shippingAddress.phone || order.user?.mobile,
      shipping_is_billing: true,
      order_items: orderItems,
      payment_method: order.paymentMethod === 'COD' ? 'COD' : 'Prepaid',
      sub_total: order.itemsPrice,
      length: 10,
      breadth: 10,
      height: 10,
      weight: 1 // Default to 1kg if not available
    };

    // 2. Create Order in Shiprocket
    const createOrderResponse = await shiprocketService.createOrder(orderData);
    
    const shipmentId = createOrderResponse.shipment_id;
    const orderIdInShiprocket = createOrderResponse.order_id;

    // 3. Assign AWB
    let awbCode, courierName;
    try {
      const awbResponse = await shiprocketService.assignAWB({ shipment_id: shipmentId });
      awbCode = awbResponse.response.data.awb_code;
      courierName = awbResponse.response.data.courier_name;
    } catch (e) {
      console.error("AWB generation failed, skipping to next step", e.message);
    }

    // 4. Generate Pickup
    let pickupScheduled = false;
    try {
      if (shipmentId) {
        await shiprocketService.generatePickup({ shipment_id: [shipmentId] });
        pickupScheduled = true;
      }
    } catch (e) {
      console.error("Pickup generation failed", e.message);
    }

    // 5. Generate Label
    let labelUrl;
    try {
      if (shipmentId) {
        const labelResponse = await shiprocketService.generateLabel({ shipment_id: [shipmentId] });
        labelUrl = labelResponse.label_url;
      }
    } catch (e) {
      console.error("Label generation failed", e.message);
    }

    // 6. Update MongoDB Order
    order.shiprocketOrderId = orderIdInShiprocket;
    order.shipmentId = shipmentId;
    order.awbCode = awbCode;
    order.courierName = courierName;
    order.pickupScheduled = pickupScheduled;
    order.labelUrl = labelUrl;
    order.shippingStatus = 'Order Created';

    await order.save();

    return {
      success: true,
      data: {
        shiprocketOrderId: order.shiprocketOrderId,
        shipmentId: order.shipmentId,
        awbCode: order.awbCode,
        courierName: order.courierName,
        labelUrl: order.labelUrl,
      }
    };
  } catch (error) {
    console.error("Error in processShiprocketOrder:", error.message);
    throw error;
  }
};

/**
 * @desc    Create Shiprocket Order and handle the entire flow
 * @route   POST /api/shipping/create
 * @access  Private
 */
const createShipping = async (req, res, next) => {
  try {
    const { orderId } = req.body;
    const result = await processShiprocketOrder(orderId);
    res.status(200).json({
      success: true,
      message: 'Shipping processing completed successfully',
      data: result.data
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Track Shipment
 * @route   GET /api/shipping/track/:orderId
 * @access  Private
 */
const trackShipment = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
    if (!canTrackOrder(req.user, order)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    if (!order.awbCode) {
      return res.status(400).json({ success: false, message: 'Tracking AWB not generated for this order yet' });
    }

    const trackingData = await shiprocketService.trackShipment(order.awbCode);
    
    // Update local status with latest tracking data optionally
    if (trackingData && trackingData.tracking_data && trackingData.tracking_data.track_status) {
       order.shippingStatus = trackingData.tracking_data.track_status === 1 ? 'Delivered' : 'In Transit';
       // We can map this to our internal order statuses
       await order.save();
    }

    res.status(200).json({
      success: true,
      data: trackingData
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get Admin Shipping Details (Including Label & Invoice)
 * @route   GET /api/shipping/admin/:orderId
 * @access  Private/Admin
 */
const getAdminShippingDetails = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    // Try to fetch Invoice if not already present
    if (!order.invoiceUrl && order.shiprocketOrderId) {
      try {
        const invoiceResponse = await shiprocketService.generateInvoice({ ids: [order.shiprocketOrderId] });
        order.invoiceUrl = invoiceResponse.invoice_url;
        await order.save();
      } catch (e) {
        console.error('Could not generate invoice', e.message);
      }
    }

    // Fetch tracking details if AWB exists
    let tracking = null;
    if (order.awbCode) {
       try {
         tracking = await shiprocketService.trackShipment(order.awbCode);
       } catch (e) {
         console.error('Could not fetch tracking', e.message);
       }
    }

    res.status(200).json({
      success: true,
      data: {
        shiprocketOrderId: order.shiprocketOrderId,
        shipmentId: order.shipmentId,
        awbCode: order.awbCode,
        courierName: order.courierName,
        labelUrl: order.labelUrl,
        invoiceUrl: order.invoiceUrl,
        shippingStatus: order.shippingStatus,
        trackingData: tracking
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Cancel Shipment
 * @route   POST /api/shipping/cancel
 * @access  Private/Admin
 */
const cancelShipping = async (req, res, next) => {
  try {
    const { orderId } = req.body;
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (!order.shiprocketOrderId) {
       return res.status(400).json({ success: false, message: 'No shipment to cancel' });
    }

    const response = await shiprocketService.cancelShipment({ ids: [order.shiprocketOrderId] });
    
    order.shippingStatus = 'Cancelled';
    order.status = 'Cancelled';
    await order.save();

    res.status(200).json({
      success: true,
      message: 'Shipment cancelled successfully',
      data: response
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Shiprocket Webhook Receiver for automatic status sync
 * @route   POST /api/shipping/webhook
 * @access  Public (Called by Shiprocket)
 */
const shiprocketWebhook = async (req, res, next) => {
  try {
    if (!(await webhookTokenOk(req))) {
      return res.status(401).json({ success: false, message: 'Invalid webhook token' });
    }
    const { awb, current_status, current_status_id, order_id } = req.body || {};

    // Acknowledge receipt immediately
    res.status(200).send('OK');

    if (awb || order_id) {
      // Find the order by awbCode or shiprocketOrderId
      let query = {};
      // Cast to String so a JSON object ({"$ne": null}) cannot become a query operator.
      if (awb) query.awbCode = String(awb);
      else if (order_id) query.shiprocketOrderId = String(order_id);

      const order = await Order.findOne(query);
      if (order) {
        const previousShipping = String(order.shippingStatus || '').toUpperCase();
        const wasDelivered = Boolean(order.isDelivered);
        order.shippingStatus = current_status || 'Updated';
        
        // Optionally map Shiprocket status IDs to your internal statuses
        // 7 = Delivered, 8 = Cancelled, etc. (check Shiprocket docs)
        if (current_status_id === 7 || current_status === 'DELIVERED') {
          order.status = 'Delivered';
          order.isDelivered = true;
          order.deliveredAt = new Date();
        } else if (current_status_id === 8 || current_status === 'CANCELLED') {
          order.status = 'Cancelled';
        }

        await order.save();
        console.log(`Order ${order._id} shipping status updated to: ${order.shippingStatus}`);

        // Tell the customer about real changes only (Shiprocket repeats webhooks).
        const now = String(order.shippingStatus || '').toUpperCase();
        if (now && now !== previousShipping) {
          const data = { orderNumber: orderRef(order), awb: order.awbCode || awb, courier: order.courierName };
          let event = null;
          if (order.isDelivered && !wasDelivered) event = 'order.delivered';
          else if (/OUT FOR DELIVERY/.test(now)) event = 'order.out_for_delivery';
          else if (/^SHIPPED$|PICKED UP|IN TRANSIT/.test(now) && !/IN TRANSIT|PICKED UP/.test(previousShipping) && !/^SHIPPED$/.test(previousShipping)) event = 'order.shipped';
          if (event) notify({ event, to: { userId: order.user }, data, relatedId: order._id, relatedModel: 'Order' });
        }
      }
    }
  } catch (error) {
    console.error('Webhook error:', error.message);
  }
};

module.exports = {
  createShipping,
  processShiprocketOrder,
  trackShipment,
  getAdminShippingDetails,
  cancelShipping,
  shiprocketWebhook,
  webhookTokenOk,
  canTrackOrder,
};
