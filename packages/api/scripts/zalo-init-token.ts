import "dotenv/config";
import { upsertInitialZaloToken } from "../src/lib/zalo";
import { prisma } from "../src/lib/prisma";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function positiveNumberEnv(name: string, fallback: number | null): number | null {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

async function main() {
  const accessToken = requireEnv("ZALO_INIT_ACCESS_TOKEN");
  const refreshToken = process.env.ZALO_INIT_REFRESH_TOKEN?.trim() || null;
  const expiresInSeconds = positiveNumberEnv("ZALO_INIT_EXPIRES_IN_SECONDS", 86_400)!;
  const refreshExpiresInSeconds = positiveNumberEnv("ZALO_INIT_REFRESH_EXPIRES_IN_SECONDS", null);

  await upsertInitialZaloToken({
    accessToken,
    refreshToken,
    expiresAt: new Date(Date.now() + Math.max(60, expiresInSeconds - 60) * 1000),
    refreshExpiresAt: refreshExpiresInSeconds
      ? new Date(Date.now() + Math.max(60, refreshExpiresInSeconds - 60) * 1000)
      : null,
  });
  console.log("Zalo token provisioned");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
