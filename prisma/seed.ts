import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function upsertUser(params: {
  email: string;
  password: string;
  role: 'USER' | 'ADMIN';
  name: string;
  credits: number;
}) {
  const passwordHash = await hash(params.password);

  const user = await prisma.user.upsert({
    where: { email: params.email },
    update: {
      name: params.name,
      role: params.role,
      status: 'ACTIVE',
      emailVerified: new Date(),
      passwordHash,
    },
    create: {
      email: params.email,
      name: params.name,
      role: params.role,
      status: 'ACTIVE',
      emailVerified: new Date(),
      passwordHash,
    },
  });

  await prisma.walletAccount.upsert({
    where: { userId: user.id },
    update: {
      currentBalanceCredits: params.credits,
    },
    create: {
      userId: user.id,
      currentBalanceCredits: params.credits,
    },
  });

  return user;
}

function buildAuction(slug: string, title: string, description: string, offsetMinutes: number, status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'FINALIZED') {
  const now = new Date();
  const scheduledStartAt = new Date(now.getTime() + offsetMinutes * 60_000);
  const startedAt = status === 'LIVE' || status === 'ENDED' || status === 'FINALIZED'
    ? new Date(now.getTime() + (offsetMinutes - 60) * 60_000)
    : null;
  const endsAt = status === 'SCHEDULED'
    ? new Date(now.getTime() + (offsetMinutes + 120) * 60_000)
    : new Date(now.getTime() + offsetMinutes * 60_000);

  return {
    slug,
    title,
    description,
    imageUrl: null,
    retailPriceCents: 250000,
    startPriceCents: 1000,
    currentPriceCents: 1000,
    bidCostCredits: Number(process.env.AUCTION_BID_COST_CREDITS ?? 1),
    priceIncrementCents: Number(process.env.AUCTION_PRICE_INCREMENT_CENTS ?? 1000),
    extensionWindowSeconds: Number(process.env.AUCTION_EXTENSION_WINDOW_SECONDS ?? 10),
    extensionSeconds: Number(process.env.AUCTION_EXTENSION_SECONDS ?? 10),
    status,
    scheduledStartAt,
    startedAt,
    endsAt,
    endedAt: status === 'ENDED' || status === 'FINALIZED' ? endsAt : null,
    finalizedAt: status === 'FINALIZED' ? endsAt : null,
    totalBids: 0,
  };
}

async function main() {
  const admin = await upsertUser({
    email: 'admin@example.com',
    password: 'AdminPass123!',
    role: 'ADMIN',
    name: 'Auction Admin',
    credits: 0,
  });

  await upsertUser({
    email: 'tara@example.com',
    password: 'UserPass123!',
    role: 'USER',
    name: 'Tara Demo',
    credits: 50,
  });

  const auctions = [
    buildAuction('iphone-15-128gb', 'iPhone 15 128GB', 'Factory-sealed smartphone lot for internal auction testing.', 90, 'SCHEDULED'),
    buildAuction('airpods-pro-2', 'AirPods Pro 2', 'Wireless earbuds test auction.', 120, 'SCHEDULED'),
    buildAuction('ps5-slim', 'PS5 Slim', 'Console auction currently live for UI verification.', 45, 'LIVE'),
    buildAuction('nintendo-switch-oled', 'Nintendo Switch OLED', 'Live auction sample for listing and detail page checks.', 30, 'LIVE'),
    buildAuction('ipad-air', 'iPad Air', 'Another live auction sample with identical rule snapshot.', 60, 'LIVE'),
    buildAuction('mechanical-keyboard', 'Mechanical Keyboard', 'Ended auction sample for read-model verification.', -30, 'ENDED'),
  ];

  for (const auction of auctions) {
    await prisma.auction.upsert({
      where: { slug: auction.slug },
      update: {
        ...auction,
        createdByUserId: admin.id,
      },
      create: {
        ...auction,
        createdByUserId: admin.id,
      },
    });
  }

  console.log('Seed complete');
  console.log('Admin login: admin@example.com / AdminPass123!');
  console.log('Demo user: tara@example.com / UserPass123!');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
