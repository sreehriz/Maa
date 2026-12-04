import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { AntenatalVisitPage } from '@/pages/asha/AntenatalVisitPage';
import { AshaDashboard } from '@/pages/asha/AshaDashboard';
import { MotherProfilePage } from '@/pages/asha/MotherProfilePage';
import { MotherRegistrationPage } from '@/pages/asha/MotherRegistrationPage';
import { VisitDetailsPage } from '@/pages/asha/VisitDetailsPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { MotherDashboard } from '@/pages/mother/MotherDashboard';
import type { UserRole } from '@/types/auth';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  redirectTo: string;
  children: ReactNode;
}

function ProtectedRoute({
  allowedRoles,
  redirectTo,
  children,
}: ProtectedRouteProps) {
  const { user, isAuthenticated } = useAuth();

  if (!isAuthenticated || !user || !allowedRoles.includes(user.role)) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
}

const ASHA_PORTAL_ROLES: UserRole[] = ['ASHA_WORKER', 'SUPERVISOR', 'ADMIN'];

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage view="portal" />} />
      <Route path="/login/mother" element={<LoginPage view="mother" />} />
      <Route path="/login/asha" element={<LoginPage view="asha" />} />

      <Route
        path="/mother/dashboard"
        element={
          <ProtectedRoute allowedRoles={['MOTHER']} redirectTo="/login/mother">
            <MotherDashboard />
          </ProtectedRoute>
        }
      />

      <Route
        path="/asha/dashboard"
        element={
          <ProtectedRoute allowedRoles={ASHA_PORTAL_ROLES} redirectTo="/login/asha">
            <AshaDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/asha/mothers/register"
        element={
          <ProtectedRoute allowedRoles={ASHA_PORTAL_ROLES} redirectTo="/login/asha">
            <MotherRegistrationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/asha/mothers/:motherId"
        element={
          <ProtectedRoute allowedRoles={ASHA_PORTAL_ROLES} redirectTo="/login/asha">
            <MotherProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/asha/mothers/:motherId/visits/new"
        element={
          <ProtectedRoute allowedRoles={ASHA_PORTAL_ROLES} redirectTo="/login/asha">
            <AntenatalVisitPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/asha/mothers/:motherId/visits/:visitId"
        element={
          <ProtectedRoute allowedRoles={ASHA_PORTAL_ROLES} redirectTo="/login/asha">
            <VisitDetailsPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
