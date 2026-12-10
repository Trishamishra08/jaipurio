import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiLock, FiCheckCircle, FiEye, FiEyeOff } from 'react-icons/fi';
import { Smartphone } from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { syncPush } from '../../services/pushNotificationService';
import api from '../../utils/api';
import { sendPhoneOtp, verifyPhoneOtp, otpErrorMessage } from '../../services/phoneOtp';
import AuthFrame from './AuthFrame';
import { usePageSeo } from '../../utils/seo';


// After signing in, go back to a page the customer was in the middle of (checkout,
// orders, affiliate...). Login, splash and the profile page itself lead home: the
// profile sends signed-out visitors (and anyone who just logged out) to login, and
// landing on it right after signing in felt like the wrong first page.
const HOME_AFTER_LOGIN = ['/', '/login', '/splash', '/profile', '/register'];

const resolveRedirect = (from, fallback = '/') => {
  const path = typeof from === 'string' ? from : from?.pathname;
  if (!path || HOME_AFTER_LOGIN.includes(path)) return fallback;
  return path;
};

const Auth = () => {
  usePageSeo({ title: 'Sign In', noindex: true });
  const { isAuthenticated, setIsAuthenticated, setUser } = useShop();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdminPath = location.pathname.includes('/admin');

  const [form, setForm] = useState({ mobile: '', email: '', password: '', otp: '' });
  const [errors, setErrors] = useState({});
  const [otpSent, setOtpSent] = useState(false);
  const [timer, setTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [showOtp, setShowOtp] = useState(false);
  const [notification, setNotification] = useState(null);
  // Already signed in when this page opens (e.g. the app starts on /login): go on without
  // drawing the login form first. The effect below used to redirect only after the form
  // had shown, so the app flashed the login page before home.
  const [signedInOnOpen] = useState(() => {
    if (isAdminPath) return false;
    try {
      return isAuthenticated || Boolean(localStorage.getItem('customer_token'));
    } catch {
      return isAuthenticated;
    }
  });

  useEffect(() => {
    if (isAuthenticated && !isAdminPath) {
      navigate(resolveRedirect(location.state?.from, '/'), { replace: true });
    }
  }, [isAuthenticated, isAdminPath, navigate, location.state]);

  useEffect(() => {
    if (timer <= 0) return undefined;
    const id = setInterval(() => setTimer((t) => t - 1), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3500);
  };

  const persistLogin = (userData) => {
    if (setUser) setUser(userData);
    setIsAuthenticated(true);
    try {
      localStorage.setItem('jaipurio_auth', '1');
      localStorage.setItem('jaipurio_user', JSON.stringify(userData));
    } catch {
      /* ignore */
    }
  };

  const handleInputChange = (e) => {
    let { name, value } = e.target;
    if (name === 'mobile') {
      value = value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10);
    }
    if (name === 'otp') {
      value = value.replace(/\D/g, '').slice(0, 6);
    }
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: null }));
  };

  const handleSendOtp = async () => {
    const newErrors = {};
    if (!form.mobile || form.mobile.length !== 10) {
      newErrors.mobile = 'Enter a valid 10-digit mobile number';
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    try {
      // Firebase or our own SMS, whichever is switched on (services/phoneOtp.js).
      const { message } = await sendPhoneOtp(form.mobile, 'login');
      setOtpSent(true);
      setTimer(60);
      showNotification(message);
    } catch (err) {
      showNotification(otpErrorMessage(err), 'error');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const newErrors = {};

    if (isAdminPath) {
      if (!form.email) newErrors.email = 'Enter your admin email';
      if (!form.password) newErrors.password = 'Enter your password';
    } else {
      if (!form.mobile || form.mobile.length !== 10) {
        newErrors.mobile = 'Enter a valid 10-digit mobile number';
      }
      if (!form.otp || form.otp.length !== 6) {
        newErrors.otp = 'Enter a valid 6-digit OTP';
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setLoading(true);

    try {
      if (isAdminPath) {
        const res = await api.post('/users/login', {
          email: form.email,
          password: form.password,
        });
        if (res.data.success) {
          const { token, ...userData } = res.data.data;
          localStorage.setItem('admin_token', token);
          syncPush('admin', { force: true });
          persistLogin(userData);
          showNotification('Login Successful! Welcome to jaipurio.');
          setTimeout(() => navigate(resolveRedirect(location.state?.from, '/admin')), 800);
        }
      } else {
        const result = await verifyPhoneOtp(form.mobile, form.otp);
        if (result.success && result.needsRegistration) {
          // Number verified but no account yet — finish sign-up with the same OTP (or Firebase proof).
          showNotification('Number verified! Just add your details to finish.');
          setTimeout(
            () =>
              navigate('/register', {
                state: { mobile: form.mobile, otp: form.otp, firebaseToken: result.firebaseToken, verified: true, from: location.state?.from },
              }),
            800
          );
          return;
        }
        if (result.success) {
          const { token, ...userData } = result.data;
          localStorage.setItem('customer_token', token);
          syncPush('user', { force: true });
          persistLogin(userData);
          showNotification('Login Successful! Welcome to jaipurio.');
          setTimeout(() => navigate(resolveRedirect(location.state?.from, '/')), 800);
        }
      }
    } catch (err) {
      showNotification(isAdminPath ? err.response?.data?.message || 'Invalid credentials.' : otpErrorMessage(err, 'Invalid or expired OTP'), 'error');
    } finally {
      setLoading(false);
    }
  };

  if (signedInOnOpen) {
    return <Navigate to={resolveRedirect(location.state?.from, '/')} replace />;
  }

  return (
    <>
      <AuthFrame>
            <div className="text-center mb-5 md:mb-8 md:text-left">
                <h1 className="font-playfair text-[22px] sm:text-2xl md:text-4xl font-semibold text-[#6F241D]">
                  Welcome Back!
                </h1>
                <p className="font-body text-[12px] sm:text-sm text-[#6B5348] mt-1.5 leading-snug max-w-sm mx-auto md:mx-0">
                  Login to continue shopping authentic Rajasthani products.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {/* Mobile */}
                <div>
                  <label className="font-body text-[12px] font-medium text-[#3F261B] mb-1.5 block">
                    Mobile Number
                  </label>
                  <div className="relative">
                    <Smartphone
                      size={18}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A]"
                    />
                    <input
                      type="tel"
                      name="mobile"
                      value={form.mobile}
                      onChange={handleInputChange}
                      placeholder="Enter your mobile number"
                      maxLength={10}
                      inputMode="numeric"
                      className={`w-full bg-white border ${
                        errors.mobile ? 'border-red-400' : 'border-[#E8C9C4]'
                      } rounded-xl pl-11 pr-[5.5rem] py-3 text-sm font-body text-[#2B1E1A] placeholder:text-[#B8A39A] outline-none focus:border-[#C45C6A] focus:ring-1 focus:ring-[#C45C6A]/25 transition-all`}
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
                  {errors.mobile && (
                    <p className="text-red-500 text-[11px] mt-1 font-body">{errors.mobile}</p>
                  )}
                </div>

                {/* OTP */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-body text-[12px] font-medium text-[#3F261B]">
                      OTP
                    </label>
                    <button
                      type="button"
                      className="font-body text-[11px] font-semibold text-[#C45C6A] hover:underline"
                      onClick={handleSendOtp}
                      disabled={timer > 0}
                    >
                      {timer > 0 ? `Resend in ${timer}s` : 'Resend OTP'}
                    </button>
                  </div>
                  <div className="relative">
                    <FiLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C45C6A] text-lg" />
                    <input
                      type={showOtp ? 'text' : 'password'}
                      name="otp"
                      value={form.otp}
                      onChange={handleInputChange}
                      placeholder="Enter 6-digit OTP"
                      maxLength={6}
                      inputMode="numeric"
                      className={`w-full bg-white border ${
                        errors.otp ? 'border-red-400' : 'border-[#E8C9C4]'
                      } rounded-xl pl-11 pr-11 py-3 text-sm font-body text-[#2B1E1A] placeholder:text-[#B8A39A] outline-none focus:border-[#C45C6A] focus:ring-1 focus:ring-[#C45C6A]/25 transition-all tracking-widest`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowOtp(!showOtp)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#B8A39A] hover:text-[#6F241D]"
                    >
                      {showOtp ? <FiEyeOff /> : <FiEye />}
                    </button>
                  </div>
                  {errors.otp && (
                    <p className="text-red-500 text-[11px] mt-1 font-body">{errors.otp}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 bg-[#6F241D] hover:bg-[#8B2E3A] text-white py-3.5 rounded-xl text-sm font-semibold tracking-wide shadow-[0_6px_16px_rgba(111,36,29,0.28)] active:scale-[0.98] disabled:opacity-60 transition-all font-body"
                >
                  {loading ? 'Logging in…' : 'Login'}
                </button>
              </form>

              <p className="mt-6 text-center font-body text-sm text-[#6B5348]">
                Don&apos;t have an account?{' '}
                <Link to="/register" className="font-bold text-[#6F241D] hover:underline">
                  Sign Up
                </Link>
              </p>

              <p className="mt-3 text-center">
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

export default Auth;
