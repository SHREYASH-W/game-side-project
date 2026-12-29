import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  await prisma.platformSetting.upsert({
    where: { key: 'maximumBalance' },
    update: { value: 1_000_000_000 },
    create: { key: 'maximumBalance', value: 1_000_000_000 },
  });
  console.log('✅ maximumBalance set to 1,000,000,000');
}
main().catch(console.error).finally(() => prisma.$disconnect());
