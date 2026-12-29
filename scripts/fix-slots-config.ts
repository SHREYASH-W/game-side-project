/**
 * Fixes the slots customConfig in the DB to match the slotsConfigSchema shape.
 * Run with: npx tsx scripts/fix-slots-config.ts
 */
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  await prisma.gameConfig.update({
    where: { gameSlug: 'slots' },
    data: {
      customConfig: {
        symbols: [
          { name: 'cherry', weight: 30 },
          { name: 'lemon',  weight: 25 },
          { name: 'bell',   weight: 20 },
          { name: 'star',   weight: 15 },
          { name: 'diamond',weight: 10 },
        ],
        paytable: {
          'cherry-cherry-cherry': 5,
          'lemon-lemon-lemon':    10,
          'bell-bell-bell':       15,
          'star-star-star':       25,
          'diamond-diamond-diamond': 100,
        },
        jackpot: {
          enabled: true,
          seed: 10000,
          contributionRate: 0.01,
          current: 10000,
        },
      },
    },
  });
  console.log('✅ Slots config fixed.');
}

main().catch(console.error).finally(() => prisma.$disconnect());
