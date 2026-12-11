const nodemailer = require('nodemailer');

let cachedTransporter;

const isConfigured = () =>
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const getTransporter = () => {
  if (!isConfigured()) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return cachedTransporter;
};

/**
 * Sends an email if SMTP credentials are configured; otherwise no-ops safely
 * (logs a warning) so features built on top of this work today and start
 * actually delivering the moment SMTP_HOST/SMTP_USER/SMTP_PASS are set.
 */
const sendMail = async ({ to, subject, html, text }) => {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn(`[mailer] SMTP not configured — skipped email to ${to}: "${subject}"`);
    return { sent: false, reason: 'not_configured' };
  }
  // Admin → Settings → Email: sender name; Email templates: footer line under every email.
  const opts = await require('./adminOptions').getAdminOptions();
  const address = process.env.SMTP_FROM || process.env.SMTP_USER;
  const senderName = String(opts.emailSenderName || '').replace(/["<>\r\n]/g, '').trim();
  const from = senderName && !/</.test(address) ? `"${senderName}" <${address}>` : address;
  const footer = String(opts.emailFooterText || '').trim();
  const esc = (v) => v.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  await transporter.sendMail({
    from,
    to,
    subject,
    html: html && footer ? `${html}<hr><p style="color:#777;font-size:12px">${esc(footer)}</p>` : html,
    text: text && footer ? `${text}\n\n--\n${footer}` : text,
  });
  return { sent: true };
};

module.exports = { sendMail, isConfigured };
