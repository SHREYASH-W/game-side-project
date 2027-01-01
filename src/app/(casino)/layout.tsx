import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { ThemeSwitcher } from '@/components/ui/ThemeSwitcher';

export default async function CasinoLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect('/login');
  }

  const [user, balance] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id } }),
    prisma.creditBalance.findUnique({ where: { userId: session.user.id } }),
  ]);

  if (!user) redirect('/login');
  if (user.status !== 'APPROVED' && user.role !== 'ADMIN') redirect('/pending');

  const isAdmin = user.role === 'ADMIN';

  return (
    <div className="min-h-screen">
      <SiteHeader balance={balance?.balance ?? 0} isAdmin={isAdmin} />
      <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
      <ThemeSwitcher visible={isAdmin} />
    </div>
  );
}
