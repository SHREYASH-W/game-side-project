'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'gold';

interface AdminConfig {
  isEnabled: boolean;
  commissionRate: number;
  categories: string[];
  defaultMinBet: number;
  defaultMaxBet: number;
}

interface AdminSettlement {
  id: string;
  outcome: string;
  refunded: boolean;
  totalPool: number;
  houseFee: number;
  distributablePool: number;
  totalWinningStake: number;
  paidOutTotal: number;
  refundedTotal: number;
  commissionRate: number;
  notes: string | null;
  settledById: string | null;
  createdAt: string;
}

interface AdminEvent {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  yesCriteria: string;
  noCriteria: string;
  resolutionSource: string;
  opensAt: string;
  closesAt: string;
  resolutionDeadline: string;
  commissionRate: number;
  eventMinBet: number | null;
  eventMaxBet: number | null;
  minBet: number;
  maxBet: number;
  maxTotalStakePerUser: number | null;
  maxTotalPool: number | null;
  winningSide: string | null;
  resolutionNotes: string | null;
  voidReason: string | null;
  publishedAt: string | null;
  closedAt: string | null;
  resolvedAt: string | null;
  settledAt: string | null;
  firstBetAt: string | null;
  createdAt: string;
  pools: { yes: number; no: number; total: number; betCount: number };
  breakdown: { totalPool: number; houseFee: number; distributablePool: number; commissionRate: number };
  multipliers: { yes: number | null; no: number | null };
  settlement: AdminSettlement | null;
  betCount: number;
  participantCount: number;
}

interface AdminEventDetail extends AdminEvent {
  betTotals: { yes: number; no: number; activeCount: number };
  bets: Array<{
    id: string;
    userId: string;
    username: string;
    side: string;
    amount: number;
    status: string;
    payout: number;
    createdAt: string;
    settledAt: string | null;
  }>;
  adminActions: Array<{
    id: string;
    adminUsername: string | null;
    action: string;
    details: unknown;
    createdAt: string;
  }>;
}

interface CreateForm {
  title: string;
  description: string;
  category: string;
  customCategory: string;
  yesCriteria: string;
  noCriteria: string;
  resolutionSource: string;
  opensAt: string;
  closesAt: string;
  resolutionDeadline: string;
  commissionPercent: string;
  minBet: string;
  maxBet: string;
  maxTotalStakePerUser: string;
  maxTotalPool: string;
}

const CUSTOM_CATEGORY = '__CUSTOM__';
const fieldClass =
  'w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2.5 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]';

const gold = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('en-US');
const fmtDate = (value: string | null) => (value ? new Date(value).toLocaleString() : '—');
const toLocalInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
};

function defaultForm(
  commissionPercent = 0.04,
  defaultMinBet = 1,
  defaultMaxBet = 10000,
  defaultCategory = 'POLITICS',
): CreateForm {
  const now = new Date();
  const closes = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const deadline = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  return {
    title: '',
    description: '',
    category: defaultCategory,
    customCategory: '',
    yesCriteria: '',
    noCriteria: '',
    resolutionSource: '',
    opensAt: toLocalInput(new Date(now.getTime() + 5 * 60 * 1000)),
    closesAt: toLocalInput(closes),
    resolutionDeadline: toLocalInput(deadline),
    commissionPercent: String(Number((commissionPercent * 100).toFixed(2))),
    minBet: String(defaultMinBet),
    maxBet: String(defaultMaxBet),
    maxTotalStakePerUser: '',
    maxTotalPool: '',
  };
}

function statusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'OPEN':
      return 'success';
    case 'PAUSED':
      return 'warning';
    case 'VOID':
      return 'danger';
    case 'CLOSED':
      return 'info';
    default:
      return 'gold';
  }
}

function actionVariant(action: string): BadgeVariant {
  if (action === 'SETTLE' || action === 'PUBLISH' || action === 'CREATE') return 'success';
  if (action === 'VOID' || action === 'PAUSE' || action === 'AUTO_CLOSE') return 'warning';
  return 'info';
}

function parseOptionalInt(value: string, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false, error: `${label} must be a whole number.` };
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return { ok: false, error: `${label} must be greater than zero.` };
  return { ok: true, value: parsed };
}

export function PredictionAdminClient() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [config, setConfig] = useState<AdminConfig>({
    isEnabled: true,
    commissionRate: 0.04,
    categories: ['POLITICS', 'MILITARY', 'ECONOMY', 'WORLD EVENTS', 'COMMUNITY'],
    defaultMinBet: 1,
    defaultMaxBet: 10000,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [form, setForm] = useState<CreateForm>(() => defaultForm());
  const [formInitialized, setFormInitialized] = useState(false);
  const [editing, setEditing] = useState<AdminEvent | null>(null);
  const [editForm, setEditForm] = useState<CreateForm>(() => defaultForm());
  const [detail, setDetail] = useState<AdminEventDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [resolveForms, setResolveForms] = useState<Record<string, { side: 'YES' | 'NO'; notes: string }>>({});
  const [voidTarget, setVoidTarget] = useState<AdminEvent | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [settleTarget, setSettleTarget] = useState<AdminEvent | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((text: string) => {
    setMessage(text);
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(''), 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (messageTimer.current) clearTimeout(messageTimer.current);
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/prediction/events', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Could not load prediction events.');
      setEvents(data.events ?? []);
      if (data.config) setConfig(data.config as AdminConfig);
      setError('');
      if (!formInitialized && data.config) {
        const cfg = data.config as AdminConfig;
        setForm(
          defaultForm(
            cfg.commissionRate,
            cfg.defaultMinBet,
            cfg.defaultMaxBet,
            cfg.categories[0] ?? 'POLITICS',
          ),
        );
        setFormInitialized(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load prediction events.');
    } finally {
      setLoading(false);
    }
  }, [formInitialized]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => window.clearInterval(timer);
  }, [load]);

  function setField<K extends keyof CreateForm>(key: K, value: CreateForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function setEditField<K extends keyof CreateForm>(key: K, value: CreateForm[K]) {
    setEditForm((current) => ({ ...current, [key]: value }));
  }

  function buildPayload(source: CreateForm) {
    const category = (source.category === CUSTOM_CATEGORY ? source.customCategory : source.category).trim();
    const commissionPercent = Number(source.commissionPercent);
    const minBet = parseOptionalInt(source.minBet, 'Minimum bet');
    const maxBet = parseOptionalInt(source.maxBet, 'Maximum bet');
    const perUser = parseOptionalInt(source.maxTotalStakePerUser, 'Per-player maximum');
    const totalPool = parseOptionalInt(source.maxTotalPool, 'Maximum total pool');
    if (!category) return { error: 'Choose a category or enter a custom category.' } as const;
    if (!Number.isFinite(commissionPercent) || commissionPercent < 2 || commissionPercent > 8) {
      return { error: 'Commission must be between 2% and 8%.' } as const;
    }
    if (!minBet.ok) return { error: minBet.error } as const;
    if (!maxBet.ok) return { error: maxBet.error } as const;
    if (!perUser.ok) return { error: perUser.error } as const;
    if (!totalPool.ok) return { error: totalPool.error } as const;
    const opens = new Date(source.opensAt);
    const closes = new Date(source.closesAt);
    const deadline = new Date(source.resolutionDeadline);
    if (Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime()) || Number.isNaN(deadline.getTime())) {
      return { error: 'Enter valid opening, closing and resolution deadline times.' } as const;
    }
    if (opens >= closes) return { error: 'Opening time must be before closing time.' } as const;
    if (closes >= deadline) return { error: 'Resolution deadline must be after closing time.' } as const;
    return {
      payload: {
        title: source.title.trim(),
        description: source.description.trim(),
        category,
        yesCriteria: source.yesCriteria.trim(),
        noCriteria: source.noCriteria.trim(),
        resolutionSource: source.resolutionSource.trim(),
        opensAt: opens.toISOString(),
        closesAt: closes.toISOString(),
        resolutionDeadline: deadline.toISOString(),
        commissionRate: Number((commissionPercent / 100).toFixed(6)),
        minBet: minBet.value,
        maxBet: maxBet.value,
        maxTotalStakePerUser: perUser.value,
        maxTotalPool: totalPool.value,
      },
    } as const;
  }

  async function createEvent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const built = buildPayload(form);
      if ('error' in built) throw new Error(built.error);
      const response = await fetch('/api/admin/prediction/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(built.payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Event could not be created.');
      flash('Draft event created. Review the criteria and deadlines, then publish when ready.');
      setForm(
        defaultForm(
          config.commissionRate,
          config.defaultMinBet,
          config.defaultMaxBet,
          categoryOptions[0] ?? config.categories[0] ?? 'POLITICS',
        ),
      );
      setFormInitialized(true);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Event could not be created.');
    } finally {
      setSaving(false);
    }
  }

  function openEdit(event: AdminEvent) {
    const isCustom = !config.categories.includes(event.category);
    setEditing(event);
    setEditForm({
      title: event.title,
      description: event.description,
      category: isCustom ? CUSTOM_CATEGORY : event.category,
      customCategory: isCustom ? event.category : '',
      yesCriteria: event.yesCriteria,
      noCriteria: event.noCriteria,
      resolutionSource: event.resolutionSource,
      opensAt: toLocalInput(new Date(event.opensAt)),
      closesAt: toLocalInput(new Date(event.closesAt)),
      resolutionDeadline: toLocalInput(new Date(event.resolutionDeadline)),
      commissionPercent: String(Number((event.commissionRate * 100).toFixed(2))),
      minBet: event.eventMinBet !== null ? String(event.eventMinBet) : '',
      maxBet: event.eventMaxBet !== null ? String(event.eventMaxBet) : '',
      maxTotalStakePerUser: event.maxTotalStakePerUser !== null ? String(event.maxTotalStakePerUser) : '',
      maxTotalPool: event.maxTotalPool !== null ? String(event.maxTotalPool) : '',
    });
  }

  async function saveEdit() {
    if (!editing || saving) return;
    setSaving(true);
    setError('');
    try {
      const built = buildPayload(editForm);
      if ('error' in built) throw new Error(built.error);
      const response = await fetch(`/api/admin/prediction/events/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(built.payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Event could not be updated.');
      setEditing(null);
      flash('Event updated and audit-logged.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Event could not be updated.');
    } finally {
      setSaving(false);
    }
  }

  async function runAction(eventId: string, body: Record<string, unknown>) {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/prediction/events/${eventId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Action was rejected.');
      flash(data.message ?? 'Event updated.');
      if (detail?.id === eventId && data.event) setDetail(data.event as AdminEventDetail);
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action was rejected.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(eventId: string) {
    setDetailLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/prediction/events/${eventId}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Could not load event details.');
      setDetail(data.event as AdminEventDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load event details.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function confirmVoid() {
    if (!voidTarget || voidReason.trim().length < 4 || saving) return;
    const ok = await runAction(voidTarget.id, { action: 'VOID', reason: voidReason.trim() });
    if (ok) {
      setVoidTarget(null);
      setVoidReason('');
    }
  }

  async function confirmSettle() {
    if (!settleTarget || saving) return;
    const ok = await runAction(settleTarget.id, { action: 'SETTLE' });
    if (ok) setSettleTarget(null);
  }

  const shownEvents = useMemo(
    () => (statusFilter === 'ALL' ? events : events.filter((event) => event.status === statusFilter)),
    [events, statusFilter],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: events.length };
    for (const event of events) counts[event.status] = (counts[event.status] ?? 0) + 1;
    return counts;
  }, [events]);

  const categoryOptions = useMemo(() => {
    const list = [...config.categories];
    for (const category of events.map((item) => item.category)) {
      if (!list.includes(category)) list.push(category);
    }
    return list;
  }, [config.categories, events]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[color:var(--accent)]">
          Parlamentum Prediction
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)]">
          PREDICTION EVENTS
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[color:var(--text-muted)]">
          Create admin-run YES/NO pari-mutuel events, set objective resolution criteria and limits, monitor
          pools and participation, and resolve or void events with atomic settlement and full audit history.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">
          {message}
        </div>
      )}
      {!config.isEnabled && (
        <div className="rounded-xl border border-[rgb(var(--warning-rgb)/0.35)] bg-[rgb(var(--warning-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--warning)]">
          Prediction is currently disabled in Games settings. Existing events can still be managed, but new
          bets are rejected until the game is enabled.
        </div>
      )}

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[color:var(--text)]">Create a draft event</h2>
            <p className="mt-1 text-xs text-[color:var(--text-muted)]">
              Events start as DRAFT. Publish to open YES/NO betting. Question, criteria, commission, deadlines
              and limits lock as soon as the first bet is accepted.
            </p>
          </div>
          <span className="text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">
            Default commission {Number((config.commissionRate * 100).toFixed(2))}% · allowed 2%–8%
          </span>
        </div>

        <form onSubmit={createEvent} className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Input
              label="Title"
              name="title"
              value={form.title}
              onChange={(e) => setField('title', e.target.value)}
              required
              minLength={4}
              maxLength={160}
              placeholder="Will the council approve the new budget?"
            />
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                Description
              </span>
              <textarea
                className={fieldClass}
                rows={3}
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                required
                minLength={8}
                maxLength={2000}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                  Category
                </span>
                <select
                  className={fieldClass}
                  value={form.category || categoryOptions[0] || 'POLITICS'}
                  aria-label="Category"
                  onChange={(e) => setField('category', e.target.value)}
                  required
                >
                  {categoryOptions.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                  <option value={CUSTOM_CATEGORY}>Custom category…</option>
                </select>
              </label>
              {form.category === CUSTOM_CATEGORY && (
                <Input
                  label="Custom category"
                  name="customCategory"
                  value={form.customCategory}
                  onChange={(e) => setField('customCategory', e.target.value)}
                  required
                  maxLength={40}
                  placeholder="e.g. CULTURE"
                />
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Commission rate (%)"
                name="commissionPercent"
                type="number"
                min={2}
                max={8}
                step={0.1}
                value={form.commissionPercent}
                onChange={(e) => setField('commissionPercent', e.target.value)}
                required
                hint="Applied to total pool; allowed 2–8%."
              />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="Min bet (gold)"
                  name="minBet"
                  type="number"
                  min={1}
                  step={1}
                  value={form.minBet}
                  onChange={(e) => setField('minBet', e.target.value)}
                  placeholder={String(config.defaultMinBet)}
                />
                <Input
                  label="Max bet (gold)"
                  name="maxBet"
                  type="number"
                  min={1}
                  step={1}
                  value={form.maxBet}
                  onChange={(e) => setField('maxBet', e.target.value)}
                  placeholder={String(config.defaultMaxBet)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Per-player max stake"
                name="maxTotalStakePerUser"
                type="number"
                min={1}
                step={1}
                value={form.maxTotalStakePerUser}
                onChange={(e) => setField('maxTotalStakePerUser', e.target.value)}
                placeholder="Optional"
              />
              <Input
                label="Maximum total pool"
                name="maxTotalPool"
                type="number"
                min={1}
                step={1}
                value={form.maxTotalPool}
                onChange={(e) => setField('maxTotalPool', e.target.value)}
                placeholder="Optional"
              />
            </div>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                YES resolution criteria
              </span>
              <textarea
                className={fieldClass}
                rows={3}
                value={form.yesCriteria}
                onChange={(e) => setField('yesCriteria', e.target.value)}
                required
                minLength={4}
                maxLength={1500}
                placeholder="Objective condition under which the event resolves YES."
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                NO resolution criteria
              </span>
              <textarea
                className={fieldClass}
                rows={3}
                value={form.noCriteria}
                onChange={(e) => setField('noCriteria', e.target.value)}
                required
                minLength={4}
                maxLength={1500}
                placeholder="Objective condition under which the event resolves NO."
              />
            </label>
            <Input
              label="Resolution source"
              name="resolutionSource"
              value={form.resolutionSource}
              onChange={(e) => setField('resolutionSource', e.target.value)}
              required
              minLength={4}
              maxLength={500}
              placeholder="Official announcement, record, or data source"
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Betting opens"
                name="opensAt"
                type="datetime-local"
                value={form.opensAt}
                onChange={(e) => setField('opensAt', e.target.value)}
                required
              />
              <Input
                label="Betting closes"
                name="closesAt"
                type="datetime-local"
                value={form.closesAt}
                onChange={(e) => setField('closesAt', e.target.value)}
                required
              />
              <Input
                label="Resolution deadline"
                name="resolutionDeadline"
                type="datetime-local"
                value={form.resolutionDeadline}
                onChange={(e) => setField('resolutionDeadline', e.target.value)}
                required
              />
            </div>
            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-3 text-xs leading-relaxed text-[color:var(--text-muted)]">
              Every create, edit, publish, pause, resume, close, resolve, settle and void action is recorded in
              the prediction admin action log and the global audit log.
            </div>
            <Button type="submit" loading={saving}>
              Create draft event
            </Button>
          </div>
        </form>
      </Card>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[color:var(--text)]">Event register</h2>
            <p className="mt-1 text-xs text-[color:var(--text-muted)]">
              {events.length} event{events.length === 1 ? '' : 's'} · pools, commission, participation,
              settlement and audit history.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs font-semibold text-[color:var(--accent)]"
          >
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {['ALL', 'DRAFT', 'OPEN', 'PAUSED', 'CLOSED', 'RESOLVING', 'SETTLED', 'VOID'].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                statusFilter === status
                  ? 'border-[rgb(var(--accent-rgb)/0.4)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]'
                  : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]'
              }`}
            >
              {status} · {statusCounts[status] ?? 0}
            </button>
          ))}
        </div>

        {loading && events.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">Loading prediction events…</p>
        ) : shownEvents.length === 0 ? (
          <Card className="p-6 text-sm text-[color:var(--text-muted)]">No prediction events in this view.</Card>
        ) : (
          <div className="space-y-4">
            {shownEvents.map((event) => {
              const resolveForm = resolveForms[event.id] ?? { side: 'YES' as const, notes: '' };
              const canEdit =
                !event.firstBetAt && ['DRAFT', 'OPEN', 'PAUSED'].includes(event.status);
              return (
                <Card key={event.id} className="space-y-4 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--accent)]">
                        {event.category} · {event.id.slice(-8).toUpperCase()}
                      </p>
                      <h3 className="mt-1 text-base font-bold text-[color:var(--text)]">{event.title}</h3>
                      <p className="mt-1 line-clamp-2 text-xs text-[color:var(--text-muted)]">
                        {event.description}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusVariant(event.status)}>{event.status}</Badge>
                      {event.firstBetAt && (
                        <Badge variant="info">Rules locked · bets accepted</Badge>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => void openDetail(event.id)}>
                        View bets & audit
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-2 text-[11px] sm:grid-cols-4">
                    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-2.5">
                      <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Total pool</p>
                      <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                        {gold(event.pools.total)} gold
                      </p>
                      <p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">
                        YES {gold(event.pools.yes)} · NO {gold(event.pools.no)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-2.5">
                      <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Commission</p>
                      <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                        {Number((event.commissionRate * 100).toFixed(2))}%
                      </p>
                      <p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">
                        Fee now {gold(event.breakdown.houseFee)} gold · distributable{' '}
                        {gold(event.breakdown.distributablePool)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-2.5">
                      <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">
                        Participation
                      </p>
                      <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                        {event.participantCount} player{event.participantCount === 1 ? '' : 's'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">
                        {event.betCount} bet{event.betCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-2.5">
                      <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Deadlines</p>
                      <p className="mt-0.5 text-[10px] text-[color:var(--text)]">
                        Opens {fmtDate(event.opensAt)}
                      </p>
                      <p className="text-[10px] text-[color:var(--text)]">Closes {fmtDate(event.closesAt)}</p>
                      <p className="text-[10px] text-[color:var(--text)]">
                        Resolve by {fmtDate(event.resolutionDeadline)}
                      </p>
                    </div>
                  </div>

                  {event.settlement && (
                    <div className="rounded-xl border border-[rgb(var(--accent-rgb)/0.28)] bg-[rgb(var(--accent-rgb)/0.06)] p-3 text-[11px]">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--accent)]">
                        Settlement history
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[color:var(--text-muted)]">
                        <span>
                          Outcome <strong className="text-[color:var(--text)]">{event.settlement.outcome}</strong>
                        </span>
                        <span>
                          Total pool <strong className="tabular-nums text-[color:var(--text)]">{gold(event.settlement.totalPool)}</strong>
                        </span>
                        <span>
                          Commission <strong className="tabular-nums text-[color:var(--text)]">{gold(event.settlement.houseFee)}</strong>
                        </span>
                        <span>
                          Paid out <strong className="tabular-nums text-[color:var(--text)]">{gold(event.settlement.paidOutTotal)}</strong>
                        </span>
                        <span>
                          Refunded <strong className="tabular-nums text-[color:var(--text)]">{gold(event.settlement.refundedTotal)}</strong>
                        </span>
                        <span>Settled {fmtDate(event.settlement.createdAt)}</span>
                      </div>
                    </div>
                  )}

                  {event.status === 'VOID' && event.voidReason && (
                    <p className="text-xs text-[color:var(--danger)]">Void reason: {event.voidReason}</p>
                  )}
                  {event.status === 'RESOLVING' && (
                    <div className="rounded-xl border border-[rgb(var(--warning-rgb)/0.3)] bg-[rgb(var(--warning-rgb)/0.07)] p-3 text-xs text-[color:var(--warning)]">
                      Declared outcome: <strong>{event.winningSide}</strong>
                      {event.resolutionNotes ? ` · Notes: ${event.resolutionNotes}` : ''}. Review pools and
                      finalize settlement to pay winners or void to refund everyone.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {event.status === 'DRAFT' && (
                      <>
                        <Button
                          size="sm"
                          disabled={saving}
                          onClick={() => void runAction(event.id, { action: 'PUBLISH' })}
                        >
                          Publish
                        </Button>
                        <Button size="sm" variant="secondary" disabled={saving} onClick={() => openEdit(event)}>
                          Edit draft
                        </Button>
                      </>
                    )}
                    {event.status === 'OPEN' && (
                      <>
                        <Button
                          size="sm"
                          variant="warning"
                          disabled={saving}
                          onClick={() => void runAction(event.id, { action: 'PAUSE' })}
                        >
                          Pause
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={saving}
                          onClick={() => void runAction(event.id, { action: 'CLOSE' })}
                        >
                          Close betting
                        </Button>
                        {canEdit && (
                          <Button size="sm" variant="ghost" disabled={saving} onClick={() => openEdit(event)}>
                            Edit
                          </Button>
                        )}
                      </>
                    )}
                    {event.status === 'PAUSED' && (
                      <>
                        <Button
                          size="sm"
                          disabled={saving}
                          onClick={() => void runAction(event.id, { action: 'RESUME' })}
                        >
                          Resume
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={saving}
                          onClick={() => void runAction(event.id, { action: 'CLOSE' })}
                        >
                          Close betting
                        </Button>
                        {canEdit && (
                          <Button size="sm" variant="ghost" disabled={saving} onClick={() => openEdit(event)}>
                            Edit
                          </Button>
                        )}
                      </>
                    )}
                    {['DRAFT', 'OPEN', 'PAUSED', 'CLOSED', 'RESOLVING'].includes(event.status) && (
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={saving}
                        onClick={() => {
                          setVoidTarget(event);
                          setVoidReason('');
                        }}
                      >
                        Void & refund
                      </Button>
                    )}
                    {event.status === 'OPEN' && event.firstBetAt && (
                      <span className="text-[10px] text-[color:var(--text-muted)]">
                        Event details are locked after the first accepted bet.
                      </span>
                    )}
                  </div>

                  {event.status === 'CLOSED' && (
                    <div className="space-y-2 rounded-xl border border-[color:var(--border)] p-3">
                      <p className="text-xs font-semibold text-[color:var(--text)]">Resolve event</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Winning side"
                          value={resolveForm.side}
                          onChange={(e) =>
                            setResolveForms((current) => ({
                              ...current,
                              [event.id]: { ...resolveForm, side: e.target.value as 'YES' | 'NO' },
                            }))
                          }
                          className={`${fieldClass} max-w-[10rem]`}
                        >
                          <option value="YES">YES wins</option>
                          <option value="NO">NO wins</option>
                        </select>
                        <input
                          aria-label="Resolution notes"
                          value={resolveForm.notes}
                          onChange={(e) =>
                            setResolveForms((current) => ({
                              ...current,
                              [event.id]: { ...resolveForm, notes: e.target.value },
                            }))
                          }
                          placeholder="Objective evidence referencing the resolution source"
                          className={`${fieldClass} min-w-[16rem] flex-1`}
                        />
                        <Button
                          size="sm"
                          loading={saving}
                          disabled={resolveForm.notes.trim().length < 4}
                          onClick={() =>
                            void runAction(event.id, {
                              action: 'RESOLVE',
                              winningSide: resolveForm.side,
                              notes: resolveForm.notes.trim(),
                            })
                          }
                        >
                          Begin resolution
                        </Button>
                      </div>
                      <p className="text-[10px] text-[color:var(--text-muted)]">
                        Resolution deadline: {fmtDate(event.resolutionDeadline)}. After the deadline only voiding
                        (full refunds, no fee) is allowed. Settling requires a second explicit confirmation.
                      </p>
                    </div>
                  )}

                  {event.status === 'RESOLVING' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() => setSettleTarget(event)}
                      >
                        Finalize & settle
                      </Button>
                      <span className="text-[10px] text-[color:var(--text-muted)]">
                        Settlement is atomic: winning stakes share the pool after commission, or all stakes are
                        refunded if no one picked {event.winningSide ?? 'the winning side'}.
                      </span>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Edit event modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (!saving) setEditing(null);
        }}
        title="Edit draft event"
        className="max-h-[85vh] max-w-2xl overflow-y-auto"
      >
        {editing && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Title"
                name="edit-title"
                value={editForm.title}
                onChange={(e) => setEditField('title', e.target.value)}
              />
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                  Category
                </span>
                <select
                  className={fieldClass}
                  value={editForm.category}
                  onChange={(e) => setEditField('category', e.target.value)}
                >
                  {categoryOptions.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                  <option value={CUSTOM_CATEGORY}>Custom category…</option>
                </select>
              </label>
            </div>
            {editForm.category === CUSTOM_CATEGORY && (
              <Input
                label="Custom category"
                name="edit-custom-category"
                value={editForm.customCategory}
                onChange={(e) => setEditField('customCategory', e.target.value)}
              />
            )}
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                Description
              </span>
              <textarea
                className={fieldClass}
                rows={2}
                value={editForm.description}
                onChange={(e) => setEditField('description', e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                  YES criteria
                </span>
                <textarea
                  className={fieldClass}
                  rows={2}
                  value={editForm.yesCriteria}
                  onChange={(e) => setEditField('yesCriteria', e.target.value)}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                  NO criteria
                </span>
                <textarea
                  className={fieldClass}
                  rows={2}
                  value={editForm.noCriteria}
                  onChange={(e) => setEditField('noCriteria', e.target.value)}
                />
              </label>
            </div>
            <Input
              label="Resolution source"
              name="edit-resolution-source"
              value={editForm.resolutionSource}
              onChange={(e) => setEditField('resolutionSource', e.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Betting opens"
                name="edit-opens"
                type="datetime-local"
                value={editForm.opensAt}
                onChange={(e) => setEditField('opensAt', e.target.value)}
              />
              <Input
                label="Betting closes"
                name="edit-closes"
                type="datetime-local"
                value={editForm.closesAt}
                onChange={(e) => setEditField('closesAt', e.target.value)}
              />
              <Input
                label="Resolution deadline"
                name="edit-deadline"
                type="datetime-local"
                value={editForm.resolutionDeadline}
                onChange={(e) => setEditField('resolutionDeadline', e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Commission (%)"
                name="edit-commission"
                type="number"
                min={2}
                max={8}
                step={0.1}
                value={editForm.commissionPercent}
                onChange={(e) => setEditField('commissionPercent', e.target.value)}
              />
              <Input
                label="Min bet"
                name="edit-min"
                type="number"
                min={1}
                value={editForm.minBet}
                onChange={(e) => setEditField('minBet', e.target.value)}
              />
              <Input
                label="Max bet"
                name="edit-max"
                type="number"
                min={1}
                value={editForm.maxBet}
                onChange={(e) => setEditField('maxBet', e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Per-player max stake"
                name="edit-per-user"
                type="number"
                min={1}
                value={editForm.maxTotalStakePerUser}
                onChange={(e) => setEditField('maxTotalStakePerUser', e.target.value)}
              />
              <Input
                label="Maximum total pool"
                name="edit-max-pool"
                type="number"
                min={1}
                value={editForm.maxTotalPool}
                onChange={(e) => setEditField('maxTotalPool', e.target.value)}
              />
            </div>
            <p className="rounded-lg border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.4)] p-2.5 text-[10px] text-[color:var(--text-muted)]">
              Editing is available only before the first accepted bet. Every edit records before/after values
              in the audit log.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button loading={saving} onClick={() => void saveEdit()}>
                Save changes
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Void confirmation modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => {
          if (!saving) setVoidTarget(null);
        }}
        title="Void event and refund all stakes?"
      >
        {voidTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[color:var(--text-muted)]">
              Voiding <strong className="text-[color:var(--text)]">{voidTarget.title}</strong> refunds every
              accepted stake in full with <strong className="text-[color:var(--text)]">zero commission</strong>.
              This action is atomic, recorded in the audit log, and cannot be undone.
            </p>
            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-3 text-xs">
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Stakes to refund</span>
                <span className="font-bold tabular-nums text-[color:var(--text)]">
                  {gold(voidTarget.pools.total)} gold
                </span>
              </p>
              <p className="mt-1 flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Players affected</span>
                <span className="tabular-nums text-[color:var(--text)]">{voidTarget.participantCount}</span>
              </p>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                Void reason
              </span>
              <textarea
                className={fieldClass}
                rows={2}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Explain why this event is being voided"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={() => setVoidTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={saving}
                disabled={voidReason.trim().length < 4}
                onClick={() => void confirmVoid()}
              >
                Void & refund {gold(voidTarget.pools.total)} gold
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Settle confirmation modal */}
      <Modal
        open={Boolean(settleTarget)}
        onClose={() => {
          if (!saving) setSettleTarget(null);
        }}
        title="Finalize settlement?"
      >
        {settleTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[color:var(--text-muted)]">
              Settle <strong className="text-[color:var(--text)]">{settleTarget.title}</strong> with declared
              outcome <strong className="text-[color:var(--text)]">{settleTarget.winningSide}</strong>.
            </p>
            <div className="space-y-1.5 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-3 text-xs">
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Total pool</span>
                <span className="tabular-nums text-[color:var(--text)]">{gold(settleTarget.pools.total)} gold</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">
                  Commission ({Number((settleTarget.commissionRate * 100).toFixed(2))}%)
                </span>
                <span className="tabular-nums text-[color:var(--text)]">
                  {gold(settleTarget.breakdown.houseFee)} gold
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Distributable to winners</span>
                <span className="tabular-nums text-[color:var(--text)]">
                  {gold(settleTarget.breakdown.distributablePool)} gold
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">
                  Stake on {settleTarget.winningSide}
                </span>
                <span className="tabular-nums text-[color:var(--text)]">
                  {gold(
                    settleTarget.winningSide === 'YES' ? settleTarget.pools.yes : settleTarget.pools.no,
                  )}{' '}
                  gold
                </span>
              </p>
            </div>
            <p className="text-[11px] leading-relaxed text-[color:var(--text-muted)]">
              Payouts are calculated proportionally with whole-gold largest-remainder rounding. Each winning bet
              is paid exactly once with duplicate-payout protection. If no one staked on{' '}
              {settleTarget.winningSide}, all stakes are refunded with zero commission.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={() => setSettleTarget(null)}>
                Cancel
              </Button>
              <Button loading={saving} onClick={() => void confirmSettle()}>
                Confirm settlement
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Event detail modal */}
      <Modal
        open={Boolean(detail) || detailLoading}
        onClose={() => {
          if (!saving) setDetail(null);
        }}
        title={detail ? detail.title : 'Event details'}
        className="max-h-[85vh] max-w-3xl overflow-y-auto"
      >
        {detailLoading && !detail ? (
          <p className="text-sm text-[color:var(--text-muted)]">Loading event details…</p>
        ) : detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant(detail.status)}>{detail.status}</Badge>
              <Badge variant="info">{detail.category}</Badge>
              <span className="text-[10px] text-[color:var(--text-muted)]">
                Commission {Number((detail.commissionRate * 100).toFixed(2))}%
              </span>
            </div>
            <div className="grid gap-2 text-[11px] sm:grid-cols-3">
              <div className="rounded-xl border border-[color:var(--border)] p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Pools</p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                  {gold(detail.pools.total)} gold total
                </p>
                <p className="text-[10px] text-[color:var(--text-muted)]">
                  YES {gold(detail.pools.yes)} · NO {gold(detail.pools.no)}
                </p>
              </div>
              <div className="rounded-xl border border-[color:var(--border)] p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Commission</p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                  Fee {gold(detail.breakdown.houseFee)} gold
                </p>
                <p className="text-[10px] text-[color:var(--text-muted)]">
                  Distributable {gold(detail.breakdown.distributablePool)} gold
                </p>
              </div>
              <div className="rounded-xl border border-[color:var(--border)] p-2.5">
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">
                  Participation
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                  {detail.participantCount} players · {detail.betCount} bets
                </p>
                <p className="text-[10px] text-[color:var(--text-muted)]">
                  Active bets: {detail.betTotals.activeCount}
                </p>
              </div>
            </div>

            <div className="space-y-1 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-3 text-[11px] text-[color:var(--text-muted)]">
              <p>
                <span className="font-semibold text-[color:var(--text)]">YES criteria: </span>
                {detail.yesCriteria}
              </p>
              <p>
                <span className="font-semibold text-[color:var(--text)]">NO criteria: </span>
                {detail.noCriteria}
              </p>
              <p>
                <span className="font-semibold text-[color:var(--text)]">Resolution source: </span>
                {detail.resolutionSource}
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold text-[color:var(--text)]">Bets</h3>
              {detail.bets.length === 0 ? (
                <p className="text-xs text-[color:var(--text-muted)]">No bets have been placed on this event.</p>
              ) : (
                <div className="max-h-64 overflow-auto rounded-xl border border-[color:var(--border)]">
                  <table className="w-full min-w-[560px] text-left text-[10px]">
                    <thead className="sticky top-0 bg-[color:var(--bg-secondary)] text-[color:var(--text-muted)]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Player</th>
                        <th className="px-3 py-2 font-semibold">Side</th>
                        <th className="px-3 py-2 text-right font-semibold">Stake</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 text-right font-semibold">Payout</th>
                        <th className="px-3 py-2 font-semibold">Placed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.bets.map((bet) => (
                        <tr key={bet.id} className="border-t border-[color:var(--border)]">
                          <td className="px-3 py-2 text-[color:var(--text)]">{bet.username}</td>
                          <td className="px-3 py-2">
                            <Badge variant={bet.side === 'YES' ? 'success' : 'danger'}>{bet.side}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-[color:var(--text)]">
                            {gold(bet.amount)}
                          </td>
                          <td className="px-3 py-2 text-[color:var(--text-muted)]">{bet.status}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-[color:var(--text)]">
                            {bet.status === 'ACTIVE' ? '—' : gold(bet.payout)}
                          </td>
                          <td className="px-3 py-2 text-[color:var(--text-muted)]">
                            {new Date(bet.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold text-[color:var(--text)]">
                Admin action history · settlement audit
              </h3>
              {detail.adminActions.length === 0 ? (
                <p className="text-xs text-[color:var(--text-muted)]">No admin actions recorded yet.</p>
              ) : (
                <ul className="max-h-56 space-y-2 overflow-auto rounded-xl border border-[color:var(--border)] p-3">
                  {detail.adminActions.map((action) => (
                    <li key={action.id} className="border-b border-[color:var(--border)] pb-2 last:border-b-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={actionVariant(action.action)}>{action.action}</Badge>
                        <span className="text-[10px] text-[color:var(--text-muted)]">
                          {action.adminUsername ?? 'System'} · {new Date(action.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {action.details !== null && action.details !== undefined && (
                        <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[rgb(var(--surface-rgb)/0.4)] p-2 text-[9px] text-[color:var(--text-muted)]">
                          {JSON.stringify(action.details, null, 2)}
                        </pre>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
