import api from './api';
import { loginAdminApi } from './adminApi';
import { disablePush } from '../services/pushNotificationService';

const AUTH_KEY = 'jaipurio_admin_auth';
const USER_KEY = 'jaipurio_admin_user';
const TOKEN_KEY = 'admin_token';
const LOGS_KEY = 'jaipurio_admin_logs';
const THEME_KEY = 'jaipurio_admin_theme';
const WIDGETS_KEY = 'jaipurio_admin_widgets';

export const ADMIN_DEMO = {
  name: 'Admin',
  role: 'Super Admin',
};

export function getAdminUser() {
  try {
    const saved = localStorage.getItem(USER_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* ignore */
  }
  return null;
}

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

// Reads the JWT payload (no signature check — the server does that on every API call).
function readTokenPayload(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** True only for an unexpired admin token issued by the backend. */
export function isAdminAuthenticated() {
  try {
    if (localStorage.getItem(AUTH_KEY) !== '1' || !getAdminUser()) return false;
    const payload = readTokenPayload(getAdminToken());
    if (!payload || payload.role !== 'admin') return false;
    if (payload.exp && payload.exp * 1000 <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export async function loginAdmin({ email, password, remember, totp }) {
  try {
    const data = await loginAdminApi(email.trim(), password, totp);
    const user = {
      name: data.name || ADMIN_DEMO.name,
      email: data.email,
      role: data.role || 'admin',
    };

    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(AUTH_KEY, '1');
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (remember) localStorage.setItem('jaipurio_admin_remember', email);
    else localStorage.removeItem('jaipurio_admin_remember');

    pushActivityLog({
      actor: user.name,
      message: `${user.name} logged in to the system`,
    });

    return { ok: true, user };
  } catch (err) {
    return {
      ok: false,
      requires2fa: Boolean(err.response?.data?.requires2fa),
      message: err.response?.data?.message || err.message || 'Could not sign in. Check backend is running.',
    };
  }
}

/** Persists updated admin identity (name/email/etc.) and notifies same-tab listeners (e.g. the header). */
export function setAdminUser(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new CustomEvent('jaipurio:admin-user-updated'));
}

export function logoutAdmin() {
  disablePush('admin'); // reads the admin login first, so this device stops getting admin alerts
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(TOKEN_KEY);
}

export function pushActivityLog({ actor, message, ip }) {
  const entry = {
    id: `log-${Date.now()}`,
    actor: actor || 'Admin',
    message,
    ip: ip || '',
    createdAt: new Date().toISOString(),
  };
  const logs = getActivityLogs();
  localStorage.setItem(LOGS_KEY, JSON.stringify([entry, ...logs].slice(0, 40)));
  return entry;
}

export function getActivityLogs() {
  try {
    const saved = localStorage.getItem(LOGS_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* ignore */
  }
  return [];
}

export function getAdminTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function setAdminTheme(theme) {
  localStorage.setItem(THEME_KEY, theme);
}

export function getWidgetPrefs() {
  try {
    const saved = localStorage.getItem(WIDGETS_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* ignore */
  }
  return { stats: true, posts: true, logs: true };
}

export function setWidgetPrefs(prefs) {
  localStorage.setItem(WIDGETS_KEY, JSON.stringify(prefs));
}

export function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function loadCollection(id, seed) {
  try {
    const saved = localStorage.getItem(`jaipurio_admin_${id}`);
    if (saved) return JSON.parse(saved);
  } catch {
    /* ignore */
  }
  return seed || [];
}

export function saveCollection(id, items) {
  localStorage.setItem(`jaipurio_admin_${id}`, JSON.stringify(items));
}

/** Dispatch after admin actions so layout badges refresh */
export function refreshAdminBadges() {
  window.dispatchEvent(new CustomEvent('jaipurio:admin-badges-refresh'));
}
