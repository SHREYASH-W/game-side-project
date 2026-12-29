import { APP_NAME } from '@/lib/version';

export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="glass-panel max-w-2xl p-12 text-center">
        <h1 className="text-4xl font-bold tracking-widest text-gold-light">
          {APP_NAME}
        </h1>
        <p className="mt-4 text-sm text-neutral-400">
          A premium multiplayer casino for the Parlamentum community.
          Virtual platform credits only — never real money.
        </p>
      </div>
    </main>
  );
}
