import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { hasVendorSession } from '../../utils/vendorSession';

const VendorAuthGuard = () => {
  const isVendorAuthenticated = hasVendorSession();

  if (!isVendorAuthenticated) {
    return <Navigate to="/vendor/login" replace />;
  }

  return <Outlet />;
};

export default VendorAuthGuard;
