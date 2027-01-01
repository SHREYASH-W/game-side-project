'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { motion } from 'framer-motion';
import { signIn } from 'next-auth/react';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { GlassCard } from '@/components/ui/GlassCard';
import { Input } from '@/components/ui/Input';

const ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: 'Invalid username or password.',
  credentials: 'Invalid username or password.',
  CredentialsSignin: 'Invalid username or password.',
  pending_approval: 'Your account is awaiting administrator approval.',
  account_rejected: 'Your registration request was rejected by an administrator.',
  account_suspended: 'Your account is suspended. Please contact an administrator.',
  account_banned: 'Your account has been banned.',
  too_many_attempts: 'Too many sign-in attempts. Please wait a minute and try again.',
};

function LoginForm() {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get('code') ?? searchParams.get('error') ?? '';
  const callbackUrl = searchParams.get('callbackUrl') ?? '/casino';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const errorMessage = errorCode ? ERROR_MESSAGES[errorCode] ?? 'Sign-in failed. Please try again.' : null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      // Success navigates to the callback (middleware then routes by role/status);
      // failure redirects back here with ?error and ?code query params.
      await signIn('credentials', { identifier, password, redirectTo: callbackUrl });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="w-full max-w-md"
    >
      <GlassCard className="space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-[0.25em] text-gold-light">
            PARLAMENTUM CASINO
          </h1>
          <p className="mt-2 text-xs uppercase tracking-widest text-[color:var(--text-muted)]">
            Members entrance
          </p>
        </div>

        {errorMessage ? <Alert tone="error">{errorMessage}</Alert> : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Username or email"
            name="identifier"
            autoComplete="username"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
          />
          <Input
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Button type="submit" loading={submitting} className="w-full">
            Sign in
          </Button>
        </form>

        <p className="text-center text-xs text-[color:var(--text-muted)]">
          No account yet?{' '}
          <Link href="/register" className="text-gold-light hover:underline">
            Request access
          </Link>
        </p>
      </GlassCard>
    </motion.div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
