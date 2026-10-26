-- AlterTable
ALTER TABLE "heroes" ADD COLUMN "agilityDice" INTEGER;
ALTER TABLE "heroes" ADD COLUMN "cardDataJson" TEXT;
ALTER TABLE "heroes" ADD COLUMN "cardName" TEXT;
ALTER TABLE "heroes" ADD COLUMN "defenseDice" INTEGER;
ALTER TABLE "heroes" ADD COLUMN "faithJson" TEXT;
ALTER TABLE "heroes" ADD COLUMN "health" INTEGER;
ALTER TABLE "heroes" ADD COLUMN "moveRun" INTEGER;
ALTER TABLE "heroes" ADD COLUMN "moveStep" INTEGER;
ALTER TABLE "heroes" ADD COLUMN "size" TEXT;

-- CreateTable
CREATE TABLE "hero_actions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "heroId" TEXT NOT NULL,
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
    CONSTRAINT "hero_actions_heroId_fkey" FOREIGN KEY ("heroId") REFERENCES "heroes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hero_abilities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "heroId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    CONSTRAINT "hero_abilities_heroId_fkey" FOREIGN KEY ("heroId") REFERENCES "heroes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hero_keywords" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "heroId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "keyword" TEXT NOT NULL,
    CONSTRAINT "hero_keywords_heroId_fkey" FOREIGN KEY ("heroId") REFERENCES "heroes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "hero_actions_heroId_idx" ON "hero_actions"("heroId");

-- CreateIndex
CREATE INDEX "hero_abilities_heroId_idx" ON "hero_abilities"("heroId");

-- CreateIndex
CREATE INDEX "hero_keywords_keyword_idx" ON "hero_keywords"("keyword");

-- CreateIndex
CREATE UNIQUE INDEX "hero_keywords_heroId_keyword_key" ON "hero_keywords"("heroId", "keyword");
