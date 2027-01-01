import { GlassCard } from '@/components/ui/GlassCard';

import { SignOutButton } from './SignOutButton';

export default function PendingPage() {
  return (
    <div className="w-full max-w-md">
      <GlassCard className="space-y-6 text-center">
        <h1 className="text-2xl font-bold tracking-[0.2em] text-gold-light">
          AWAITING APPROVAL
        </h1>
        <p className="text-sm leading-relaxed text-[color:var(--text)]">
          Your PARLAMENTUM CASINO membership request has been received. A platform
          administrator reviews every registration personally and must approve your
          account before you can enter the casino floor.
        </p>
        <p className="text-xs text-[color:var(--text-muted)]">
          You can sign out now; the credentials will work as soon as the account is
          approved.
        </p>
        <div className="flex justify-center">
          <SignOutButton />
        </div>
      </GlassCard>
    </div>
  );
}
