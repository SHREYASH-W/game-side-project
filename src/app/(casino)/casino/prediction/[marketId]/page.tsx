import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { PredictionMarketClient } from './PredictionMarketClient';

type Props = { params: Promise<{ marketId: string }> };

export default async function PredictionMarketPage({ params }: Props) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect('/login');
  const { marketId } = await params;
  const balance = await prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } });
  return <PredictionMarketClient marketId={marketId} initialBalance={balance?.balance ?? 0} />;
}
