'use client';

import {
  BET_SPOT_BY_KEY,
  betKey,
  numberColor,
  type BetSelection,
  type BetType,
} from './roulette-constants';

interface QuickBetPadProps {
  bets: BetSelection[];
  winningNumber: number | null;
  disabled: boolean;
  onPlaceBet: (type: BetType, value?: number) => void;
  onRemoveBet: (type: BetType, value?: number) => void;
}

function betWins(type: BetType, value: number | undefined, result: number): boolean {
  switch (type) {
    case 'single':
      return result === value;
    case 'red':
      return result !== 0 && numberColor(result) === 'red';
    case 'black':
      return result !== 0 && numberColor(result) === 'black';
    case 'odd':
      return result !== 0 && result % 2 === 1;
    case 'even':
      return result !== 0 && result % 2 === 0;
    case 'low':
      return result >= 1 && result <= 18;
    case 'high':
      return result >= 19 && result <= 36;
    case 'dozen':
      if (value === 1) return result >= 1 && result <= 12;
      if (value === 2) return result >= 13 && result <= 24;
      return result >= 25 && result <= 36;
    case 'column':
      if (result === 0) return false;
      return result % 3 === (value === 3 ? 0 : value);
    default:
      return false;
  }
}

export function RouletteQuickBetPad({
  bets,
  winningNumber,
  disabled,
  onPlaceBet,
  onRemoveBet,
}: QuickBetPadProps) {
  const amountFor = (type: BetType, value?: number): number => {
    const found = bets.find((b) => b.type === type && b.value === value);
    return found?.amount ?? 0;
  };

  const renderButton = (
    type: BetType,
    value: number | undefined,
    label: string,
    className: string,
    key?: string,
  ) => {
    const amount = amountFor(type, value);
    const winning = winningNumber !== null && betWins(type, value, winningNumber);
    const label2 = BET_SPOT_BY_KEY[betKey(type, value)]?.label ?? label;
    return (
      <button
        key={key ?? betKey(type, value)}
        type="button"
        disabled={disabled}
        onClick={() => onPlaceBet(type, value)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!disabled) onRemoveBet(type, value);
        }}
        title={
          amount > 0
            ? `${label2} — ${amount} credits (right-click to clear)`
            : `Bet on ${label2}`
        }
        className={`relative flex h-8 flex-col items-center justify-center rounded-[5px] border text-[11px] font-bold leading-none text-[color:var(--text)] transition-all disabled:cursor-not-allowed disabled:opacity-60 ${className} ${
          winning ? 'z-10 ring-2 ring-gold ring-offset-1 ring-offset-[color:var(--bg)]' : ''
        } ${amount > 0 ? 'border-gold/60' : 'border-[color:var(--border)]'} hover:brightness-125 active:scale-95`}
      >
        <span>{label2}</span>
        {amount > 0 && (
          <span className="mt-0.5 text-[8px] font-semibold leading-none text-gold">
            {amount.toLocaleString('en-US')}
          </span>
        )}
        {amount > 0 && (
          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-gold shadow-[0_0_4px_rgba(201,168,76,0.9)]" />
        )}
      </button>
    );
  };

  const redCell = 'bg-[#8e1c22]';
  const blackCell = 'bg-[#15151b]';
  const greenCell = 'bg-[#0f6b35]';
  const neutralCell = 'bg-[#10231a]';

  const numberButton = (n: number) => {
    const color = numberColor(n);
    return renderButton(
      'single',
      n,
      String(n),
      color === 'red' ? redCell : color === 'black' ? blackCell : greenCell,
      `num-${n}`,
    );
  };

  return (
    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.4)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] uppercase tracking-widest text-[color:var(--text-muted)]">
        <span>Quick Bet Pad</span>
        <span className="hidden normal-case tracking-normal text-[rgb(var(--text-muted-rgb)/0.8)] sm:inline">
          Click to add a chip · right-click a spot to clear it
        </span>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="min-w-[580px] space-y-1">
          {/* Numbers grid: zero (3 rows) | 12 columns x 3 rows | 2:1 column bets */}
          <div className="grid grid-cols-[1.6rem_repeat(12,minmax(0,1fr))_2.4rem] gap-1">
            <div className="row-span-3">
              {renderButton('single', 0, '0', `${greenCell} !h-full`, 'num-0')}
            </div>
            {[0, 1, 2].map((row) => (
              <div key={row} className="contents">
                {Array.from({ length: 12 }, (_, col) => numberButton(col * 3 + (3 - row)))}
                {renderButton(
                  'column',
                  3 - row,
                  '2:1',
                  `${neutralCell} !text-[9px] !text-gold/90`,
                )}
              </div>
            ))}
          </div>

          {/* Dozens */}
          <div className="grid grid-cols-3 gap-1 pl-[1.8rem] pr-[2.6rem]">
            {[1, 2, 3].map((d) =>
              renderButton(
                'dozen',
                d,
                d === 1 ? '1st 12' : d === 2 ? '2nd 12' : '3rd 12',
                neutralCell,
              ),
            )}
          </div>

          {/* Outside even-money bets */}
          <div className="grid grid-cols-6 gap-1">
            {renderButton('low', undefined, '1-18', neutralCell)}
            {renderButton('even', undefined, 'EVEN', neutralCell)}
            {renderButton('red', undefined, 'RED', redCell)}
            {renderButton('black', undefined, 'BLACK', blackCell)}
            {renderButton('odd', undefined, 'ODD', neutralCell)}
            {renderButton('high', undefined, '19-36', neutralCell)}
          </div>
        </div>
      </div>
    </div>
  );
}
