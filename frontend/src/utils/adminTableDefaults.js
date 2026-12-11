import api from './api';

/**
 * Admin → Settings → Datatables: rows per page, search box and export button for admin tables.
 * Fetched once per admin session and shared by every table.
 */
const FALLBACK = { pageLength: 10, showSearch: true, showExport: true };
let promise = null;

export const loadTableDefaults = () => {
  if (!promise) {
    promise = api
      .get('/admin-tools/options')
      .then((res) => {
        const d = res.data?.data?.adminOptions?.datatables || {};
        return {
          pageLength: [10, 30, 50, 100].includes(Number(d.pageLength)) ? Number(d.pageLength) : FALLBACK.pageLength,
          showSearch: d.showSearch !== false,
          showExport: d.showExport !== false,
        };
      })
      .catch(() => FALLBACK);
  }
  return promise;
};

/** Called after the admin saves the Datatables settings. */
export const resetTableDefaults = () => { promise = null; };
