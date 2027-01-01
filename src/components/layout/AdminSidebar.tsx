'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import {
  BarChart3,
  ChevronLeft,
  Coins,
  DollarSign,
  LayoutDashboard,
  Receipt,
  Settings,
  Users,
} from '@/components/ui/Icons';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  exact?: boolean;
}

const SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Overview',
    items: [{ href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true }],
  },
  {
    title: 'Management',
    items: [
      { href: '/admin/players', label: 'Players', icon: Users },
      { href: '/admin/games', label: 'Games', icon: Settings },
      { href: '/admin/prediction', label: 'PREDICTION EVENTS', icon: BarChart3 },
      { href: '/admin/credits/requests', label: 'Credit Requests', icon: Coins },
    ],
  },
  {
    title: 'Insights',
    items: [
      { href: '/admin/financials', label: 'Financials', icon: DollarSign },
      { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/admin/audit', label: 'Audit Log', icon: Receipt },
    ],
  },
];

const OWNER_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Owner',
    items: [{ href: '/admin/administrators', label: 'ADMINISTRATOR MANAGEMENT', icon: Users }],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AdminSidebar({ isOwner = false }: { isOwner?: boolean }) {
  const pathname = usePathname() ?? '/admin';
  const sections = isOwner ? [...SECTIONS, ...OWNER_SECTIONS] : SECTIONS;

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-[color:var(--border)] bg-[color:var(--bg-secondary)]">
      <div className="border-b border-[color:var(--border)] px-6 py-5">
        <span className="text-lg font-bold tracking-widest text-[color:var(--accent)]">{isOwner ? 'OWNER' : 'ADMIN'}</span>
        <p className="mt-1 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">
          Parlamentum
        </p>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="px-3 pb-2 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
              {section.title}
            </p>
            <ul className="space-y-1">
              {section.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <li key={item.href} className="relative">
                    <Link
                      href={item.href}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]'
                          : 'text-[color:var(--text-muted)] hover:bg-[rgb(var(--surface-rgb)/0.6)] hover:text-[color:var(--text)]'
                      }`}
                    >
                      <Icon size={16} />
                      {item.label}
                    </Link>
                    {active && (
                      <span
                        aria-hidden
                        className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-[color:var(--accent)]"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[color:var(--border)] px-3 py-4">
        <Link
          href="/casino"
          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[color:var(--text-muted)] transition-colors hover:bg-[rgb(var(--surface-rgb)/0.6)] hover:text-[color:var(--text)]"
        >
          <ChevronLeft size={14} />
          Back to Casino
        </Link>
      </div>
    </aside>
  );
}
