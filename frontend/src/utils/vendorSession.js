// Seller login kept on the device (localStorage survives closing the app or browser).
// A login counts while the saved token has not expired (seller tokens last 30 days).

const tokenExpiry = (token) => {
  try {
    const payload = JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
};

export const clearVendorSession = () => {
  localStorage.removeItem('vendor_auth');
  localStorage.removeItem('vendor_token');
};

/** True when this device holds a seller login that is still valid. */
export const hasVendorSession = () => {
  if (localStorage.getItem('vendor_auth') !== 'true') return false;
  const token = localStorage.getItem('vendor_token');
  if (!token) return false;
  if (token === 'demo-vendor-token') return true; // local demo login
  const exp = tokenExpiry(token);
  if (exp && exp <= Date.now()) {
    clearVendorSession(); // expired: sign in again
    return false;
  }
  return true;
};
