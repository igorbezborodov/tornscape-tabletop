// server/prisma.ts
// Prisma 7 requires a driver adapter, and the client is generated into
// src/generated/prisma (see prisma/schema.prisma). Relative SQLite paths are
// resolved from the launcher directory: и dev-запуск, и портативная сборка
// стартуют из корня приложения.
import "dotenv/config";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client.js";

const projectRoot = process.cwd();

function resolveDatabaseUrl(rawUrl: string): string {
  if (!rawUrl.startsWith("file:") || rawUrl.startsWith("file:/")) {
    return rawUrl;
  }

  return `file:${path.resolve(projectRoot, rawUrl.slice("file:".length))}`;
}

const adapter = new PrismaBetterSqlite3({
  url: resolveDatabaseUrl(process.env["DATABASE_URL"] ?? "file:./prisma/dev.db"),
});

export const prisma = new PrismaClient({ adapter });
