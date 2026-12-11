import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ProfileSidebar from './ProfileSidebar';
import { useShop } from '../../context/ShopContext';
import api from '../../utils/api';
import { ensureCustomerAuth } from '../../utils/customerAuth';
import { FiShare2, FiCopy, FiCheck } from 'react-icons/fi';

import { formatInr } from '../../utils/storefrontProduct';
import { buildReferralLink, useAffiliateSettings } from '../../utils/useAffiliateSettings';
import { usePageSeo } from '../../utils/seo';

// Shown on the program page so visitors know the terms before applying.
// Default rate matches the backend (affiliateModel commissionRate default 10);
// the referral window matches utils/referralTracking.js (30 days).
const PROGRAM_TERMS = [
  ['Commission', '10% of the order value'],
  ['Referral window', '30 days from the click'],
  ['Minimum payout', 'No minimum — request any available balance'],
  ['Payout', 'Bank transfer / UPI after admin approval'],
];

// Bank details are checked before saving (QA 11 Dec 2026): the same rules run on the server.
export const validateBank = (b) => {
  const errors = {};
  if (String(b.accountHolderName || '').trim().length < 3) errors.accountHolderName = 'Enter the name on the bank account.';
  if (String(b.bankName || '').trim().length < 3) errors.bankName = 'Enter the bank name.';
  if (!/^\d{9,18}$/.test(String(b.accountNumber || '').trim())) errors.accountNumber = 'Account number: 9 to 18 digits.';
  if (String(b.confirmAccountNumber || '') !== String(b.accountNumber || '')) errors.confirmAccountNumber = 'Account numbers do not match.';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(b.ifscCode || '').trim().toUpperCase())) errors.ifscCode = 'IFSC: 11 characters, like SBIN0001234.';
  if (b.upiId && !/^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(String(b.upiId).trim())) errors.upiId = 'UPI ID looks like name@bank.';
  return errors;
};

const Affiliate = () => {
  usePageSeo({
    title: 'Jaipurio Affiliate Program | Earn 10% Commission',
    description: 'Join the Jaipurio affiliate program: share your link and earn 10% commission on orders placed within 30 days. Payouts by bank transfer or UPI.',
    path: '/affiliate',
  });
  const navigate = useNavigate();
  const { isAuthenticated } = useShop();
  const linkFormat = useAffiliateSettings(); // site / landing page / parameter set by the admin
  const [affiliate, setAffiliate] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [bankForm, setBankForm] = useState({ accountHolderName: '', bankName: '', accountNumber: '', confirmAccountNumber: '', ifscCode: '', upiId: '' });
  const [bankErrors, setBankErrors] = useState({});
  const [codeCopied, setCodeCopied] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setAffiliate(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await ensureCustomerAuth();
      const res = await api.get('/affiliates/me');
      const aff = res.data?.data;
      setAffiliate(aff);
      if (aff) {
        setBankForm({
          accountHolderName: aff.accountHolderName || '',
          bankName: aff.bankName || '',
          accountNumber: aff.accountNumber || '',
          confirmAccountNumber: aff.accountNumber || '',
          ifscCode: aff.ifscCode || '',
          upiId: aff.upiId || '',
        });
      }
      if (aff?.status === 'Approved') {
        const earnRes = await api.get('/affiliates/earnings');
        setEarnings(earnRes.data?.data);
      }
    } catch {
      setAffiliate(null);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  const handleApply = async () => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: '/affiliate' } });
      return;
    }
    setApplying(true);
    setMessage('');
    try {
      await ensureCustomerAuth();
      await api.post('/affiliates/apply');
      await load();
    } catch (err) {
      setMessage(err.parsedMessage || err.message || 'Failed to apply.');
    } finally {
      setApplying(false);
    }
  };

  const handleRequestPayout = async () => {
    setRequesting(true);
    setMessage('');
    try {
      await ensureCustomerAuth();
      await api.post('/affiliates/payouts/request', {});
      setMessage('Payout requested — an admin will review it shortly.');
      await load();
    } catch (err) {
      setMessage(err.parsedMessage || err.message || 'Failed to request payout.');
    } finally {
      setRequesting(false);
    }
  };

  const siteBase =
    (typeof window !== 'undefined' &&
     window.location.origin &&
     !window.location.origin.includes('localhost') &&
     !window.location.origin.includes('127.0.0.1'))
      ? window.location.origin
      : (import.meta.env.VITE_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : 'https://jaipurio-one.vercel.app'));

  const referralLink = buildReferralLink(affiliate?.referralCode, linkFormat, siteBase);

  const copyLink = () => {
    if (!referralLink) return;
    navigator.clipboard?.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const hasBankDetails = affiliate?.accountNumber && affiliate?.ifscCode;
  const [editingBank, setEditingBank] = useState(false);

  const copyCode = () => {
    if (!affiliate?.referralCode) return;
    navigator.clipboard?.writeText(affiliate.referralCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  // What the affiliate sends: the link and the code (the code also works when typed in the app's checkout).
  const shareText = affiliate?.referralCode
    ? `Shop handcrafted Jaipur crafts on Jaipurio: ${referralLink}\nUse my referral code ${affiliate.referralCode} at checkout.`
    : '';
  const share = async () => {
    if (!shareText) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Jaipurio', text: shareText });
        return;
      } catch {
        /* cancelled: fall back to WhatsApp */
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
  };

  const bankField = (key, placeholder, extra = {}) => (
    <label className={`block ${extra.wide ? 'sm:col-span-2' : ''}`}>
      <input
        placeholder={placeholder}
        value={bankForm[key]}
        inputMode={extra.inputMode}
        autoCapitalize={extra.upper ? 'characters' : undefined}
        onChange={(e) => {
          const v = extra.digits ? e.target.value.replace(/\D/g, '').slice(0, 18) : extra.upper ? e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 11) : e.target.value;
          setBankForm((f) => ({ ...f, [key]: v }));
          setBankErrors((er) => ({ ...er, [key]: '' }));
        }}
        className={`w-full border rounded-lg px-3 py-2 text-sm ${bankErrors[key] ? 'border-red-400' : 'border-[#E8D4B5]'}`}
      />
      {bankErrors[key] ? <span className="block text-[11px] text-red-600 mt-0.5">{bankErrors[key]}</span> : null}
    </label>
  );

  const handleSaveBank = async () => {
    const errors = validateBank(bankForm);
    setBankErrors(errors);
    if (Object.keys(errors).length) return;
    setSavingBank(true);
    setMessage('');
    try {
      await ensureCustomerAuth();
      const { confirmAccountNumber, ...clean } = bankForm;
      await api.put('/affiliates/me', { ...clean, ifscCode: clean.ifscCode.trim().toUpperCase(), accountNumber: clean.accountNumber.trim() });
      setMessage('Bank details saved.');
      await load();
    } catch (err) {
      setMessage(err.parsedMessage || err.message || 'Failed to save bank details.');
    } finally {
      setSavingBank(false);
    }
  };

  return (
    <div className="min-h-screen bg-white py-6 pb-32 md:pb-14">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col lg:flex-row gap-6">
        <ProfileSidebar activeTab="affiliate" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-6">
            <FiShare2 className="text-[#6F241D]" size={22} />
            <h1 className="text-2xl font-black text-[#6F241D]">Affiliate Program</h1>
          </div>

          {loading ? (
            <p className="text-sm text-gray-400 py-8 text-center">Loading…</p>
          ) : !affiliate ? (
            <div className="bg-[#FCF8F2] border border-[#E8D4B5] rounded-2xl p-8 text-center space-y-3">
              <h3 className="font-serif font-bold text-lg text-[#6F241D]">Earn commission promoting Jaipurio</h3>
              <p className="text-sm text-[#70452F] max-w-md mx-auto">
                Share your unique link. When someone buys through it within 30 days, you earn a commission on the order.
              </p>
              <dl className="max-w-md mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2 text-left py-2">
                {PROGRAM_TERMS.map(([k, v]) => (
                  <div key={k} className="bg-white border border-[#E8D4B5] rounded-xl px-3 py-2">
                    <dt className="text-[11px] uppercase tracking-wide text-[#8B2E1E] font-semibold">{k}</dt>
                    <dd className="text-[13px] text-[#3D2418] font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
              <button type="button" onClick={handleApply} disabled={applying} className="bg-[#6F241D] text-white px-6 py-2.5 rounded-full text-sm font-bold hover:bg-[#873A24] disabled:opacity-60">
                {applying ? 'Applying…' : isAuthenticated ? 'Apply now' : 'Log in to apply'}
              </button>
              {message && <p className="text-xs text-red-600">{message}</p>}
            </div>
          ) : affiliate.status === 'Pending' ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center">
              <h3 className="font-serif font-bold text-lg text-amber-800">Application under review</h3>
              <p className="text-sm text-amber-700 mt-1">We'll notify you once an admin approves your affiliate application.</p>
            </div>
          ) : affiliate.status === 'Rejected' ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center">
              <h3 className="font-serif font-bold text-lg text-red-800">Application not approved</h3>
              <p className="text-sm text-red-700 mt-1">Contact support if you'd like to re-apply.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="bg-[#FCF8F2] border border-[#E8D4B5] rounded-2xl p-5">
                <p className="text-xs uppercase tracking-wide text-[#8A6A68] font-semibold mb-2">Your referral link</p>
                <div className="flex items-center gap-2">
                  <input readOnly value={referralLink} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 w-full bg-white border border-[#E8D4B5] rounded-lg px-3 py-2 text-sm text-[#3F261B] truncate" />
                  <button type="button" onClick={copyLink} className="shrink-0 bg-[#6F241D] text-white px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5">
                    {copied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs uppercase tracking-wide text-[#8A6A68] font-semibold mt-4 mb-2">Your referral code</p>
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 bg-white border border-dashed border-[#6F241D]/40 rounded-lg px-3 py-2 text-base font-black tracking-wider text-[#6F241D] truncate">
                    {affiliate.referralCode || '—'}
                  </span>
                  <button type="button" onClick={copyCode} className="shrink-0 border border-[#6F241D] text-[#6F241D] px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5">
                    {codeCopied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                    {codeCopied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <button type="button" onClick={share} className="mt-3 w-full sm:w-auto bg-[#25D366] text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5">
                  <FiShare2 size={14} /> Share link and code
                </button>
                <p className="text-[11px] text-[#8A6A68] mt-2">Attribution window: 30 days from click. Commission rate: {affiliate.commissionRate}%.</p>
              </div>

              {/* How it works, step by step (QA 11 Dec 2026: "make a correct flow") */}
              <ol className="bg-white border border-[#E8D4B5] rounded-2xl p-4 space-y-2 text-[13px] text-[#3F261B]">
                {[
                  'Share your link or code with friends (WhatsApp, Instagram, anywhere).',
                  'On an Android phone the link opens the Jaipurio app on Play Store; on a computer it opens the website.',
                  'Your friend shops and enters your code at checkout (the link fills it in for 30 days on the same browser).',
                  `You earn ${affiliate.commissionRate}% of the order. It shows as Pending until the order is delivered and its return window closes, then Available.`,
                  'Add your bank details once, then request a payout of your Available balance.',
                ].map((t, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="w-5 h-5 shrink-0 rounded-full bg-[#6F241D] text-white text-[11px] font-bold flex items-center justify-center">{i + 1}</span>
                    <span>{t}</span>
                  </li>
                ))}
              </ol>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white border border-[#E8D4B5] rounded-xl p-4">
                  <p className="text-xs text-[#8A6A68] uppercase tracking-wide">Pending</p>
                  <p className="text-xl font-black text-[#6F241D] mt-1">{formatInr(earnings?.pending)}</p>
                </div>
                <div className="bg-white border border-[#E8D4B5] rounded-xl p-4">
                  <p className="text-xs text-[#8A6A68] uppercase tracking-wide">Available</p>
                  <p className="text-xl font-black text-[#6F241D] mt-1">{formatInr(earnings?.available)}</p>
                </div>
              </div>

              {!hasBankDetails || editingBank ? (
                <div className="bg-white border border-[#E8D4B5] rounded-xl p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-[#3F261B]">{hasBankDetails ? 'Change bank details' : 'Add bank details to request payouts'}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {bankField('accountHolderName', 'Account holder name')}
                    {bankField('bankName', 'Bank name')}
                    {bankField('accountNumber', 'Account number', { digits: true, inputMode: 'numeric' })}
                    {bankField('confirmAccountNumber', 'Re-enter account number', { digits: true, inputMode: 'numeric' })}
                    {bankField('ifscCode', 'IFSC code (e.g. SBIN0001234)', { upper: true })}
                    {bankField('upiId', 'UPI ID (optional)')}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={handleSaveBank} disabled={savingBank} className="bg-[#6F241D] text-white px-4 py-2 rounded-lg text-xs font-bold disabled:opacity-60">
                      {savingBank ? 'Saving…' : 'Save bank details'}
                    </button>
                    {hasBankDetails ? (
                      <button type="button" onClick={() => { setEditingBank(false); setBankErrors({}); }} className="px-4 py-2 rounded-lg text-xs font-bold border border-[#E8D4B5] text-[#6F241D]">Cancel</button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleRequestPayout}
                  disabled={requesting || !earnings?.available}
                  className="bg-[#354B35] text-white px-5 py-2.5 rounded-lg text-sm font-bold hover:bg-[#2A3C2A] disabled:opacity-50"
                >
                  {requesting ? 'Requesting…' : 'Request payout'}
                </button>
                <span className="text-[11px] text-[#8A6A68]">
                  Paid to {affiliate.bankName || 'your bank'} ····{String(affiliate.accountNumber).slice(-4)}{' '}
                  <button type="button" onClick={() => setEditingBank(true)} className="underline">Change</button>
                </span>
                </div>
              )}
              {message && <p className="text-xs text-[#6F241D]">{message}</p>}

              <div>
                <h3 className="text-sm font-bold text-[#3F261B] mb-2">Commission history</h3>
                {!earnings?.rows?.length ? (
                  <p className="text-xs text-gray-400">No referred orders yet.</p>
                ) : (
                  <div className="border border-[#E8D4B5] rounded-xl overflow-x-auto">
                    <table className="w-full text-xs min-w-[320px]">
                      <thead className="bg-[#FCF8F2]">
                        <tr>
                          <th className="text-left px-3 py-2">Order</th>
                          <th className="text-left px-3 py-2">Date</th>
                          <th className="text-left px-3 py-2">Commission</th>
                          <th className="text-left px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {earnings.rows.map((row) => (
                          <tr key={row.id} className="border-t border-[#E8D4B5]">
                            <td className="px-3 py-2">#{row.order}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{row.createdAt ? new Date(row.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}</td>
                            <td className="px-3 py-2 font-semibold">{formatInr(row.commissionAmount)}</td>
                            <td className="px-3 py-2">{row.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Affiliate;
