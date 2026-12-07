import axios from 'axios';
import { parseApiError } from './errorHandler';

// 1. Create a common Axios instance
const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
    timeout: 30000, // 30 seconds timeout to accommodate slow external APIs like Razorpay
    headers: {
        'Content-Type': 'application/json',
    }
});

// 2. Request Interceptor (Inject Tokens)
api.interceptors.request.use(
    (config) => {
        // Determine the active scope based on the current URL
        const isAdminScope = window.location.pathname.startsWith('/admin');
        const isVendorScope = window.location.pathname.startsWith('/vendor');

        // Fetch the correct token layer
        let token;
        if (isAdminScope) {
            token = localStorage.getItem('admin_token');
        } else if (isVendorScope) {
            token = localStorage.getItem('vendor_token') || localStorage.getItem('vendor_auth');
        } else {
            // No fallback to admin_token here on purpose — a customer-scope
            // request with no customer_token means "not logged in as a
            // customer", full stop. Falling back silently reused the admin's
            // token for any logged-in-admin browser session, attributing
            // every customer action (cart, wishlist, affiliate applications,
            // orders) to the admin account instead of the real customer.
            token = localStorage.getItem('customer_token');
        }

        // Attach token if available (an explicit Authorization header wins — used when
        // acting for a specific role, e.g. removing a push device while logging out).
        if (token && !config.headers.Authorization) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        
        return config;
    }, 
    (error) => {
        return Promise.reject(error);
    }
);

// 3. Response Interceptor (Global Error Handling Flow)
api.interceptors.response.use(
    (response) => {
        // Any status code within the range of 2xx triggers this
        return response;
    },
    (error) => {
        // Any status code outside the range of 2xx triggers this
        
        // Attach a clean, parsed message to the error object for easy UI consumption
        error.parsedMessage = parseApiError(error);

        // Handle 401 Unauthorized Globally (e.g., token expired)
        if (error.response && error.response.status === 401) {
            console.warn('Unauthorized: Token may have expired.');
            // localStorage.clear(); 
            // window.location.href = '/login'; 
        }

        // Handle 403 Forbidden
        if (error.response && error.response.status === 403) {
            console.warn('Forbidden: You do not have access to this resource.');
        }

        // Reject the promise so the specific component can also handle it if needed
        return Promise.reject(error);
    }
);

export default api;
