'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Coins, Lock, ShieldCheck, TrendingUp } from '@/components/ui/Icons';
import { useBalance } from '@/hooks/use-balance';

type Outcome = { id: string; label: string; probability: number | null; bids: Array<{ price: number; quantity: number }>; asks: Array<{ price: number; quantity: number }> };
type MarketState = {
  balance: number;
  market: { id: string; question: string; description: string; category: string; status: string; isEnabled: boolean; resolutionSource: string; resolutionCriteria: string; resolutionEvidence: string | null; closesAt: string; resolutionDeadline: string; disputeEndsAt: string | null; collateral: number; tradingFeeRate: number; minPrice: number; maxPrice: number; outcomes: Outcome[] };
  positions: Array<{ outcomeId: string; outcome: string; quantity: number; reservedQuantity: number; availableQuantity: number; potentialValue: number }>;
  orders: Array<{ id: string; outcomeId: string; side: string; orderType: string; limitPrice: number; quantity: number; remaining: number; reservedGold: number; createdAt: string }>;
  recentTrades: Array<{ id: string; outcome: string; price: number; quantity: number; fee: number; buyer: string; seller: string; createdAt: string }>;
  volume: number;
};

const gold = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('en-US');

export function PredictionMarketClient({ marketId, initialBalance }: { marketId: string; initialBalance: number }) {
  const { balance, setBalance, refetch } = useBalance(initialBalance);
  const [data, setData] = useState<MarketState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [outcomeId, setOutcomeId] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'LIMIT' | 'MARKET'>('LIMIT');
  const [price, setPrice] = useState('50');
  const [quantity, setQuantity] = useState('1');
  const [setCount, setSetCount] = useState('1');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/games/prediction/markets/${marketId}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Market is unavailable.');
      setData(result as MarketState);
      if (typeof result.balance === 'number') setBalance(result.balance);
      if (!outcomeId && result.market?.outcomes?.[0]) setOutcomeId(result.market.outcomes[0].id);
      setError('');
    } catch (err) { if (err instanceof Error) setError(err.message); }
    finally { setLoading(false); }
  }, [marketId, outcomeId, setBalance]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(poll);
  }, [refresh]);

  const selectedOutcome = data?.market.outcomes.find((outcome) => outcome.id === outcomeId) ?? data?.market.outcomes[0];
  const canTrade = data?.market.isEnabled === true && data.market.status === 'OPEN';
  const myPosition = data?.positions.find((position) => position.outcomeId === selectedOutcome?.id);
  const feeRate = data?.market.tradingFeeRate ?? 0.01;
  const estimatedReserve = useMemo(() => {
    const count = Number(quantity);
    const limit = orderType === 'MARKET'
      ? (side === 'BUY' ? Math.floor((data?.market.maxPrice ?? 0.99) * 100) : Math.ceil((data?.market.minPrice ?? 0.01) * 100))
      : Number(price);
    if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(limit) || limit < 1) return 0;
    return side === 'BUY' ? count * (limit + Math.ceil(limit * feeRate)) : 0;
  }, [quantity, price, orderType, side, feeRate, data?.market.maxPrice, data?.market.minPrice]);

  async function submitOrder() {
    if (!selectedOutcome || !data || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/games/prediction/markets/${marketId}/orders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcomeId: selectedOutcome.id, side, orderType, price: Number(price), quantity: Number(quantity), idempotencyKey: `pred:${crypto.randomUUID()}` }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Order was rejected.');
      setBalance(result.balance);
      setNotice(`${result.matchedQuantity} contract(s) matched · ${result.remaining} remaining.`);
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Order was rejected.'); void refetch(); }
    finally { setBusy(false); }
  }

  async function completeSet(action: 'MINT' | 'REDEEM') {
    const count = Number(setCount);
    if (!Number.isSafeInteger(count) || count <= 0 || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/games/prediction/markets/${marketId}/complete-set`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, quantity: count, idempotencyKey: `set:${crypto.randomUUID()}` }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Complete-set action was rejected.');
      setBalance(result.balance);
      setNotice(action === 'MINT' ? `${count} complete set(s) minted. ${count * 100} gold is locked as collateral.` : `${count} complete set(s) redeemed.`);
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Complete-set action was rejected.'); void refetch(); }
    finally { setBusy(false); }
  }

  async function cancelOrder(orderId: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/games/prediction/markets/${marketId}/orders/${orderId}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Order could not be cancelled.');
      if (typeof result.balance === 'number') setBalance(result.balance);
      setNotice('Order cancelled and unused reserve released.');
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Order could not be cancelled.'); }
    finally { setBusy(false); }
  }

  if (loading && !data) return <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-8 text-sm text-[color:var(--text-muted)]">Loading market book…</div>;
  if (!data) return <Card className="p-8 text-sm text-[color:var(--text-muted)]">{error || 'Market not found.'}</Card>;

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[radial-gradient(ellipse_at_85%_0%,rgb(var(--accent-secondary-rgb)/0.16),transparent_35%),linear-gradient(135deg,rgb(var(--bg-secondary-rgb)/0.96),rgb(var(--bg-rgb)/0.9))] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-5"><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">{data.market.category.replace('_', ' ')} · {data.market.status}</p><h1 className="mt-2 max-w-4xl text-2xl font-extrabold leading-tight tracking-tight text-[color:var(--text)] sm:text-3xl">{data.market.question}</h1><p className="mt-3 max-w-3xl text-sm leading-relaxed text-[color:var(--text-muted)]">{data.market.description}</p></div><div className="flex items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.28)] bg-black/20 px-4 py-2.5"><Coins size={15} className="text-[color:var(--accent)]"/><span className="text-sm font-bold tabular-nums text-[color:var(--text)]">{gold(balance)} gold</span></div></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3"><p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Trading closes</p><p className="mt-1 text-xs font-semibold text-[color:var(--text)]">{new Date(data.market.closesAt).toLocaleString()}</p></div><div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3"><p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Collateral locked</p><p className="mt-1 text-xs font-semibold tabular-nums text-[color:var(--text)]">{gold(data.market.collateral)} gold</p></div><div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3"><p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Matched volume</p><p className="mt-1 text-xs font-semibold tabular-nums text-[color:var(--text)]">{gold(data.volume)} gold</p></div></div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">{notice}</div>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(20rem,0.85fr)]">
        <div className="space-y-4">
          <Card className="p-4 sm:p-5"><div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--accent)]">Order book</p><h2 className="mt-1 text-base font-bold text-[color:var(--text)]">Market-implied probability</h2></div><span className="flex items-center gap-1.5 text-[10px] text-[color:var(--text-muted)]"><TrendingUp size={13}/> From actual prices</span></div>
            <div className="space-y-3">{data.market.outcomes.map((outcome) => <div key={outcome.id} className={clsx('rounded-2xl border p-3.5 transition', outcome.id === selectedOutcome?.id ? 'border-[rgb(var(--accent-rgb)/0.35)] bg-[rgb(var(--accent-rgb)/0.04)]' : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.32)]')}>
              <button type="button" onClick={() => setOutcomeId(outcome.id)} className="flex w-full items-center justify-between gap-3 text-left"><span className="min-w-0 truncate text-sm font-bold text-[color:var(--text)]">{outcome.label}</span><span className="shrink-0 text-xl font-extrabold tabular-nums text-[color:var(--accent)]">{outcome.probability === null ? '—' : `${(outcome.probability * 100).toFixed(1)}%`}</span></button>
              <div className="mt-3 grid gap-3 sm:grid-cols-2"><div><p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.15em] text-[color:var(--success)]">Bids · buy</p>{outcome.bids.length ? outcome.bids.slice(0, 4).map((level, i) => <div key={`${level.price}-${i}`} className="flex justify-between border-b border-[color:var(--border)] py-1 text-[10px]"><span className="font-semibold tabular-nums text-[color:var(--success)]">{level.price}%</span><span className="tabular-nums text-[color:var(--text-muted)]">{level.quantity} contracts</span></div>) : <p className="py-1 text-[10px] text-[color:var(--text-muted)]">No open bids</p>}</div><div><p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.15em] text-[color:var(--danger)]">Asks · sell</p>{outcome.asks.length ? outcome.asks.slice(0, 4).map((level, i) => <div key={`${level.price}-${i}`} className="flex justify-between border-b border-[color:var(--border)] py-1 text-[10px]"><span className="font-semibold tabular-nums text-[color:var(--danger)]">{level.price}%</span><span className="tabular-nums text-[color:var(--text-muted)]">{level.quantity} contracts</span></div>) : <p className="py-1 text-[10px] text-[color:var(--text-muted)]">No open asks</p>}</div></div>
            </div>)}</div>
            <p className="mt-3 text-[10px] leading-relaxed text-[color:var(--text-muted)]">No displayed probability is fabricated. It uses the last matched contract price, or the midpoint of the current best bid and ask when no trade exists.</p>
          </Card>

          <Card className="p-4 sm:p-5"><h2 className="mb-3 text-sm font-bold text-[color:var(--text)]">Your positions</h2>{data.positions.length ? <div className="space-y-2">{data.positions.map((position) => <div key={position.outcomeId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] px-3 py-2.5"><div><p className="text-xs font-semibold text-[color:var(--text)]">{position.outcome}</p><p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">{position.quantity} contracts · {position.reservedQuantity} reserved</p></div><span className="text-xs font-bold tabular-nums text-[color:var(--accent)]">Up to {gold(position.potentialValue)} gold</span></div>)}</div> : <p className="text-xs text-[color:var(--text-muted)]">No positions yet. Mint a complete set or buy contracts from another player.</p>}
            <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[color:var(--border)] pt-4"><label className="min-w-24 flex-1"><span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Complete sets</span><input type="number" min="1" step="1" value={setCount} disabled={!canTrade} onChange={(e) => setSetCount(e.target.value)} className="h-10 w-full rounded-lg border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-xs text-[color:var(--text)] outline-none"/></label><Button size="sm" disabled={!canTrade || busy} loading={busy} onClick={() => void completeSet('MINT')}>Mint · {gold(Number(setCount || 0) * 100)} gold</Button><Button size="sm" variant="secondary" disabled={!canTrade || busy || data.positions.length !== data.market.outcomes.length} onClick={() => void completeSet('REDEEM')}>Redeem set</Button></div>
          </Card>

          <Card className="p-4 sm:p-5"><h2 className="mb-3 text-sm font-bold text-[color:var(--text)]">Recent matched trades</h2>{data.recentTrades.length ? <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-[10px]"><thead className="text-[color:var(--text-muted)]"><tr><th className="pb-2 font-semibold">Outcome</th><th className="pb-2 font-semibold">Price</th><th className="pb-2 font-semibold">Qty</th><th className="pb-2 font-semibold">Buyer / seller</th><th className="pb-2 text-right font-semibold">Time</th></tr></thead><tbody>{data.recentTrades.slice(0, 12).map((trade) => <tr key={trade.id} className="border-t border-[color:var(--border)]"><td className="py-2 font-medium text-[color:var(--text)]">{trade.outcome}</td><td className="py-2 font-bold tabular-nums text-[color:var(--accent)]">{trade.price}%</td><td className="py-2 tabular-nums text-[color:var(--text-muted)]">{trade.quantity}</td><td className="py-2 text-[color:var(--text-muted)]">{trade.buyer} / {trade.seller}</td><td className="py-2 text-right text-[color:var(--text-muted)]">{new Date(trade.createdAt).toLocaleTimeString()}</td></tr>)}</tbody></table></div> : <p className="text-xs text-[color:var(--text-muted)]">No trades have matched yet.</p>}</Card>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24">
          <Card className="space-y-4 p-4 sm:p-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--accent)]">Trading terminal</p><h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">Place an order</h2></div>
            <div className="grid grid-cols-2 gap-2"><button type="button" disabled={!canTrade} onClick={() => setSide('BUY')} className={clsx('rounded-xl border py-2.5 text-xs font-bold transition', side === 'BUY' ? 'border-[rgb(var(--success-rgb)/0.4)] bg-[rgb(var(--success-rgb)/0.1)] text-[color:var(--success)]' : 'border-[color:var(--border)] text-[color:var(--text-muted)]')}>Buy outcome</button><button type="button" disabled={!canTrade} onClick={() => setSide('SELL')} className={clsx('rounded-xl border py-2.5 text-xs font-bold transition', side === 'SELL' ? 'border-[rgb(var(--danger-rgb)/0.4)] bg-[rgb(var(--danger-rgb)/0.1)] text-[color:var(--danger)]' : 'border-[color:var(--border)] text-[color:var(--text-muted)]')}>Sell shares</button></div>
            <label className="block"><span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Outcome</span><select value={selectedOutcome?.id ?? ''} disabled={!canTrade} onChange={(e) => setOutcomeId(e.target.value)} className="h-11 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-xs text-[color:var(--text)]">{data.market.outcomes.map((outcome) => <option key={outcome.id} value={outcome.id}>{outcome.label}</option>)}</select></label>
            <div className="grid grid-cols-2 gap-3"><label className="block"><span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Order type</span><select value={orderType} disabled={!canTrade} onChange={(e) => setOrderType(e.target.value as 'LIMIT' | 'MARKET')} className="h-11 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-xs text-[color:var(--text)]"><option value="LIMIT">Limit</option><option value="MARKET">Market</option></select></label><label className="block"><span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Price · %</span><input type="number" min={Math.ceil(data.market.minPrice * 100)} max={Math.floor(data.market.maxPrice * 100)} value={price} disabled={!canTrade || orderType === 'MARKET'} onChange={(e) => setPrice(e.target.value)} className="h-11 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-xs tabular-nums text-[color:var(--text)] outline-none"/></label></div>
            <label className="block"><span className="mb-1 block text-[9px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Contracts</span><input type="number" min="1" max="10000" step="1" value={quantity} disabled={!canTrade} onChange={(e) => setQuantity(e.target.value)} className="h-11 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-xs tabular-nums text-[color:var(--text)] outline-none"/></label>
            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-3"><p className="flex justify-between text-xs"><span className="text-[color:var(--text-muted)]">Buy reserve</span><span className="font-bold tabular-nums text-[color:var(--text)]">{side === 'BUY' ? `${gold(estimatedReserve)} gold` : 'Shares reserved'}</span></p><p className="mt-1.5 text-[10px] leading-relaxed text-[color:var(--text-muted)]">One contract costs 1–99 gold and redeems for 100 gold if its outcome wins. A complete set locks 100 gold and creates one contract per outcome. Buyer fee {(feeRate * 100).toFixed(2)}%, rounded down to whole gold.</p></div>
            <Button className="w-full" disabled={!canTrade || busy || (side === 'BUY' && estimatedReserve > balance)} loading={busy} onClick={() => void submitOrder()}>{canTrade ? `${side === 'BUY' ? 'Place buy' : 'Place sell'} order` : 'Trading closed'}</Button>
            {data.orders.length > 0 && <div className="border-t border-[color:var(--border)] pt-3"><p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Your open orders</p><div className="space-y-2">{data.orders.map((order) => <div key={order.id} className="flex items-center justify-between gap-2 rounded-lg bg-[rgb(var(--surface-rgb)/0.4)] px-2.5 py-2"><span className="min-w-0 truncate text-[10px] text-[color:var(--text)]">{order.side} · {data.market.outcomes.find((item) => item.id === order.outcomeId)?.label} · {order.remaining}/{order.quantity} @ {order.limitPrice}%</span><button type="button" disabled={busy} onClick={() => void cancelOrder(order.id)} className="shrink-0 text-[9px] font-bold uppercase text-[color:var(--danger)] disabled:opacity-50">Cancel</button></div>)}</div></div>}
          </Card>
          <Card className="space-y-3 p-4 sm:p-5"><div className="flex items-center gap-2"><ShieldCheck size={15} className="text-[color:var(--accent)]"/><h3 className="text-sm font-bold text-[color:var(--text)]">Resolution rules</h3></div><p className="text-xs leading-relaxed text-[color:var(--text-muted)]">{data.market.resolutionCriteria}</p>{data.market.resolutionEvidence && <p className="rounded-lg border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.4)] p-2 text-[10px] leading-relaxed text-[color:var(--text-muted)]"><span className="font-bold uppercase tracking-wider">Resolver evidence · </span>{data.market.resolutionEvidence}</p>}<div className="flex gap-2 text-[10px] text-[color:var(--text-muted)]"><Lock size={12} className="mt-0.5 shrink-0"/><span>Source: {data.market.resolutionSource}</span></div><p className="border-t border-[color:var(--border)] pt-2 text-[10px] text-[color:var(--text-muted)]">Resolution deadline · {new Date(data.market.resolutionDeadline).toLocaleString()}</p></Card>
        </aside>
      </div>
      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Fully collateralized · Virtual credits only</p>
    </div>
  );
}
