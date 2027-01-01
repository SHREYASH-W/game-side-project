import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isAdminRole } from '@/lib/session-guards';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { ThemeSwitcher } from '@/components/ui/ThemeSwitcher';
import { AudioProvider } from '@/components/audio/AudioProvider';

export default async function CasinoLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect('/login');
  }

  const [user, balance, profile, unreadCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, username: true, role: true, status: true },
    }),
    prisma.creditBalance.findUnique({ where: { userId: session.user.id } }),
    prisma.playerProfile.findUnique({ where: { userId: session.user.id } }),
    prisma.notification.count({ where: { userId: session.user.id, read: false } }),
  ]);

  if (!user) redirect('/login');
  const admin = isAdminRole(user.role);
  if (user.status !== 'APPROVED' && !admin) redirect('/pending');

  const isAdmin = admin;

  return (
    <AudioProvider>
      <div className="min-h-screen">
        <SiteHeader
          initialBalance={balance?.balance ?? 0}
          username={user.username}
          avatarUrl={profile?.avatar ?? null}
          isAdmin={isAdmin}
          initialUnread={unreadCount}
        />
        <main className="mx-auto max-w-7xl px-3 py-6 sm:px-4 sm:py-8">{children}</main>
        <ThemeSwitcher visible={isAdmin} />
      </div>
    </AudioProvider>
  );
}
