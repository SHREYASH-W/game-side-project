'use client';

import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { Search, ShieldCheck, UserCheck, UserX } from '@/components/ui/Icons';

interface Administrator {
  id: string;
  username: string;
  email: string;
  role: 'OWNER' | 'ADMIN';
  status: string;
  appointmentDate: string;
  promotedAt: string | null;
  promotedById: string | null;
  lastLoginAt: string | null;
  adminActionCount: number;
  recentAdminActionCount: number;
  lastAdminActionAt: string | null;
}

interface PlayerCandidate {
  id: string;
  username: string;
  email: string;
  status: string;
  createdAt: string;
  balance: number;
}

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString() : 'Never';

export function AdministratorManagementClient({ ownerId }: { ownerId: string }) {
  const { error: toastError, success: toastSuccess } = useToast();
  const [administrators, setAdministrators] = useState<Administrator[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<PlayerCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [promoteTarget, setPromoteTarget] = useState<PlayerCandidate | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Administrator | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/administrators', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not load administrators.');
      setAdministrators(data.administrators ?? []);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not load administrators.');
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runSearch(event?: React.FormEvent) {
    event?.preventDefault();
    const term = search.trim();
    if (!term) {
      setCandidates([]);
      setSearched(false);
      return;
    }
    setSearching(true);
    try {
      const response = await fetch(`/api/admin/administrators/candidates?search=${encodeURIComponent(term)}`, {
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Search failed.');
      setCandidates(data.players ?? []);
      setSearched(true);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  }

  async function promote() {
    if (!promoteTarget || busy) return;
    setBusy(true);
    try {
      const response = await fetch('/api/admin/administrators/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: promoteTarget.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Promotion failed.');
      toastSuccess(`${promoteTarget.username} is now an administrator.`);
      setPromoteTarget(null);
      setCandidates((current) => current.filter((item) => item.id !== promoteTarget.id));
      await load();
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Promotion failed.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!revokeTarget || busy) return;
    setBusy(true);
    try {
      const response = await fetch('/api/admin/administrators/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: revokeTarget.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Revocation failed.');
      toastSuccess(`${revokeTarget.username} is now a player.`);
      setRevokeTarget(null);
      await load();
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Revocation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[color:var(--accent)]">
          Owner only
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)]">
          ADMINISTRATOR MANAGEMENT
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[color:var(--text-muted)]">
          Promote players to administrators and revoke administrator access. Only the protected
          owner account can manage administrator roles.
        </p>
      </div>

      <Card className="space-y-0 overflow-hidden p-0">
        <div className="border-b border-[color:var(--border)] px-5 py-4">
          <h2 className="text-base font-bold text-[color:var(--text)]">Current administrators</h2>
          <p className="mt-1 text-xs text-[color:var(--text-muted)]">
            The owner account is protected and cannot be demoted.
          </p>
        </div>

        {loading ? (
          <p className="p-6 text-sm text-[color:var(--text-muted)]">Loading administrators…</p>
        ) : administrators.length === 0 ? (
          <p className="p-6 text-sm text-[color:var(--text-muted)]">No administrators found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="bg-[rgb(var(--surface-rgb)/0.4)] text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Administrator</th>
                  <th className="px-4 py-3 font-semibold">Account ID</th>
                  <th className="px-4 py-3 font-semibold">Appointment</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Last login</th>
                  <th className="px-4 py-3 font-semibold">Activity</th>
                  <th className="px-5 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {administrators.map((admin) => (
                  <tr key={admin.id} className="border-t border-[color:var(--border)]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={15} className="text-[color:var(--accent)]" />
                        <span className="font-semibold text-[color:var(--text)]">{admin.username}</span>
                        <Badge variant={admin.role === 'OWNER' ? 'gold' : 'success'}>{admin.role}</Badge>
                      </div>
                      <p className="mt-1 text-[10px] text-[color:var(--text-muted)]">{admin.email}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[10px] text-[color:var(--text-muted)]">{admin.id}</td>
                    <td className="px-4 py-3.5 text-[color:var(--text-muted)]">{formatDate(admin.appointmentDate)}</td>
                    <td className="px-4 py-3.5">
                      <Badge variant={admin.status === 'APPROVED' ? 'success' : 'warning'}>{admin.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5 text-[color:var(--text-muted)]">{formatDate(admin.lastLoginAt)}</td>
                    <td className="px-4 py-3.5 text-[color:var(--text-muted)]">
                      <p>{admin.adminActionCount} logged action{admin.adminActionCount === 1 ? '' : 's'}</p>
                      <p className="mt-0.5 text-[10px]">
                        {admin.recentAdminActionCount} in 30 days
                        {admin.lastAdminActionAt ? ` · last ${formatDate(admin.lastAdminActionAt)}` : ''}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {admin.role === 'OWNER' || admin.id === ownerId ? (
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                          Protected
                        </span>
                      ) : (
                        <Button size="sm" variant="danger" onClick={() => setRevokeTarget(admin)}>
                          <UserX size={13} /> Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-base font-bold text-[color:var(--text)]">Promote player</h2>
          <p className="mt-1 text-xs text-[color:var(--text-muted)]">
            Search existing players by username and appoint them as an administrator.
          </p>
        </div>
        <form onSubmit={(e) => void runSearch(e)} className="flex flex-col gap-2 sm:flex-row">
          <div className="flex-1">
            <Input
              label="Player username"
              name="administrator-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by username…"
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" loading={searching}>
              <Search size={14} /> Search
            </Button>
          </div>
        </form>

        {searched && candidates.length === 0 && (
          <p className="text-xs text-[color:var(--text-muted)]">No matching players found.</p>
        )}

        {candidates.length > 0 && (
          <ul className="divide-y divide-[color:var(--border)] rounded-xl border border-[color:var(--border)]">
            {candidates.map((player) => (
              <li key={player.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-[color:var(--text)]">{player.username}</p>
                  <p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">
                    {player.email} · {player.status} · {player.balance.toLocaleString('en-US')} gold
                  </p>
                </div>
                <Button size="sm" onClick={() => setPromoteTarget(player)}>
                  <UserCheck size={13} /> Promote
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={Boolean(promoteTarget)}
        onClose={() => setPromoteTarget(null)}
        title="Promote to administrator?"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[color:var(--text-muted)]">
            <span className="font-semibold text-[color:var(--text)]">{promoteTarget?.username}</span>{' '}
            will become an <span className="font-semibold text-[color:var(--accent)]">ADMIN</span> and gain
            access to the administrator dashboard:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-[color:var(--text-muted)]">
            <li>Manage players, approvals, gold adjustments, suspensions and bans</li>
            <li>Manage game configurations, betting limits and prediction events</li>
            <li>View financial analytics, transactions and the audit log</li>
            <li className="font-semibold text-[color:var(--danger)]">
              Administrators can never promote or revoke administrators or change the owner account
            </li>
          </ul>
          <p className="rounded-lg border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.4)] p-3 text-xs text-[color:var(--text-muted)]">
            The promotion is applied atomically on the server, recorded in the audit log, and the user is
            notified.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPromoteTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void promote()} loading={busy}>
              Confirm promotion
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Remove administrator access?"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[color:var(--text-muted)]">
            <span className="font-semibold text-[color:var(--text)]">{revokeTarget?.username}</span>{' '}
            will return to the <span className="font-semibold text-[color:var(--accent)]">PLAYER</span>{' '}
            role and immediately lose access to all administrator pages and APIs.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-[color:var(--text-muted)]">
            <li>Their player data and gold balance remain untouched</li>
            <li>Their previous administrator activity remains in the audit log</li>
            <li>The user receives a notification about the change</li>
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRevokeTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void revoke()} loading={busy}>
              Confirm revocation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
