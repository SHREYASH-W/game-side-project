import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { PredictionLobbyClient } from './PredictionLobbyClient';

export default async function PredictionExchangePage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  return <PredictionLobbyClient />;
}
