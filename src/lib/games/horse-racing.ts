import { createHash, createHmac, randomBytes } from 'crypto';

export type Horse = {
  id: string;
  name: string;
  model: string;
  weight: number;
  jockey: string;
  stable: string;
  color: string;
};

export const RACE_HORSES: Horse[] = [
  { id: 'silver-comet', name: 'Silver Comet', model: 'bay-horse', weight: 22, jockey: 'A. Mercer', stable: 'Northstar Stables', color: '#b8c4d1' },
  { id: 'velvet-thunder', name: 'Velvet Thunder', model: 'friesian-horse', weight: 18, jockey: 'S. Laurent', stable: 'Blackwood Racing', color: '#b88d57' },
  { id: 'golden-standard', name: 'Golden Standard', model: 'race-horse', weight: 20, jockey: 'M. Ellis', stable: 'Gilded Mile', color: '#d6b66e' },
  { id: 'midnight-monarch', name: 'Midnight Monarch', model: 'war-horse', weight: 14, jockey: 'J. Okafor', stable: 'Crown & Bridle', color: '#8492ac' },
  { id: 'desert-crown', name: 'Desert Crown', model: 'western-horse', weight: 14, jockey: 'R. Vega', stable: 'Red Mesa Farm', color: '#c78a60' },
  { id: 'royal-tempest', name: 'Royal Tempest', model: 'race-horse', weight: 12, jockey: 'E. Chen', stable: 'Highland House', color: '#8c9c72' },
  { id: 'copper-comet', name: 'Copper Comet', model: 'bay-horse', weight: 10, jockey: 'D. Hayes', stable: 'Copperfield Farm', color: '#bf805e' },
  { id: 'imperial-star', name: 'Imperial Star', model: 'friesian-horse', weight: 10, jockey: 'L. Moreau', stable: 'Imperial Racing', color: '#c9b27d' },
  { id: 'wild-card', name: 'Wild Card', model: 'western-horse', weight: 10, jockey: 'T. Brooks', stable: 'Red Mesa Farm', color: '#9b755a' },
  { id: 'cinder-king', name: 'Cinder King', model: 'war-horse', weight: 10, jockey: 'P. Singh', stable: 'Crown & Bridle', color: '#8b7f72' },
];

export type HorseBetType = 'WIN' | 'PLACE' | 'SHOW' | 'EXACTA';
export type HorseSelection = string | [string, string];
export type HorseWager = {
  id: string;
  betType: HorseBetType;
  selection: HorseSelection;
  amount: number;
};
export type HorseSettlement = {
  payouts: Record<string, number>;
  rolloverPools: Record<HorseBetType, number>;
  poolTotals: Record<HorseBetType, number>;
  houseCommission: Record<HorseBetType, number>;
};

export function createRaceSeed(): string {
  return randomBytes(32).toString('hex');
}

export function raceSeedCommitment(seed: string): string {
  return createHash('sha256').update(seed, 'hex').digest('hex');
}

function uniformFromHmac(seed: string, raceId: string, draw: number): number {
  const bytes = createHmac('sha256', Buffer.from(seed, 'hex'))
    .update(`${raceId}:finish-order:${draw}`)
    .digest();
  return bytes.readUInt32BE(0) / 0x1_0000_0000;
}

/** A weighted Plackett–Luce ordering, sampled without replacement. */
export function weightedFinishOrder(
  horses: readonly Horse[],
  randomUnit: (draw: number) => number,
): string[] {
  if (horses.length < 2) throw new Error('A race requires at least two horses.');
  if (horses.some((horse) => !Number.isFinite(horse.weight) || horse.weight <= 0)) {
    throw new Error('Horse weights must be finite positive numbers.');
  }

  const remaining = [...horses];
  const order: string[] = [];
  for (let draw = 0; remaining.length > 0; draw += 1) {
    const totalWeight = remaining.reduce((sum, horse) => sum + horse.weight, 0);
    const raw = randomUnit(draw);
    if (!Number.isFinite(raw) || raw < 0 || raw >= 1) {
      throw new Error('The random source must return values in [0, 1).');
    }
    let needle = raw * totalWeight;
    let selectedIndex = remaining.length - 1;
    for (let i = 0; i < remaining.length; i += 1) {
      needle -= remaining[i].weight;
      if (needle < 0) {
        selectedIndex = i;
        break;
      }
    }
    order.push(remaining[selectedIndex].id);
    remaining.splice(selectedIndex, 1);
  }
  return order;
}

export function deriveRaceFinishOrder(seed: string, raceId: string, horses: readonly Horse[]): string[] {
  return weightedFinishOrder(horses, (draw) => uniformFromHmac(seed, raceId, draw));
}

export function calculateHorseProbabilities(horses: readonly Horse[]) {
  const totalWeight = horses.reduce((sum, horse) => sum + horse.weight, 0);
  const win = new Map(horses.map((horse) => [horse.id, 0]));
  const place = new Map(horses.map((horse) => [horse.id, 0]));
  const show = new Map(horses.map((horse) => [horse.id, 0]));
  const exacta = new Map<string, number>();

  const visit = (remaining: Horse[], prefix: string[], probability: number) => {
    if (prefix.length === 1) {
      win.set(prefix[0], (win.get(prefix[0]) ?? 0) + probability);
    }
    if (prefix.length === 2) {
      for (const id of prefix) place.set(id, (place.get(id) ?? 0) + probability);
      const key = `${prefix[0]}:${prefix[1]}`;
      exacta.set(key, (exacta.get(key) ?? 0) + probability);
      if (remaining.length === 0) {
        for (const id of prefix) show.set(id, (show.get(id) ?? 0) + probability);
        return;
      }
    }
    if (prefix.length === 3) {
      for (const id of prefix) show.set(id, (show.get(id) ?? 0) + probability);
      return;
    }

    const remainingWeight = remaining.reduce((sum, horse) => sum + horse.weight, 0);
    for (const horse of remaining) {
      const p = probability * (horse.weight / remainingWeight);
      visit(remaining.filter((candidate) => candidate.id !== horse.id), [...prefix, horse.id], p);
    }
  };

  if (horses.length < 2 || totalWeight <= 0) throw new Error('Invalid race field.');
  visit([...horses], [], 1);
  return { win, place, show, exacta };
}

export function wagerWins(
  wager: Pick<HorseWager, 'betType' | 'selection'>,
  finishOrder: readonly string[],
): boolean {
  const selection = wager.selection;
  switch (wager.betType) {
    case 'WIN':
      return typeof selection === 'string' && finishOrder[0] === selection;
    case 'PLACE':
      return typeof selection === 'string' && finishOrder.slice(0, 2).includes(selection);
    case 'SHOW':
      return typeof selection === 'string' && finishOrder.slice(0, 3).includes(selection);
    case 'EXACTA':
      return Array.isArray(selection) && selection.length === 2 &&
        finishOrder[0] === selection[0] && finishOrder[1] === selection[1];
  }
}

export function settleHorseWagers(
  wagers: readonly HorseWager[],
  finishOrder: readonly string[],
  carryoverPools: Partial<Record<HorseBetType, number>> = {},
  commissionRate = 0.04,
): HorseSettlement {
  if (!Number.isFinite(commissionRate) || commissionRate < 0.02 || commissionRate > 0.06) {
    throw new Error('Commission must be between 2% and 6%.');
  }

  const types: HorseBetType[] = ['WIN', 'PLACE', 'SHOW', 'EXACTA'];
  const payouts: Record<string, number> = {};
  const rolloverPools = {} as Record<HorseBetType, number>;
  const poolTotals = {} as Record<HorseBetType, number>;
  const houseCommission = {} as Record<HorseBetType, number>;

  for (const type of types) {
    const poolWagers = wagers.filter((wager) => wager.betType === type);
    const carryover = Math.max(0, Math.floor(carryoverPools[type] ?? 0));
    const totalPool = carryover + poolWagers.reduce((sum, wager) => sum + wager.amount, 0);
    const winners = poolWagers.filter((wager) => wagerWins(wager, finishOrder));
    const winningStake = winners.reduce((sum, wager) => sum + wager.amount, 0);

    poolTotals[type] = totalPool;
    if (totalPool === 0 || winningStake === 0) {
      // Unhit pools are carried forward in full; no commission is taken.
      rolloverPools[type] = totalPool;
      houseCommission[type] = 0;
      continue;
    }

    const commission = Math.floor(totalPool * commissionRate);
    const distributable = totalPool - commission;
    rolloverPools[type] = 0;
    houseCommission[type] = commission;
    for (const wager of winners) {
      payouts[wager.id] = Math.floor((distributable * wager.amount) / winningStake);
    }
  }

  return { payouts, rolloverPools, poolTotals, houseCommission };
}
