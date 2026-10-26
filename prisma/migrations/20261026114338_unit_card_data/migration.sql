/*
  Warnings:

  - You are about to drop the column `attack` on the `units` table. All the data in the column will be lost.
  - You are about to drop the column `defense` on the `units` table. All the data in the column will be lost.
  - You are about to drop the column `hp` on the `units` table. All the data in the column will be lost.
  - You are about to drop the column `maxHp` on the `units` table. All the data in the column will be lost.
  - You are about to drop the column `movement` on the `units` table. All the data in the column will be lost.
  - You are about to drop the column `specialRules` on the `units` table. All the data in the column will be lost.

*/
-- CreateTable
CREATE TABLE "unit_actions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "unitId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'front',
    "row" INTEGER NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "timeCost" INTEGER,
    "range" INTEGER,
    "damage" INTEGER,
    "damageType" TEXT,
    "attackDice" INTEGER NOT NULL DEFAULT 0,
    "masteryDice" INTEGER NOT NULL DEFAULT 0,
    "agilityDice" INTEGER NOT NULL DEFAULT 0,
    "propertiesJson" TEXT,
    "text" TEXT,
    CONSTRAINT "unit_actions_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "unit_abilities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "unitId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    CONSTRAINT "unit_abilities_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "unit_keywords" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "unitId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "keyword" TEXT NOT NULL,
    CONSTRAINT "unit_keywords_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_units" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "externalId" INTEGER,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cardName" TEXT,
    "points" INTEGER NOT NULL DEFAULT 0,
    "limit" INTEGER NOT NULL DEFAULT 1,
    "uniqKey" TEXT,
    "imageUrl" TEXT,
    "cardImageUrl" TEXT,
    "cardBackImageUrl" TEXT,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "health" INTEGER,
    "defenseDice" INTEGER,
    "agilityDice" INTEGER,
    "moveStep" INTEGER,
    "moveRun" INTEGER,
    "size" TEXT,
    "faithJson" TEXT,
    "cardDataJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_units" ("cardBackImageUrl", "cardImageUrl", "createdAt", "externalId", "id", "imageUrl", "limit", "name", "points", "slug", "uniqKey", "updatedAt", "weight") SELECT "cardBackImageUrl", "cardImageUrl", "createdAt", "externalId", "id", "imageUrl", "limit", "name", "points", "slug", "uniqKey", "updatedAt", "weight" FROM "units";
DROP TABLE "units";
ALTER TABLE "new_units" RENAME TO "units";
CREATE UNIQUE INDEX "units_externalId_key" ON "units"("externalId");
CREATE UNIQUE INDEX "units_slug_key" ON "units"("slug");
CREATE INDEX "units_uniqKey_idx" ON "units"("uniqKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "unit_actions_unitId_idx" ON "unit_actions"("unitId");

-- CreateIndex
CREATE INDEX "unit_abilities_unitId_idx" ON "unit_abilities"("unitId");

-- CreateIndex
CREATE INDEX "unit_keywords_keyword_idx" ON "unit_keywords"("keyword");

-- CreateIndex
CREATE UNIQUE INDEX "unit_keywords_unitId_keyword_key" ON "unit_keywords"("unitId", "keyword");
