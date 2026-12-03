/*
 * sendToCrm(payload) - copies a customer query to the SEO Intel CRM.
 *
 * Server side only. Needs CRM_URL (full intake URL) and CRM_TOKEN in the server env;
 * with either missing it does nothing. It never throws and callers must not await it
 * in the request path: the existing flow (email, admin list, database) is unchanged.
 * Never put passwords, OTPs, card, bank or payment data, ID numbers or file contents in the payload.
 */
const TIMEOUT_MS = 4000;

const sendToCrm = async (payload = {}) => {
  const url = process.env.CRM_URL;
  const token = process.env.CRM_TOKEN;
  if (!url || !token) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CRM-Token': token },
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

module.exports = { sendToCrm, TIMEOUT_MS };
