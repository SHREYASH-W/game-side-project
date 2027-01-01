import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isOwnerRole } from '@/lib/session-guards';
import { AdministratorManagementClient } from './AdministratorManagementClient';

export default async function AdministratorManagementPage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true },
  });
  if (!user || !isOwnerRole(user.role)) redirect('/admin');

  return <AdministratorManagementClient ownerId={user.id} />;
}
