import React, { useCallback, useEffect, useState } from 'react';
import api from '../../utils/api';
import { friendlyTime } from '../../utils/friendlyTime';

/**
 * Roles → Team members (QA 123): add a person who signs in to the admin panel with an email and
 * password, and give them one of the roles above. Only a Super Administrator can see this.
 */
const AdminTeamMembers = ({ roles }) => {
  const [members, setMembers] = useState([]);
  const [allowed, setAllowed] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', roleId: '' });
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/roles/members');
      setMembers(res.data?.data || []);
      setAllowed(true);
    } catch (err) {
      if (err?.response?.status === 403) setAllowed(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const email = form.email.trim();
    if (form.name.trim().length < 2) return setError('Enter the person\'s name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.');
    if (form.password.length < 10 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return setError('Password must be at least 10 characters with letters and numbers.');
    }
    if (!form.roleId) return setError('Choose a role.');
    setSaving(true);
    try {
      await api.post('/roles/members', { ...form, email });
      setNotice(`${form.name.trim()} can now sign in at /admin/login with ${email}. Share the password with them privately.`);
      setForm({ name: '', email: '', password: '', roleId: '' });
      setOpen(false);
      load();
    } catch (err) {
      setError(err?.response?.data?.message || err?.parsedMessage || err?.message || 'Could not add this person.');
    } finally {
      setSaving(false);
    }
  };

  if (!allowed) return null;

  return (
    <div className="admin-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Team members</h3>
          <p className="text-[11px] text-slate-500">People who can sign in to this admin panel, and their role.</p>
        </div>
        <button type="button" className="admin-btn-primary" onClick={() => { setOpen((v) => !v); setError(''); }}>
          {open ? 'Close' : 'Add team member'}
        </button>
      </div>

      {notice ? <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-2">{notice}</p> : null}

      {open ? (
        <form onSubmit={save} className="grid grid-cols-1 md:grid-cols-2 gap-3 border border-blue-100 bg-blue-50/30 rounded-md p-3" autoComplete="off">
          <label className="admin-field">
            <span>Name</span>
            <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </label>
          <label className="admin-field">
            <span>Email (used to sign in)</span>
            <input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </label>
          <label className="admin-field">
            <span>Password</span>
            <div className="flex gap-2">
              <input
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
              <button type="button" className="admin-btn-light shrink-0" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
            </div>
            <small className="text-[11px] text-slate-500">At least 10 characters, with letters and numbers.</small>
          </label>
          <label className="admin-field">
            <span>Role</span>
            <select value={form.roleId} onChange={(e) => setForm((f) => ({ ...f, roleId: e.target.value }))}>
              <option value="">Choose a role</option>
              {(roles || []).map((r) => <option key={r._id || r.id} value={r._id || r.id}>{r.name}</option>)}
            </select>
          </label>
          {error ? <p className="md:col-span-2 text-xs text-rose-600">{error}</p> : null}
          <div className="md:col-span-2">
            <button type="submit" className="admin-btn-primary" disabled={saving}>{saving ? 'Adding…' : 'Add team member'}</button>
          </div>
        </form>
      ) : null}

      <div className="overflow-x-auto">
        <table className="admin-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Added</th></tr></thead>
          <tbody>
            {members.length === 0 ? (
              <tr><td colSpan={5} className="text-center text-slate-400 py-6">No team members yet</td></tr>
            ) : members.map((m) => (
              <tr key={m.id}>
                <td>{m.name}</td>
                <td>{m.email}</td>
                <td>{m.role}</td>
                <td>{m.isActive ? 'Active' : 'Disabled'}</td>
                <td>{friendlyTime(m.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminTeamMembers;
