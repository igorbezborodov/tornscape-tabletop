// src/lib/rosterRules.ts
// Правила набора армии, повторяющие логику https://armybuilder.torn-world.com:
// формат (200/300/400 очков) → домен → фракция → лидер → юниты, заклинания
// и снаряжение с лимитами количества.
//
// Модуль намеренно не зависит ни от DOM, ни от Prisma: его импортируют и
// React-компоненты, и Express-сервер, поэтому проверки совпадают.

import { SPELLS_PER_ROSTER } from './rosterLimits';
import type {
  ActionKind,
  ActionTile,
  DamageType,
  DefenseArcs,
  DefensePool,
  DomainSlug,
  EquipmentBonuses,
  MiniSize,
  RosterUnitInput,
  StateMarker,
} from '../types/game';

// Константа живёт в отдельном модуле без импортов: её подключает сервер,
// собираемый с moduleResolution=NodeNext.
export { SPELLS_PER_ROSTER };

/** Юнит, который идёт «в комплекте» с выбранным юнитом (например, псарь → боевые псы). */
export type UnitRequirement = {
  slug: string;
  name: string;
  limit: number;
  points: number | null;
  /** Порядок у armybuilder (по возрастанию). */
  weight: number;
};

/** Плитка действия с карты (структура ответа API). */
export type RosterUnitAction = {
  id: string;
  source: string;
  row: number;
  sortOrder: number;
  name: string;
  /** meleeAttack | rangedAttack | reaction | action. */
  kind: string;
  timeCost: number | null;
  range: number | null;
  damage: number | null;
  damageType: string | null;
  pool: { attack: number; mastery: number; agility: number };
  properties: string[];
  text: string | null;
};

export type RosterUnitAbility = {
  id: string;
  name: string;
  text: string;
  sortOrder: number;
};

/** Распознанная карта лидера (поля совпадают с карточкой юнита). */
export type RosterHeroCard = {
  cardName: string | null;
  health: number | null;
  defenseDice: number | null;
  agilityDice: number | null;
  moveStep: number | null;
  moveRun: number | null;
  size: MiniSize | null;
  faith: string[];
  actions: RosterUnitAction[];
  abilities: RosterUnitAbility[];
  keywords: string[];
};

/** Вторая карточка Составной миниатюры (Хвост Линдвурма). */
export type RosterSecondCard = RosterHeroCard & {
  name: string;
  cardImageUrl: string | null;
  cardBackImageUrl: string | null;
  iconUrl: string | null;
};

export type RosterUnitOption = {
  optionId: string;
  unitId: string;
  slug: string;
  name: string;
  /** Стоимость одной модели в очках. */
  points: number;
  /** Максимум моделей у выбранного лидера. */
  limit: number;
  /** Порядок в списке выбора: armybuilder сортирует по weight по возрастанию. */
  weight: number;
  /** Взаимоисключающие варианты одного персонажа (taorgas, aldvin, …). */
  uniqKey: string | null;
  imageUrl: string | null;
  cardImageUrl: string | null;
  /** Обратная сторона двусторонней карты (лицо с текстом умений). */
  cardBackImageUrl: string | null;
  /** Распознанные данные карты (null, пока карта не размечена). */
  cardName?: string | null;
  health?: number | null;
  defenseDice?: number | null;
  agilityDice?: number | null;
  moveStep?: number | null;
  moveRun?: number | null;
  size?: MiniSize | null;
  faith?: string[];
  actions?: RosterUnitAction[];
  abilities?: RosterUnitAbility[];
  keywords?: string[];
  /** Вторая карточка Составной миниатюры, если карта её печатает. */
  secondCard?: RosterSecondCard | null;
  requires: UnitRequirement[];
};

export type RosterSpellOption = {
  optionId: string;
  spellId: string;
  slug: string;
  name: string;
  limit: number;
  /** Порядок в списке заклинаний (по возрастанию). */
  weight: number;
  domainSlug: string | null;
  imageUrl: string | null;
  faithCost?: number | string | Record<string, number> | null;
  rarity?: string | null;
  tags?: string[];
  conditionText?: string | null;
  effectText?: string | null;
};

export type RosterEquipmentOption = {
  optionId: string;
  equipmentId: string;
  slug: string;
  name: string;
  points: number;
  limit: number;
  /** Порядок в списке снаряжения (по возрастанию). */
  weight: number;
  imageUrl: string | null;
  /** Ограничения носителя: «Персонаж» или конкретное имя. */
  tags?: string[];
  effectText?: string | null;
};

/**
 * Привязанный юнит: доступен только после того, как в ростер добавлен
 * родитель (например, «Гомункул Помощник» открывается Некро-Алхимиком).
 * Стоимость у спутника своя, поэтому он расходует очки как обычный юнит.
 */
export type RosterCompanionOption = {
  slug: string;
  name: string;
  /** Стоимость одной модели в очках. */
  points: number;
  /** Родительский юнит, который открывает спутника. */
  parentSlug: string;
  parentName: string;
  /** weight родителя — спутник всегда выводится сразу под ним. */
  parentWeight: number;
  /** Максимум спутников на одного родителя. */
  limit: number;
  /** Собственный weight спутника (порядок среди «детей» родителя). */
  weight: number;
  imageUrl: string | null;
  cardImageUrl: string | null;
  cardBackImageUrl: string | null;
  /** Распознанные данные карты спутника. */
  cardName: string | null;
  health: number | null;
  defenseDice: number | null;
  agilityDice: number | null;
  moveStep: number | null;
  moveRun: number | null;
  size: MiniSize | null;
  faith: string[];
  actions: RosterUnitAction[];
  abilities: RosterUnitAbility[];
  keywords: string[];
};

export type SelectedCompanion = RosterCompanionOption & { quantity: number };

export type SelectedUnit = RosterUnitOption & { quantity: number };
export type SelectedSpell = RosterSpellOption & { quantity: number };

/**
 * Персонаж ростера, на которого можно надеть снаряжение. armybuilder не
 * хранит носителя (в `structure.equipment` есть только id, количество и
 * стоимость), поэтому назначение живёт в клиентском состоянии ростера.
 */
export type EquipmentBearer = {
  slug: string;
  name: string;
  /** Лидер, обычный юнит или спутник — влияет только на подпись. */
  kind: 'hero' | 'unit' | 'companion';
  /** Ключевые слова карты: нужны для ограничения «Персонаж». */
  keywords: string[];
};

export type SelectedEquipment = RosterEquipmentOption & {
  quantity: number;
  /** Кому розданы экземпляры: не больше `quantity` персонажей. */
  bearers: EquipmentBearer[];
};

export type RosterSelection = {
  domainSlug: string | null;
  domainName: string | null;
  factionSlug: string | null;
  factionName: string | null;
  heroSlug: string | null;
  heroName: string | null;
  heroPoints: number;
  /** Портрет лидера для поля боя. */
  heroImageUrl: string | null;
  /** Лицевая сторона карты лидера (для карточки в бою). */
  heroCardImageUrl: string | null;
  /** Обратная сторона карты лидера (рубашка с текстом умений). */
  heroCardBackImageUrl: string | null;
  /** Карта лидера (загружается вместе с карточкой лидера). */
  heroCard: RosterHeroCard | null;
  formatPoints: number;
  units: SelectedUnit[];
  /** Спутники, открытые выбранными юнитами (в очки не входят). */
  companions: SelectedCompanion[];
  spells: SelectedSpell[];
  equipment: SelectedEquipment[];
};

export type CanAddVerdict = { allowed: boolean; reason: string | null };

export const createEmptySelection = (formatPoints: number): RosterSelection => ({
  domainSlug: null,
  domainName: null,
  factionSlug: null,
  factionName: null,
  heroSlug: null,
  heroName: null,
  heroPoints: 0,
  heroImageUrl: null,
  heroCardImageUrl: null,
  heroCardBackImageUrl: null,
  heroCard: null,
  formatPoints,
  units: [],
  companions: [],
  spells: [],
  equipment: [],
});

const sumUnits = (units: SelectedUnit[]): number =>
  units.reduce((total, unit) => total + unit.points * unit.quantity, 0);

const sumCompanions = (companions: SelectedCompanion[]): number =>
  companions.reduce((total, companion) => total + companion.points * companion.quantity, 0);

const sumEquipment = (equipment: SelectedEquipment[]): number =>
  equipment.reduce((total, item) => total + item.points * item.quantity, 0);

/** Стоимость ростера: лидер + юниты со спутниками + снаряжение (заклинания бесплатны). */
export const selectionPoints = (selection: RosterSelection): number =>
  selection.heroPoints +
  sumUnits(selection.units) +
  sumCompanions(selection.companions) +
  sumEquipment(selection.equipment);

/** Моделей в ростере: обычные юниты плюс спутники (они тоже выходят на поле). */
export const selectionUnitCount = (selection: RosterSelection): number =>
  selection.units.reduce((total, unit) => total + unit.quantity, 0) +
  selection.companions.reduce((total, companion) => total + companion.quantity, 0);

/** Сумма количеств всех заклинаний ростера — сравнивается с SPELLS_PER_ROSTER. */
export const selectionSpellCount = (selection: RosterSelection): number =>
  selection.spells.reduce((total, spell) => total + spell.quantity, 0);

/** Сколько ещё заклинаний можно добрать до обязательных десяти. */
export const spellSlotsLeft = (selection: RosterSelection): number =>
  Math.max(0, SPELLS_PER_ROSTER - selectionSpellCount(selection));

export const quantityOf = (selection: RosterSelection, slug: string): number =>
  selection.units.find((unit) => unit.slug === slug)?.quantity ?? 0;

export const spellQuantityOf = (selection: RosterSelection, slug: string): number =>
  selection.spells.find((spell) => spell.slug === slug)?.quantity ?? 0;

export const equipmentQuantityOf = (selection: RosterSelection, slug: string): number =>
  selection.equipment.find((item) => item.slug === slug)?.quantity ?? 0;

export const equipmentBearersOf = (
  selection: RosterSelection,
  slug: string,
): EquipmentBearer[] => selection.equipment.find((item) => item.slug === slug)?.bearers ?? [];

const bearerKeyOf = (kind: EquipmentBearer['kind'], slug: string): string => `${kind}:${slug}`;

/**
 * Персонажи ростера, которым можно выдать снаряжение: лидер, выбранные
 * юниты и спутники. armybuilder не публикует ограничений «кому что можно
 * надеть», поэтому подходящими считаются все выбранные персонажи.
 */
export const rosterBearers = (selection: RosterSelection): EquipmentBearer[] => {
  const bearers: EquipmentBearer[] = [];

  if (selection.heroSlug) {
    bearers.push({
      slug: bearerKeyOf('hero', selection.heroSlug),
      name: selection.heroName ?? 'Лидер',
      kind: 'hero',
      keywords: selection.heroCard?.keywords ?? [],
    });
  }

  for (const unit of selection.units) {
    if (unit.quantity < 1) continue;
    bearers.push({
      slug: bearerKeyOf('unit', unit.slug),
      name: unit.name,
      kind: 'unit',
      keywords: unit.keywords ?? [],
    });
  }

  for (const companion of selection.companions) {
    if (companion.quantity < 1) continue;
    bearers.push({
      slug: bearerKeyOf('companion', companion.slug),
      name: `${companion.name} (к «${companion.parentName}»)`,
      kind: 'companion',
      keywords: companion.keywords ?? [],
    });
  }

  return bearers;
};

/**
 * Убирает носителей, которых больше нет в ростере (удалили юнита или
 * спутника), и лишние назначения сверх текущего количества экземпляров.
 */
const pruneBearers = (selection: RosterSelection): RosterSelection => {
  if (selection.equipment.length === 0) return selection;

  const validKeys = new Set(rosterBearers(selection).map((bearer) => bearer.slug));

  return {
    ...selection,
    equipment: selection.equipment.map((item) => {
      const bearers = item.bearers
        .filter((bearer) => validKeys.has(bearer.slug))
        .slice(0, item.quantity);

      return bearers.length === item.bearers.length ? item : { ...item, bearers };
    }),
  };
};

/**
 * Взаимоисключающие юниты: нельзя взять два варианта с одинаковым `uniqKey`
 * (например, «Клинки Таоргаса» и «Молот Таоргаса»).
 */
export const uniqConflictFor = (
  selection: RosterSelection,
  unit: RosterUnitOption,
): string | null => {
  if (!unit.uniqKey) return null;

  const conflict = selection.units.find(
    (selected) =>
      selected.quantity > 0 && selected.uniqKey === unit.uniqKey && selected.slug !== unit.slug,
  );

  return conflict ? conflict.name : null;
};

/** Можно ли добавить ещё одну модель юнита (лимит, уникальность, бюджет очков). */
export const canAddUnit = (
  selection: RosterSelection,
  unit: RosterUnitOption,
): CanAddVerdict => {
  const conflict = uniqConflictFor(selection, unit);
  if (conflict) {
    return { allowed: false, reason: `Несовместимо с «${conflict}»: вариант уже выбран.` };
  }

  if (quantityOf(selection, unit.slug) >= unit.limit) {
    return { allowed: false, reason: `Достигнут лимит: ${unit.limit} шт.` };
  }

  if (selectionPoints(selection) + unit.points > selection.formatPoints) {
    return { allowed: false, reason: `Не хватает очков (лимит ${selection.formatPoints}).` };
  }

  return { allowed: true, reason: null };
};

export const addUnit = (selection: RosterSelection, unit: RosterUnitOption): RosterSelection => {
  if (!canAddUnit(selection, unit).allowed) return selection;

  const existing = selection.units.find((selected) => selected.slug === unit.slug);

  if (existing) {
    return {
      ...selection,
      units: selection.units.map((selected) =>
        selected.slug === unit.slug
          ? { ...selected, quantity: selected.quantity + 1 }
          : selected,
      ),
    };
  }

  return { ...selection, units: [...selection.units, { ...unit, quantity: 1 }] };
};

/**
 * Лимит спутников растёт вместе с числом родителей: как на armybuilder,
 * `max_quantity = количество родителей × вложенный лимит` (два Некро-Алхимика
 * открывают до 4 Гомункулов при лимите 2 на родителя).
 */
export const companionLimitFor = (
  selection: RosterSelection,
  companion: RosterCompanionOption,
): number => {
  const parent = selection.units.find((unit) => unit.slug === companion.parentSlug);
  if (!parent) return 0;
  return companion.limit * parent.quantity;
};

/**
 * Убирает спутников, у которых больше нет родителя в ростере, и обрезает
 * количество до нового лимита: при удалении родителя «висящих» спутников
 * остаться не должно.
 */
const pruneCompanions = (
  units: SelectedUnit[],
  companions: SelectedCompanion[],
): SelectedCompanion[] =>
  companions.flatMap((companion) => {
    const parent = units.find((unit) => unit.slug === companion.parentSlug);
    const limit = parent ? companion.limit * parent.quantity : 0;
    if (limit < 1) return [];
    if (companion.quantity > limit) return [{ ...companion, quantity: limit }];
    return [companion];
  });

export const removeUnit = (selection: RosterSelection, slug: string): RosterSelection => {
  const units = selection.units.flatMap((unit) => {
    if (unit.slug !== slug) return [unit];
    if (unit.quantity <= 1) return [];
    return [{ ...unit, quantity: unit.quantity - 1 }];
  });

  return pruneBearers({
    ...selection,
    units,
    companions: pruneCompanions(units, selection.companions),
  });
};

export const removeUnitAll = (selection: RosterSelection, slug: string): RosterSelection => {
  const units = selection.units.filter((unit) => unit.slug !== slug);

  return pruneBearers({
    ...selection,
    units,
    companions: pruneCompanions(units, selection.companions),
  });
};

export const companionQuantityOf = (selection: RosterSelection, slug: string): number =>
  selection.companions.find((companion) => companion.slug === slug)?.quantity ?? 0;

/** Спутник доступен только после добавления родителя. */
export const canAddCompanion = (
  selection: RosterSelection,
  companion: RosterCompanionOption,
): CanAddVerdict => {
  const limit = companionLimitFor(selection, companion);

  if (limit < 1) {
    return {
      allowed: false,
      reason: `Сначала добавьте «${companion.parentName}» в ростер.`,
    };
  }

  if (companionQuantityOf(selection, companion.slug) >= limit) {
    return {
      allowed: false,
      reason: `Достигнут лимит: ${limit} шт. (по ${companion.limit} на каждого «${companion.parentName}»).`,
    };
  }

  // Спутник стоит своих очков — проверяем бюджет так же, как для юнитов.
  if (selectionPoints(selection) + companion.points > selection.formatPoints) {
    return { allowed: false, reason: `Не хватает очков (лимит ${selection.formatPoints}).` };
  }

  return { allowed: true, reason: null };
};

export const addCompanion = (
  selection: RosterSelection,
  companion: RosterCompanionOption,
): RosterSelection => {
  if (!canAddCompanion(selection, companion).allowed) return selection;

  const existing = selection.companions.find((item) => item.slug === companion.slug);

  if (existing) {
    return {
      ...selection,
      companions: selection.companions.map((item) =>
        item.slug === companion.slug ? { ...item, quantity: item.quantity + 1 } : item,
      ),
    };
  }

  return { ...selection, companions: [...selection.companions, { ...companion, quantity: 1 }] };
};

export const removeCompanion = (selection: RosterSelection, slug: string): RosterSelection =>
  pruneBearers({
    ...selection,
    companions: selection.companions.flatMap((companion) => {
      if (companion.slug !== slug) return [companion];
      if (companion.quantity <= 1) return [];
      return [{ ...companion, quantity: companion.quantity - 1 }];
    }),
  });

export const canAddSpell = (
  selection: RosterSelection,
  spell: RosterSpellOption,
): CanAddVerdict => {
  if (spellQuantityOf(selection, spell.slug) >= spell.limit) {
    return { allowed: false, reason: `Достигнут лимит: ${spell.limit} шт.` };
  }

  // Верхняя граница жёсткая: ровно 10 заклинаний, «про запас» брать нельзя.
  if (selectionSpellCount(selection) >= SPELLS_PER_ROSTER) {
    return {
      allowed: false,
      reason: `Набрано ${SPELLS_PER_ROSTER} заклинаний — это общий лимит ростера.`,
    };
  }

  return { allowed: true, reason: null };
};

export const addSpell = (selection: RosterSelection, spell: RosterSpellOption): RosterSelection => {
  if (!canAddSpell(selection, spell).allowed) return selection;

  const existing = selection.spells.find((item) => item.slug === spell.slug);

  if (existing) {
    return {
      ...selection,
      spells: selection.spells.map((item) =>
        item.slug === spell.slug ? { ...item, quantity: item.quantity + 1 } : item,
      ),
    };
  }

  return { ...selection, spells: [...selection.spells, { ...spell, quantity: 1 }] };
};

/** Снятие карты не ограничено общим лимитом: иначе полный набор нельзя пересобрать. */
export const removeSpell = (selection: RosterSelection, slug: string): RosterSelection => ({
  ...selection,
  spells: selection.spells.flatMap((spell) => {
    if (spell.slug !== slug) return [spell];
    if (spell.quantity <= 1) return [];
    return [{ ...spell, quantity: spell.quantity - 1 }];
  }),
});


const normalizeTag = (value: string): string =>
  value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Ограничение снаряжения: «Персонаж» — носитель должен иметь это ключевое
 * слово; конкретное имя — совпадение с именем персонажа (включая варианты
 * через «или»). Пустой список тегов означает отсутствие ограничения.
 */
export const canEquipmentBearer = (
  item: Pick<RosterEquipmentOption, 'tags'>,
  bearer: EquipmentBearer,
): boolean => {
  const tags = (item.tags ?? []).map(normalizeTag).filter(Boolean);
  if (tags.length === 0) return true;
  const bearerName = normalizeTag(bearer.name.replace(/\s*\(к «[^»]+»\)$/, ''));
  const keywords = new Set(bearer.keywords.map(normalizeTag));
  const characterTag = tags.includes('персонаж');
  const specific = tags.filter(tag => tag !== 'персонаж');
  if (specific.length > 0) {
    return specific.some(tag =>
      tag
        .split(/\s+или\s+/)
        .map(normalizeTag)
        .some(name => bearerName === name || bearerName.startsWith(name + ',') || bearerName.startsWith(name + ' ')),
    );
  }
  return characterTag && keywords.has('персонаж');
};

/** Персонажи ростера, которым можно надеть конкретную карту снаряжения. */
export const eligibleBearersFor = (
  selection: RosterSelection,
  item: Pick<RosterEquipmentOption, 'tags'>,
): EquipmentBearer[] =>
  rosterBearers(selection).filter(bearer => canEquipmentBearer(item, bearer));

export const canAddEquipment = (
  selection: RosterSelection,
  item: RosterEquipmentOption,
): CanAddVerdict => {
  if (equipmentQuantityOf(selection, item.slug) >= item.limit) {
    return { allowed: false, reason: `Достигнут лимит: ${item.limit} шт.` };
  }

  if (selectionPoints(selection) + item.points > selection.formatPoints) {
    return { allowed: false, reason: `Не хватает очков (лимит ${selection.formatPoints}).` };
  }

  return { allowed: true, reason: null };
};

export const addEquipment = (
  selection: RosterSelection,
  item: RosterEquipmentOption,
): RosterSelection => {
  if (!canAddEquipment(selection, item).allowed) return selection;

  const existing = selection.equipment.find((selected) => selected.slug === item.slug);
  // Свободный носитель выбирается только из персонажей, кому карта разрешена.
  const freeBearer = eligibleBearersFor(selection, item).find(
    (bearer) => !existing?.bearers.some((assigned) => assigned.slug === bearer.slug),
  );

  if (existing) {
    return {
      ...selection,
      equipment: selection.equipment.map((selected) =>
        selected.slug === item.slug
          ? {
              ...selected,
              quantity: selected.quantity + 1,
              // Новый экземпляр сразу получает свободного персонажа, если он есть.
              bearers: freeBearer ? [...selected.bearers, freeBearer] : selected.bearers,
            }
          : selected,
      ),
    };
  }

  return {
    ...selection,
    equipment: [
      ...selection.equipment,
      { ...item, quantity: 1, bearers: freeBearer ? [freeBearer] : [] },
    ],
  };
};

export const removeEquipment = (
  selection: RosterSelection,
  slug: string,
): RosterSelection => ({
  ...selection,
  equipment: selection.equipment.flatMap((item) => {
    if (item.slug !== slug) return [item];
    if (item.quantity <= 1) return [];
    return [
      {
        ...item,
        quantity: item.quantity - 1,
        // Снимаем последнего назначенного носителя вместе с экземпляром.
        bearers: item.bearers.slice(0, item.quantity - 1),
      },
    ];
  }),
});

/**
 * Назначает снаряжение конкретному персонажу из ростера. `null` снимает
 * назначение — предмет остаётся в ростере, но остаётся «в запасе».
 */
export const assignEquipmentBearer = (
  selection: RosterSelection,
  slug: string,
  bearerSlug: string | null,
): RosterSelection => {
  if (!selection.equipment.some((item) => item.slug === slug)) return selection;

  const bearer = bearerSlug
    ? rosterBearers(selection).find((item) => item.slug === bearerSlug)
    : null;

  if (bearerSlug && !bearer) return selection;

  const equipment = selection.equipment.find((item) => item.slug === slug);
  if (equipment && bearer && !canEquipmentBearer(equipment, bearer)) return selection;

  return {
    ...selection,
    equipment: selection.equipment.map((item) =>
      item.slug === slug ? { ...item, bearers: bearer ? [bearer] : [] } : item,
    ),
  };
};

/** Полная проверка ростера — используется и в интерфейсе, и на сервере. */
export const selectionProblems = (selection: RosterSelection): string[] => {
  const problems: string[] = [];

  if (!selection.heroSlug) {
    problems.push('Лидер не выбран.');
  }

  if (selection.units.length === 0) {
    problems.push('В ростере нет ни одного юнита.');
  }

  for (const unit of selection.units) {
    if (unit.quantity < 1) {
      problems.push(`«${unit.name}»: количество должно быть не меньше 1.`);
    }

    if (unit.quantity > unit.limit) {
      problems.push(`«${unit.name}»: превышен лимит ${unit.limit} шт.`);
    }
  }

  const uniqGroups = new Map<string, string[]>();

  for (const unit of selection.units) {
    if (!unit.uniqKey || unit.quantity < 1) continue;
    const group = uniqGroups.get(unit.uniqKey) ?? [];
    group.push(unit.name);
    uniqGroups.set(unit.uniqKey, group);
  }

  for (const names of uniqGroups.values()) {
    if (names.length > 1) {
      problems.push(`Взаимоисключающие юниты: ${names.join(', ')}.`);
    }
  }

  for (const companion of selection.companions) {
    const limit = companionLimitFor(selection, companion);

    if (limit < 1) {
      problems.push(`«${companion.name}»: нет родителя «${companion.parentName}» в ростере.`);
    } else if (companion.quantity > limit) {
      problems.push(`«${companion.name}»: лимит ${limit} шт.`);
    }
  }

  for (const spell of selection.spells) {
    if (spell.quantity > spell.limit) {
      problems.push(`Карта Бога «${spell.name}»: лимит ${spell.limit} шт.`);
    }
  }

  // Набор заклинаний обязателен и строго фиксирован по размеру.
  const spellCount = selectionSpellCount(selection);

  if (spellCount !== SPELLS_PER_ROSTER) {
    problems.push(
      `Карты Богов: ${spellCount} из ${SPELLS_PER_ROSTER} — в ростере должно быть ровно ${SPELLS_PER_ROSTER}.`,
    );
  }

  const bearerKeys = new Set(rosterBearers(selection).map((bearer) => bearer.slug));

  for (const item of selection.equipment) {
    if (item.quantity > item.limit) {
      problems.push(`Снаряжение «${item.name}»: лимит ${item.limit} шт.`);
    }

    if (item.bearers.length > item.quantity) {
      problems.push(
        `Снаряжение «${item.name}»: назначено ${item.bearers.length} носителей при ${item.quantity} экз.`,
      );
    }

    const lost = item.bearers.find((bearer) => !bearerKeys.has(bearer.slug));

    if (lost) {
      problems.push(`Снаряжение «${item.name}»: носитель «${lost.name}» не выбран в ростере.`);
    }

    const invalid = item.bearers.find((bearer) => !canEquipmentBearer(item, bearer));
    if (invalid) {
      problems.push(
        `Снаряжение «${item.name}»: «${invalid.name}» не является подходящим носителем (нужно: ${(item.tags ?? []).join(', ')}).`,
      );
    }

    if (item.bearers.length < item.quantity) {
      problems.push(`Снаряжение «${item.name}»: назначьте носителя для всех экземпляров.`);
    }
  }

  const points = selectionPoints(selection);

  if (points > selection.formatPoints) {
    problems.push(`Превышен бюджет: ${points} из ${selection.formatPoints} очков.`);
  }

  return problems;
};

/** Как ростер попадёт в партию: вручную или его соберёт автоподбор. */
export type RosterBuildMode = 'manual' | 'fill' | 'auto';

/**
 * Готов ли игрок к старту. В режимах автоподбора текущий ростер может быть
 * пустым или неполным — он будет собран до начала партии.
 */
export const rosterReadyForStart = (
  selection: RosterSelection,
  mode: RosterBuildMode = 'manual',
): boolean => mode !== 'manual' || selectionProblems(selection).length === 0;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/**
 * Боевые параметры карт armybuilder не публикует (они есть только на
 * изображениях карточек), поэтому для прототипа характеристики выводятся из
 * стоимости. При этом структура значений повторяет правила:
 *
 *  - `size` — размер Миниатюры (Пехотная / Крупная / Большая / Огромная);
 *  - `movement` — дистанция Действия «Шаг» в гексах;
 *  - `defensePool` — Пул Кубиков Защиты из пиктограммы щита;
 *  - `attackTiles` — Плитки Действий с Пул ом Кубиков и значением Урона.
 *
 * Значения намеренно скромные: юнит за 100 очков получает 6 Жизней и
 * атаку 2⚔ 1🌀 1✴ с уроном 2.
 */
export const deriveCombatStats = (points: number) => {
  const maxHp = clamp(Math.round(points / 15), 2, 8);
  const attackDice = clamp(Math.round(points / 30) + 1, 1, 3);
  const masteryDice = points >= 70 ? 1 : 0;
  const agilityDice = 1;
  const damage = clamp(Math.round(points / 45), 1, 3);
  const size: MiniSize = points >= 120 ? 'big' : points >= 55 ? 'largeInfantry' : 'infantry';

  const defenseDice = clamp(Math.round(points / 35), 1, 4);
  const defenseAgility = clamp(Math.round(points / 60), 1, 2);

  const defensePool: DefensePool = { defense: defenseDice, agility: defenseAgility };

  const attackTiles: ActionTile[] = [
    {
      id: 'melee-strike',
      name: 'Удар в ближнем бою',
      kind: 'meleeAttack',
      timeCost: 1,
      range: 1,
      damage,
      damageType: 'physical',
      pool: { attack: attackDice, agility: agilityDice, mastery: masteryDice },
      effectOnCritical: 'bleeding',
      description: 'Базовая Атака Ближнего Боя: 1 гекс, физический урон.',
    },
  ];

  // Дальнобойные юниты (дешёвые и средние) получают Дистанционную Атаку:
  // в правилах она запрещена, если в смежном гексе есть враг.
  if (points < 95) {
    attackTiles.push({
      id: 'ranged-shot',
      name: 'Дистанционный выстрел',
      kind: 'rangedAttack',
      timeCost: 1,
      range: 2,
      damage: Math.max(1, damage - 1),
      damageType: 'physical',
      pool: { attack: attackDice, agility: agilityDice, mastery: 0 },
      effectOnCritical: 'bleeding',
      description: 'Дистанционная Атака на 2 Гексона.',
    });
  }

  return {
    maxHp,
    movement: size === 'big' ? 3 : 4,
    runMovement: (size === 'big' ? 3 : 4) * 2,
    canStep: true,
    canRun: true,
    size,
    defensePool,
    attackTiles,
    /** Сводные значения для карточки в интерфейсе. */
    attack: attackDice + masteryDice,
    defense: defenseDice + defenseAgility,
    damage,
    cardActions: false,
  };
};

// --- Данные с карты юнита (data/unit-cards.json → API → RosterUnitOption) ---

const DAMAGE_TYPES: readonly DamageType[] = [
  'physical',
  'fire',
  'cold',
  'electric',
  'poison',
  'mental',
  'ether',
];

const damageTypeOf = (value: string | null | undefined): DamageType | undefined =>
  DAMAGE_TYPES.find((type) => type === value);

const STATE_MARKER_PATTERNS: Array<[StateMarker, RegExp]> = [
  ['poisoned', /отравлен/i],
  ['burning', /горени/i],
  ['slowed', /замедлен/i],
  ['stunned', /оглушен/i],
  ['bleeding', /кровотеч/i],
  ['panic', /паник/i],
];

/** Все Маркеры Состояния, напечатанные на плитке (их может быть несколько). */
export const stateMarkersOf = (text: string): StateMarker[] =>
  STATE_MARKER_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(
    ([marker]) => marker,
  );

/** «Натиск»: бонусные кубики к атаке после Бега. */
const chargeBonusesOf = (
  text: string,
): { attack: number; mastery: number; agility: number } | undefined => {
  const match = text.match(/Натиск\s*:\s*([^·]+)/i);
  if (!match) return undefined;
  const source = match[1];
  const pool = { attack: 0, mastery: 0, agility: 0 };
  const dice = /(\d+)\s*\(?\s*(красн|чёрн|черн|зелён|зелен)/gi;
  let parsed = false;
  for (const diceMatch of source.matchAll(dice)) {
    const amount = Number(diceMatch[1]);
    const color = diceMatch[2].toLowerCase();
    if (color.startsWith('красн')) pool.attack += amount;
    else if (color.startsWith('зел')) pool.agility += amount;
    else pool.mastery += amount;
    parsed = true;
  }
  if (!parsed) {
    const amount = Number(source.match(/(\d+)/)?.[1] ?? 0);
    if (amount > 0) pool.attack = amount;
  }
  return pool.attack + pool.mastery + pool.agility > 0 ? pool : undefined;
};

/** Стандартные действия по названию плитки: карты печатают одни и те же имена. */
const standardKindOf = (name: string): ActionKind | null => {
  const lower = name.toLowerCase();
  if (lower.includes('концентрац')) return 'concentrate';
  if (lower.includes('защит')) return 'defend';
  if (lower.includes('исследова')) return 'investigate';
  if (
    lower.includes('взять предмет') ||
    lower === 'взять' ||
    lower.includes('возьмите')
  ) {
    return 'takeItem';
  }
  if (lower.includes('уйти под землю')) return 'burrow';
  if (lower.includes('выйти на поверхность')) return 'surface';
  if (lower.includes('эфирный призыв')) return 'summon';
  if (lower.includes('открыть') && lower.includes('врата')) return 'summon';
  // «ПРИЗЫВ» Великого Аэнта и «ПРИЗЫВ АЛЬРАУНА» Брам'мна.
  if (lower === 'призыв' || lower.includes('призыв альрауна')) return 'summon';
  if (lower.includes('крылья ветра')) return 'dispel';
  return null;
};

/** Преобразует плитку из карточного JSON в игровую Плитку Действия. */
export const cardActionToTile = (
  action: RosterUnitAction,
  options: { faith?: string[] } = {},
): ActionTile => {
  const standardKind = standardKindOf(action.name);
  const description = [...action.properties, action.text].filter(Boolean).join(' · ');
  const isReactionCard = action.kind === 'reaction';
  const vineCall = /ПРИЗЫВ ЛИАН/i.test(action.name);
  const furiousRush = /ЯРОСТНЫЙ\s+РЫВОК/i.test(action.name);
  const leapAction =
    /ПРЫЖОК|РАЗБЕГ И ВЗЛЁТ|РАЗБЕГ И ВЗЛЕТ|ТЕНЕВОЙ ШАГ/i.test(action.name);
  const airdropAction = /УДАР\s+С\s+НЕБЕС/i.test(action.name);
  const raidAction = /^НАЛЁТ$/i.test(action.name);
  const kuroshCommand = /ЗАПАС ЕДЫ|НАСЫТИТЬ ОРДУ/i.test(action.name);
  const specialRangeMatch = description.match(
    /пределах\s+(\d+)\s+(?:значок\s+)?Гексон/i,
  );
  const specialRange = specialRangeMatch
    ? Number(specialRangeMatch[1])
    : /^ИСЦЕЛЕНИЕ$/i.test(action.name)
      ? 1
      : undefined;
  const raidRange = raidAction
    ? Number(
        description.match(/дистанцию\s+(?:до\s+)?(\d+)\s+Гекс/i)?.[1] ?? 5,
      )
    : 0;
  const rushRange = Number(
    description.match(/дистанцию\s+(?:до\s+)?(\d+)\s+Гекс/i)?.[1] ?? 0,
  );
  const leapRange = Number(
    description.match(/дистанцию\s+(?:до\s+)?(\d+)\s+Гекс/i)?.[1] ??
      description.match(/Движение на\s+(\d+)\s+Гекс/i)?.[1] ??
      0,
  );
  const rushAttackNames = (() => {
    if (!furiousRush) return undefined;
    const after = description.match(
      /после чего использовать Действие\s+(.+?)(?:\.|$)/i,
    )?.[1];
    if (!after) return undefined;
    return after
      .split(/\s+или\s+/i)
      .map(name => name.trim())
      .filter(Boolean);
  })();
  let kind: ActionKind;
  if (kuroshCommand) {
    kind = 'itemAction';
  } else if (airdropAction) {
    kind = 'special';
  } else if (raidAction) {
    kind = 'rush';
  } else if (action.kind === 'meleeAttack' || action.kind === 'rangedAttack') {
    kind = action.kind;
  } else if (furiousRush) {
    kind = 'rush';
  } else if (leapAction) {
    kind = 'leap';
  } else if (isReactionCard && (action.damage ?? 0) > 0) {
    // Reaction-плитки не печатают вид атаки отдельным полем. Дальнобойные
    // профили (Встречный выстрел, Залп пистолетов) имеют дистанцию > 1.
    kind = (action.range ?? 0) > 1 ? 'rangedAttack' : 'meleeAttack';
  } else if (standardKind) {
    kind = standardKind;
  } else if (vineCall) {
    // «Призыв Лиан» — Дистанционная Атака без урона, ограничивающая цель.
    kind = 'rangedAttack';
  } else if (isReactionCard) {
    kind = /Кубик\S*\s+(Защиты|Ловкости)/i.test(description)
      ? 'defend'
      : 'reaction';
  } else if (/исследова/i.test(action.name) || /исследова/i.test(description)) {
    kind = 'investigate';
  } else {
    kind = (action.damage ?? 0) > 0 ? 'meleeAttack' : 'special';
  }
  const damage = action.damage ?? 0;
  const isAttack = kind === 'meleeAttack' || kind === 'rangedAttack';
  // На карточке Алдвина «Знание об эфире» напечатана дистанция 1 Гекс,
  // хотя в данных карты поле range не заполнено.
  const knowledgeOfEther = /ЗНАНИЕ\s+ОБ\s+ЭФИРЕ/i.test(action.name);
  const pushMatch = description.match(/Толчок\s*:\s*(\d+)/i);
  // «Смещение: 1 Гекс» и «Малое Смещение: 1 Гекс» — цель выбирает Гекс сама.
  const displacementMatch = description.match(/Смещение\s*:\s*(\d+)/i);
  const displacementSmall = /Малое\s+Смещение/i.test(description);
  const armorPiercing: 1 | 2 | undefined = /Бронебойн\S*\s*(Ур\.?\s*2|Уровень\s*2)/i.test(
    description,
  )
    ? 2
    : /Бронебойн/i.test(description)
      ? 1
      : undefined;
  const breaching = /Пробивание/i.test(description);
  const firstStrike = /Первый\s+удар/i.test(description);
  const parry = /Парирование/i.test(description);
  const areaMatch = description.match(/Атака\s+по\s+(площади|региону|полю)/i);
  const area = areaMatch
    ? areaMatch[1].toLowerCase().startsWith('площ')
      ? 'area'
      : areaMatch[1].toLowerCase().startsWith('регион')
        ? 'region'
        : 'field'
    : undefined;
  const areaLevelMatch = description.match(
    /Атака\s+по\s+(?:площади|региону|полю)\s*:\s*Ур\.?\s*(\d+)/i,
  );
  const areaLevel = areaLevelMatch
    ? (Math.min(3, Math.max(1, Number(areaLevelMatch[1]))) as 1 | 2 | 3)
    : undefined;
  const chainMatch = description.match(
    /Атака\s+по\s+цепи[\s·,]+(малая|большая)/i,
  );
  const chain = chainMatch
    ? chainMatch[1].toLowerCase().startsWith('мал')
      ? 'small'
      : 'large'
    : undefined;
  // Карта Шас-Шадар печатает «Мультиатака: Ур.2», остальные — «Мультиатака: 2».
  const multiMatch = description.match(/Мультиатака\s*:\s*(?:Ур\.?\s*)?(\d+)/i);
  const multi = multiMatch ? Math.max(1, Number(multiMatch[1])) : undefined;
  const summonName = description.match(/Призвать\s+([^.]+)/i)?.[1]?.trim();
  const summonKind = /мародер/i.test(summonName ?? '')
    ? 'marauder'
    : /суккуб/i.test(summonName ?? '')
      ? 'succubus'
      : /альраун|семя аэнта/i.test(summonName ?? '')
        ? 'alraune'
        : /вепрь\s+разгула/i.test(summonName ?? '')
          ? 'veprRazgula'
          : null;
  const summonLimit = Number(
    description.match(/(?:Лимит|Предел)\s*:\s*(\d+)/i)?.[1] ??
      (summonKind === 'alraune' || summonKind === 'veprRazgula' ? 2 : 1),
  );
  const summonFaithRed = Number(
    description.match(/Стоимость\s*:\s*(\d+)\s*красн/i)?.[1] ?? 0,
  );
  const summonFaith = Number.isFinite(summonFaithRed) && summonFaithRed > 0
    ? summonFaithRed
    : Number(
        description.match(/Стоимость(?:\s+Веры)?\s*:\s*(\d+)/i)?.[1] ?? 0,
      );
  const summonFaithDomain: 'rouna' | 'otraaks' =
    summonKind === 'alraune' || /зел[её]н/i.test(description)
      ? 'rouna'
      : 'otraaks';
  const poisonCloudMatch = description.match(
    /Ядовитое\s+облако(?:\s*:\s*Ур\.?\s*(\d+))?/i,
  );
  const poisonCloudLevel: 1 | 2 | 3 | undefined = poisonCloudMatch
    ? Math.min(3, Math.max(1, Number(poisonCloudMatch[1] ?? 1))) as
        | 1
        | 2
        | 3
    : undefined;
  const smokeCharge = kind !== 'dispel' && /Дымовой\s+заряд/i.test(description);
  const entangle = /Опутывание/i.test(description) ? 1 : undefined;
  // «Луч» по правилам совпадает с «Рассечением»: за каждый крит — доп.
  // Кубик Атаки, без повторного срабатывания и модификаторов.
  const beam = (action.properties ?? []).some(property =>
    /^Луч$/i.test(property.trim()),
  );
  const cleave =
    /Рассечение/i.test(description) || beam ? true : undefined;
  const dispelClouds = kind === 'dispel';
  const summon =
    kind === 'summon' && summonKind
      ? {
          kind: summonKind,
          name:
            summonKind === 'marauder'
              ? 'Мародер'
              : summonKind === 'succubus'
                ? 'Суккуб'
                : summonKind === 'veprRazgula'
                  ? 'Вепрь Разгула'
                  : 'Альраун, Семя Аэнта',
          limit: Number.isFinite(summonLimit) ? summonLimit : 1,
          ...(summonKind === 'alraune' || summonKind === 'veprRazgula'
            ? {
                dependsOnSource: false,
                upkeepAmount: 0,
                placement: 'adjacent' as const,
              }
            : {}),
        }
      : undefined;
  const targetMarkerProperties = action.properties.filter(property =>
    /^Цель получает маркер/i.test(property),
  );
  const targetMarkerText = action.text?.match(
    /Цель получает маркер\s+([^.]+)/i,
  )?.[1];
  const targetMarkerSource = [
    ...targetMarkerProperties,
    targetMarkerText ?? '',
  ]
    .filter(Boolean)
    .join(' · ');
  const targetMarkers = [
    ...new Set(stateMarkersOf(targetMarkerSource)),
  ];
  const targetStatuses: NonNullable<ActionTile['targetStatuses']> =
    /Цель получает статус\s+Горюч/i.test(description)
      ? ['flammable']
      : [];
  const criticalMarkers = stateMarkersOf(description).filter(
    marker => !targetMarkers.includes(marker),
  );
  const executeMatch =
    description.match(
      /(\d+)\s+Успех\S*\s*:\s*Цель атаки[^.]*умирает/i,
    ) ??
    (/Цель атаки[^.]*умирает/i.test(description)
      ? ['2']
      : null);
  const advanceMatch = description.match(
    /Наступление\s*Ур\.?\s*([12])/i,
  );
  const faithWords: Record<string, 'torgvar' | 'otraaks' | 'rouna' | 'noktiis'> = {
    creation: 'torgvar',
    destruction: 'otraaks',
    life: 'rouna',
    death: 'noktiis',
  };
  const genericFaithText = action.properties
    .concat(action.text ? [action.text] : [])
    .join(' · ');
  const dualFaith = genericFaithText.match(
    /Стоимость Веры:\s*(\d+)\s*\(\s*жизн[а-яё]*\s*\)\s*\+\s*(\d+)\s*\(\s*смерт[а-яё]*\s*\)/i,
  );
  const genericFaith = (() => {
    if (dualFaith) return null;
    const match = genericFaithText.match(
      /Стоимость Веры:\s*(\d+)/i,
    );
    if (!match) return null;
    const amount = Number(match[1]);
    const wordDomain = /жизн/i.test(genericFaithText)
      ? 'rouna'
      : /смерт/i.test(genericFaithText)
        ? 'noktiis'
        : undefined;
    const domain =
      wordDomain ??
      (options.faith ?? [])
        .map(faith => faithWords[faith])
        .find(Boolean) ??
      'torgvar';
    return { domain, amount };
  })();
  const faithCosts = dualFaith
    ? {
        rouna: Number(dualFaith[1]),
        noktiis: Number(dualFaith[2]),
      }
    : undefined;
  const auraMatch = description.match(
    /Аура:\s*(все Враги|все миниатюры|все)(?![\p{L}\p{N}_])/iu,
  );
  const aura = auraMatch
    ? /Враг/i.test(auraMatch[1])
      ? ('enemies' as const)
      : ('both' as const)
    : undefined;

  return {
    id: action.id ?? `card:${action.name}:${action.row}:${action.sortOrder}`,
    name: action.name,
    kind,
    timeCost: isReactionCard ? (action.timeCost ?? 2) : (action.timeCost ?? 1),
    range: raidAction
      ? raidRange
      : knowledgeOfEther
        ? 1
        : furiousRush
          ? rushRange
          : leapAction
            ? leapRange
            : action.range ??
              specialRange ??
              (isReactionCard && kind === 'meleeAttack' ? 1 : 0),
    reaction: isReactionCard || kind === 'defend',
    damage: isAttack ? damage : undefined,
    damageType: damageTypeOf(action.damageType),
    pool:
      action.pool.attack + action.pool.mastery + action.pool.agility > 0
        ? { ...action.pool }
        : undefined,
    ether: /эфирн/i.test(description),
    effectOnCritical: criticalMarkers[0],
    effectsOnCritical:
      criticalMarkers.length > 0 ? criticalMarkers : undefined,
    noDamageAttack: isAttack && damage === 0,
    assault: /штурмов/i.test(description),
    fastAttack: /быстр\S*\s+атак/i.test(description),
    armorPiercing,
    breaching,
    lifeDrain: /Вытягивание жизни/i.test(description) || undefined,
    lastStrike: /Последний удар/i.test(description) || undefined,
    relic: /Реликт/i.test(description) || undefined,
    ricochet: /Рикошет/i.test(description) || undefined,
    cavalryCharge: /Кавалерийский натиск/i.test(description) || undefined,
    executeSuccesses: executeMatch
      ? Number(executeMatch[1] ?? executeMatch[0])
      : undefined,
    executeSizes: executeMatch ? ['infantry', 'big'] : undefined,
    attackWithoutVisibility:
      /Атака без видимости|Без Видимости/i.test(description) || undefined,
    advanceLevel: advanceMatch
      ? (Number(advanceMatch[1]) as 1 | 2)
      : undefined,
    ignoreArmorPiercing:
      isReactionCard &&
      /Игнорирует правило Бронебойность/i.test(description)
        ? true
        : undefined,
    noDefenseDiceUntilActivation:
      /Цель не использует Кубики Защиты/i.test(description) || undefined,
    oneShot: /Однозарядный/i.test(description) || undefined,
    targetMarkers: targetMarkers.length > 0 ? targetMarkers : undefined,
    targetStatuses:
      targetStatuses.length > 0 ? targetStatuses : undefined,
    aura,
    firstStrike: isAttack && firstStrike ? true : undefined,
    parry: isAttack && parry ? true : undefined,
    push: pushMatch ? Number(pushMatch[1]) : undefined,
    displacement: displacementMatch ? Number(displacementMatch[1]) : undefined,
    displacementSmall: displacementSmall || undefined,
    pull: /Притянуть/i.test(description) ? true : undefined,
    charge: chargeBonusesOf(description),
    rushAttackNames,
    control: /Контроль/i.test(description) ? true : undefined,
    area,
    areaLevel,
    chain,
    multi,
    circular: /Круговая атака/i.test(description),
    faithCost:
      /НАСЫТИТЬ ОРДУ/i.test(action.name)
        ? { domain: 'otraaks', amount: 3 }
        : raidAction
          ? { domain: 'torgvar', amount: 3 }
          : summon && summonFaith > 0
            ? { domain: summonFaithDomain, amount: summonFaith }
            : genericFaith ?? undefined,
    faithCosts,
    summon,
    targetNoStepRunUntilTurn: vineCall || undefined,
    poisonCloud: poisonCloudLevel,
    smokeCharge: smokeCharge || undefined,
    entangle,
    cleave,
    dispelClouds: dispelClouds || undefined,
    description: description || undefined,
  };
};

/**
 * Боевые параметры из карты. Возвращает null, если карта ещё не распознана —
 * тогда используется оценка `deriveCombatStats`.
 */
export const cardCombatStats = (
  unit: Pick<
    RosterUnitOption,
    | 'health'
    | 'defenseDice'
    | 'agilityDice'
    | 'moveStep'
    | 'moveRun'
    | 'size'
    | 'actions'
    | 'abilities'
    | 'faith'
  >,
  derived: ReturnType<typeof deriveCombatStats>,
) => {
  const actions = unit.actions ?? [];
  const hasCardData =
    unit.health !== null && unit.health !== undefined ||
    unit.defenseDice !== null && unit.defenseDice !== undefined ||
    unit.moveStep !== null && unit.moveStep !== undefined ||
    unit.moveRun !== null && unit.moveRun !== undefined ||
    actions.length > 0;

  if (!hasCardData) return null;

  return {
    size: (unit.size as MiniSize | null | undefined) ?? derived.size,
    maxHp: unit.health ?? derived.maxHp,
    movement: unit.moveStep ?? derived.movement,
    runMovement: unit.moveRun ?? (unit.moveStep ?? derived.movement) * 2,
    canStep: unit.moveStep !== null && unit.moveStep !== undefined,
    canRun: unit.moveRun !== null && unit.moveRun !== undefined,
    defensePool:
      (unit.defenseDice !== null && unit.defenseDice !== undefined) ||
      (unit.agilityDice !== null && unit.agilityDice !== undefined)
        ? {
            // На карте может не быть белого кубика Защиты: null — это 0,
            // а не повод подменять весь пул расчётными значениями.
            defense: unit.defenseDice ?? 0,
            agility: unit.agilityDice ?? 0,
          }
        : derived.defensePool,
    attackTiles:
      actions.length > 0
        ? actions.flatMap((action): ActionTile[] => {
            const tile = cardActionToTile(action, { faith: unit.faith });
            if (tile.kind !== 'meleeAttack' || !unit.abilities?.some(a => a.name === 'МОГУЧИЙ УДАР')) {
              return [tile];
            }
            return [tile, {
              ...tile, id: 'mighty:' + tile.id, name: tile.name + ' · МОГУЧИЙ УДАР',
              area: 'region', faithCost: { domain: 'rouna', amount: 2 },
              description: 'Атака по Региону до конца активации. ' + (tile.description ?? ''),
            }];
          })
        : derived.attackTiles,
    cardActions: actions.length > 0,
  };
};

/** Домены армибилдера (creation/life/...) → боевые домены (torgvar/...). */
const DOMAIN_MAP: Record<string, DomainSlug> = {
  creation: 'torgvar',
  destruction: 'otraaks',
  life: 'rouna',
  death: 'noktiis',
  torgvar: 'torgvar',
  otraaks: 'otraaks',
  rouna: 'rouna',
  noktiis: 'noktiis',
};

const toDomainSlug = (slug: string | null | undefined): DomainSlug | undefined =>
  slug ? DOMAIN_MAP[slug] : undefined;

export const faithDomainsOf = (faith: string[] | undefined): DomainSlug[] =>
  [...new Set((faith ?? []).map(item => DOMAIN_MAP[item]).filter((item): item is DomainSlug => Boolean(item)))];

/** Арки Защиты распознанных машин. */
const DEFENSE_ARCS: Record<string, DefenseArcs> = {
  elder_arsild_hive: { front: 2, left: 2, right: 2, rear: 2 },
  elder_arsild_crossbow: { front: 2, left: 2, right: 2, rear: 2 },
  thunder_guardian_sword: { front: 3, left: 3, right: 2, rear: 2 },
  thunder_guardian_fist: { front: 3, left: 2, right: 2, rear: 2 },
  altar_coloss: { front: 2, left: 2, right: 2, rear: 1 },
  void_walker_hammer: { front: 3, left: 2, right: 2, rear: 1 },
  void_walker_flamethrower: { front: 3, left: 2, right: 2, rear: 1 },
  tir_rakib_tower: { front: 2, left: 2, right: 2, rear: 2 },
  nckpfw_1_vernichter: { front: 3, left: 3, right: 3, rear: 1 },
  nckpfw_1_cannon: { front: 3, left: 3, right: 3, rear: 1 },
  stahlreicher_1_gas: { front: 3, left: 2, right: 2, rear: 1 },
  stahlreicher_1_vernichter: { front: 3, left: 2, right: 2, rear: 1 },
};

/** Арки Защиты по слагу карты (для тестов и панелей карточки). */
export const defenseArcsFor = (slug: string): DefenseArcs | undefined =>
  DEFENSE_ARCS[slug];

const TECHNIQUE_UNITS = new Set([
  'elder_arsild_hive', 'elder_arsild_crossbow',
  'thunder_guardian_sword',
  'thunder_guardian_fist',
  'altar_coloss',
  'void_walker_hammer',
  'void_walker_flamethrower',
  'tir_rakib_tower',
  'nckpfw_1_vernichter',
  'nckpfw_1_cannon',
  'stahlreicher_1_gas',
  'stahlreicher_1_vernichter',
]);

const EQUIPMENT_ACTIONS: Record<string, ActionTile> = {
  sword_lightning: {
    id: 'equip:sword_lightning',
    name: 'Молниеносец',
    kind: 'meleeAttack',
    timeCost: 1,
    range: 1,
    damage: 2,
    damageType: 'electric',
    pool: { attack: 3, mastery: 3, agility: 3 },
    fastAttack: true,
    parry: true,
    description: 'Атака Ближнего Боя; Парирование; Быстрая Атака.',
  },
  sword_despis: {
    id: 'equip:sword_despis',
    name: 'Чемпион Десписа',
    kind: 'meleeAttack',
    timeCost: 1,
    range: 1,
    damage: 2,
    damageType: 'physical',
    pool: { attack: 3, mastery: 3, agility: 3 },
    parry: true,
    description: 'Атака Ближнего Боя; Парирование.',
  },
  chaos_grenade: {
    id: 'equip:chaos_grenade',
    name: 'Граната Хаоса',
    kind: 'equipment',
    timeCost: 1,
    range: 3,
    area: 'area',
    pool: { attack: 1, agility: 1, mastery: 0 },
    description: 'Атака по Площади; при успехе все цели получают случайный Маркер Состояния.',
  },
  seed_stock: {
    id: 'equip:seed_stock',
    name: 'Запас Семян',
    kind: 'equipment',
    timeCost: 1,
    range: 1,
    description: 'Призыв Альрауна, Семени Аэнта; стоимость 1 зелёный ромб.',
    faithCost: { domain: 'rouna', amount: 1 },
  },
  signal_device: {
    id: 'equip:signal_device',
    name: 'Сигнальный Прибор',
    kind: 'equipment',
    timeCost: 3,
    range: 1,
    description: 'Реактивация союзного Кефера; стоимость 2 чёрных ромба.',
    faithCost: { domain: 'noktiis', amount: 2 },
  },
  black_lute: {
    id: 'equip:black_lute',
    name: 'Чёрная Лютня',
    kind: 'rangedAttack',
    timeCost: 1,
    range: 2,
    damage: 1,
    damageType: 'physical',
    pool: { attack: 2, mastery: 0, agility: 0 },
    description: 'Дистанционная Атака; Эфирная.',
    ether: true,
  },
  ap_shells: {
    id: 'equip:ap_shells',
    name: 'Бронебойные снаряды',
    kind: 'rangedAttack',
    timeCost: 2,
    range: 2,
    damage: 1,
    damageType: 'physical',
    pool: { attack: 4, mastery: 2, agility: 1 },
    armorPiercing: 1,
    description: 'Дистанционная Атака; Бронебойный.',
  },
};

const EQUIPMENT_STAT_MODIFIERS: Record<string, {
  maxHp?: number;
  defense?: number;
  movement?: number;
  keywords?: string[];
  bonuses?: EquipmentBonuses;
}> = {
  belt_strength: { maxHp: 1 },
  chasm_minion: {
    maxHp: 1,
    bonuses: { concentrationAgility: 1 },
  },
  lion_shield: {
    bonuses: { defenseVsType: { physical: 1 } },
  },
  armor_opsor: {
    bonuses: {
      defenseVsType: {
        fire: 1,
        cold: 1,
        electric: 1,
        poison: 1,
        mental: 1,
      },
    },
  },
  necro_horse: { defense: 1, movement: -1 },
  shroud_ring: {
    bonuses: { rangedRangeReduction: 1 },
  },
  amulet_forest_blessing: {
    keywords: [
      'Регенерация - Уровень 1',
      'Проводник Жизни - Уровень 2',
    ],
  },
  thorn_armor: {
    defense: 1,
    keywords: [
      'Уязвимость к огню - Уровень 1',
      'Проводник Смерти - Уровень 1',
    ],
  },
  leather_sling: {
    bonuses: { rangedTimeReduction: 1 },
  },
  staff_fireheart: {
    bonuses: { attackAgility: 1 },
  },
  captain_symbol: {
    bonuses: { concentrationMastery: 1, concentrationAgility: 1 },
  },
  assassins_pendant: {
    bonuses: { noCounter: true },
  },
  ring_of_resistance: {
    bonuses: { defenseVsGodCards: 1 },
  },
  food_supplies: {
    bonuses: { startRampage: true },
  },
};

const mergeEquipmentBonuses = (
  left: EquipmentBonuses,
  right: EquipmentBonuses,
): EquipmentBonuses => ({
  attackAgility: (left.attackAgility ?? 0) + (right.attackAgility ?? 0),
  concentrationMastery:
    (left.concentrationMastery ?? 0) + (right.concentrationMastery ?? 0),
  concentrationAgility:
    (left.concentrationAgility ?? 0) + (right.concentrationAgility ?? 0),
  rangedRangeReduction:
    (left.rangedRangeReduction ?? 0) + (right.rangedRangeReduction ?? 0),
  rangedTimeReduction:
    (left.rangedTimeReduction ?? 0) + (right.rangedTimeReduction ?? 0),
  defenseVsType: Object.fromEntries(
    [...new Set([
      ...Object.keys(left.defenseVsType ?? {}),
      ...Object.keys(right.defenseVsType ?? {}),
    ])].map(type => [
      type,
      (left.defenseVsType?.[type as DamageType] ?? 0) +
        (right.defenseVsType?.[type as DamageType] ?? 0),
    ]),
  ) as Partial<Record<DamageType, number>>,
  defenseVsGodCards:
    (left.defenseVsGodCards ?? 0) + (right.defenseVsGodCards ?? 0),
  noCounter: Boolean(left.noCounter || right.noCounter),
  startRampage: Boolean(left.startRampage || right.startRampage),
});

/** Действие и пассивный модификатор снаряжения по slug. */
export const equipmentActionForSlug = (slug: string): ActionTile | undefined =>
  EQUIPMENT_ACTIONS[slug];

export const equipmentModifierForSlug = (slug: string) =>
  EQUIPMENT_STAT_MODIFIERS[slug];

export const mergeEquipmentBonusesFor = mergeEquipmentBonuses;

const equipmentModifiers = (equipment: ReturnType<typeof equipmentForBearer>) =>
  equipment.reduce(
    (total, item) => {
      const modifier = EQUIPMENT_STAT_MODIFIERS[item.slug];
      if (!modifier) return total;
      return {
        maxHp: total.maxHp + (modifier.maxHp ?? 0),
        defense: total.defense + (modifier.defense ?? 0),
        movement: total.movement + (modifier.movement ?? 0),
        keywords: [...total.keywords, ...(modifier.keywords ?? [])],
        bonuses: mergeEquipmentBonuses(total.bonuses, modifier.bonuses ?? {}),
      };
    },
    {
      maxHp: 0,
      defense: 0,
      movement: 0,
      keywords: [] as string[],
      bonuses: {} as EquipmentBonuses,
    },
  );

const equipmentForBearer = (
  selection: RosterSelection,
  kind: 'hero' | 'unit' | 'companion',
  slug: string,
) =>
  selection.equipment.flatMap(item =>
    item.bearers
      .filter(bearer => bearer.slug === `${kind}:${slug}`)
      .map(() => ({
        slug: item.slug,
        name: item.name,
        points: item.points,
        effectText: item.effectText ?? null,
        action: EQUIPMENT_ACTIONS[item.slug] ?? null,
        properties: item.tags ?? [],
      })),
  );

/** Карточное правило «СВЯЗАННЫЙ: …» — общая связка лидера и спутников. */
export const hasLinkedUnitRule = (
  abilities?: Array<{ name: string }>,
): boolean =>
  (abilities ?? []).some(ability => /^СВЯЗАННЫЙ\s*:/i.test(ability.name.trim()));

/**
 * Ключ группы «СОВМЕСТНАЯ АКТИВАЦИЯ». Текст правила одинаков у всех
 * совместимых вариантов (например, у всех Кёферов любых модификаций),
 * поэтому карточки с одинаковым текстом попадают в одну группу.
 */
export const coActivationGroupKey = (
  abilities?: Array<{ name: string; text?: string }>,
): string | null => {
  const ability = (abilities ?? []).find(candidate =>
    /^СОВМЕСТНАЯ АКТИВАЦИЯ/i.test(candidate.name.trim()),
  );
  const text = ability?.text?.trim();
  if (!text) return null;
  const normalized = text
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `co:${normalized}`;
};

/** Атаки, напечатанные внутри текста способностей, а не отдельной плиткой. */
export const specialAttackTilesFor = (
  slug: string,
  abilities?: Array<{ name: string }>,
): ActionTile[] => {
  const names = (abilities ?? []).map(ability => ability.name.toUpperCase());
  const tiles: ActionTile[] = [];
  if (names.some(name => /^КОНТРАТАКА/i.test(name))) {
    const profile =
      slug === 'hogrim_yargochin_maul'
        ? {
            damage: 4,
            damageType: 'electric' as const,
            pool: { attack: 1, mastery: 1, agility: 1 },
          }
        : slug === 'hogrim_yargochin_sword'
          ? {
              damage: 3,
              damageType: 'physical' as const,
              pool: { attack: 1, mastery: 1, agility: 1 },
            }
          : {
              damage: 3,
              damageType: 'physical' as const,
              pool: { attack: 1, mastery: 1, agility: 0 },
            };
    tiles.push({
      id: 'ability:counterattack',
      name: 'Контратака',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      ...profile,
      description: 'Ответная атака после промаха врага в Ближнем Бою.',
    });
  }
  if (names.some(name => /^КУЛАКИ МОЛНИЙ/i.test(name))) {
    tiles.push({
      id: 'ability:lightning_fists',
      name: 'Кулаки Молний',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 3,
      damageType: 'electric',
      pool: { attack: 3, mastery: 0, agility: 0 },
      chain: 'large',
      description: 'Дополнительная электрическая атака по той же цели.',
    });
  }
  if (names.some(name => /^НАТИСК ТАУРОСА/i.test(name))) {
    tiles.push({
      id: 'ability:tireless_charge',
      name: 'Натиск Тауроса',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 3,
      damageType: 'physical',
      pool: { attack: 1, mastery: 1, agility: 0 },
      push: 2,
      requiresRunAction: true,
      description: 'После Бега — атака по смежной миниатюре с Толчком 2.',
    });
  }
  if (names.some(name => /^НАТИСК БЫКА/i.test(name))) {
    tiles.push({
      id: 'ability:bull_charge',
      name: 'Натиск Быка',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 1,
      damageType: 'physical',
      pool: { attack: 2, mastery: 0, agility: 0 },
      push: 2,
      requiresRunAction: true,
      description: 'После Бега — атака по смежной миниатюре с Толчком 2.',
    });
  }
  if (names.some(name => /^ШТЫКОВАЯ АТАКА/i.test(name))) {
    tiles.push({
      id: 'ability:bayonet_charge',
      name: 'Штыковая Атака',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 2,
      damageType: 'physical',
      pool: { attack: 2, mastery: 1, agility: 1 },
      requiresRunAction: true,
      description: 'После Бега — атака по смежной миниатюре.',
    });
  }
  if (names.some(name => /^СМЕРТОНОСНЫЕ ЛЕЗВИЯ/i.test(name))) {
    const sharifa = slug === 'sharifa_glider';
    tiles.push({
      id: 'ability:deadly_blades',
      name: 'Смертоносные Лезвия',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: sharifa ? 2 : 1,
      damageType: 'physical',
      pool: sharifa
        ? { attack: 2, mastery: 0, agility: 0 }
        : { attack: 5, mastery: 0, agility: 0 },
      circular: true,
      requiresRunAction: true,
      description: 'После Бега — круговая атака по пройденным врагам.',
    });
  }
  if (names.some(name => /^БОМБАРДИРОВКА/i.test(name))) {
    tiles.push({
      id: 'ability:bombardment',
      name: 'Бомбардировка',
      kind: 'rangedAttack',
      timeCost: 0,
      range: 3,
      damage: 1,
      damageType: 'fire',
      pool: { attack: 3, mastery: 1, agility: 1 },
      area: 'region',
      requiresRunAction: true,
      description: 'После Разбега и Взлёта — огненная атака по региону.',
    });
  }
  return tiles;
};

export const expandUnitsForBattle = (
  selection: RosterSelection,
  options: { leaderName?: string | null } = {},
): RosterUnitInput[] => {
  const leaderName = options.leaderName ?? selection.heroName;
  const linkedCompanions = selection.companions.filter(
    companion =>
      companion.quantity > 0 && hasLinkedUnitRule(companion.abilities),
  );
  const linkedParentSlugs = new Set(
    linkedCompanions.map(companion => companion.parentSlug),
  );
  const parentQuantities = new Map(
    selection.units.map(unit => [unit.slug, unit.quantity] as const),
  );

  const units = selection.units.flatMap((unit) => {
    const derived = deriveCombatStats(unit.points);
    const stats = cardCombatStats(unit, derived) ?? derived;
    const coActivationGroupId = coActivationGroupKey(unit.abilities);

    return Array.from({ length: unit.quantity }, (_, copyIndex) => {
      const equipment =
        copyIndex === 0 ? equipmentForBearer(selection, 'unit', unit.slug) : [];
      const equipmentActions = equipment
        .map(item => item.action)
        .filter((item): item is ActionTile => Boolean(item));
      const modifiers = equipmentModifiers(equipment);
      const defenseArcs = defenseArcsFor(unit.slug);
      const hasSecondCard =
        Boolean(unit.secondCard) &&
        (unit.abilities ?? []).some(ability =>
          /СОСТАВНАЯ\s+МИНИАТЮРА/i.test(ability.name),
        );
      const compositeGroupId = hasSecondCard
        ? `composite:${unit.unitId}:${copyIndex}`
        : undefined;
      return {
        id: unit.unitId,
        slug: unit.slug,
        name: unit.name,
        factionSlug: selection.factionSlug ?? undefined,
        domain: toDomainSlug(selection.domainSlug),
        faithDomains: faithDomainsOf(unit.faith),
        // Портрет берём из каталога: на поле он заменяет инициалы юнита.
        imageUrl: unit.imageUrl ?? undefined,
        cardImageUrl: unit.cardImageUrl ?? undefined,
        cardBackImageUrl: unit.cardBackImageUrl ?? undefined,
        size: stats.size,
        maxHp: stats.maxHp + modifiers.maxHp,
        movement: Math.max(1, stats.movement + modifiers.movement),
        runMovement: Math.max(1, (stats.runMovement ?? stats.movement * 2) + modifiers.movement),
        canStep: stats.canStep,
        canRun: stats.canRun,
        defensePool: {
          ...stats.defensePool,
          defense: stats.defensePool.defense + modifiers.defense,
        },
        technique: TECHNIQUE_UNITS.has(unit.slug),
        defenseArcs,
        attackTiles: [...stats.attackTiles, ...equipmentActions],
        specialAttackTiles: specialAttackTilesFor(
          unit.slug,
          unit.abilities ?? [],
        ),
        cardActions: stats.cardActions ?? false,
        keywords: [...(unit.keywords ?? []), ...modifiers.keywords],
        abilities: [
          ...(unit.abilities ?? []),
          ...equipment.map(item => ({
            name: `Снаряжение: ${item.name}`,
            text: item.effectText ?? '',
          })),
        ],
        equipment,
        equipmentBonuses: modifiers.bonuses,
        ...(linkedParentSlugs.has(unit.slug)
          ? {
              linkGroupId: `link:${unit.slug}:${copyIndex}`,
              linkRole: 'leader' as const,
            }
          : {}),
        ...(compositeGroupId
          ? {
              compositeGroupId,
              compositeRole: 'head' as const,
            }
          : {}),
        ...(coActivationGroupId ? { coActivationGroupId } : {}),
        isLeader: false,
        points:
          unit.points + equipment.reduce((sum, item) => sum + item.points, 0),
      };
    });
  });

  // Вторая часть Составной миниатюры (Хвост Линдвурма): отдельная карточка,
  // но та же миниатюра, поэтому очков она не стоит и активируется вместе
  // с Головой через общую связанную группу.
  const compositeTails: RosterUnitInput[] = units.flatMap(head => {
    if (head.compositeRole !== 'head' || !head.compositeGroupId) return [];
    const source = selection.units.find(item => item.unitId === head.id);
    const card = source?.secondCard;
    if (!card) return [];
    const derived = deriveCombatStats(0);
    const stats = cardCombatStats(card, derived) ?? derived;
    return [
      {
        id: `${head.id}:tail`,
        slug: `${head.slug ?? head.id}_tail`,
        name: card.name,
        factionSlug: head.factionSlug,
        domain: head.domain,
        faithDomains: faithDomainsOf(card.faith),
        imageUrl: card.iconUrl ?? card.cardImageUrl ?? undefined,
        cardImageUrl: card.cardImageUrl ?? undefined,
        cardBackImageUrl: card.cardBackImageUrl ?? undefined,
        size: stats.size,
        maxHp: card.health ?? head.maxHp,
        movement: stats.movement,
        runMovement: stats.runMovement,
        canStep: false,
        canRun: false,
        defensePool: stats.defensePool,
        attackTiles: stats.attackTiles,
        cardActions: stats.cardActions ?? false,
        canInvestigate: false,
        canTakeItem: false,
        keywords: card.keywords ?? [],
        abilities: card.abilities ?? [],
        compositeGroupId: head.compositeGroupId,
        compositeRole: 'tail' as const,
        isLeader: false,
        points: 0,
      },
    ];
  });

  // Спутники выходят на поле вместе с родителем. Если для спутника
  // распознана карта, берём её параметры; иначе — оценку по стоимости.
  const companions = selection.companions.flatMap((companion) => {
    const derived = deriveCombatStats(companion.points);
    const stats = cardCombatStats(companion, derived) ?? derived;
    const linked = hasLinkedUnitRule(companion.abilities);
    const coActivationGroupId = coActivationGroupKey(companion.abilities);
    // Копии связки распределяются по копиям родителя по кругу: два
    // алхимика с четырьмя гомункулами получают по два спутника каждый.
    const parentQuantity = parentQuantities.get(companion.parentSlug) ?? 0;

    return Array.from({ length: companion.quantity }, (_, copyIndex) => ({
      id: `companion:${companion.slug}`,
      name: companion.name,
      factionSlug: selection.factionSlug ?? undefined,
      domain: toDomainSlug(selection.domainSlug),
      faithDomains: faithDomainsOf(companion.faith),
      imageUrl: companion.imageUrl ?? undefined,
      cardImageUrl: companion.cardImageUrl ?? undefined,
      cardBackImageUrl: companion.cardBackImageUrl ?? undefined,
      size: stats.size,
      maxHp: stats.maxHp,
      movement: stats.movement,
      runMovement: stats.runMovement,
      canStep: stats.canStep,
      canRun: stats.canRun,
      defensePool: stats.defensePool,
      attackTiles: stats.attackTiles,
      cardActions: stats.cardActions ?? false,
      keywords: companion.keywords ?? [],
      abilities: companion.abilities ?? [],
      ...(linked && parentQuantity > 0
        ? {
            linkGroupId: `link:${companion.parentSlug}:${copyIndex % parentQuantity}`,
            linkRole: 'member' as const,
          }
        : {}),
      ...(coActivationGroupId ? { coActivationGroupId } : {}),
      isLeader: false,
      points: companion.points,
    }));
  });

  // Лидер Экспедиции выходит на поле как обычная миниатюра: с карточными
  // параметрами, действиями и свойством isLeader. Если карта ещё не
  // распознана, параметры считаются по стоимости лидера.
  const heroUnit: RosterUnitInput | null = (() => {
    if (!selection.heroSlug || !selection.heroName) return null;
    const derived = deriveCombatStats(selection.heroPoints);
    const stats = selection.heroCard
      ? cardCombatStats(selection.heroCard, derived) ?? derived
      : derived;
    const equipment = equipmentForBearer(selection, 'hero', selection.heroSlug);
    const equipmentActions = equipment
      .map(item => item.action)
      .filter((item): item is ActionTile => Boolean(item));
    const modifiers = equipmentModifiers(equipment);
    const coActivationGroupId = coActivationGroupKey(
      selection.heroCard?.abilities,
    );

    return {
      id: `hero:${selection.heroSlug}`,
      name: selection.heroName,
      factionSlug: selection.factionSlug ?? undefined,
      domain: toDomainSlug(selection.domainSlug),
      faithDomains: faithDomainsOf(selection.heroCard?.faith),
      imageUrl: selection.heroImageUrl ?? undefined,
      cardImageUrl: selection.heroCardImageUrl ?? undefined,
      cardBackImageUrl: selection.heroCardBackImageUrl ?? undefined,
      size: stats.size,
      maxHp: stats.maxHp + modifiers.maxHp,
      movement: Math.max(1, stats.movement + modifiers.movement),
      runMovement: Math.max(1, (stats.runMovement ?? stats.movement * 2) + modifiers.movement),
      canStep: stats.canStep,
      canRun: stats.canRun,
      defensePool: {
        ...stats.defensePool,
        defense: stats.defensePool.defense + modifiers.defense,
      },
      attackTiles: [...stats.attackTiles, ...equipmentActions],
      specialAttackTiles: specialAttackTilesFor(
        selection.heroSlug,
        selection.heroCard?.abilities ?? [],
      ),
      cardActions: stats.cardActions ?? false,
      keywords: [...(selection.heroCard?.keywords ?? []), ...modifiers.keywords],
      abilities: [
        ...(selection.heroCard?.abilities ?? []),
        ...equipment.map(item => ({
          name: `Снаряжение: ${item.name}`,
          text: item.effectText ?? '',
        })),
      ],
      equipment,
      equipmentBonuses: modifiers.bonuses,
      ...(coActivationGroupId ? { coActivationGroupId } : {}),
      isLeader: true,
      points:
        selection.heroPoints +
        equipment.reduce((sum, item) => sum + item.points, 0),
    };
  })();

  const all = [
    ...(heroUnit ? [heroUnit] : []),
    ...units,
    ...compositeTails,
    ...companions,
  ];

  if (heroUnit) return all;

  // Запасной путь для тестовых/старых ростеров без выбранного лидера:
  // отмечаем лидера по имени, как раньше.
  if (!leaderName) return all;

  const leaderIndex = all.findIndex(unit => unit.name === leaderName);
  if (leaderIndex < 0) return all;

  return all.map((unit, index) =>
    index === leaderIndex ? { ...unit, isLeader: true } : unit,
  );
};
