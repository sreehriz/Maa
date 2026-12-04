import { AuthLayout } from '@/components/auth/AuthLayout';
import { AshaLoginForm } from '@/components/auth/AshaLoginForm';
import { MotherLoginForm } from '@/components/auth/MotherLoginForm';
import { PortalSelector } from '@/components/auth/PortalSelector';

export type LoginViewMode = 'portal' | 'mother' | 'asha';

interface LoginPageProps {
  view: LoginViewMode;
}

export function LoginPage({ view }: LoginPageProps) {
  return (
    <AuthLayout>
      {view === 'portal' && <PortalSelector />}
      {view === 'mother' && <MotherLoginForm />}
      {view === 'asha' && <AshaLoginForm />}
    </AuthLayout>
  );
}
