'use client';

import { useState, useCallback } from 'react';

export function useBalance(initialBalance: number) {
  const [balance, setBalance] = useState(initialBalance);
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/credits/balance');
      if (res.ok) {
        const data = await res.json();
        setBalance(data.balance ?? 0);
      }
    } catch {
      // silently ignore
    } finally {
      setLoading(false);
    }
  }, []);

  return { balance, setBalance, refetch, loading };
}
