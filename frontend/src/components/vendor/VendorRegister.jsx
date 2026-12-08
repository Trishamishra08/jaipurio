import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { mediaUrl } from '../../data/cloudinaryMedia';
import { Upload, CheckCircle2, ChevronRight, ChevronLeft, ArrowLeft, X, Eye, EyeOff } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../../utils/api';
import { usePageSeo } from '../../utils/seo';
import { validateGstin, stateFromGstin, GST_STATE_CODES } from '../../utils/gstin';
import LegalPageModal from '../shared/LegalPageModal';
import { enablePendingVendorPush, isPushSupported } from '../../services/pushNotificationService';
import { isNativeApp } from '../../utils/appContext';

// States for the Business state dropdown (same list as the GST state codes).
const STATE_OPTIONS = [...new Set(Object.values(GST_STATE_CODES))].sort((a, b) => a.localeCompare(b));

const steps = [
  { id: 1, title: 'Personal Info' },
  { id: 2, title: 'Business Info' },
  { id: 3, title: 'Bank Details' },
  { id: 4, title: 'Store Info' },
  { id: 5, title: 'Documents' },
];

const emptyForm = {
  fullName: '',
  email: '',
  mobile: '',
  password: '',
  confirmPassword: '',
  businessName: '',
  gstNumber: '',
  businessType: '',
  businessAddress: '',
  city: '',
  state: '',
  accountHolderName: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  upiId: '',
  storeName: '',
  storeDescription: '',
  categories: [],
  termsAccepted: false,
  policiesAccepted: false,
};

// Unfinished sign-up is kept on this device so a seller who leaves can carry on later.
// Secrets (password, bank account number) and uploaded files are never stored.
const DRAFT_KEY = 'jp_vendor_signup_draft';
const DRAFT_DAYS = 30;
const DRAFT_SKIP = ['password', 'confirmPassword', 'accountNumber'];

const readDraft = () => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!d || !d.form || Date.now() - (d.savedAt || 0) > DRAFT_DAYS * 864e5) return null;
    return d;
  } catch {
    return null;
  }
};

const clearDraft = () => {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage blocked */
  }
};

const VendorRegister = () => {
  usePageSeo({
    title: 'Sell on Jaipurio | Register as an Artisan or Seller',
    description: 'Register as a Jaipurio seller and reach customers across India. List handcrafted products, get orders and receive payouts directly.',
    path: '/vendor/register',
  });
  const [draft] = useState(readDraft);
  const [draftRestored, setDraftRestored] = useState(Boolean(draft));
  // A restored draft opens at step 1: the password (step 1) is never saved, so the seller
  // re-enters it and taps Continue through the already-filled steps.
  const [currentStep, setCurrentStep] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  // Push-only token from registration: registers this device so the approval arrives as a notification.
  const [pushToken, setPushToken] = useState('');
  const [pushState, setPushState] = useState({ status: 'idle', message: '' }); // idle | working | on | off
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [direction, setDirection] = useState(1); // 1 for next, -1 for prev
  const navigate = useNavigate();
  const location = useLocation();
  // Each step is a history entry (?step=N), so the phone's back button goes to the
  // previous step instead of leaving the form. A step is only reachable after the
  // steps before it were completed in this visit (the password is never stored).
  const maxReachedRef = useRef(1);
  const stepFromUrl = () => {
    const n = Number(new URLSearchParams(location.search).get('step')) || 1;
    return Math.min(Math.max(1, n), steps.length, maxReachedRef.current);
  };
  const goToStep = (n, { replace = false } = {}) => {
    navigate({ pathname: location.pathname, search: n > 1 ? `?step=${n}` : '' }, { replace });
  };
  useEffect(() => {
    const n = stepFromUrl();
    setCurrentStep((prev) => {
      if (n !== prev) setDirection(n > prev ? 1 : -1);
      return n;
    });
    // A fresh load at ?step=N (password not kept) starts again at step 1.
    if (Number(new URLSearchParams(location.search).get('step')) > maxReachedRef.current) goToStep(n, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const [formData, setFormData] = useState(() => ({
    ...emptyForm,
    ...(draft?.form || {}),
  }));

  // Save the draft as the seller types (and which step they reached).
  useEffect(() => {
    if (submitted) return;
    const form = { ...formData };
    DRAFT_SKIP.forEach((k) => delete form[k]);
    const hasSomething = Object.values(form).some((v) => (Array.isArray(v) ? v.length : Boolean(v)));
    try {
      if (hasSomething) localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, savedAt: Date.now() }));
    } catch {
      /* storage full or blocked: the form still works, just without a draft */
    }
  }, [formData, submitted]);

  const startOver = () => {
    clearDraft();
    setFormData(emptyForm);
    setSelectedFiles([]);
    setCurrentStep(1);
    maxReachedRef.current = 1;
    goToStep(1, { replace: true });
    setDraftRestored(false);
    setError('');
  };

  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [availableCategories, setAvailableCategories] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [categorySearch, setCategorySearch] = useState('');
  // Terms open in a popup: leaving the page would lose the step and the password.
  const [legalSlug, setLegalSlug] = useState('');

  // One entry per category name (the same name can sit under two parents).
  const categoryOptions = [...new Set(
    availableCategories.filter((c) => c && c.title && c.isActive !== false).map((c) => c.title.trim())
  )].sort((a, b) => a.localeCompare(b));
  const shownCategories = categorySearch.trim()
    ? categoryOptions.filter((t) => t.toLowerCase().includes(categorySearch.trim().toLowerCase()))
    : categoryOptions;
  const toggleCategory = (title) =>
    setFormData((f) => ({
      ...f,
      categories: f.categories.includes(title) ? f.categories.filter((t) => t !== title) : [...f.categories, title],
    }));

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const res = await api.get('/categories');
        setAvailableCategories(res.data.data || []);
      } catch (err) {
        console.error('Failed to fetch categories:', err);
      }
    };
    fetchCategories();
  }, []);

  // Poll for admin approval automatically when submitted
  useEffect(() => {
    let intervalId;
    if (submitted && formData.email && formData.password) {
      intervalId = setInterval(async () => {
        try {
          const res = await api.post('/vendors/login', {
            email: formData.email,
            password: formData.password
          });
          
          if (res.data.success) {
            clearInterval(intervalId);
            localStorage.setItem('vendor_token', res.data.data.token);
            localStorage.setItem('vendor_auth', 'true');
            if (window.showVendorToast) {
              window.showVendorToast('Approved! Logged in successfully.', 'success');
            }
            navigate('/vendor');
          }
        } catch (err) {
          // Ignore 403 or 401 errors, it just means they are not approved yet
        }
      }, 5000); // Check every 5 seconds
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [submitted, formData.email, formData.password, navigate]);

  const turnOnPush = async () => {
    if (!pushToken) return;
    setPushState({ status: 'working', message: '' });
    const r = await enablePendingVendorPush(pushToken);
    setPushState(r.ok ? { status: 'on', message: '' } : { status: 'off', message: r.message || '' });
  };

  useEffect(() => {
    if (!submitted || !pushToken) return;
    const allowed = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    if (isNativeApp() || (isPushSupported() && allowed)) turnOnPush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitted, pushToken]);

  const nextStep = () => {
    if (currentStep < steps.length) {
      const n = currentStep + 1;
      maxReachedRef.current = Math.max(maxReachedRef.current, n);
      goToStep(n);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) {
      setError('');
      goToStep(currentStep - 1, { replace: true });
    }
  };

  const validateStep = () => {
    setError('');
    
    if (currentStep === 1) {
      if (!formData.fullName.trim() || formData.fullName.trim().length < 3) {
        setError('Full Name must be at least 3 characters.');
        return false;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email)) {
        setError('Please enter a valid email address.');
        return false;
      }
      const mobileRegex = /^[0-9]{10}$/;
      if (!mobileRegex.test(formData.mobile)) {
        setError('Mobile number must be exactly 10 digits.');
        return false;
      }
      if (formData.password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return false;
      }
      if (formData.password !== formData.confirmPassword) {
        setError('Passwords do not match.');
        return false;
      }
    }
    
    if (currentStep === 2) {
      if (!formData.businessName.trim()) {
        setError('Business Name is required.');
        return false;
      }
      // Format, check digit, and state code must match the business state below.
      const gstError = validateGstin(formData.gstNumber, formData.state);
      if (gstError) {
        setError(gstError);
        return false;
      }
      if (!formData.businessType) {
        setError('Please select a business type.');
        return false;
      }
      if (!formData.businessAddress.trim()) {
        setError('Business Address is required.');
        return false;
      }
      if (!formData.city.trim()) {
        setError('City is required.');
        return false;
      }
      if (!formData.state.trim()) {
        setError('State is required.');
        return false;
      }
    }
    
    if (currentStep === 3) {
      if (!formData.accountHolderName.trim()) {
        setError('Account Holder Name is required.');
        return false;
      }
      if (!formData.bankName.trim()) {
        setError('Bank Name is required.');
        return false;
      }
      const accRegex = /^[0-9]{9,18}$/;
      if (!accRegex.test(formData.accountNumber)) {
        setError('Account number must be between 9 and 18 digits.');
        return false;
      }
      if (!formData.ifscCode || formData.ifscCode.trim().length !== 11) {
        setError('IFSC code must be exactly 11 characters (e.g. HDFC0001234).');
        return false;
      }
    }
    
    if (currentStep === 4) {
      if (!formData.storeName.trim() || formData.storeName.trim().length < 3) {
        setError('Store Name must be at least 3 characters.');
        return false;
      }
      if (!formData.storeDescription.trim() || formData.storeDescription.trim().length < 10) {
        setError('Store Description must be at least 10 characters.');
        return false;
      }
      if (!formData.categories.length) {
        setError('Select at least one product category.');
        return false;
      }
    }
    
    if (currentStep === 5) {
      if (!formData.termsAccepted) {
        setError('You must accept the Seller Terms and Conditions.');
        return false;
      }
      if (!formData.policiesAccepted) {
        setError('You must accept the Marketplace Policies.');
        return false;
      }
    }
    
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateStep()) return;
    
    if (currentStep === steps.length) {
      setIsSubmitting(true);
      try {
        let uploadedDocuments = [];
        
        if (selectedFiles.length > 0) {
          const formDataUpload = new FormData();
          selectedFiles.forEach(file => {
            formDataUpload.append('documents', file);
          });
          
          const uploadRes = await api.post('/upload', formDataUpload, {
            headers: { 'Content-Type': 'multipart/form-data' }
          });
          
          if (uploadRes.data.success) {
            uploadedDocuments = uploadRes.data.data;
          }
        }

        const vendorData = {
          ...formData,
          documents: uploadedDocuments
        };

        const res = await api.post('/vendors/register', vendorData);
        if (res.data.success) {
          clearDraft();
          setPushToken(res.data?.data?.pushToken || '');
          setSubmitted(true);
        }
      } catch (err) {
        setError(err.response?.data?.message || err.parsedMessage || 'Failed to register vendor.');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      nextStep();
    }
  };

  const variants = {
    initial: (direction) => ({
      x: direction > 0 ? 30 : -30,
      opacity: 0,
    }),
    animate: {
      x: 0,
      opacity: 1,
      transition: { duration: 0.25, ease: 'easeInOut' },
    },
    exit: (direction) => ({
      x: direction < 0 ? 30 : -30,
      opacity: 0,
      transition: { duration: 0.25, ease: 'easeInOut' },
    }),
  };

  if (submitted) {
    return (
      <div className="min-h-screen flex items-center justify-center font-vendor-panel bg-[#F4F1E1] p-6 relative overflow-hidden">
        {/* Decorative Leaves */}
        <img 
          src="https://cdn-icons-png.flaticon.com/512/3257/3257635.png" 
          alt="leaf" 
          className="absolute bottom-0 right-0 w-24 h-24 md:w-32 md:h-32 opacity-25 object-contain translate-x-2 translate-y-2 md:translate-x-4 md:translate-y-8 -rotate-90 z-[1000] pointer-events-none" 
          style={{ filter: 'brightness(0.8) sepia(1) hue-rotate(80deg) saturate(3)' }} 
        />
        
        <div className="bg-white p-8 sm:p-10 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.03)] border border-green-50/50 max-w-md w-full text-center z-10">
          <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 size={32} className="text-green-500" />
          </div>
          <h2 className="text-2xl font-serif font-black text-gray-800" style={{ color: '#0B3D1F', fontFamily: "'Cormorant Garamond', serif" }}>Application Submitted!</h2>
          
          <div className="bg-emerald-50/60 border border-emerald-100/60 rounded-xl p-4 my-6 text-left relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-emerald-200">
               <motion.div 
                 className="h-full bg-emerald-500"
                 animate={{ x: ["-100%", "100%"] }}
                 transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
               />
            </div>
            <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-wide mb-1">Account Status</p>
            <p className="text-base font-black text-emerald-900 font-sans">Pending Admin Approval</p>
            <p className="text-[10px] text-emerald-700 mt-2 font-medium">Checking status automatically...</p>
          </div>
          
          <p className="text-xs sm:text-sm text-gray-500 mb-6 leading-relaxed font-semibold">
            Your application is under review. Verification may take <strong className="text-gray-900 font-bold">24-48 Hours</strong>. We will send you a notification as soon as it is approved.
          </p>

          {pushToken && (isNativeApp() || isPushSupported()) && (
            <div className="mb-6 rounded-xl border border-gray-200 bg-white p-3 text-left">
              {pushState.status === 'on' ? (
                <p className="text-xs font-semibold text-emerald-700">Notifications are on. You will be notified on this device when you are approved.</p>
              ) : (
                <>
                  <p className="text-xs font-semibold text-gray-700 mb-2">Get a notification on this device when your account is approved.</p>
                  <button
                    type="button"
                    onClick={turnOnPush}
                    disabled={pushState.status === 'working'}
                    className="w-full rounded-lg border border-[#6F241D] py-2 text-xs font-bold text-[#6F241D] hover:bg-[#6F241D]/5 disabled:opacity-60"
                  >
                    {pushState.status === 'working' ? 'Turning on…' : 'Notify me when approved'}
                  </button>
                  {pushState.status === 'off' && pushState.message && (
                    <p className="mt-2 text-[11px] text-red-600">{pushState.message}</p>
                  )}
                </>
              )}
            </div>
          )}
          
          <button onClick={() => navigate('/')} className="w-full bg-[#6F241D] hover:bg-[#4E271D] text-white text-xs font-bold py-3.5 rounded-xl transition-colors shadow-sm active:scale-95">
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[999] w-full h-[100dvh] bg-[#F4F1E1] font-vendor-panel overflow-hidden !m-0 !p-0">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="flex flex-col md:flex-row w-full h-full relative"
      >

        {/* Decorative Leaves */}
        <img 
          src="https://cdn-icons-png.flaticon.com/512/3257/3257635.png" 
          alt="leaf" 
          className="absolute top-0 right-0 w-32 h-32 opacity-25 object-contain translate-x-8 -translate-y-8 rotate-45 z-10 pointer-events-none hidden md:block" 
          style={{ filter: 'brightness(0.8) sepia(1) hue-rotate(80deg) saturate(3)' }} 
        />
        <img 
          src="https://cdn-icons-png.flaticon.com/512/3257/3257635.png" 
          alt="leaf" 
          className="absolute bottom-0 right-0 w-24 h-24 md:w-32 md:h-32 opacity-25 object-contain translate-x-2 translate-y-2 md:translate-x-4 md:translate-y-8 -rotate-90 z-[1000] pointer-events-none" 
          style={{ filter: 'brightness(0.8) sepia(1) hue-rotate(80deg) saturate(3)' }} 
        />

        {/* LEFT PANEL (Image & Wave) - Distinct Image and Wave curves for Register */}
        {/* Phones: the box takes the photo's own wide shape (only the blurred strip at its top is
            trimmed), so its printed headline is not cut off at the sides. */}
        <div className="relative w-full md:w-[50%] lg:w-[55%] aspect-[1024/420] md:aspect-auto md:h-full shrink-0">
          <img 
            src={mediaUrl('/jaipurio_banner_clean.png')} 
            alt="jaipurio artisan background" 
            className="absolute inset-0 w-full h-full object-cover object-bottom md:object-center"
            onError={(e) => { e.target.onerror = null; e.target.src = mediaUrl('/matka.png'); }}
          />
          {/* Maroon overlay for jaipurio theme */}

          {/* SVG Wave separator for Desktop - Distinct asymmetric curve */}
          <div className="hidden md:block absolute top-0 -right-[2px] h-full w-[250px] z-20">
            <svg viewBox="0 0 250 1000" preserveAspectRatio="none" className="w-full h-full text-[#F4F1E1] fill-current">
              <path d="M250,0 L250,1000 L0,1000 C150,900 120,700 80,480 C40,260 160,100 250,0 Z" />
            </svg>
          </div>
          
          {/* Top-right corner cream leaf overlay (different curve) */}
          <div className="hidden md:block absolute top-0 -right-[2px] w-[300px] h-[200px] z-10 pointer-events-none">
            <svg viewBox="0 0 300 200" preserveAspectRatio="none" className="w-full h-full text-[#F2EFE8] fill-current opacity-80">
              <path d="M300,0 L300,200 C180,180 120,80 0,0 Z" />
            </svg>
          </div>

          {/* Bottom-left cream wave overlay on image (different curve) */}
          <div className="hidden md:block absolute bottom-0 left-0 w-full h-[150px] z-20 pointer-events-none">
            <svg viewBox="0 0 1000 150" preserveAspectRatio="none" className="w-full h-full text-[#F4F1E1] fill-current opacity-90">
              <path d="M0,150 L1000,150 L1000,80 C600,120 400,20 0,50 Z" />
            </svg>
          </div>

          {/* SVG Wave separator for Mobile - Distinct curve */}
          <div className="block md:hidden absolute bottom-0 left-0 w-full h-[26px] z-20">
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="w-full h-full text-[#F4F1E1] fill-current">
              <path d="M0,100 L1000,100 L1000,30 C700,90 300,10 0,60 Z" />
            </svg>
          </div>

          {/* No text or tint over the photo: it has its own printed headline, and the two overlapped.
              Logo and "Artisan Seller" sit above the form instead. */}
        </div>

        {/* RIGHT PANEL (Signup Steps Form) */}
        {/* Scrolls on its own: the page is a fixed full-screen layer, so a clipped panel could not be scrolled.
            Bottom padding clears the phone's gesture bar / home indicator so the last buttons never touch it. */}
        <div className="flex-1 min-h-0 flex flex-col items-center px-4 pt-1 pb-[calc(env(safe-area-inset-bottom,0px)+2.5rem)] md:py-6 md:px-12 relative z-20 bg-[#F4F1E1] overflow-y-auto overscroll-contain" data-lenis-prevent="true">
          
          <div className="w-full max-w-md md:-translate-x-8 lg:-translate-x-16 relative z-10 md:my-auto pt-0 md:pt-4 pb-6 flex flex-col">
            <div className="text-center mb-4">
              <img
                src={mediaUrl('/jaipurio_logo_bg.png')}
                alt="jaipurio"
                className="h-16 md:h-20 w-auto mx-auto object-contain mb-1"
                draggable={false}
              />
              <p className="text-[10px] md:text-xs font-semibold tracking-widest uppercase text-[#A94E2C] mb-2">Artisan Seller</p>
              <h2 className="text-3xl md:text-4xl font-serif font-bold text-[#6F241D]">Sign Up</h2>
              <div className="flex items-center justify-center gap-3 mt-3">
                <div className="w-16 h-[1.5px] bg-gradient-to-l from-[#CFA767] to-transparent"></div>
                <svg className="w-6 h-6 text-[#6F241D]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C10 4.5 8.5 7.5 8.5 10.5C8.5 13 10.5 15 12 15C13.5 15 15.5 13 15.5 10.5C15.5 7.5 14 4.5 12 2Z"/>
                  <path d="M10.5 13.5C7.5 13.5 4 11 2.5 8.5C2.5 11.5 4 15 7 16C8.5 16.5 9.5 16 10.5 15V13.5Z"/>
                  <path d="M13.5 13.5C16.5 13.5 20 11 21.5 8.5C21.5 11.5 20 15 17 16C15.5 16.5 14.5 16 13.5 15V13.5Z"/>
                  <path d="M11 14H13V22H11V14Z"/>
                </svg>
                <div className="w-16 h-[1.5px] bg-gradient-to-r from-[#CFA767] to-transparent"></div>
              </div>
            </div>

            {/* Stepper Progress dots - Highly compact and responsive */}
            <div className="mb-5 relative shrink-0 px-2 max-w-[280px] sm:max-w-[320px] mx-auto w-full">
              <div className="flex justify-between items-center relative z-10">
                {steps.map((step) => {
                  const isCompleted = step.id < currentStep;
                  const isCurrent = step.id === currentStep;
                  return (
                    <div key={step.id} className="flex flex-col items-center gap-1 relative">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] transition-all duration-300 ${
                        isCompleted ? 'bg-[#6F241D] text-white' : 
                        isCurrent ? 'bg-white border-2 border-[#6F241D] text-[#6F241D] scale-110 shadow-sm' : 
                        'bg-white border border-gray-250 text-gray-400'
                      }`}>
                        {isCompleted ? <CheckCircle2 size={12} strokeWidth={2.5} /> : step.id}
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Progress Line Backdrop */}
              <div className="absolute top-3 left-0 w-full h-0.5 bg-gray-200/80 -z-0 translate-y-[-50%] px-4">
                <div 
                  className="h-full bg-[#6F241D] transition-all duration-500 ease-in-out" 
                  style={{ width: `${((currentStep - 1) / (steps.length - 1)) * 100}%` }}
                ></div>
              </div>
            </div>

            {/* Current Step Title Banner */}
            <div className="bg-white border border-[#6F241D]/10 rounded-xl px-3 py-1.5 mb-4 text-center shrink-0 shadow-sm">
              <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-[#6F241D] font-sans">
                Step {currentStep} of 5: {steps[currentStep - 1].title}
              </span>
            </div>

            {draftRestored && (
              <div className="mb-3 p-2 bg-amber-50 text-amber-800 rounded-xl text-[10px] sm:text-[11px] font-semibold border border-amber-100 flex items-start justify-between gap-2 shrink-0">
                <span>
                  We filled in the details you saved last time. Please enter your password, bank account number
                  and documents again (they are not stored on this device).
                </span>
                <button type="button" onClick={startOver} className="shrink-0 underline text-[#6F241D]">
                  Start over
                </button>
              </div>
            )}

            {error && (
              <div className="mb-3 p-2 bg-red-50 text-red-600 rounded-xl text-[10px] sm:text-[11px] font-semibold border border-red-100 flex items-center gap-2 shrink-0">
                <span className="text-xs">⚠️</span>
                {error}
              </div>
            )}

            {/* Form body */}
            <form onSubmit={handleSubmit} className="flex-1 flex flex-col justify-between">
              <div className="flex-1 relative pb-4">
                <AnimatePresence custom={direction} mode="wait">
                  <motion.div
                    key={currentStep}
                    custom={direction}
                    variants={variants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="w-full text-left"
                  >
                    {/* Step 1: Personal Info */}
                    {currentStep === 1 && (
                      <div className="space-y-3 font-sans">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Full Name *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. Trisha Mishra" 
                            required 
                            value={formData.fullName}
                            onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Email Address *</label>
                          <input 
                            type="email"
                            name="vendor-email"
                            autoComplete="off"
                            placeholder="e.g. seller@jaipurio.in"
                            required
                            value={formData.email}
                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Mobile Number *</label>
                          <input 
                            type="tel" 
                            placeholder="e.g. 9876543210" 
                            required 
                            value={formData.mobile}
                            onChange={(e) => setFormData({ ...formData, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Password *</label>
                            <div className="relative">
                              <input 
                                type={showPassword ? 'text' : 'password'}
                                name="new-password"
                                autoComplete="new-password"
                                placeholder="••••••"
                                required
                                value={formData.password}
                                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 pr-10" 
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-[#6F241D]"
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Confirm *</label>
                            <div className="relative">
                              <input 
                                type={showConfirm ? 'text' : 'password'}
                                name="confirm-new-password"
                                autoComplete="new-password"
                                placeholder="••••••"
                                required
                                value={formData.confirmPassword}
                                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                                className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 pr-10" 
                              />
                              <button
                                type="button"
                                onClick={() => setShowConfirm((v) => !v)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-[#6F241D]"
                                aria-label={showConfirm ? 'Hide password' : 'Show password'}
                              >
                                {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
 
                    {/* Step 2: Business Info */}
                    {currentStep === 2 && (
                      <div className="space-y-3 font-sans">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Business Name *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. Shyam Pottery Store" 
                            required 
                            value={formData.businessName}
                            onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">GST Number *</label>
                            <input 
                              type="text" 
                              placeholder="15-character GSTIN" 
                              required 
                              value={formData.gstNumber}
                              onChange={(e) => {
                                const gstNumber = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
                                // The first two digits are the state code: fill the business state to match.
                                const fromCode = stateFromGstin(gstNumber);
                                setFormData({ ...formData, gstNumber, state: fromCode || formData.state });
                              }}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 uppercase" 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Business Type *</label>
                            <select 
                              required 
                              value={formData.businessType}
                              onChange={(e) => setFormData({ ...formData, businessType: e.target.value })}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-650 cursor-pointer"
                            >
                              <option value="">Select Type</option>
                              <option value="Proprietorship">Proprietorship</option>
                              <option value="Partnership">Partnership</option>
                              <option value="Private Limited">Private Limited</option>
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Business Address *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. 101, Green Avenue" 
                            required 
                            value={formData.businessAddress}
                            onChange={(e) => setFormData({ ...formData, businessAddress: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">City *</label>
                            <input 
                              type="text" 
                              placeholder="e.g. Mumbai" 
                              required 
                              value={formData.city}
                              onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">State *</label>
                            <select 
                              required 
                              value={formData.state}
                              onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 cursor-pointer" 
                            >
                              <option value="">Select state</option>
                              {/* A state saved in an older draft as free text still shows. */}
                              {formData.state && !STATE_OPTIONS.includes(formData.state) && (
                                <option value={formData.state}>{formData.state}</option>
                              )}
                              {STATE_OPTIONS.map((st) => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
 
                    {/* Step 3: Bank Details */}
                    {currentStep === 3 && (
                      <div className="space-y-3 font-sans">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Account Holder Name *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. Trisha Mishra" 
                            required 
                            value={formData.accountHolderName}
                            onChange={(e) => setFormData({ ...formData, accountHolderName: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Bank Name *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. HDFC Bank" 
                            required 
                            value={formData.bankName}
                            onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Account Number *</label>
                            <input 
                              type="text" 
                              placeholder="50100234567890" 
                              required 
                              value={formData.accountNumber}
                              onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">IFSC Code *</label>
                            <input 
                              type="text" 
                              placeholder="HDFC0001234" 
                              required 
                              value={formData.ifscCode}
                              onChange={(e) => setFormData({ ...formData, ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11) })}
                              className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 uppercase" 
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">UPI ID (Optional)</label>
                          <input 
                            type="text" 
                            placeholder="e.g. owner@okaxis" 
                            value={formData.upiId}
                            onChange={(e) => setFormData({ ...formData, upiId: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                      </div>
                    )}
 
                    {/* Step 4: Store Info */}
                    {currentStep === 4 && (
                      <div className="space-y-3 font-sans">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Store Name *</label>
                          <input 
                            type="text" 
                            placeholder="e.g. Herbal Aura" 
                            required 
                            value={formData.storeName}
                            onChange={(e) => setFormData({ ...formData, storeName: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400" 
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">Store Description *</label>
                          <textarea 
                            rows="2" 
                            placeholder="Tell customers about your brand..." 
                            required 
                            value={formData.storeDescription}
                            onChange={(e) => setFormData({ ...formData, storeDescription: e.target.value })}
                            className="w-full bg-white border border-gray-250 focus:border-[#6F241D] focus:ring-[#6F241D] px-4 py-2.5 rounded-xl text-xs font-semibold outline-none transition-all text-gray-805 placeholder:text-gray-400 resize-none"
                          ></textarea>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-700 mb-1.5 uppercase tracking-wide">
                            Product Categories * <span className="normal-case font-semibold text-gray-500">(select all that apply)</span>
                          </label>
                          {formData.categories.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-2">
                              {formData.categories.map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => toggleCategory(t)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#6F241D] px-2.5 py-1 text-[10px] font-bold text-white"
                                  aria-label={`Remove ${t}`}
                                >
                                  {t} <X size={11} />
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="rounded-xl border border-gray-250 bg-white overflow-hidden">
                            <input
                              type="text"
                              value={categorySearch}
                              onChange={(e) => setCategorySearch(e.target.value)}
                              placeholder="Search categories…"
                              className="w-full border-b border-gray-100 px-4 py-2 text-xs font-semibold outline-none placeholder:text-gray-400"
                            />
                            <div className="max-h-44 overflow-y-auto overscroll-contain py-1" data-lenis-prevent="true">
                              {categoryOptions.length === 0 ? (
                                <p className="px-4 py-3 text-[11px] text-gray-500">Loading categories…</p>
                              ) : shownCategories.length === 0 ? (
                                <p className="px-4 py-3 text-[11px] text-gray-500">No category matches “{categorySearch}”.</p>
                              ) : (
                                shownCategories.map((t) => (
                                  <label key={t} className="flex items-center gap-2.5 px-4 py-1.5 cursor-pointer hover:bg-gray-50 select-none">
                                    <input
                                      type="checkbox"
                                      checked={formData.categories.includes(t)}
                                      onChange={() => toggleCategory(t)}
                                      className="w-3.5 h-3.5 accent-[#6F241D]"
                                    />
                                    <span className="text-xs font-semibold text-gray-700">{t}</span>
                                  </label>
                                ))
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
 
                    {/* Step 5: Documents */}
                    {currentStep === 5 && (
                      <div className="space-y-3 font-sans">
                        <div className="border-2 border-dashed border-gray-300 rounded-xl p-4 text-center bg-white hover:bg-gray-50/50 transition-colors cursor-pointer relative shadow-sm">
                           <input 
                             type="file" 
                             className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" 
                             multiple 
                             accept=".pdf,image/*" 
                             onChange={(e) => {
                               if (e.target.files) {
                                 setSelectedFiles(Array.from(e.target.files));
                               }
                             }}
                           />
                           <div className="w-10 h-10 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-2 shadow-sm text-[#6F241D]">
                             <Upload size={16} />
                           </div>
                           <p className="text-[11px] font-bold text-gray-900 mb-0.5">Click to upload business documents</p>
                           <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider">PDF, JPG, PNG up to 10MB</span>
                        </div>

                        {/* File Previews */}
                        {selectedFiles.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {selectedFiles.map((file, idx) => (
                              <div key={idx} className="relative group w-16 h-16 rounded-lg border border-gray-200 overflow-hidden shadow-sm">
                                {file.type.startsWith('image/') ? (
                                  <img src={URL.createObjectURL(file)} alt="Preview" className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50">
                                    <span className="text-[8px] font-bold text-gray-400">PDF</span>
                                  </div>
                                )}
                                <button 
                                  onClick={() => setSelectedFiles(prev => prev.filter((_, i) => i !== idx))}
                                  className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="space-y-2 py-2">
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox" 
                              required 
                              checked={formData.termsAccepted}
                              onChange={(e) => setFormData({ ...formData, termsAccepted: e.target.checked })}
                              className="mt-0.5 w-3.5 h-3.5 text-[#6F241D] rounded focus:ring-[#6F241D] accent-[#6F241D]" 
                            />
                            <span className="text-[11px] text-gray-600 leading-snug font-semibold">I agree to the <button type="button" onClick={(e) => { e.preventDefault(); setLegalSlug('terms-conditions'); }} className="text-[#6F241D] font-bold hover:underline">Seller Terms & Conditions</button></span>
                          </label>
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input 
                              type="checkbox" 
                              required 
                              checked={formData.policiesAccepted}
                              onChange={(e) => setFormData({ ...formData, policiesAccepted: e.target.checked })}
                              className="mt-0.5 w-3.5 h-3.5 text-[#6F241D] rounded focus:ring-[#6F241D] accent-[#6F241D]" 
                            />
                            <span className="text-[11px] text-gray-600 leading-snug font-semibold">I agree to the <button type="button" onClick={(e) => { e.preventDefault(); setLegalSlug('terms-conditions'); }} className="text-[#6F241D] font-bold hover:underline">Marketplace Policies</button></span>
                          </label>
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-gray-200/80 flex items-center justify-between shrink-0">
                <button 
                  type="button" 
                  id="vendor-register-back"
                  aria-label={`Back to step ${Math.max(1, currentStep - 1)}`}
                  data-testid="vendor-register-back"
                  onClick={prevStep}
                  className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${
                    currentStep === 1 
                      ? 'text-gray-400 cursor-not-allowed bg-gray-50 border border-gray-200' 
                      : 'text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 shadow-sm active:scale-95'
                  }`}
                  disabled={currentStep === 1}
                >
                  <ChevronLeft size={14} /> Back
                </button>

                <button 
                  type="submit" 
                  id={currentStep === steps.length ? 'vendor-register-submit' : 'vendor-register-continue'}
                  aria-label={currentStep === steps.length ? 'Submit vendor application' : `Continue to step ${currentStep + 1} of ${steps.length}`}
                  data-testid={currentStep === steps.length ? 'vendor-register-submit' : `vendor-register-continue-step-${currentStep}`}
                  disabled={isSubmitting}
                  className={`flex items-center gap-1.5 px-5 py-2.5 rounded-xl font-bold text-xs text-white shadow-md transition-all active:scale-95 ${isSubmitting ? 'bg-gray-400 cursor-not-allowed' : 'bg-[#6F241D] hover:bg-[#4E271D]'}`}
                >
                  {currentStep === steps.length ? (isSubmitting ? 'Submitting...' : 'Submit Application') : 'Continue'} 
                  {currentStep !== steps.length && <ChevronRight size={14} />}
                </button>
              </div>
            </form>
            <LegalPageModal slug={legalSlug} onClose={() => setLegalSlug('')} />

            <div className="mt-6 text-center shrink-0">
              <p className="text-xs sm:text-sm font-semibold text-gray-600">
                Already have a seller account?{' '}
                <Link to="/vendor/login" className="font-bold text-[#6F241D] hover:underline">Sign In</Link>
              </p>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default VendorRegister;
