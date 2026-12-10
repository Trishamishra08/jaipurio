import React, { useState, useEffect } from 'react';
import { FiUser, FiMail, FiPhone, FiLock, FiCheckCircle } from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useShop } from '../../context/ShopContext';
import api from '../../utils/api';
import { sendPhoneOtp, confirmFirebaseOtp, usesFirebaseOtp, otpErrorMessage } from '../../services/phoneOtp';
import AuthFrame from './AuthFrame';
import { usePageSeo } from '../../utils/seo';

const Register = () => {
  usePageSeo({ title: 'Create Account', noindex: true });
  const location = useLocation();
  // Login sends people here after verifying a number that has no account yet,
  // passing the verified number and OTP so they only add their details.
  const [form, setForm] = useState({
    name: '',
    gender: '',
    email: '',
    mobile: String(location.state?.mobile || '').replace(/\D/g, '').slice(-10),
    otp: location.state?.verified ? String(location.state?.otp || '') : '',
    agreed: false,
  });
  // Firebase OTP: login already confirmed the number with Firebase and passes its proof along.
  const verifiedProof = location.state?.verified ? location.state?.firebaseToken || null : null;
  const preVerified = Boolean(location.state?.verified && (location.state?.otp || verifiedProof));
  const [otpSent, setOtpSent] = useState(preVerified);
  const [timer, setTimer] = useState(0);
  const [isGenderDropdownOpen, setIsGenderDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState(null);
  const navigate = useNavigate();
  const { setUser, setIsAuthenticated } = useShop();

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3500);
  };

  useEffect(() => {
    if (timer <= 0) return undefined;
    const id = setInterval(() => setTimer((t) => t - 1), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const handleSendOtp = async () => {
    if (!form.mobile || !/^\d{10}$/.test(form.mobile)) {
      showNotification('Please enter a valid 10-digit mobile number first', 'error');
      return;
    }

    try {
      // Firebase or our own SMS, whichever is switched on (services/phoneOtp.js).
      const { message } = await sendPhoneOtp(form.mobile, 'register');
      setOtpSent(true);
      setTimer(60);
      showNotification(message, 'success');
    } catch (error) {
      showNotification(otpErrorMessage(error, 'Failed to send OTP'), 'error');
    }
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    let nextValue = type === 'checkbox' ? checked : value;
    if (name === 'mobile') {
      nextValue = value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10);
    }
    if (name === 'otp') {
      nextValue = value.replace(/\D/g, '').slice(0, 6);
    }
    setForm((prev) => ({ ...prev, [name]: nextValue }));
  };

  const isFormComplete =
    form.name.trim() !== '' &&
    form.gender !== '' &&
    form.email.trim() !== '' &&
    form.mobile.trim() !== '' &&
    form.otp.trim() !== '' &&
    form.agreed;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.agreed) {
      showNotification('Please agree to the Terms & Conditions', 'error');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(form.email)) {
      showNotification('Please enter a valid email address', 'error');
      return;
    }
    if (!/^\d{10}$/.test(form.mobile)) {
      showNotification('Please enter a valid 10-digit mobile number', 'error');
      return;
    }
    if (!form.otp || form.otp.length !== 6) {
      showNotification('Please enter a valid 6-digit OTP', 'error');
      return;
    }

    setLoading(true);
    try {
      // Firebase mode: the proof from login, or confirm the OTP typed here with Firebase now.
      let firebaseToken = null;
      if (usesFirebaseOtp()) {
        firebaseToken = verifiedProof || (await confirmFirebaseOtp(form.mobile, form.otp));
      }
      const response = await api.post('/users/register', {
        name: form.name,
        gender: form.gender,
        email: form.email,
        mobile: form.mobile,
        ...(firebaseToken ? { firebaseToken } : { otp: form.otp }),
      });

      if (response.data.success) {
        const token = response.data.data.token;
        const userData = response.data.data;

        localStorage.setItem('customer_token', token);
        try {
          localStorage.setItem('jaipurio_auth', '1');
          localStorage.setItem('jaipurio_user', JSON.stringify(userData));
        } catch {
          /* ignore */
        }
        if (setUser && setIsAuthenticated) {
          setUser(userData);
          setIsAuthenticated(true);
        }

        showNotification('Account created successfully! Welcome to jaipurio.', 'success');
        const from = location.state?.from;
        const back = typeof from === 'string' ? from : from?.pathname;
        // Same rule as login: home first, unless they were in the middle of something (e.g. checkout).
        setTimeout(() => navigate(back && !['/login', '/profile', '/register'].includes(back) ? back : '/'), 1200);
      }
    } catch (error) {
      showNotification(otpErrorMessage(error, 'Registration failed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full bg-white border border-[#E8C9C4] rounded-xl pl-11 pr-4 py-2 md:py-2.5 text-sm font-body text-[#2B1E1A] placeholder:text-[#B8A39A] outline-none focus:border-[#C45C6A] focus:ring-1 focus:ring-[#C45C6A]/25 transition-all';

  return (
    <>
      <AuthFrame compact>
              <div className="text-center mb-3 md:mb-6 md:text-left">
                <h1 className="font-playfair text-[22px] sm:text-2xl md:text-4xl font-semibold text-[#6F241D]">
                  Create Account
                </h1>
                <p className="font-body text-[12px] sm:text-sm text-[#6B5348] mt-1.5 leading-snug max-w-sm mx-auto md:mx-0">
                  Join Jaipurio and shop authentic Rajasthani crafts.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-2 md:space-y-2.5">
                {/* Name */}
                <div className="relative">
                  <FiUser className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg" />
                  <input
                    type="text"
                    name="name"
                    value={form.name}
                    onChange={handleInputChange}
                    placeholder="Full Name"
                    required
                    className={inputClass}
                  />
                </div>

                {/* Gender */}
                <div className="relative">
                  <FiUser className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg z-10 pointer-events-none" />
                  <button
                    type="button"
                    onClick={() => setIsGenderDropdownOpen(!isGenderDropdownOpen)}
                    className={`${inputClass} text-left flex items-center justify-between pr-3 ${
                      form.gender ? 'text-[#2B1E1A]' : 'text-[#B8A39A]'
                    }`}
                  >
                    <span>
                      {form.gender
                        ? form.gender.charAt(0).toUpperCase() + form.gender.slice(1)
                        : 'Select Gender'}
                    </span>
                    <svg
                      className={`w-4 h-4 text-[#C45C6A] transition-transform ${
                        isGenderDropdownOpen ? 'rotate-180' : ''
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  <AnimatePresence>
                    {isGenderDropdownOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.15 }}
                        className="absolute left-0 right-0 mt-1.5 bg-white border border-[#E8C9C4] rounded-xl shadow-lg z-50 overflow-hidden"
                      >
                        {['female', 'male', 'other'].map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => {
                              setForm({ ...form, gender: g });
                              setIsGenderDropdownOpen(false);
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm font-body text-[#4A3A2F] hover:bg-[#FFF0EE] hover:text-[#6F241D] transition-colors"
                          >
                            {g.charAt(0).toUpperCase() + g.slice(1)}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Email */}
                <div className="relative">
                  <FiMail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg" />
                  <input
                    type="email"
                    name="email"
                    value={form.email}
                    onChange={handleInputChange}
                    placeholder="Email Address"
                    required
                    className={inputClass}
                  />
                </div>

                {/* Mobile */}
                <div className="relative">
                  <FiPhone className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg" />
                  <input
                    type="tel"
                    name="mobile"
                    value={form.mobile}
                    onChange={handleInputChange}
                    placeholder="10-digit Mobile Number"
                    maxLength={10}
                    inputMode="numeric"
                    required
                    className={`${inputClass} pr-[5.5rem]`}
                  />
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={otpSent && timer > 0}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold px-2.5 py-1.5 rounded-lg bg-[#6F241D] text-white hover:bg-[#8B2E3A] disabled:bg-[#E0C4BE] disabled:cursor-not-allowed transition-all"
                  >
                    {otpSent && timer > 0 ? `${timer}s` : 'Send OTP'}
                  </button>
                </div>

                {/* OTP */}
                <div>
                  <div className="relative">
                    <FiLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg" />
                    <input
                      type="text"
                      name="otp"
                      value={form.otp}
                      onChange={handleInputChange}
                      placeholder="Enter 6-digit OTP"
                      maxLength={6}
                      inputMode="numeric"
                      disabled={!otpSent}
                      className={`${inputClass} tracking-widest disabled:bg-[#F8E6E4] disabled:cursor-not-allowed`}
                    />
                  </div>
                  <AnimatePresence>
                    {otpSent && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="flex justify-end mt-1.5"
                      >
                        <button
                          type="button"
                          onClick={handleSendOtp}
                          disabled={timer > 0}
                          className={`font-body text-[10px] font-semibold ${
                            timer > 0
                              ? 'text-gray-400 cursor-not-allowed'
                              : 'text-[#C45C6A] hover:underline'
                          }`}
                        >
                          {timer > 0
                            ? `Resend OTP in 00:${timer < 10 ? '0' : ''}${timer}`
                            : 'Resend OTP'}
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Terms */}
                <div className="flex items-start gap-2 pt-0.5">
                  <input
                    type="checkbox"
                    name="agreed"
                    id="agreed"
                    checked={form.agreed}
                    onChange={handleInputChange}
                    className="mt-0.5 shrink-0 accent-[#6F241D] rounded"
                  />
                  <label htmlFor="agreed" className="font-body text-[10px] sm:text-xs text-[#6B5348] leading-tight">
                    I agree to the{' '}
                    <a href="/terms-conditions" target="_blank" rel="noopener noreferrer" className="font-semibold text-[#6F241D] underline underline-offset-2">Terms & Conditions</a> and{' '}
                    <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="font-semibold text-[#6F241D] underline underline-offset-2">Privacy Policy</a>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={!isFormComplete || loading}
                  className="w-full mt-1 bg-[#6F241D] hover:bg-[#8B2E3A] text-white py-2.5 md:py-3 rounded-xl text-sm font-semibold tracking-wide shadow-[0_6px_16px_rgba(111,36,29,0.28)] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all font-body"
                >
                  {loading ? 'Creating account…' : 'Sign Up'}
                </button>
              </form>

              <p className="mt-3 md:mt-5 text-center font-body text-sm text-[#6B5348]">
                Already have an account?{' '}
                <Link to="/login" className="font-bold text-[#6F241D] hover:underline">
                  Sign In
                </Link>
              </p>

              <p className="mt-1.5 md:mt-2.5 text-center">
                <Link
                  to="/"
                  className="font-body text-xs font-semibold text-[#C45C6A] hover:underline"
                >
                  Continue as Guest
                </Link>
              </p>
      </AuthFrame>

      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="fixed bottom-8 left-4 right-4 md:left-1/2 md:right-auto md:-translate-x-1/2 md:min-w-[320px] z-[1001] bg-white border-l-4 border-[#6F241D] shadow-xl px-5 py-3.5 flex items-center gap-3 rounded-r-xl"
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                notification.type === 'error'
                  ? 'bg-red-50 text-red-500'
                  : 'bg-[#F8F1E3] text-[#6F241D]'
              }`}
            >
              {notification.type === 'error' ? '!' : <FiCheckCircle size={18} />}
            </div>
            <div>
              <p className="text-sm font-bold text-[#2B1E1A] font-body">
                {notification.type === 'error' ? 'Error' : 'Success'}
              </p>
              <p className="text-xs text-[#4A3A2F] font-body">{notification.msg}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Register;
