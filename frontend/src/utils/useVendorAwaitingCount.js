import { useEffect, useState } from 'react';
import api from './api';

/**
 * Orders waiting for this seller's approval (paid online, or Cash on Delivery), counted on the
 * server (GET /orders/vendor/awaiting-count, same rule as the Order approval page).
 *
 * One shared poll for the whole seller panel: the sidebar badge, the dashboard card and the
 * new-order pop-up all read it, so they never disagree. Refreshed every 30 s, when the tab or
 * app comes back to the front, when a push arrives, and after an accept.
 */
const POLL_MS = 30000;
let count = null; // null until the first answer
const listeners = new Set();
let timer = null;
let inflight = null;

const emit = () => listeners.forEach((fn) => fn(count));

export const refreshVendorAwaitingCount = () => {
  if (localStorage.getItem('vendor_token') === 'demo-vendor-token') return Promise.resolve(count);
  if (!inflight) {
    inflight = api
      .get('/orders/vendor/awaiting-count')
      .then((res) => {
        count = Number(res.data?.data?.count) || 0;
        emit();
        return count;
      })
      .catch(() => count)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

const onVisible = () => {
  if (document.visibilityState === 'visible') refreshVendorAwaitingCount();
};
const onEvent = () => refreshVendorAwaitingCount();

const start = () => {
  refreshVendorAwaitingCount();
  timer = setInterval(refreshVendorAwaitingCount, POLL_MS);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onEvent);
  window.addEventListener('jaipurio:notification', onEvent);
  window.addEventListener('jaipurio:vendor-orders-refresh', onEvent);
};

const stop = () => {
  clearInterval(timer);
  timer = null;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('focus', onEvent);
  window.removeEventListener('jaipurio:notification', onEvent);
  window.removeEventListener('jaipurio:vendor-orders-refresh', onEvent);
};

/** Returns the count (null while the first answer is on its way). */
export const useVendorAwaitingCount = () => {
  const [value, setValue] = useState(count);
  useEffect(() => {
    listeners.add(setValue);
    if (listeners.size === 1) start();
    else setValue(count);
    return () => {
      listeners.delete(setValue);
      if (!listeners.size) stop();
    };
  }, []);
  return value;
};
