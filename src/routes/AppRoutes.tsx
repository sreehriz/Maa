import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { AshaDashboard } from '@/pages/asha/AshaDashboard';
import { LoginPage } from '@/pages/auth/LoginPage';
import { MotherDashboard } from '@/pages/mother/MotherDashboard';
import type { UserRole } from '@/types/auth';

interface ProtectedRouteProps {
  allowedRole: Exclude<UserRole, 'ADMIN'>;
  redirectTo: string;
  children: ReactNode;
}

function ProtectedRoute({ allowedRole, redirectTo, children }: ProtectedRouteProps) {
  const { user, isAuthenticated } = useAuth();

  if (!isAuthenticated || user?.role !== allowedRole) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage view="portal" />} />
      <Route path="/login/mother" element={<LoginPage view="mother" />} />
      <Route path="/login/asha" element={<LoginPage view="asha" />} />

      <Route
        path="/mother/dashboard"
        element={
          <ProtectedRoute allowedRole="MOTHER" redirectTo="/login/mother">
            <MotherDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/asha/dashboard"
        element={
          <ProtectedRoute allowedRole="ASHA_WORKER" redirectTo="/login/asha">
            <AshaDashboard />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
