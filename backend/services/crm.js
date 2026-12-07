/*
 * sendToCrm(payload, req) - copies a customer query to the SEO Intel CRM.
 *
 * Server side only. CRM_URL + CRM_TOKEN (another server) win. Otherwise it posts to SEO Intel on this
 * Dokploy server over the Docker network (no token or env) with the host the customer used, taken from
 * req; SEO Intel keeps only the live domain, so staging is ignored. It never throws and callers must not await it
 * in the request path: the existing flow (email, admin list, database) is unchanged.
 * Never put passwords, OTPs, card, bank or payment data, ID numbers or file contents in the payload.
 */
const TIMEOUT_MS = 4000;
// Site 7 = Jaipurio. Through our own web container's internal relay (frontend/crm-relay.conf).
const INTERNAL_URL = 'http://jaipurio-web:8081/crm/in/7';

const customerHost = (req) => String((req?.get?.('x-forwarded-host') || req?.get?.('host') || '')).split(',')[0].trim();

const sendToCrm = async (payload = {}, req) => {
  const url = process.env.CRM_URL;
  const token = process.env.CRM_TOKEN;
  const headers = { 'Content-Type': 'application/json' };
  if (url && token) headers['X-CRM-Token'] = token;
  else {
    const host = customerHost(req);
    if (!host) return false;
    headers['X-CRM-Host'] = host;
  }
  try {
    const res = await fetch(url && token ? url : INTERNAL_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error(`CRM forward failed: HTTP ${res.status}`);
    return res.ok;
  } catch (error) {
    console.error(`CRM forward failed: ${error?.name || 'error'}`);
    return false;
  }
};

module.exports = { sendToCrm, TIMEOUT_MS, INTERNAL_URL };
