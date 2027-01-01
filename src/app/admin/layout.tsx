import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isAdminRole, isOwnerRole } from '@/lib/session-guards';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { ThemeSwitcher } from '@/components/ui/ThemeSwitcher';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, username: true, role: true },
  });

  if (!user || !isAdminRole(user.role)) redirect('/casino');
  const isOwner = isOwnerRole(user.role);

  return (
    <div className="flex min-h-screen bg-[color:var(--bg)]">
      <AdminSidebar isOwner={isOwner} />

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.7)] px-6 py-3 backdrop-blur-xl">
          <span className="text-sm font-bold tracking-widest text-[color:var(--accent)]">
            PARLAMENTUM CASINO
          </span>
          <span className="text-sm text-[color:var(--text-muted)]">
            Signed in as{' '}
            <span className="font-semibold text-[color:var(--accent)]">{user.username}</span>
          </span>
        </header>

        <main className="flex-1 overflow-auto p-8">{children}</main>
        <ThemeSwitcher />
      </div>
    </div>
  );
}
