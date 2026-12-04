import { Heart, HeartHandshake } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PortalCard } from '@/components/auth/PortalCard';
import { useAuth } from '@/hooks/useAuth';
import { COPY_BY_LANGUAGE } from '@/utils/i18n';

export function PortalSelector() {
  const navigate = useNavigate();
  const { language } = useAuth();
  const copy = COPY_BY_LANGUAGE[language];

  return (
    <section aria-labelledby="portal-selection-heading" className="space-y-6">
      <div className="space-y-2">
        <h2
          id="portal-selection-heading"
          className="font-serif text-3xl sm:text-[34px] font-bold tracking-tight text-[#49383D] leading-tight"
        >
          {copy.portalHeading}
        </h2>
        <p className="text-[15px] sm:text-base text-[#806D70]">
          {copy.portalSubheading}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <PortalCard
          tone="mother"
          title={copy.motherCardTitle}
          description={copy.motherCardDesc}
          ctaLabel={copy.motherCardCta}
          icon={<Heart className="h-5 w-5" />}
          onSelect={() => navigate('/login/mother')}
        />

        <PortalCard
          tone="asha"
          title={copy.ashaCardTitle}
          description={copy.ashaCardDesc}
          ctaLabel={copy.ashaCardCta}
          icon={<HeartHandshake className="h-5 w-5" />}
          onSelect={() => navigate('/login/asha')}
        />
      </div>

      <p className="text-xs text-[#806D70] pt-1 leading-relaxed">
        Your privacy and care records stay protected. Offline synchronization will keep your
        updates safe even without mobile data.
      </p>
    </section>
  );
}
