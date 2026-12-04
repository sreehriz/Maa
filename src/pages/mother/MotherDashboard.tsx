import { CheckCircle2, Heart, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { LoadingButton } from '@/components/common/LoadingButton';
import { Logo } from '@/components/common/Logo';
import { useAuth } from '@/hooks/useAuth';

export function MotherDashboard() {
  const navigate = useNavigate();
  const { user, logout, isLoading } = useAuth();

  async function handleSignOut() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="min-h-screen bg-[#FFF4DE] text-[#49383D] flex flex-col">
      <header className="border-b border-[#EADBD2] bg-white/75 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 sm:px-8 py-4">
          <Logo size="sm" showTagline linkToHome={false} />
          <div className="flex items-center gap-3">
            <LanguageSwitcher />
            <LoadingButton
              variant="outline"
              onClick={handleSignOut}
              isLoading={isLoading}
              loadingText="Signing out..."
              icon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              className="min-h-[40px] px-3.5 py-2 text-sm"
            >
              Sign Out
            </LoadingButton>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg rounded-3xl border border-[#EADBD2] bg-white/90 p-7 sm:p-10 shadow-[0_12px_36px_rgba(73,56,61,0.06)] space-y-6 animate-gentle-in">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#FFDDDD]/80 px-3.5 py-1.5 text-xs font-medium text-[#49383D]">
            <Heart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mother Portal • Mock Session Active</span>
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#49383D]">
              Welcome, {user?.displayName ?? 'Maa'}.
            </h1>
            <p className="text-sm sm:text-base text-[#806D70] leading-relaxed">
              You have successfully signed in with your mock mobile session (
              <span className="font-medium text-[#49383D]">{user?.identifier}</span>).
            </p>
          </div>

          <div className="rounded-2xl border border-[#FFCED8] bg-[#FFDDDD]/35 p-4 flex items-start gap-3 text-sm text-[#49383D]">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-[#49383D]" aria-hidden="true" />
            <p className="leading-relaxed">
              This is the Phase 1 authenticated landing placeholder. Pregnancy profile, antenatal
              visit timelines, and offline health records will be introduced in Phase 2 &amp; Phase 3.
            </p>
          </div>

          <LoadingButton variant="mother" fullWidth onClick={handleSignOut} isLoading={isLoading}>
            Return to Portal Selection
          </LoadingButton>
        </div>
      </main>
    </div>
  );
}
