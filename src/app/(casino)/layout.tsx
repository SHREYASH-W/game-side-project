import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { SiteHeader } from '@/components/layout/SiteHeader';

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

  return (
    <div className="min-h-screen">
      <SiteHeader balance={balance?.balance ?? 0} isAdmin={user.role === 'ADMIN'} />
      <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
    </div>
  );
}
