// server/index.ts
// REST API поверх каталога armybuilder.torn-world.com.
// Порядок данных повторяет оригинал: домен → фракция → лидер → юниты,
// заклинания и снаряжение с лимитами количества.
import express from "express";
import cors from "cors";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { prisma } from "./prisma.js";
import type { NetworkRoomInfo } from "../src/network/protocol.js";
// Общий лимит ростера: клиент и сервер проверяют заклинания одинаково.
import { SPELLS_PER_ROSTER } from "../src/lib/rosterLimits.js";
import {
  battleJournalFileBase,
  battleJournalToJson,
  battleJournalToMarkdown,
  type BattleJournalFileData,
} from "../src/lib/battleJournalFormat.js";
import {
  emptyAgentPriors,
  priceFingerprint,
  type AgentPriors,
} from "../src/lib/agentPriors.js";

const app = express();
const PORT = Number(process.env["PORT"] ?? 3001); // Отдельный порт от Vite (5173)
const HOST = process.env["HOST"]?.trim() || undefined;
const OPEN_BROWSER = process.env["OPEN_BROWSER"] === "1";
const NETWORK_MODE = process.env["NETWORK_MODE"] === "1";
const TLS_CERT = process.env["TLS_CERT"]?.trim();
const TLS_KEY = process.env["TLS_KEY"]?.trim();
const TLS_ENABLED = Boolean(
  TLS_CERT && TLS_KEY && existsSync(TLS_CERT) && existsSync(TLS_KEY),
);
const TLS_OPTIONS = TLS_ENABLED
  ? { cert: readFileSync(TLS_CERT!), key: readFileSync(TLS_KEY!) }
  : undefined;
type AttachedNetwork = { info(): NetworkRoomInfo; close(): void };
let networkRoom: AttachedNetwork | null = null;
const lanUrls = (port: number, secure = false): string[] => {
  const protocol = secure ? "https" : "http";
  const urls = new Set<string>([`${protocol}://127.0.0.1:${port}`]);
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      urls.add(`${protocol}://${entry.address}:${port}`);
    }
  }
  return [...urls];
};
const BATTLE_LOG_DIR = path.resolve(process.cwd(), "logs", "battle-journal");
const AGENT_PRIORS_PATH = path.resolve(process.cwd(), "data", "agent-priors.json");
// Портативная сборка кладёт интерфейс в www рядом с сервером.
const STATIC_DIR = path.resolve(
  process.env["STATIC_DIR"] ?? path.join(process.cwd(), "www"),
);
const INDEX_HTML = path.join(STATIC_DIR, "index.html");
const HAS_STATIC = existsSync(INDEX_HTML);

// Middleware
app.use(cors()); // Разрешаем запросы с фронтенда
app.use(express.json({ limit: "50mb" })); // Журнал с событиями может быть большим

// Сведения для экрана сетевого лобби. В обычной сборке сеть выключена.
app.get("/api/network/info", (_req, res) => {
  res.json(
    networkRoom?.info() ?? {
      network: NETWORK_MODE,
      hosted: false,
      phase: "empty",
      roomCode: "",
      seats: { player1: false, player2: false },
      urls: NETWORK_MODE ? lanUrls(PORT, TLS_ENABLED) : [],
    },
  );
});

// --- Карточные данные юнита ---
// В SQLite JSON хранится строками (Prisma Json для SQLite не используем):
// действия, умения и ключевые слова разворачиваются в объекты на выходе API.
const parseJson = <T>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

type UnitWithCardRelations = {
  cardName: string | null;
  health: number | null;
  defenseDice: number | null;
  agilityDice: number | null;
  moveStep: number | null;
  moveRun: number | null;
  size: string | null;
  faithJson: string | null;
  cardDataJson?: string | null;
  actions?: Array<{
    id: string;
    source: string;
    row: number;
    sortOrder: number;
    name: string;
    kind: string;
    timeCost: number | null;
    range: number | null;
    damage: number | null;
    damageType: string | null;
    attackDice: number;
    masteryDice: number;
    agilityDice: number;
    propertiesJson: string | null;
    text: string | null;
  }>;
  abilities?: Array<{ id: string; sortOrder: number; name: string; text: string }>;
  keywords?: Array<{ id: string; sortOrder: number; keyword: string }>;
};

/** Карточные поля в том виде, в котором их ждёт фронтенд. */
const secondCardDto = (unit: UnitWithCardRelations) => {
  const raw = parseJson<{ secondCard?: Record<string, any> }>(
    unit.cardDataJson,
    {},
  );
  const card = raw.secondCard;
  if (!card) return null;
  return {
    name: card.name ?? 'Вторая карточка',
    cardName: card.name ?? null,
    cardImageUrl: card.cardImageUrl ?? null,
    cardBackImageUrl: card.cardBackImageUrl ?? null,
    iconUrl: card.iconUrl ?? null,
    health: card.health ?? null,
    defenseDice: card.defenseDice ?? null,
    agilityDice: card.agilityDice ?? null,
    moveStep: card.moveStep ?? null,
    moveRun: card.moveRun ?? null,
    size: card.size ?? null,
    faith: Array.isArray(card.faith) ? card.faith : [],
    actions: (card.actions ?? []).map((action: Record<string, any>, index: number) => ({
      id: `second-action-${index}`,
      source: action.source ?? 'front',
      row: action.row ?? 1,
      sortOrder: action.sortOrder ?? index,
      name: action.name ?? '',
      kind: action.kind ?? 'action',
      timeCost: action.timeCost ?? null,
      range: action.range ?? null,
      damage: action.damage ?? null,
      damageType: action.damageType ?? null,
      pool: action.pool ?? { attack: 0, mastery: 0, agility: 0 },
      properties: Array.isArray(action.properties) ? action.properties : [],
      text: action.text ?? null,
    })),
    abilities: (card.abilities ?? []).map((ability: Record<string, any>, index: number) => ({
      id: `second-ability-${index}`,
      name: ability.name ?? '',
      text: ability.text ?? '',
      sortOrder: ability.sortOrder ?? index,
    })),
    keywords: Array.isArray(card.keywords) ? card.keywords : [],
  };
};

const unitCardDto = (unit: UnitWithCardRelations) => ({
  cardName: unit.cardName,
  health: unit.health,
  defenseDice: unit.defenseDice,
  agilityDice: unit.agilityDice,
  moveStep: unit.moveStep,
  moveRun: unit.moveRun,
  size: unit.size,
  faith: parseJson<string[]>(unit.faithJson, []),
  secondCard: secondCardDto(unit),
  actions: (unit.actions ?? []).map((action) => ({
    id: action.id,
    source: action.source,
    row: action.row,
    sortOrder: action.sortOrder,
    name: action.name,
    kind: action.kind,
    timeCost: action.timeCost,
    range: action.range,
    damage: action.damage,
    damageType: action.damageType,
    pool: {
      attack: action.attackDice,
      mastery: action.masteryDice,
      agility: action.agilityDice,
    },
    properties: parseJson<string[]>(action.propertiesJson, []),
    text: action.text,
  })),
  abilities: (unit.abilities ?? []).map((ability) => ({
    id: ability.id,
    name: ability.name,
    text: ability.text,
    sortOrder: ability.sortOrder,
  })),
  keywords: (unit.keywords ?? []).map((keyword) => keyword.keyword),
});

const unitCardInclude = {
  actions: { orderBy: { sortOrder: "asc" as const } },
  abilities: { orderBy: { sortOrder: "asc" as const } },
  keywords: { orderBy: { sortOrder: "asc" as const } },
};

// --- ЭНДПОИНТЫ ---

// 0. Справка по API. В портативной сборке корень занят интерфейсом,
// поэтому та же справка доступна по /api.
const apiInfo: express.RequestHandler = (_req, res) => {
  res.json({
    name: "Tornscape Tabletop API",
    source: "https://armybuilder.torn-world.com",
    endpoints: [
      "GET /api/health",
      "POST /api/battle-logs",
      "GET /api/catalog",
      "GET /api/formats",
      "GET /api/domains",
      "GET /api/factions?domainSlug=<slug>",
      "GET /api/heroes?factionSlug=<slug>",
      "GET /api/heroes/:slug",
      "GET /api/heroes/:slug/roster",
      "GET /api/units?heroSlug=<slug>",
    ],
  });
};

app.get("/api", apiInfo);
app.get("/", (req, res, next) => {
  if (HAS_STATIC) {
    next();
    return;
  }
  apiInfo(req, res, next);
});

// 1. Проверка живости сервера
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// 1б. Итоговый журнал партии: все файлы складываются в одну папку проекта.
app.post("/api/battle-logs", async (req, res) => {
  try {
    const journal = req.body as BattleJournalFileData;
    if (
      !journal ||
      (journal.version !== 1 && journal.version !== 2) ||
      typeof journal.id !== "string" ||
      !Array.isArray(journal.entries)
    ) {
      res.status(400).json({ error: "Некорректный журнал партии" });
      return;
    }
    const base = battleJournalFileBase(journal);
    await fs.mkdir(BATTLE_LOG_DIR, { recursive: true });
    await Promise.all([
      fs.writeFile(
        path.join(BATTLE_LOG_DIR, `${base}.json`),
        battleJournalToJson(journal),
        "utf8",
      ),
      fs.writeFile(
        path.join(BATTLE_LOG_DIR, `${base}.md`),
        battleJournalToMarkdown(journal),
        "utf8",
      ),
    ]);
    res.status(201).json({
      saved: true,
      base,
      folder: "logs/battle-journal",
    });
  } catch (error) {
    console.error("Не удалось сохранить журнал партии:", error);
    res.status(500).json({ error: "Ошибка сохранения журнала партии" });
  }
});

// 1в. Приоры агента: пустой файл или отсутствие папки — не ошибка.
app.get("/api/agent-priors", async (_req, res) => {
  try {
    const raw = await fs.readFile(AGENT_PRIORS_PATH, "utf8");
    const parsed = JSON.parse(raw) as AgentPriors;
    if (parsed?.version !== 2) {
      res.json(emptyAgentPriors());
      return;
    }

    // Сверяем средние цены из журналов с текущим каталогом. Если цена
    // изменилась, UI получает stale=true и снижает доверие к приорам.
    const [units, heroes] = await Promise.all([
      prisma.unit.findMany({
        select: { slug: true, name: true, points: true },
      }),
      prisma.hero.findMany({
        select: { slug: true, name: true, points: true },
      }),
    ]);
    const currentPrices = new Map<string, number>();
    for (const item of [...units, ...heroes]) {
      currentPrices.set(item.slug, item.points);
      currentPrices.set(item.name, item.points);
    }
    const entries = Object.entries(parsed.units ?? {})
      .filter(([, prior]) => (prior.pointsSamples ?? 0) > 0)
      .map(([key, prior]) => {
        const current =
          (prior.slug ? currentPrices.get(prior.slug) : undefined) ??
          (prior.unitId ? currentPrices.get(prior.unitId) : undefined) ??
          currentPrices.get(prior.name) ??
          prior.points;
        return `${key}=${Number(current).toFixed(2)}`;
      })
      .sort();
    const currentFingerprint =
      entries.length > 0 ? priceFingerprint(entries) : null;
    res.json({
      ...parsed,
      catalog: {
        ...parsed.catalog,
        stale: Boolean(
          parsed.catalog?.fingerprint &&
            currentFingerprint &&
            parsed.catalog.fingerprint !== currentFingerprint,
        ),
        currentFingerprint,
      },
    });
  } catch {
    res.json(emptyAgentPriors());
  }
});

// 2. Размеры каталога и доступные форматы ростера
app.get("/api/catalog", async (_req, res) => {
  try {
    const [domains, factions, heroes, units, spells, equipment, formats] = await Promise.all([
      prisma.domain.count(),
      prisma.faction.count(),
      prisma.hero.count(),
      prisma.unit.count(),
      prisma.spell.count(),
      prisma.equipment.count(),
      prisma.rosterFormat.findMany({ orderBy: { points: "asc" } }),
    ]);

    res.json({ domains, factions, heroes, units, spells, equipment, formats });
  } catch (error) {
    console.error("Не удалось получить сводку каталога:", error);
    res.status(500).json({ error: "Ошибка при получении сводки каталога" });
  }
});

// 2a. Импорт отряда по коду официального armybuilder.
// Код вида xlwr2 редиректит на публичную страницу отряда, где состав
// лежит в window.gon.roster. Запрос делаем на сервере, чтобы обойти CORS.
app.get("/api/roster-code/:code", async (req, res) => {
  const code = String(req.params.code ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) {
    res.status(400).json({ error: "Некорректный код отряда" });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(
      `https://armybuilder.torn-world.com/${encodeURIComponent(code)}`,
      { redirect: "follow", signal: controller.signal },
    );
    if (!response.ok) {
      res.status(404).json({ error: `Отряд с кодом «${code}» не найден` });
      return;
    }
    const html = await response.text();
    const match = html.match(/gon\.roster=(\{[\s\S]*?\});/);
    if (!match?.[1]) {
      res.status(404).json({ error: `Для кода «${code}» не найден состав отряда` });
      return;
    }
    const roster = JSON.parse(match[1]) as Record<string, unknown>;
    res.json({ code, roster });
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    console.error("Не удалось загрузить отряд по коду:", error);
    res.status(aborted ? 504 : 502).json({
      error: aborted
        ? "Официальный armybuilder не ответил вовремя"
        : "Не удалось получить отряд с официального armybuilder",
    });
  } finally {
    clearTimeout(timeout);
  }
});

// 3. Форматы ростера (200 / 300 / 400 очков)
app.get("/api/formats", async (_req, res) => {
  try {
    const formats = await prisma.rosterFormat.findMany({ orderBy: { points: "asc" } });
    res.json(formats);
  } catch (error) {
    console.error("Не удалось получить форматы:", error);
    res.status(500).json({ error: "Ошибка при получении форматов" });
  }
});

// 4. Домены
app.get("/api/domains", async (_req, res) => {
  try {
    const domains = await prisma.domain.findMany({
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { factions: true } } },
    });

    res.json(
      domains.map((domain) => ({
        id: domain.id,
        slug: domain.slug,
        name: domain.name,
        imageUrl: domain.imageUrl,
        sortOrder: domain.sortOrder,
        factionCount: domain._count.factions,
      })),
    );
  } catch (error) {
    console.error("Не удалось получить домены:", error);
    res.status(500).json({ error: "Ошибка при получении доменов" });
  }
});

// 5. Фракции (можно фильтровать по домену)
app.get("/api/factions", async (req, res) => {
  try {
    const domainSlug = req.query["domainSlug"] ? String(req.query["domainSlug"]) : undefined;

    const factions = await prisma.faction.findMany({
      where: domainSlug ? { domain: { slug: domainSlug } } : undefined,
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        domain: { select: { slug: true } },
        _count: { select: { heroes: true } },
      },
    });

    res.json(
      factions.map((faction) => ({
        id: faction.id,
        slug: faction.slug,
        name: faction.name,
        description: faction.description,
        imageUrl: faction.imageUrl,
        domainId: faction.domainId,
        domainSlug: faction.domain?.slug ?? null,
        sortOrder: faction.sortOrder,
        heroCount: faction._count.heroes,
      })),
    );
  } catch (error) {
    console.error("Не удалось получить фракции:", error);
    res.status(500).json({ error: "Ошибка при получении фракций" });
  }
});

// 6. Лидеры (можно фильтровать по фракции)
app.get("/api/heroes", async (req, res) => {
  try {
    const factionSlug = req.query["factionSlug"] ? String(req.query["factionSlug"]) : undefined;

    const heroes = await prisma.hero.findMany({
      where: factionSlug ? { faction: { slug: factionSlug } } : undefined,
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        faction: { select: { slug: true, name: true, domain: { select: { slug: true } } } },
        _count: { select: { unitOptions: true, spellOptions: true, equipmentOptions: true } },
      },
    });

    res.json(
      heroes.map((hero) => ({
        id: hero.id,
        slug: hero.slug,
        name: hero.name,
        nameEn: hero.nameEn,
        points: hero.points,
        imageUrl: hero.imageUrl,
        cardImageUrl: hero.cardImageUrl,
        cardBackImageUrl: hero.cardBackImageUrl,
        factionId: hero.factionId,
        factionSlug: hero.faction.slug,
        factionName: hero.faction.name,
        domainSlug: hero.faction.domain?.slug ?? null,
        unitCount: hero._count.unitOptions,
        spellCount: hero._count.spellOptions,
        equipmentCount: hero._count.equipmentOptions,
      })),
    );
  } catch (error) {
    console.error("Не удалось получить лидеров:", error);
    res.status(500).json({ error: "Ошибка при получении лидеров" });
  }
});

// 7. Полная карточка лидера: юниты, заклинания и снаряжение с лимитами
app.get("/api/heroes/:slug", async (req, res) => {
  try {
    const hero = await prisma.hero.findUnique({
      where: { slug: req.params.slug },
      include: {
        faction: { select: { slug: true, name: true, domain: { select: { slug: true } } } },
        actions: { orderBy: { sortOrder: "asc" } },
        abilities: { orderBy: { sortOrder: "asc" } },
        keywords: { orderBy: { sortOrder: "asc" } },
        // Как на armybuilder: списки выбора отсортированы по weight по
        // возрастанию (сначала дешёвые отряды, в конце уникальные персонажи).
        unitOptions: {
          orderBy: [{ weight: "asc" }, { sortOrder: "asc" }],
          include: {
            unit: { include: unitCardInclude },
            requires: { orderBy: [{ weight: "asc" }, { unitName: "asc" }] },
          },
        },
        spellOptions: {
          orderBy: [{ weight: "asc" }, { sortOrder: "asc" }],
          include: { spell: true },
        },
        equipmentOptions: {
          orderBy: [{ weight: "asc" }, { sortOrder: "asc" }],
          include: { equipment: true },
        },
      },
    });

    if (!hero) {
      res.status(404).json({ error: "Лидер не найден" });
      return;
    }

    // Спутники приходят вложенными требованиями: собираем их отдельно,
    // чтобы интерфейс знал, какой родитель их открывает.
    const requirements = await prisma.heroUnitRequirement.findMany({
      where: { option: { heroId: hero.id } },
      include: { option: { include: { unit: true } } },
      orderBy: [{ weight: "asc" }, { unitName: "asc" }],
    });
    const requirementSlugs = [...new Set(requirements.map((item) => item.unitSlug))];
    const companionCatalog = await prisma.unit.findMany({
      where: { slug: { in: requirementSlugs } },
      include: unitCardInclude,
    });
    const companionBySlug = new Map(companionCatalog.map((unit) => [unit.slug, unit]));
    const companionUnits = requirements.map((requirement) => ({
      requirement,
      unit: companionBySlug.get(requirement.unitSlug) ?? null,
    }));

    res.json({
      hero: {
        id: hero.id,
        slug: hero.slug,
        name: hero.name,
        nameEn: hero.nameEn,
        points: hero.points,
        imageUrl: hero.imageUrl,
        cardImageUrl: hero.cardImageUrl,
        cardBackImageUrl: hero.cardBackImageUrl,
        factionId: hero.factionId,
        factionSlug: hero.faction.slug,
        factionName: hero.faction.name,
        domainSlug: hero.faction.domain?.slug ?? null,
        unitCount: hero.unitOptions.length,
        spellCount: hero.spellOptions.length,
        equipmentCount: hero.equipmentOptions.length,
        ...unitCardDto(hero),
      },
      units: hero.unitOptions.map((option) => ({
        optionId: option.id,
        unitId: option.unitId,
        slug: option.unit.slug,
        name: option.unit.name,
        points: option.points,
        limit: option.limit,
        weight: option.weight,
        uniqKey: option.unit.uniqKey,
        imageUrl: option.unit.imageUrl,
        cardImageUrl: option.unit.cardImageUrl,
        cardBackImageUrl: option.unit.cardBackImageUrl,
        ...unitCardDto(option.unit),
        requires: option.requires.map((requirement) => ({
          slug: requirement.unitSlug,
          name: requirement.unitName,
          limit: requirement.limit,
          points: requirement.points,
          weight: requirement.weight,
        })),
      })),
      // Привязанные юниты (Гомункул, Боевой пёс, Штальхунд …): слаг спутника
      // хранится в HeroUnitRequirement, изображения — в справочнике Unit.
      companions: companionUnits.map(({ requirement, unit }) => ({
        slug: requirement.unitSlug,
        name: requirement.unitName,
        // Спутник стоит своих очков — в API он приходит с point_cost.
        points: requirement.points ?? unit?.points ?? 0,
        parentSlug: requirement.option.unit.slug,
        parentName: requirement.option.unit.name,
        parentWeight: requirement.option.weight,
        limit: requirement.limit,
        weight: requirement.weight,
        imageUrl: unit?.imageUrl ?? null,
        cardImageUrl: unit?.cardImageUrl ?? null,
        cardBackImageUrl: unit?.cardBackImageUrl ?? null,
        ...(unit ? unitCardDto(unit) : {}),
      })),
      spells: hero.spellOptions.map((option) => ({
        optionId: option.id,
        spellId: option.spellId,
        slug: option.spell.slug,
        name: option.spell.name,
        limit: option.limit,
        weight: option.weight,
        domainSlug: option.spell.domainSlug,
        imageUrl: option.spell.imageUrl,
        faithCost: option.spell.faithCostJson
          ? JSON.parse(option.spell.faithCostJson)
          : null,
        rarity: option.spell.rarity,
        tags: option.spell.keywordsJson
          ? JSON.parse(option.spell.keywordsJson)
          : [],
        conditionText: option.spell.conditionText,
        effectText: option.spell.effectText,
      })),
      equipment: hero.equipmentOptions.map((option) => ({
        optionId: option.id,
        equipmentId: option.equipmentId,
        slug: option.equipment.slug,
        name: option.equipment.name,
        points: option.points,
        limit: option.limit,
        weight: option.weight,
        imageUrl: option.equipment.imageUrl,
        tags: option.equipment.keywordsJson
          ? JSON.parse(option.equipment.keywordsJson)
          : [],
        effectText: option.equipment.effectText,
      })),
    });
  } catch (error) {
    console.error("Не удалось получить лидера:", error);
    res.status(500).json({ error: "Ошибка при получении лидера" });
  }
});

// 8. Универсальный список юнитов: все или доступные конкретному лидеру
app.get("/api/units", async (req, res) => {
  try {
    const heroSlug = req.query["heroSlug"] ? String(req.query["heroSlug"]) : undefined;

    if (heroSlug) {
      const hero = await prisma.hero.findUnique({
        where: { slug: heroSlug },
        include: {
          unitOptions: {
            include: { unit: { include: unitCardInclude } },
            orderBy: [{ weight: "asc" }, { sortOrder: "asc" }],
          },
        },
      });

      if (!hero) {
        res.status(404).json({ error: "Лидер не найден" });
        return;
      }

      res.json(
        hero.unitOptions.map((option) => ({
          id: option.unitId,
          slug: option.unit.slug,
          name: option.unit.name,
          points: option.points,
          limit: option.limit,
          weight: option.weight,
          uniqKey: option.unit.uniqKey,
          imageUrl: option.unit.imageUrl,
          cardImageUrl: option.unit.cardImageUrl,
          cardBackImageUrl: option.unit.cardBackImageUrl,
          ...unitCardDto(option.unit),
        })),
      );
      return;
    }

    const units = await prisma.unit.findMany({
      orderBy: { name: "asc" },
      include: unitCardInclude,
    });
    res.json(
      units.map((unit) => ({
        id: unit.id,
        slug: unit.slug,
        name: unit.name,
        points: unit.points,
        limit: unit.limit,
        uniqKey: unit.uniqKey,
        imageUrl: unit.imageUrl,
        cardImageUrl: unit.cardImageUrl,
        cardBackImageUrl: unit.cardBackImageUrl,
        weight: unit.weight,
        ...unitCardDto(unit),
      })),
    );
  } catch (error) {
    console.error("Не удалось получить юнитов:", error);
    res.status(500).json({ error: "Ошибка при получении юнитов" });
  }
});

// 9. Юнит по ID или слагу
app.get("/api/units/:idOrSlug", async (req, res) => {
  try {
    const unit = await prisma.unit.findFirst({
      where: { OR: [{ id: req.params.idOrSlug }, { slug: req.params.idOrSlug }] },
      include: unitCardInclude,
    });

    if (!unit) {
      res.status(404).json({ error: "Юнит не найден" });
      return;
    }

    res.json({
      id: unit.id,
      slug: unit.slug,
      name: unit.name,
      points: unit.points,
      limit: unit.limit,
      uniqKey: unit.uniqKey,
      imageUrl: unit.imageUrl,
      cardImageUrl: unit.cardImageUrl,
      cardBackImageUrl: unit.cardBackImageUrl,
      weight: unit.weight,
      ...unitCardDto(unit),
    });
  } catch (error) {
    console.error("Не удалось получить юнита:", error);
    res.status(500).json({ error: "Ошибка при получении юнита" });
  }
});

// 10. Сохранение ростера: сервер повторно проверяет лимиты и бюджет очков
app.post("/api/rosters", async (req, res) => {
  try {
    const body = req.body as {
      name?: string;
      domainSlug?: string;
      factionSlug?: string;
      heroSlug?: string;
      formatPoints?: number;
      units?: { slug: string; quantity: number }[];
      companions?: { slug: string; quantity: number }[];
      spells?: { slug: string; quantity: number }[];
      equipment?: { slug: string; quantity: number }[];
    };

    if (!body.heroSlug) {
      res.status(400).json({ error: "Не выбран лидер" });
      return;
    }

    const hero = await prisma.hero.findUnique({
      where: { slug: body.heroSlug },
      include: {
        faction: { include: { domain: true } },
        unitOptions: { include: { unit: true } },
        spellOptions: { include: { spell: true } },
        equipmentOptions: { include: { equipment: true } },
      },
    });

    if (!hero) {
      res.status(404).json({ error: "Лидер не найден" });
      return;
    }

    const formatPoints = Number(body.formatPoints ?? 200);
    const problems: string[] = [];
    let points = hero.points;

    // Требования всех юнитов лидера — из них собираются спутники.
    const requirementRows = await prisma.heroUnitRequirement.findMany({
      where: { option: { heroId: hero.id } },
      include: { option: { include: { unit: true } } },
    });
    const requirementsFlat = requirementRows.map((row) => ({
      unitSlug: row.unitSlug,
      unitName: row.unitName,
      limit: row.limit,
      points: row.points ?? 0,
      parentSlug: row.option.unit.slug,
      parentName: row.option.unit.name,
    }));

    const selectedUnits = (body.units ?? []).map((entry) => {
      const option = hero.unitOptions.find((item) => item.unit.slug === entry.slug);

      if (!option) {
        problems.push(`Юнит «${entry.slug}» недоступен лидеру ${hero.name}.`);
        return null;
      }

      if (entry.quantity < 1 || entry.quantity > option.limit) {
        problems.push(`«${option.unit.name}»: допустимо от 1 до ${option.limit} шт.`);
      }

      points += option.points * entry.quantity;

      return { unitId: option.unitId, quantity: entry.quantity, points: option.points, uniqKey: option.unit.uniqKey, name: option.unit.name };
    });

    const selectedSpells = (body.spells ?? []).flatMap((entry) => {
      const option = hero.spellOptions.find((item) => item.spell.slug === entry.slug);
      if (!option) {
        problems.push(`Карта Бога «${entry.slug}» недоступно лидеру ${hero.name}.`);
        return [];
      }
      if (entry.quantity < 1 || entry.quantity > option.limit) {
        problems.push(`Карта Бога «${option.spell.name}»: допустимо от 1 до ${option.limit} шт.`);
      }
      return [{ spellId: option.spellId, quantity: entry.quantity }];
    });

    // Количество заклинаний в ростере строго фиксировано: ни больше, ни меньше.
    const spellCount = selectedSpells.reduce((total, entry) => total + entry.quantity, 0);

    if (spellCount !== SPELLS_PER_ROSTER) {
      problems.push(
        `Карты Богов: ${spellCount} из ${SPELLS_PER_ROSTER} — в ростере должно быть ровно ${SPELLS_PER_ROSTER}.`,
      );
    }

    const selectedEquipment = (body.equipment ?? []).flatMap((entry) => {
      const option = hero.equipmentOptions.find((item) => item.equipment.slug === entry.slug);
      if (!option) {
        problems.push(`Снаряжение «${entry.slug}» недоступно лидеру ${hero.name}.`);
        return [];
      }
      if (entry.quantity < 1 || entry.quantity > option.limit) {
        problems.push(`Снаряжение «${option.equipment.name}»: допустимо от 1 до ${option.limit} шт.`);
      }
      points += option.points * entry.quantity;
      return [{ equipmentId: option.equipmentId, quantity: entry.quantity, points: option.points }];
    });

    // Спутники: лимит кратен количеству родителей в ростере — как на
    // armybuilder, где max_quantity = родители × вложенный лимит.
    for (const entry of body.companions ?? []) {
      const requirement = requirementsFlat.find((item) => item.unitSlug === entry.slug);

      if (!requirement) {
        problems.push(`Юнит «${entry.slug}» не является спутником лидера ${hero.name}.`);
        continue;
      }

      const parentInBody = (body.units ?? []).find(
        (unit) => unit.slug === requirement.parentSlug,
      );
      const parentCount = parentInBody?.quantity ?? 0;
      const limit = requirement.limit * parentCount;

      if (entry.quantity < 1 || entry.quantity > limit) {
        problems.push(
          `«${requirement.unitName}»: допустимо от 1 до ${limit} шт. (по ${requirement.limit} на каждого «${requirement.parentName}»).`,
        );
      }

      // Спутник стоит своих очков — учитываем их в бюджете ростера.
      points += requirement.points * entry.quantity;
    }

    // Взаимоисключающие юниты: только один вариант на uniqKey.
    const uniqGroups = new Map<string, string[]>();

    for (const unit of selectedUnits) {
      if (!unit || !unit.uniqKey) continue;
      const group = uniqGroups.get(unit.uniqKey) ?? [];
      group.push(unit.name);
      uniqGroups.set(unit.uniqKey, group);
    }

    for (const names of uniqGroups.values()) {
      if (names.length > 1) {
        problems.push(`Взаимоисключающие юниты: ${names.join(", ")}.`);
      }
    }

    if (points > formatPoints) {
      problems.push(`Превышен бюджет: ${points} из ${formatPoints} очков.`);
    }

    if (problems.length > 0) {
      res.status(422).json({ error: "Ростер не прошёл проверку", problems });
      return;
    }

    const format = await prisma.rosterFormat.findFirst({ where: { points: formatPoints } });

    const roster = await prisma.roster.create({
      data: {
        name: body.name?.trim() || `Ростер ${hero.name}`,
        domainId: hero.faction.domainId,
        factionId: hero.factionId,
        heroId: hero.id,
        formatId: format?.id ?? null,
        maxPoints: formatPoints,
        points,
        units: {
          create: selectedUnits.flatMap((unit) =>
            unit ? [{ unitId: unit.unitId, quantity: unit.quantity, points: unit.points }] : [],
          ),
        },
        spells: { create: selectedSpells },
        equipment: { create: selectedEquipment },
      },
      include: { units: true, spells: true, equipment: true },
    });

    res.status(201).json(roster);
  } catch (error) {
    console.error("Не удалось сохранить ростер:", error);
    res.status(500).json({ error: "Ошибка при сохранении ростера" });
  }
});

// Портативная сборка: тот же сервер отдаёт интерфейс и API с одного адреса.
// В dev-режиме папки www нет, поэтому статическая раздача не включается.
if (HAS_STATIC) {
  app.use(express.static(STATIC_DIR));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api/")) {
      next();
      return;
    }
    res.sendFile(INDEX_HTML);
  });
}

// 404 для неизвестных маршрутов (в формате JSON, а не HTML от Express)
app.use((_req, res) => {
  res.status(404).json({ error: "Маршрут не найден" });
});

const openBrowser = (url: string) => {
  const command =
    process.platform === "win32"
      ? "cmd.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
};

// Запуск сервера
const server = TLS_ENABLED
  ? createHttpsServer(TLS_OPTIONS!, app)
  : createHttpServer(app);

server.once("listening", () => {
  const address = server.address();
  const actualPort =
    typeof address === "object" && address !== null ? address.port : PORT;
  const openHost = HOST && HOST !== "0.0.0.0" ? HOST : "localhost";
  const protocol = TLS_ENABLED ? "https" : "http";
  const wsProtocol = TLS_ENABLED ? "wss" : "ws";
  const url = `${protocol}://${openHost}:${actualPort}`;
  console.log(`Сервер запущен на ${url}`);
  if (NETWORK_MODE) {
    console.log(
      `Сетевой режим: ${wsProtocol}://${openHost}:${actualPort}/ws, менеджер нескольких комнат`,
    );
    for (const lanUrl of lanUrls(actualPort, TLS_ENABLED)) {
      console.log(`  для гостя: ${lanUrl}`);
    }
  }
  if (OPEN_BROWSER) {
    openBrowser(url);
  }
});

const startServer = async (): Promise<void> => {
  if (NETWORK_MODE) {
    const { attachRoomManager } = await import("./network/manager.js");
    networkRoom = attachRoomManager(server, {
      urls: () => lanUrls(PORT, TLS_ENABLED),
      roomsDir: path.join(process.cwd(), 'data', 'network-rooms'),
      password: process.env.NETWORK_PASSWORD?.trim() || undefined,
    });
  }
  if (HOST) {
    server.listen(PORT, HOST);
  } else {
    server.listen(PORT);
  }
};

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Порт ${PORT} уже занят. Закройте другой экземпляр игры или измените PORT в START.bat.`,
    );
  } else {
    console.error("Не удалось запустить сервер:", error);
  }
  process.exitCode = 1;
});

void startServer().catch(error => {
  console.error("Не удалось запустить сетевой сервер:", error);
  process.exitCode = 1;
});

// Аккуратно закрываем соединение с БД при остановке процесса
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    networkRoom?.close();
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
  });
}
