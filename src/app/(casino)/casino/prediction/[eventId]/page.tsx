import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { PredictionEventClient } from './PredictionEventClient';

type Props = { params: Promise<{ eventId: string }> };

export default async function PredictionEventPage({ params }: Props) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect('/login');
  const { eventId } = await params;
  const balance = await prisma.creditBalance.findUnique({
    where: { userId },
    select: { balance: true },
  });
  return <PredictionEventClient eventId={eventId} initialBalance={balance?.balance ?? 0} />;
}
