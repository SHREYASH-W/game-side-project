import { describe, expect, it } from 'vitest';

import {
  DEFAULT_COMMISSION_RATE,
  MAX_COMMISSION_RATE,
  MIN_COMMISSION_RATE,
  PredictionMathError,
  allocateProportionalPayouts,
  calculateHouseFee,
  calculateSettlement,
  commissionRateToMicros,
  computePoolBreakdown,
  estimateStakePayout,
  formatCommissionPercent,
  isValidCommissionRate,
  sideMultiplier,
} from '../src/lib/games/prediction';

describe('prediction commission configuration', () => {
  it('uses a 4% default and accepts the disclosed 2%–8% range', () => {
    expect(DEFAULT_COMMISSION_RATE).toBe(0.04);
    expect(MIN_COMMISSION_RATE).toBe(0.02);
    expect(MAX_COMMISSION_RATE).toBe(0.08);
    expect(isValidCommissionRate(0.02)).toBe(true);
    expect(isValidCommissionRate(0.04)).toBe(true);
    expect(isValidCommissionRate(0.055)).toBe(true);
    expect(isValidCommissionRate(0.08)).toBe(true);
    expect(isValidCommissionRate(0.019)).toBe(false);
    expect(isValidCommissionRate(0.081)).toBe(false);
    expect(isValidCommissionRate(Number.NaN)).toBe(false);
    expect(() => commissionRateToMicros(0.09)).toThrow(PredictionMathError);
  });

  it('converts percentage rates to exact millionths', () => {
    expect(commissionRateToMicros(0.04)).toBe(40_000n);
    expect(commissionRateToMicros(0.025)).toBe(25_000n);
    expect(commissionRateToMicros(0.08)).toBe(80_000n);
  });

  it('calculates house fee = floor(total pool × rate) without floating point drift', () => {
    expect(calculateHouseFee(1000, 0.04)).toBe(40);
    expect(calculateHouseFee(1234, 0.04)).toBe(49);
    expect(calculateHouseFee(999, 0.08)).toBe(79);
    expect(calculateHouseFee(49, 0.02)).toBe(0);
    expect(calculateHouseFee(0, 0.04)).toBe(0);
    // 0.07 * 300 is 20.999999... in binary floating point; integer math must
    // still produce the mathematically exact 21.
    expect(calculateHouseFee(300, 0.07)).toBe(21);
    expect(calculateHouseFee(1_000_000_007, 0.04)).toBe(40_000_000);
  });

  it('splits pools into total, house fee and distributable pool', () => {
    const breakdown = computePoolBreakdown(100, 300, 0.04);
    expect(breakdown).toEqual({
      yesPool: 100,
      noPool: 300,
      totalPool: 400,
      houseFee: 16,
      distributablePool: 384,
      commissionRate: 0.04,
    });
  });

  it('rejects negative pools and invalid commission rates', () => {
    expect(() => computePoolBreakdown(-1, 0, 0.04)).toThrow(PredictionMathError);
    expect(() => computePoolBreakdown(0, 0, 0.5)).toThrow(PredictionMathError);
    expect(() => calculateHouseFee(10.5, 0.04)).toThrow(PredictionMathError);
  });

  it('derives side multipliers only when a side has stake', () => {
    expect(sideMultiplier(0, 384)).toBeNull();
    expect(sideMultiplier(100, 384)).toBe(3.84);
    expect(sideMultiplier(50, 96)).toBeCloseTo(1.92, 10);
    expect(() => sideMultiplier(-5, 100)).toThrow(PredictionMathError);
  });

  it('formats commission percentages compactly', () => {
    expect(formatCommissionPercent(0.04)).toBe('4%');
    expect(formatCommissionPercent(0.025)).toBe('2.5%');
    expect(formatCommissionPercent(0.08)).toBe('8%');
  });
});

describe('prediction stake estimate', () => {
  it('estimates the first bet on an empty pool after commission', () => {
    const estimate = estimateStakePayout(
      { stake: 100, sidePool: 0, otherPool: 0, commissionRate: 0.04 },
      'YES',
    );
    expect(estimate.stake).toBe(100);
    expect(estimate.totalPool).toBe(100);
    expect(estimate.houseFee).toBe(4);
    expect(estimate.distributablePool).toBe(96);
    expect(estimate.sidePoolAfter).toBe(100);
    expect(estimate.multiplier).toBeCloseTo(0.96, 10);
    expect(estimate.estimatedPayout).toBe(96);
    expect(estimate.yesPoolAfter).toBe(100);
    expect(estimate.noPoolAfter).toBe(0);
  });

  it('includes the prospective stake in both the multiplier and estimated payout', () => {
    const yes = estimateStakePayout(
      { stake: 100, sidePool: 100, otherPool: 300, commissionRate: 0.04 },
      'YES',
    );
    expect(yes.totalPool).toBe(500);
    expect(yes.houseFee).toBe(20);
    expect(yes.distributablePool).toBe(480);
    expect(yes.sidePoolAfter).toBe(200);
    expect(yes.multiplier).toBeCloseTo(2.4, 10);
    expect(yes.estimatedPayout).toBe(240);
    expect(yes.yesPoolAfter).toBe(200);
    expect(yes.noPoolAfter).toBe(300);

    const no = estimateStakePayout(
      { stake: 100, sidePool: 300, otherPool: 100, commissionRate: 0.04 },
      'NO',
    );
    expect(no.totalPool).toBe(500);
    expect(no.sidePoolAfter).toBe(400);
    expect(no.multiplier).toBeCloseTo(1.2, 10);
    // floor(480 * 100 / 400) = 120
    expect(no.estimatedPayout).toBe(120);
    expect(no.yesPoolAfter).toBe(100);
    expect(no.noPoolAfter).toBe(400);
  });

  it('floors estimated payouts to whole gold', () => {
    const estimate = estimateStakePayout(
      { stake: 1, sidePool: 2, otherPool: 0, commissionRate: 0.04 },
      'YES',
    );
    // total 3, fee floor(0.12) = 0, distributable 3, side after 3 -> 1
    expect(estimate.estimatedPayout).toBe(1);
    const small = estimateStakePayout(
      { stake: 1, sidePool: 0, otherPool: 999, commissionRate: 0.04 },
      'YES',
    );
    // total 1000, fee 40, distributable 960, side after 1 -> 960
    expect(small.estimatedPayout).toBe(960);
  });

  it('rejects non-positive stakes and invalid inputs', () => {
    expect(() => estimateStakePayout({ stake: 0, sidePool: 0, otherPool: 0, commissionRate: 0.04 }, 'YES')).toThrow(
      PredictionMathError,
    );
    expect(() => estimateStakePayout({ stake: 1.5, sidePool: 0, otherPool: 0, commissionRate: 0.04 }, 'YES')).toThrow(
      PredictionMathError,
    );
    expect(() => estimateStakePayout({ stake: 10, sidePool: 0, otherPool: 0, commissionRate: 0.01 }, 'YES')).toThrow(
      PredictionMathError,
    );
  });
});

describe('proportional payout allocation', () => {
  it('allocates exactly the distributable pool by largest fractional remainder', () => {
    const payouts = allocateProportionalPayouts(
      [
        { id: 'a', stake: 1 },
        { id: 'b', stake: 1 },
        { id: 'c', stake: 1 },
      ],
      100,
    );
    expect([...payouts.values()].reduce((sum, value) => sum + value, 0)).toBe(100);
    // 33 base each with one leftover gold; ties broken by ascending id.
    expect(payouts.get('a')).toBe(34);
    expect(payouts.get('b')).toBe(33);
    expect(payouts.get('c')).toBe(33);
  });

  it('allocates proportional amounts deterministically regardless of input order', () => {
    const entries = [
      { id: 'bet-3', stake: 30 },
      { id: 'bet-1', stake: 10 },
      { id: 'bet-2', stake: 60 },
    ];
    const forward = allocateProportionalPayouts(entries, 101);
    const reversed = allocateProportionalPayouts([...entries].reverse(), 101);
    expect(forward.get('bet-1')).toBe(reversed.get('bet-1'));
    expect(forward.get('bet-2')).toBe(reversed.get('bet-2'));
    expect(forward.get('bet-3')).toBe(reversed.get('bet-3'));
    expect([...forward.values()].reduce((sum, value) => sum + value, 0)).toBe(101);
    expect(forward.get('bet-1')).toBe(10);
    expect(forward.get('bet-2')).toBe(61);
    expect(forward.get('bet-3')).toBe(30);
  });

  it('never pays out more or less than the distributable pool even with tiny pools', () => {
    const payouts = allocateProportionalPayouts(
      [
        { id: 'x', stake: 7 },
        { id: 'y', stake: 11 },
      ],
      5,
    );
    expect([...payouts.values()].reduce((sum, value) => sum + value, 0)).toBe(5);
    expect(payouts.get('y')).toBe(3);
    expect(payouts.get('x')).toBe(2);
  });

  it('handles an empty winner list and rejects malformed entries', () => {
    expect(allocateProportionalPayouts([], 500).size).toBe(0);
    expect(() =>
      allocateProportionalPayouts(
        [
          { id: 'a', stake: 1 },
          { id: 'a', stake: 2 },
        ],
        10,
      ),
    ).toThrow(PredictionMathError);
    expect(() => allocateProportionalPayouts([{ id: '', stake: 1 }], 10)).toThrow(PredictionMathError);
    expect(() => allocateProportionalPayouts([{ id: 'a', stake: 0 }], 10)).toThrow(PredictionMathError);
    expect(() => allocateProportionalPayouts([{ id: 'a', stake: 10 }], -1)).toThrow(PredictionMathError);
  });
});

describe('pari-mutuel settlement', () => {
  const yesBets = [
    { id: 'y1', stake: 100 },
    { id: 'y2', stake: 200 },
  ];
  const noBets = [{ id: 'n1', stake: 100 }];

  it('pays the winning side proportionally from the post-commission pool', () => {
    const settlement = calculateSettlement({
      yesBets,
      noBets,
      commissionRate: 0.04,
      resolution: 'YES',
    });
    expect(settlement.outcome).toBe('YES');
    expect(settlement.refunded).toBe(false);
    expect(settlement.totalPool).toBe(400);
    expect(settlement.houseFee).toBe(16);
    expect(settlement.distributablePool).toBe(384);
    expect(settlement.totalWinningStake).toBe(300);
    expect(settlement.paidOutTotal).toBe(384);
    expect(settlement.refundedTotal).toBe(0);
    expect(settlement.payouts.get('y1')).toBe(128);
    expect(settlement.payouts.get('y2')).toBe(256);
    expect(settlement.payouts.get('n1')).toBe(0);
  });

  it('pays the NO side when NO wins', () => {
    const settlement = calculateSettlement({
      yesBets,
      noBets: [
        { id: 'n1', stake: 100 },
        { id: 'n2', stake: 100 },
      ],
      commissionRate: 0.04,
      resolution: 'NO',
    });
    expect(settlement.totalPool).toBe(500);
    expect(settlement.houseFee).toBe(20);
    expect(settlement.distributablePool).toBe(480);
    expect(settlement.payouts.get('y1')).toBe(0);
    expect(settlement.payouts.get('y2')).toBe(0);
    expect(settlement.payouts.get('n1')).toBe(240);
    expect(settlement.payouts.get('n2')).toBe(240);
    expect(settlement.paidOutTotal).toBe(480);
  });

  it('distributes rounding leftovers so the entire distributable pool is paid', () => {
    const settlement = calculateSettlement({
      yesBets: [
        { id: 'a', stake: 1 },
        { id: 'b', stake: 1 },
        { id: 'c', stake: 1 },
      ],
      noBets: [{ id: 'd', stake: 1 }],
      commissionRate: 0.04,
      resolution: 'YES',
    });
    // total 4, fee floor(0.16) = 0, distributable 4
    expect(settlement.houseFee).toBe(0);
    expect(settlement.distributablePool).toBe(4);
    expect(settlement.payouts.get('a')).toBe(2);
    expect(settlement.payouts.get('b')).toBe(1);
    expect(settlement.payouts.get('c')).toBe(1);
    expect(settlement.payouts.get('d')).toBe(0);
    expect(settlement.paidOutTotal).toBe(4);
  });

  it('refunds every stake with zero commission when the winning side has no stake', () => {
    const settlement = calculateSettlement({
      yesBets: [],
      noBets,
      commissionRate: 0.08,
      resolution: 'YES',
    });
    expect(settlement.refunded).toBe(true);
    expect(settlement.houseFee).toBe(0);
    expect(settlement.distributablePool).toBe(100);
    expect(settlement.paidOutTotal).toBe(0);
    expect(settlement.refundedTotal).toBe(100);
    expect(settlement.totalWinningStake).toBe(0);
    expect(settlement.payouts.get('n1')).toBe(100);
  });

  it('refunds every stake with zero commission on a VOID event', () => {
    const settlement = calculateSettlement({
      yesBets,
      noBets,
      commissionRate: 0.06,
      resolution: 'VOID',
    });
    expect(settlement.outcome).toBe('VOID');
    expect(settlement.refunded).toBe(true);
    expect(settlement.houseFee).toBe(0);
    expect(settlement.totalPool).toBe(400);
    expect(settlement.distributablePool).toBe(400);
    expect(settlement.paidOutTotal).toBe(0);
    expect(settlement.refundedTotal).toBe(400);
    expect(settlement.payouts.get('y1')).toBe(100);
    expect(settlement.payouts.get('y2')).toBe(200);
    expect(settlement.payouts.get('n1')).toBe(100);
  });

  it('refunds with zero commission when there are no bets at all', () => {
    const settlement = calculateSettlement({
      yesBets: [],
      noBets: [],
      commissionRate: 0.04,
      resolution: 'YES',
    });
    expect(settlement.refunded).toBe(true);
    expect(settlement.totalPool).toBe(0);
    expect(settlement.houseFee).toBe(0);
    expect(settlement.payouts.size).toBe(0);
  });

  it('rejects invalid resolution and commission inputs', () => {
    expect(() =>
      calculateSettlement({
        yesBets,
        noBets,
        commissionRate: 0.04,
        resolution: 'MAYBE' as never,
      }),
    ).toThrow(PredictionMathError);
    expect(() =>
      calculateSettlement({
        yesBets,
        noBets,
        commissionRate: 0.2,
        resolution: 'YES',
      }),
    ).toThrow(PredictionMathError);
  });

  it('conserves value across staked pools for any commission in range', () => {
    for (const rate of [0.02, 0.035, 0.04, 0.067, 0.08]) {
      const settlement = calculateSettlement({
        yesBets: [
          { id: 'y1', stake: 333 },
          { id: 'y2', stake: 77 },
        ],
        noBets: [
          { id: 'n1', stake: 191 },
          { id: 'n2', stake: 19 },
        ],
        commissionRate: rate,
        resolution: 'YES',
      });
      expect(settlement.houseFee).toBe(calculateHouseFee(620, rate));
      expect(settlement.houseFee + settlement.paidOutTotal).toBe(620);
      expect(settlement.paidOutTotal).toBe(settlement.distributablePool);
      expect(settlement.payouts.get('n1')).toBe(0);
      expect(settlement.payouts.get('n2')).toBe(0);
    }
  });
});
