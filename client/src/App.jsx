import React, { useEffect, useState, useCallback } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import api, { clearAuthToken } from './api';
import AuthPage from './pages/AuthPage';
import TokenActionPage from './pages/TokenActionPage';
import ModeratorDashboard from './pages/ModeratorDashboard';
import PublicKioskPage from './pages/PublicKioskPage';
import EmployeePortalPage from './pages/EmployeePortalPage';

export default function App() {
  const [session, setSession] = useState(null); // { role: 'MODERATOR'|'EMPLOYEE', isOwner?, isBranchManager?, user?, employee? }
  const [loading, setLoading] = useState(true);
  const location = useLocation();

  const fetchSession = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      if (
        data &&
        typeof data === 'object' &&
        (data.role === 'MODERATOR' || data.role === 'EMPLOYEE')
      ) {
        setSession(data);
      } else {
        clearAuthToken();
        setSession(null);
      }
    } catch (_) {
      clearAuthToken();
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (_) {}
    clearAuthToken();
    setSession(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-discord-darkest flex items-center justify-center text-gray-300">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-discord-blurple border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium tracking-wide text-gray-400">ekipçe Yükleniyor...</span>
        </div>
      </div>
    );
  }

  const canAccessManagementPanel =
    session?.role === 'MODERATOR' ||
    Boolean(session?.isBranchManager || session?.employee?.isBranchManager);

  return (
    <Routes>
      {/* Public Front-Desk Kiosk Route (No Auth Required) */}
      <Route path="/kiosk/:kioskToken" element={<PublicKioskPage />} />

      {/* Email Verification, Employee 24h Invite Set-Password & Password Reset Routes */}
      <Route
        path="/verify-email"
        element={<TokenActionPage mode="VERIFY_EMAIL" onAuthSuccess={setSession} />}
      />
      <Route
        path="/set-password"
        element={<TokenActionPage mode="SET_EMPLOYEE_PASSWORD" onAuthSuccess={setSession} />}
      />
      <Route
        path="/reset-password"
        element={<TokenActionPage mode="RESET_PASSWORD" onAuthSuccess={setSession} />}
      />

      {/* Mobile QR Scan Route (/scan?token=...) */}
      <Route
        path="/scan"
        element={
          session?.role === 'EMPLOYEE' ? (
            <EmployeePortalPage session={session} onLogout={handleLogout} onRefreshSession={fetchSession} />
          ) : (
            <AuthPage
              onAuthSuccess={setSession}
              redirectAfter={`${location.pathname}${location.search}`}
              defaultTab="EMPLOYEE"
            />
          )
        }
      />

      {/* Employee Mobile Portal */}
      <Route
        path="/m"
        element={
          session?.role === 'EMPLOYEE' ? (
            <EmployeePortalPage session={session} onLogout={handleLogout} onRefreshSession={fetchSession} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      {/* Unified Login & Moderator Registration */}
      <Route
        path="/login"
        element={
          session?.role === 'MODERATOR' ? (
            <Navigate to="/panel" replace />
          ) : session?.role === 'EMPLOYEE' ? (
            <Navigate to="/m" replace />
          ) : (
            <AuthPage onAuthSuccess={setSession} />
          )
        }
      />

      {/* Moderator & Branch Manager (Şube Müdürü) Management Dashboard */}
      <Route
        path="/panel/*"
        element={
          canAccessManagementPanel ? (
            <ModeratorDashboard session={session} onLogout={handleLogout} onRefreshSession={fetchSession} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      {/* Default Fallback */}
      <Route
        path="*"
        element={
          session?.role === 'MODERATOR' ? (
            <Navigate to="/panel" replace />
          ) : session?.role === 'EMPLOYEE' ? (
            <Navigate to="/m" replace />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}
