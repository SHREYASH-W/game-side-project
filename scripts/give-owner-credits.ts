/**
 * Give the owner account a large credit balance for testing.
 * Run with: npx tsx scripts/give-owner-credits.ts
 */
import { PrismaClient, TxType } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const adminUsername = process.env.ADMIN_USERNAME ?? 'owner';
  const amount = 10_000_000; // 10 million credits

  const owner = await prisma.user.findUnique({
    where: { username: adminUsername },
    include: { balance: true },
  });

  if (!owner) {
    throw new Error(`Owner account '${adminUsername}' not found. Run db:seed first.`);
  }

  // Ensure a CreditBalance row exists
  if (!owner.balance) {
    await prisma.creditBalance.create({
      data: { userId: owner.id, balance: 0 },
    });
  }

  const current = owner.balance?.balance ?? 0;
  const newBalance = current + amount;

  await prisma.$transaction(async (tx) => {
    await tx.creditBalance.update({
      where: { userId: owner.id },
      data: { balance: newBalance },
    });

    await tx.creditTransaction.create({
      data: {
        userId: owner.id,
        amount,
        type: TxType.ALLOCATION,
        previousBalance: current,
        newBalance,
        adminId: owner.id,
        reason: 'Owner unlimited testing credits',
        idempotencyKey: `owner-credits-${Date.now()}`,
      },
    });
  });

  console.log(`✅ Done! '${adminUsername}' balance: ${current.toLocaleString()} → ${newBalance.toLocaleString()} credits`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
