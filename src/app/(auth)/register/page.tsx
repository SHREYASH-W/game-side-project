'use client';

import Link from 'next/link';
import { useState } from 'react';
import { motion } from 'framer-motion';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { GlassCard } from '@/components/ui/GlassCard';
import { Input } from '@/components/ui/Input';

type RegisterState = {
  username: string;
  email: string;
  password: string;
  confirm: string;
};

const INITIAL: RegisterState = { username: '', email: '', password: '', confirm: '' };

export default function RegisterPage() {
  const [form, setForm] = useState<RegisterState>(INITIAL);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState<string | null>(null);

  function update(field: keyof RegisterState) {
    return (event: React.ChangeEvent<HTMLInputElement>) => {
      setForm((previous) => ({ ...previous, [field]: event.target.value }));
    };
  }

  function clientValidate(): string | null {
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(form.username)) {
      return 'Username must be 3-32 characters using letters, digits or underscores.';
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) {
      return 'Enter a valid email address.';
    }
    if (form.password.length < 10 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      return 'Password must be at least 10 characters and contain a letter and a digit.';
    }
    if (form.password !== form.confirm) {
      return 'Passwords do not match.';
    }
    return null;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const localError = clientValidate();
    if (localError) {
      setError(localError);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch('/api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: form.username,
          email: form.email,
          password: form.password,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (payload?.error === 'username_taken') {
          setError('That username is already taken.');
        } else if (payload?.error === 'email_taken') {
          setError('That email is already registered.');
        } else if (payload?.error === 'too_many_requests') {
          setError('Too many registration attempts. Please try again later.');
        } else {
          setError('Registration failed. Please review your details and try again.');
        }
        return;
      }
      setRegistered(payload?.username ?? form.username);
    } catch {
      setError('Registration failed due to a network error. Please try again.');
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
            Request membership
          </p>
        </div>

        {registered ? (
          <div className="space-y-4">
            <Alert tone="success">
              Registration recorded for <span className="font-semibold">{registered}</span>.
              An administrator must approve your account before you can enter the casino.
            </Alert>
            <Link href="/login" className="block text-center text-sm text-gold-light hover:underline">
              Return to sign in
            </Link>
          </div>
        ) : (
          <>
            {error ? <Alert tone="error">{error}</Alert> : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Username"
                name="username"
                hint="3-32 characters; letters, digits and underscores."
                value={form.username}
                onChange={update('username')}
                required
              />
              <Input
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={update('email')}
                required
              />
              <Input
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                hint="At least 10 characters with a letter and a digit."
                value={form.password}
                onChange={update('password')}
                required
              />
              <Input
                label="Confirm password"
                name="confirm"
                type="password"
                autoComplete="new-password"
                value={form.confirm}
                onChange={update('confirm')}
                required
              />
              <Button type="submit" loading={submitting} className="w-full">
                Request access
              </Button>
            </form>

            <p className="text-center text-xs text-[color:var(--text-muted)]">
              Already a member?{' '}
              <Link href="/login" className="text-gold-light hover:underline">
                Sign in
              </Link>
            </p>
          </>
        )}
      </GlassCard>
    </motion.div>
  );
}
