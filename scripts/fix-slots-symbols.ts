/**
 * Update slots customConfig to use emoji symbols that render properly in the UI.
 */
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  await prisma.gameConfig.update({
    where: { gameSlug: 'slots' },
    data: {
      customConfig: {
        symbols: [
          { name: '🍒', weight: 30 },
          { name: '🍋', weight: 25 },
          { name: '🔔', weight: 20 },
          { name: '⭐', weight: 15 },
          { name: '💎', weight: 8 },
          { name: '7️⃣', weight: 2 },
        ],
        paytable: {
          '🍒-🍒-🍒': 3,
          '🍋-🍋-🍋': 5,
          '🔔-🔔-🔔': 10,
          '⭐-⭐-⭐': 20,
          '💎-💎-💎': 50,
          '7️⃣-7️⃣-7️⃣': 100,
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
  console.log('✅ Slots symbols updated to emoji.');
}

main().catch(console.error).finally(() => prisma.$disconnect());
