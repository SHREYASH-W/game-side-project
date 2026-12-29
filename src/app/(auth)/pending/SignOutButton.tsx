'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { signOut } from 'next-auth/react';

import { Button } from '@/components/ui/Button';

export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    await signOut({ redirectTo: '/login' }).catch(() => {
      router.push('/login');
    });
  }

  return (
    <Button variant="secondary" loading={loading} onClick={handleSignOut}>
      Sign out
    </Button>
  );
}
