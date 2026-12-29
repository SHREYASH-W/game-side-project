import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const cfg = await prisma.gameConfig.findUnique({ where: { gameSlug: 'slots' } });
  console.log(JSON.stringify(cfg, null, 2));
}
main().catch(console.error).finally(() => prisma.$disconnect());
