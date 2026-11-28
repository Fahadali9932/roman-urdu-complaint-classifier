import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAdminAuth } from '../context/AdminAuthContext';
import { useDepartmentAuth } from '../context/DepartmentAuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { CitizenLayout } from '../components/layout/CitizenLayout';
import { LandingPage } from '../features/landing/LandingPage';
import { AboutPage } from '../features/information/pages/AboutPage';
import { ContactPage } from '../features/information/pages/ContactPage';
import { PrivacyPolicyPage } from '../features/information/pages/PrivacyPolicyPage';
import { TermsOfUsePage } from '../features/information/pages/TermsOfUsePage';
import { ComplaintForm } from '../features/citizen/ComplaintForm';
import { ComplaintTracker } from '../features/citizen/ComplaintTracker';
import { CitizenDashboard } from '../features/citizen/CitizenDashboard';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { CitizenRequiredRoute } from '../features/auth/CitizenRequiredRoute';
import { DepartmentPortalLayout } from '../features/department/DepartmentPortalLayout';
import { DepartmentDashboardPage } from '../features/department/DepartmentDashboardPage';
import { DepartmentLoginPage } from '../features/department/DepartmentLoginPage';
import { AdminLoginPage } from '../features/auth/pages/AdminLoginPage';
import { AdminRequestsPage } from '../features/auth/pages/AdminRequestsPage';
import { AdminAccessPage } from '../features/auth/pages/AdminAccessPage';
import { AiControlCenterPage } from '../features/admin/ai/AiControlCenterPage';

// Guard the route before mounting its data-fetching components.
const AdminRequiredRoute: React.FC<{children: React.ReactNode}> = ({children}) => {
  const {isAuthenticated,isCheckingSession}=useAdminAuth();
  if(isCheckingSession)return <div role="status" className="p-8 text-sm">Verifying secure session…</div>;
  return isAuthenticated ? <>{children}</> : <Navigate to="/admin/login" replace />;
};
const DepartmentRequiredRoute: React.FC<{children: React.ReactNode; requiredRole?: 'head' | 'officer'}> = ({children,requiredRole}) => {
  const {isAuthenticated,isCheckingSession,session}=useDepartmentAuth();
  if(isCheckingSession)return <div role="status" className="p-8 text-sm">Verifying secure session…</div>;
  if (!isAuthenticated) return <Navigate to={requiredRole ? `/department/${requiredRole}/login` : "/department/login"} replace />;
  if (requiredRole && session?.role !== requiredRole) return <Navigate to={session?.role ? `/department/${session.role}` : "/department/login"} replace />;
  // Remount the private workspace whenever the verified staff identity or scope changes.
  // Do not carry detail panels, cached rows or modal state into another staff session.
  const scopeKey = JSON.stringify([session?.userId, session?.username, session?.departmentId, session?.role, session?.authenticatedAt]);
  return <React.Fragment key={scopeKey}>{children}</React.Fragment>;
};

export const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* Public Citizen Portal routes */}
      <Route element={<AppLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
        <Route path="/terms-of-use" element={<TermsOfUsePage />} />
        <Route path="/terms" element={<Navigate to="/terms-of-use" replace />} />
        <Route path="/contact" element={<ContactPage />} />
        {/* Keep the in-progress form available so a failed or expired session never
            discards entered details. Submission itself checks for a live session. */}
        <Route path="/submit" element={<ComplaintForm />} />
        <Route path="/write-complaint" element={<Navigate to="/submit" replace />} />
        <Route path="/track" element={<ComplaintTracker />} />
        <Route path="/track/:referenceNumber" element={<ComplaintTracker />} />
        {/* Citizen Auth routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      {/* Staff & Administrator Management Routes */}
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin/requests" element={<AdminRequiredRoute><AdminRequestsPage /></AdminRequiredRoute>} />
      <Route path="/admin/access" element={<AdminRequiredRoute><AdminAccessPage /></AdminRequiredRoute>} />
      <Route path="/admin/ai" element={<AdminRequiredRoute><AiControlCenterPage /></AdminRequiredRoute>} />
      <Route path="/admin/overview" element={<Navigate to="/admin/requests" replace />} />
      <Route path="/admin" element={<Navigate to="/admin/requests" replace />} />

      {/* Department Portal Workspace */}
      <Route element={<DepartmentPortalLayout />}>
        <Route path="/department" element={<DepartmentRequiredRoute><DepartmentDashboardPage /></DepartmentRequiredRoute>} />
        <Route path="/department/login" element={<DepartmentLoginPage />} />
        <Route path="/department/head/login" element={<DepartmentLoginPage fixedRole="head" />} />
        <Route path="/department/officer/login" element={<DepartmentLoginPage fixedRole="officer" />} />
        <Route path="/department/head" element={<DepartmentRequiredRoute requiredRole="head"><DepartmentDashboardPage /></DepartmentRequiredRoute>} />
        <Route path="/department/officer" element={<DepartmentRequiredRoute requiredRole="officer"><DepartmentDashboardPage /></DepartmentRequiredRoute>} />
        <Route path="/department/settings" element={<Navigate to="/department?view=overview" replace />} />
        <Route path="/department/complaints/:referenceNumber" element={<DepartmentRequiredRoute><DepartmentDashboardPage /></DepartmentRequiredRoute>} />
        <Route path="/department/:referenceNumber" element={<DepartmentRequiredRoute><DepartmentDashboardPage /></DepartmentRequiredRoute>} />
      </Route>

      {/* Authenticated Citizen Workspace layout */}
      <Route element={<CitizenLayout />}>
        <Route path="/dashboard" element={<CitizenRequiredRoute><CitizenDashboard /></CitizenRequiredRoute>} />
      </Route>

      {/* Fallback route */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};
