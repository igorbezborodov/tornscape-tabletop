/**
 * Состояние партии Tornscape.
 *
 * Стор реализует структуру партии и хода из правил:
 *
 *  Партия:  подготовка → инициатива → развёртывание → ходы → подсчёт VP.
 *  Ход:     Фаза I Начало хода → Фаза II Карта Богов → Фаза III Инициатива →
 *           Фаза IV Активация → Фаза V Движение Вихрей → Фаза VI Конец хода.
 *  Активация: 8 шагов (см. `beginActivation`), 2 Маркера Времени (максимум 3),
 *           запрет повторов Действий и не более одной Атаки.
 */

import { create } from 'zustand';
import type {
  ActionTile,
  BattleLog,
  DamageType,
  DeathSaveAbility,
  DefenseArc,
  DeploymentZone,
  DeploymentZoneId,
  DicePool,
  DieResult,
  DomainSlug,
  GodCardInput,
  HexCoord,
  InitiativeRoll,
  MiniStatus,
  PendingFaithChoice,
  PlayerId,
  PoisonCloud,
  RosterUnitInput,
  ScenarioArtifactId,
  ScenarioMarker,
  SetupStage,
  SmokeCharge,
  StateMarker,
  TerrainData,
  TerrainType,
  TurnPhase,
  Unit,
  Whirlwind,
} from '../types/game';
import {
  DOMAIN_LABEL,
  HOSTILE_DOMAINS,
  MINI_STATUS_LABEL,
  STATE_MARKER_LABEL,
  STATE_MARKER_ORDER,
  TERRAIN_LABEL,
  isHazardTerrain,
} from '../types/game';
import {
  HEXSON_DIRS,
  HEX_SIZE,
  generateBattleTerrain,
  generateHexsonGrid,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexesOfHexson,
  hexToPixel,
  hexsonDistance,
  hexsonNeighbors,
  hexsonOf,
} from '../lib/hex';
import {
  fitsInZone,
  prepareScenarioField,
  type HazardTerrainChoice,
} from '../lib/setup';
import {
  anchorPathBetween,
  attackDistance,
  footprintAt,
  footprintsOverlap,
  isHexsonMover,
  minHexDistanceBetween,
  minHexsonDistanceBetween,
  occupiedHexKeys,
  orientationCount,
  reachableAnchors,
  unitDistance,
  unitFootprint,
  unitsAdjacent,
  unitsOverlap,
} from '../lib/footprint';
import { rollPool, describeDice, countAnySuccess, countCriticals, rerollDie } from '../lib/dice';
import {
  cardEffectMatches,
  expireCardEffects,
  makeCardEffectId,
  type CardEffectEvent,
  type RegisteredCardEffect,
} from '../lib/cardEffects';
import { sortGameEvents, type GameEvent } from '../lib/eventBus';
import { SIMPLE_GOD_CARD_EFFECTS } from '../lib/godCardEffects';
import {
  currentSelection,
  makeSelectionRequest,
  popSelection,
  pushSelection,
  selectOption,
  type SelectionRequest,
} from '../lib/selection';
import {
  advanceStagedAttack,
  beginStagedAttack,
  groupAttackDice,
  previewAttackPool,
  previewDamageBonus,
  previewDefensePool,
  resolveAttack,
  spendCrystalReroll,
  stagedAttackPreview,
  type AttackContext,
  type AttackResult,
  type AttackStage,
  type CombatStepLog,
  type StagedAttack,
} from '../lib/combat';
import {
  ACTIVATION_TIME_MARKERS,
  MAX_TIME_MARKERS,
  addStateMarker,
  effectiveMovement,
  effectiveRunMovement,
  expireStatusesAtEndOfActivation,
  expireStatusesAtStartOfTurn,
  gainStatus,
  removeStateMarker,
  setStateMarkerAppliedListener,
  statusDefenseBonus,
  terrainActivationEffect,
  triggerStateMarkers,
} from '../lib/stateMarkers';
import {
  actionById,
  actionsFor,
  checkActionLegality,
  isAttackAction,
  type ActivationUsage,
} from '../lib/actions';
import { bigMiniatureDefenseBonus, canSee } from '../lib/visibility';
import {
  attackingLinkBonus,
  avangardLevel,
  beastTongueRerollFor,
  blocksConcentration,
  compileAbilityEffects,
  defendReactionBonus,
  defensiveLinkBonus,
  flightLevel,
  hasAbility,
  hasChronicler,
  chargeAuraBonus,
  faithCritSuppressed,
  hasBladeMasteryAura,
  hasBloodyMassacreRule,
  hasDemonSlayerAura,
  hasDustShield,
  hasFavoredByOraaks,
  hasForestCharge,
  hasHadirLabas,
  hasHeadhunter,
  hasKeyword,
  hasLeaderGuardAura,
  hasLightStep,
  hasOculars,
  hasPrayerWallProtection,
  hasSmallTargetDefense,
  hasThreat,
  hasToughStance,
  hasUnwieldy,
  hasVisionsOfEther,
  hasWalkingArmor,
  etherActionBlockedByAura,
  inspiringBalladBonus,
  isPanicImmuneWithAura,
  isProtectedByDefenderOfWeak,
  isProtectedByPresenceLeader,
  isThreatDetected,
  miragePenaltyFor,
  officerKeywords,
  panicDefenseDice,
  partnerRerollFor,
  regenerationLevel,
  targetMaxRange,
  whirlwindResistanceLevel,
  zurbagOrdaBonus,
} from '../lib/abilities';
import {
  attackSources,
  defenseBonusFromProperties,
  isImmuneToSources,
  isMarkerBlockedByDefense,
  parseUnitProperties,
  unitProperties,
} from '../lib/effects';
import {
  equipmentActionForSlug,
  equipmentModifierForSlug,
  mergeEquipmentBonusesFor,
} from '../lib/rosterRules';
import { EQUIPMENT_CATALOG } from '../lib/equipmentCatalog';
import {
  effectOperationsFor,
  healAmountFromOperations,
  markersFromOperations,
  statusesFromOperations,
} from '../lib/effectRuntime';
import {
  defenseArcFor,
  defenseDiceForArc,
  nextTechniqueOrientation,
} from '../lib/technique';
import {
  allegianceFor,
  createWhirlwind,
  isInWhirlwind,
  poorVisibilityHexsons,
  takeEtherCrystals,
  whirlwindDirectionIndex,
  whirlwindSymbolPairFor,
  type WhirlwindSymbolPair,
} from '../lib/whirlwinds';
import {
  emptyEtherealState,
  ETHEREAL_PHENOMENA,
  etherealCardFor,
  etherealTable,
  makeEtherealDraw,
  rollStateMarker,
  shuffleEtherealDeck,
  type EtherealContext,
  type EtherealPhenomenonSlug,
  type EtherealState,
} from '../lib/etherealPhenomena';
import {
  MAX_VP,
  SCENARIOS,
  clampVp,
  emptyStats,
  lossesPoints,
  scoreMatch,
  type MatchScore,
  type PlayerScenarioStats,
  type ScenarioId,
} from '../lib/scenarios';
import {
  appendBattleJournalEntries,
  appendBattleJournalEvents,
  archiveBattleJournal,
  archiveStoredBattleJournal,
  createBattleJournal,
  emptyBattleJournal,
  normalizeBattleJournal,
  type BattleJournal,
  type BattleJournalEvent,
  type LegacyBattleJournal,
} from '../lib/battleJournal';
import { useAgentConfigStore } from '../agent/configStore';

const ROWS = 7;
const { hexes: initialHexes, hexsonCenters: initialHexsonCenters } = generateHexsonGrid(ROWS);

/** Максимальное число ходов в партии (правила: 6 ходов, VP на 2/4/6). */
export const MAX_TURNS = 6;

/** Сколько раз перебрасывается инициатива, если все значения кубиков равны. */
const INITIATIVE_REROLL_LIMIT = 12;

const playerLabel = (player: PlayerId): string =>
  player === 'player1' ? 'Игрока 1' : 'Игрока 2';

export const playerTitle = (player: PlayerId): string =>
  player === 'player1' ? 'Игрок 1 (Синие)' : 'Игрок 2 (Красные)';

const otherPlayer = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

const inBounds = (h: HexCoord) => initialHexes.some(hex => hex.q === h.q && hex.r === h.r);

/**
 * Приверженности миниатюры для взаимодействия с Вихрем.
 * Пустой `faithDomains` — миниатюра без приверженности: домен фракции
 * (`unit.domain`) в этом случае не подставляется, Вихрь не стабилизируется
 * и его Приверженность не меняется. Правило подтверждено авторами.
 */
const unitFaithDomainsForInteraction = (unit: Unit): DomainSlug[] => {
  if (Array.isArray(unit.faithDomains)) return [...unit.faithDomains];
  return unit.domain ? [unit.domain] : [];
};

/**
 * Создаёт Миниатюру из записи ростера.
 *
 * Шаг 3 «Расстановка»: миниатюра создаётся не выставленной (`deployed: false`)
 * и не в Резерве — игрок сам решает, куда её поставить.
 * Позиция по умолчанию — центр поля; она заменяется при выставлении.
 */
const summonTemplates: Record<
  | 'alraune'
  | 'untoten'
  | 'thornling'
  | 'marauder'
  | 'succubus'
  | 'pilot'
  | 'heraldOfPrelats'
  | 'valafar'
  | 'kellantra'
  | 'thicketGuardian',
  RosterUnitInput
> = {
  alraune: {
    id: 'summon-alraune',
    name: 'Альраун, Семя Аэнта',
    factionSlug: 'rouna',
    domain: 'rouna',
    faithDomains: ['rouna'],
    size: 'infantry',
    maxHp: 3,
    movement: 2,
    runMovement: 5,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [
      {
        id: 'alraune-strike',
        name: 'Удар Побегом',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 1,
        pool: { attack: 1, agility: 0, mastery: 1 },
      },
    ],
    keywords: ['Живой', 'Древесный'],
    canInvestigate: false,
    canTakeItem: false,
    points: 0,
  },
  untoten: {
    id: 'summon-untoten',
    name: 'Возвратившийся Мод.1',
    factionSlug: 'noktiis',
    domain: 'noktiis',
    faithDomains: ['noktiis'],
    imageUrl: 'https://assets.torn-world.com/images/units/untoten_1.webp',
    cardImageUrl:
      'https://assets.torn-world.com/images/cards/units/untoten_1.webp',
    cardBackImageUrl:
      'https://assets.torn-world.com/images/cards/units/back_images/untoten_1.webp',
    size: 'infantry',
    maxHp: 6,
    movement: 2,
    runMovement: 4,
    defensePool: { defense: 1, agility: 0 },
    attackTiles: [
      {
        id: 'untoten-strike',
        name: 'Атака Зомби',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 1,
        pool: { attack: 2, agility: 0, mastery: 0 },
      },
    ],
    keywords: ['Нежить'],
    canInvestigate: false,
    canTakeItem: false,
    points: 0,
  },
  thornling: {
    id: 'summon-thornling',
    name: 'Альраун, Семя Терновника',
    factionSlug: 'rouna',
    domain: 'rouna',
    faithDomains: ['rouna', 'noktiis'],
    size: 'infantry',
    maxHp: 2,
    movement: 3,
    runMovement: 6,
    defensePool: { defense: 0, agility: 1 },
    attackTiles: [
      {
        id: 'thornling-strike',
        name: 'Удар Побегом',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 1,
        pool: { attack: 1, agility: 0, mastery: 0 },
      },
    ],
    keywords: ['Живой', 'Древесный', 'Великий Терновник'],
    abilities: [
      {
        name: 'ИММУНИТЕТ К МЕНТАЛЬНЫМ ИСТОЧНИКАМ',
        text: '',
      },
      {
        name: 'ПРОВОДНИК СМЕРТИ - УРОВЕНЬ 0',
        text: '',
      },
    ],
    canInvestigate: false,
    canTakeItem: false,
    points: 0,
  },
  marauder: {
    id: 'summon-marauder',
    name: 'Дьявол-налётчик',
    factionSlug: 'otraaks',
    domain: 'otraaks',
    faithDomains: ['otraaks'],
    size: 'infantry',
    maxHp: 6,
    movement: 3,
    runMovement: 7,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [
      {
        id: 'marauder-knife',
        name: 'Удар Кинжалом',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 1,
        pool: { attack: 3, agility: 1, mastery: 1 },
      },
    ],
    keywords: ['Живой', 'Демон', 'Бездна', 'Плут', 'Кинжал'],
    canInvestigate: true,
    points: 0,
  },
  succubus: {
    id: 'summon-succubus',
    name: 'Суккуб Пороков',
    factionSlug: 'otraaks',
    domain: 'otraaks',
    faithDomains: ['otraaks'],
    size: 'infantry',
    maxHp: 6,
    movement: 4,
    runMovement: 8,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [
      {
        id: 'succubus-whip',
        name: 'Удар Плетью',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 3,
        damage: 1,
        pool: { attack: 4, agility: 1, mastery: 2 },
      },
      {
        id: 'succubus-command',
        name: 'Ментальный Приказ',
        kind: 'rangedAttack',
        timeCost: 1,
        range: 3,
        damage: 2,
        damageType: 'mental',
        pool: { attack: 2, agility: 1, mastery: 2 },
      },
    ],
    keywords: ['Живой', 'Демон', 'Бездна', 'Суккуб'],
    canInvestigate: true,
    points: 0,
  },
  pilot: {
    id: 'transform-pilot',
    name: 'Пилот-инженер Ангельна',
    factionSlug: 'angelin',
    size: 'infantry',
    maxHp: 5,
    movement: 3,
    runMovement: 6,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [
      {
        id: 'pilot-shot',
        name: 'Выстрел',
        kind: 'rangedAttack',
        timeCost: 1,
        range: 2,
        damage: 1,
        damageType: 'electric',
        pool: { attack: 3, mastery: 1, agility: 1 },
        fastAttack: true,
      },
      {
        id: 'pilot-blade',
        name: 'Удар клинком',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 2,
        pool: { attack: 1, mastery: 1, agility: 1 },
      },
    ],
    keywords: ['Живой', 'Человек', 'Ангельн', 'Инженер'],
    canInvestigate: true,
    points: 0,
  },
  heraldOfPrelats: {
    id: 'transform-herald',
    name: 'Глашатай Прелатов',
    factionSlug: 'castilla',
    size: 'infantry',
    maxHp: 5,
    movement: 3,
    runMovement: 6,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [
      {
        id: 'herald-flame',
        name: 'Поток Пламени',
        kind: 'rangedAttack',
        timeCost: 1,
        range: 1,
        damage: 1,
        damageType: 'fire',
        pool: { attack: 4, mastery: 0, agility: 0 },
        area: 'region',
        assault: true,
      },
      {
        id: 'herald-mass',
        name: 'Месса Разрушения',
        kind: 'special',
        timeCost: 1,
        range: 0,
        damage: 0,
        pool: { attack: 0, mastery: 0, agility: 0 },
        description:
          'Враги в пределах 1 Гексона проходят Тест на Панику, союзники снимают Маркер Паника и Оглушение.',
      },
    ],
    keywords: ['Живой', 'Человек', 'Кастилия', 'Клирик', 'Огнемет'],
    abilities: [
      {
        name: 'ФАНАТИК',
        text: 'Не получает Маркер Паника и не может двигаться, когда Связан в Ближнем Бою.',
      },
    ],
    canInvestigate: true,
    points: 0,
  },
  valafar: {
    id: 'transform-valafar',
    name: 'Валафар Кровавый Истязатель',
    factionSlug: 'abyss',
    size: 'infantry',
    maxHp: 8,
    movement: 4,
    runMovement: 7,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [
      {
        id: 'valafar-axe',
        name: 'Удар секирой',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 2,
        damage: 3,
        pool: { attack: 3, mastery: 2, agility: 1 },
        breaching: true,
        armorPiercing: 2,
      },
      {
        id: 'valafar-circular',
        name: 'Круговая атака',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 3,
        pool: { attack: 2, mastery: 2, agility: 1 },
        circular: true,
      },
    ],
    keywords: ['Живой', 'Демон', 'Бездна', 'Воин', 'Персонаж', 'Секира'],
    canInvestigate: true,
    abilities: [
      { name: 'ЗАЩИТА ОТ ОГНЯ УРОВЕНЬ 1', text: '' },
      { name: 'КРОВАВАЯ КАЗНЬ', text: '' },
      { name: 'БЕССТРАШИЕ', text: '' },
    ],
    points: 0,
  },
  kellantra: {
    id: 'transform-kellantra',
    name: 'Келлантра, Ярость Леса',
    factionSlug: 'rouna',
    size: 'infantry',
    maxHp: 4,
    movement: 4,
    runMovement: 7,
    defensePool: { defense: 1, agility: 2 },
    attackTiles: [
      {
        id: 'kellantra-axe',
        name: 'Удар секиры',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 3,
        pool: { attack: 2, mastery: 2, agility: 2 },
        breaching: true,
      },
    ],
    keywords: ['Живой', 'Дриаданта', 'Кельд', 'Воин', 'Персонаж', 'Секира'],
    abilities: [
      { name: 'ЗАЩИТА ОТ ФИЗИЧЕСКОГО УРОНА - УРОВЕНЬ 1', text: '' },
      { name: 'ПРОВОДНИК ЖИЗНИ - УРОВЕНЬ 1', text: '' },
      { name: 'ВЕТЕРАН', text: '' },
    ],
    points: 0,
  },
  thicketGuardian: {
    id: 'transform-thicket-guardian',
    name: 'Обезумевший Страж Чащи с Мечом',
    factionSlug: 'rouna',
    size: 'big',
    maxHp: 14,
    movement: 4,
    runMovement: 7,
    defensePool: { defense: 2, agility: 1 },
    attackTiles: [
      {
        id: 'guardian-sword',
        name: 'Удар мечом',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 3,
        pool: { attack: 3, mastery: 1, agility: 1 },
      },
    ],
    keywords: ['Живой', 'Древесный', 'Дриадинта', 'Кельд', 'Воин', 'Меч'],
    canInvestigate: false,
    points: 0,
  },
};

let summonCounter = 0;
const summonKindByTemplate: Record<string, string> = {
  'summon-alraune': 'alraune',
  'summon-untoten': 'untoten',
  'summon-thornling': 'thornling',
  'summon-marauder': 'marauder',
  'summon-succubus': 'succubus',
};
const makeSummonedUnit = (
  template: RosterUnitInput,
  player: PlayerId,
  position: HexCoord,
  name = template.name,
  summoned?: Unit['summoned'],
): Unit => {
  summonCounter += 1;
  const unit = unitFromRoster(template, player, position, summonCounter);
  return {
    ...unit,
    id: `summon-${Date.now()}-${summonCounter}`,
    name,
    position,
    deployed: true,
    reserve: false,
    activated: true,
    timeMarkers: 0,
    hp: template.maxHp,
    maxHp: template.maxHp,
    summoned:
      summoned ??
      ({
        kind: summonKindByTemplate[template.id] ?? 'summon',
      } satisfies Unit['summoned']),
  };
};

/** Трансформация на месте: сохраняет владельца, позицию и нужные Маркеры. */
const makeTransformedUnit = (
  template: RosterUnitInput,
  source: Unit,
  position: HexCoord,
  options: { hp?: number; keepMarkers?: boolean } = {},
): Unit => {
  const transformed = makeSummonedUnit(
    template,
    source.player,
    position,
    template.name,
  );
  return {
    ...transformed,
    summoned: undefined,
    transformed: true,
    // Правило Трансформации: новая Миниатюра считается активированной
    // в этом Ходу.
    activated: true,
    timeMarkers: 0,
    orientation: source.orientation,
    position,
    hp: Math.max(0, options.hp ?? template.maxHp),
    maxHp: template.maxHp,
    stateMarkers: options.keepMarkers ? [...source.stateMarkers] : [],
    statuses: options.keepMarkers ? [...source.statuses] : [],
    isLeader: source.isLeader,
    scenarioRole: source.scenarioRole,
    scenarioArtifact: source.scenarioArtifact,
    linkGroupId: undefined,
    linkRole: undefined,
    coActivationGroupId: undefined,
  };
};

/** Живые призывы указанного вида, которыми управляет игрок. */
const activeSummonsOf = (
  units: Unit[],
  player: PlayerId,
  kind: string,
  sourceUnitId?: string,
): Unit[] =>
  units.filter(
    unit =>
      unit.player === player &&
      unit.summoned?.kind === kind &&
      unit.hp > 0 &&
      !unit.dead &&
      (!sourceUnitId || unit.summoned.sourceUnitId === sourceUnitId),
  );

/** У Монаха-Габриэлита есть подконтрольная призванная миниатюра. */
const sourceHasActiveSummon = (state: GameState, sourceId: string): boolean => {
  const source = state.units.find(unit => unit.id === sourceId);
  if (!source) return false;
  return state.units.some(
    unit =>
      unit.player === source.player &&
      unit.hp > 0 &&
      !unit.dead &&
      unit.summoned?.dependsOnSource === true &&
      unit.summoned.sourceUnitId === sourceId,
  );
};

const freeAdjacentHex = (state: GameState, source: Unit): HexCoord | null => {
  const occupied = occupiedHexKeys(deployedUnits(state.units), state.hexsonCenters);
  return (
    hexNeighbors(source.position).find(
      hex =>
        inBounds(hex) &&
        !occupied.has(hexKey(hex)) &&
        !isCoverCell(state.terrain, hex),
    ) ?? null
  );
};

/** Свободный Гекс в радиусе указанного числа Гексов от источника. */
const freeHexWithinRange = (
  state: GameState,
  source: Unit,
  range: number,
): HexCoord | null => {
  const occupied = occupiedHexKeys(
    deployedUnits(state.units),
    state.hexsonCenters,
  );
  return (
    state.grid
      .filter(hex => {
        const distance = hexDistance(source.position, hex);
        return (
          distance > 0 &&
          distance <= range &&
          inBounds(hex) &&
          !occupied.has(hexKey(hex)) &&
          !isCoverCell(state.terrain, hex)
        );
      })
      .sort(
        (a, b) =>
          hexDistance(source.position, a) - hexDistance(source.position, b),
      )[0] ?? null
  );
};

/** Свободный Гекс в пределах одного Гексона от источника призыва. */
const freeHexWithinOneHexson = (
  state: GameState,
  source: Unit,
): HexCoord | null => {
  const occupied = occupiedHexKeys(
    deployedUnits(state.units),
    state.hexsonCenters,
  );
  const center = hexsonOf(source.position, state.hexsonCenters);
  const centers = [center, ...hexsonNeighbors(center)];
  for (const areaCenter of centers) {
    for (const hex of hexesOfHexson(areaCenter)) {
      const key = hexKey(hex);
      if (!inBounds(hex)) continue;
      if (occupied.has(key)) continue;
      if (isCoverCell(state.terrain, hex)) continue;
      if (
        state.scenarioMarkers.some(
          marker =>
            marker.carrierUnitId === null &&
            hexKey(marker.position) === key,
        )
      ) {
        continue;
      }
      return hex;
    }
  }
  return null;
};

/** Варианты выхода «Атакой с Фланга»: край поля, свободно, вдали от врагов. */
const flankEntryHexes = (state: GameState, unit: Unit): HexCoord[] => {
  const gridKeys = new Set(state.grid.map(hexKey));
  const occupied = occupiedHexKeys(
    deployedUnits(state.units).filter(item => item.id !== unit.id),
    state.hexsonCenters,
  );
  const enemyUnits = deployedUnits(state.units).filter(
    item => item.player !== unit.player,
  );
  const enemyZone = state.deploymentZones.find(
    zone => zone.player && zone.player !== unit.player,
  );
  const enemyZoneCells = enemyZone
    ? enemyZone.hexsons.flatMap(center => hexesOfHexson(center))
    : [];
  const anchors = isHexsonMover(unit.size)
    ? Array.from(state.hexsonCenters).map(key => {
        const [q, r] = key.split(',').map(Number);
        return { q, r };
      })
    : state.grid;

  return anchors
    .map(anchor => ({ anchor, footprint: footprintAt(unit, anchor, state.hexsonCenters) }))
    .filter(({ footprint }) => {
      if (!footprint.hexes.every(inBounds)) return false;
      if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) return false;
      if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) return false;
      if (
        footprint.hexes.some(cell =>
          state.scenarioMarkers.some(
            marker =>
              marker.carrierUnitId === null &&
              hexKey(marker.position) === hexKey(cell),
          ),
        )
      ) {
        return false;
      }
      const onEdge = footprint.hexes.some(cell =>
        hexNeighbors(cell).some(neighbor => !gridKeys.has(hexKey(neighbor))),
      );
      if (!onEdge) return false;
      if (enemyZoneCells.length > 0) {
        const distance = Math.min(
          ...footprint.hexes.flatMap(cell =>
            enemyZoneCells.map(zoneCell => hexDistance(cell, zoneCell)),
          ),
        );
        if (distance < 3) return false;
      }
      if (
        enemyUnits.some(
          enemy =>
            minHexDistanceBetween(
              footprint,
              unitFootprint(enemy, state.hexsonCenters),
            ) < 3,
        )
      ) {
        return false;
      }
      return true;
    })
    .map(({ anchor }) => anchor);
};

/** «Удар из Тени»: свободные Гексы, смежные с Объёмным Ландшафтом. */
const strikeShadowHexes = (state: GameState, unit: Unit): HexCoord[] => {
  const occupied = occupiedHexKeys(
    deployedUnits(state.units),
    state.hexsonCenters,
  );
  return state.grid.filter(hex => {
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) return false;
    if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) {
      return false;
    }
    return footprint.hexes.some(cell =>
      hexNeighbors(cell).some(neighbor => isCoverCell(state.terrain, neighbor)),
    );
  });
};

/** «Засада» и «Лесная Засада»: выход из укрытия в конце Хода. */
const hasAmbushRule = (unit: Unit): boolean =>
  hasAbility(unit, 'ЗАСАДА') || hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА');

const ambushEntryHexes = (state: GameState, unit: Unit): HexCoord[] => {
  const coverHexes = strikeShadowHexes(state, unit);
  if (!hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА')) return coverHexes;
  const occupied = occupiedHexKeys(
    deployedUnits(state.units),
    state.hexsonCenters,
  );
  const aents = deployedUnits(state.units).filter(
    item =>
      item.player === unit.player &&
      /Великий\s+(Аэнт|Энт)/i.test(item.name),
  );
  const extra: HexCoord[] = [];
  for (const hex of state.grid) {
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) continue;
    if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) continue;
    if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) continue;
    if (
      footprint.hexes.some(cell =>
        state.scenarioMarkers.some(
          marker =>
            marker.carrierUnitId === null &&
            hexKey(marker.position) === hexKey(cell),
        ),
      )
    ) {
      continue;
    }
    if (
      aents.some(aent =>
        minHexDistanceBetween(
          footprint,
          unitFootprint(aent, state.hexsonCenters),
        ) <= 1,
      )
    ) {
      extra.push(hex);
    }
  }
  const result = new Map<string, HexCoord>();
  for (const hex of [...coverHexes, ...extra]) result.set(hexKey(hex), hex);
  return [...result.values()];
};

const unitFromRoster = (
  template: RosterUnitInput,
  player: PlayerId,
  position: HexCoord,
  index: number,
): Unit => ({
  id: `${player === 'player1' ? 'p1' : 'p2'}-${template.id}-${index}`,
  name: template.name,
  player,
  faction: template.factionSlug ?? 'unknown',
  imageUrl: template.imageUrl ?? null,
  cardImageUrl: template.cardImageUrl ?? null,
  cardBackImageUrl: template.cardBackImageUrl ?? null,
  position,
  orientation: 0,
  keywords: template.keywords ?? [],
  abilities: template.abilities ?? [],
  effects: compileAbilityEffects(template.abilities),
  properties: parseUnitProperties([
    ...(template.keywords ?? []),
    ...(template.abilities ?? []).map(ability => ability.name),
  ]),
  equipment: template.equipment ?? [],
  equipmentBonuses: template.equipmentBonuses,
  size: template.size,
  hp: template.maxHp,
  maxHp: template.maxHp,
  movement: template.movement,
  runMovement: template.runMovement ?? template.movement * 2,
  canStep: template.canStep ?? true,
  canRun: template.canRun ?? true,
  defensePool: template.defensePool,
  technique: template.technique,
  defenseArcs: template.defenseArcs,
  attackTiles: template.attackTiles,
  specialAttackTiles: template.specialAttackTiles ?? [],
  cardActions: template.cardActions ?? false,
  canInvestigate: template.canInvestigate ?? true,
  canTakeItem: template.canTakeItem ?? true,
  isLeader: template.isLeader ?? false,
  isItem:
    (template.keywords ?? []).some(keyword => /^Предмет$/i.test(keyword)) ||
    (template.abilities ?? []).some(ability =>
      /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(ability.name),
    ),
  boundToUnitId: null,
  ...(template.linkGroupId
    ? {
        linkGroupId: `${player}:${template.linkGroupId}`,
        linkRole: template.linkRole,
      }
    : {}),
  ...(template.compositeGroupId
    ? {
        compositeGroupId: `${player}:${template.compositeGroupId}`,
        compositeRole: template.compositeRole,
      }
    : {}),
  ...(template.coActivationGroupId
    ? { coActivationGroupId: `${player}:${template.coActivationGroupId}` }
    : {}),
  points: template.points,
  domain: template.domain,
  faithDomains: template.faithDomains ?? [],
  timeMarkers: 0,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: template.equipmentBonuses?.startRampage ? ['rampage'] : [],
  concentration: 0,
  defenseBonus: 0,
  defenseAgilityBonus: 0,
  slowPenalty: 0,
  noStepRunUntilActivation: false,
  freeAttacksUsed: [],
  dead: false,
  deployed: false,
  reserve: false,
});

/** Миниатюры, реально находящиеся на поле (выставлены и живы). */
const deployedUnits = (units: Unit[]): Unit[] =>
  units.filter(
    unit => unit.deployed && !unit.underground && !unit.dead && unit.hp > 0,
  );

/** Бонус Защиты от Карт Богов, зависящий от вида урона. */
const hasEquipmentSlug = (unit: Unit, slug: string): boolean =>
  Boolean(unit.equipment?.some(item => item.slug === slug && !item.discarded));

/** Зелья: общее подтверждение применения; конкретный Маркер у части зелий. */
const POTION_SLUGS = new Set([
  'antidote',
  'will_potion',
  'frost_potion',
  'clarity_potion',
  'warming_potion',
  'healing_potion',
  'potion_of_purity',
]);
const POTION_MARKER: Record<string, StateMarker> = {
  antidote: 'poisoned',
  will_potion: 'panic',
  frost_potion: 'burning',
  clarity_potion: 'stunned',
  warming_potion: 'slowed',
};

const overloadProfile = (unit: Unit) => {
  const ability = unit.abilities?.find(item => /ПЕРЕГРУЗ/i.test(item.name));
  if (!ability) return null;
  const text = `${ability.name} ${ability.text}`;
  return {
    damage: /урон[^.]*увеличивается на 1/i.test(text) ? 1 : 0,
    attack: /\+1[^.]*кубик/i.test(text) ? 1 : 0,
    breaching: /Бронебойн/i.test(text) && /Пробиван/i.test(text),
    cleave: /Рассечение/i.test(text),
    selfDamage: /теряет 2 жизн/i.test(text) ? 2 : /теряет 1 жизн/i.test(text) ? 1 : 0,
    selfDamagePerCritical: /за каждый[^.]*крит/i.test(text),
    faithCost: /^2\b/.test(ability.text.trim()) ? 2 : 0,
  };
};

const poisonArrowsProtects = (state: GameState, attacker: Unit): boolean =>
  state.units.some(
    unit =>
      unit.player === attacker.player &&
      unit.hp > 0 &&
      !unit.dead &&
      hasEquipmentSlug(unit, 'poison_arrows') &&
      minHexsonDistanceBetween(
        unitFootprint(unit, state.hexsonCenters),
        unitFootprint(attacker, state.hexsonCenters),
      ) <= 1,
  );

const symbolOfFaithProtects = (state: GameState, target: Unit): boolean =>
  state.units.some(
    unit =>
      unit.player === target.player &&
      unit.hp > 0 &&
      !unit.dead &&
      hasEquipmentSlug(unit, 'symbol_of_faith') &&
      minHexsonDistanceBetween(
        unitFootprint(unit, state.hexsonCenters),
        unitFootprint(target, state.hexsonCenters),
      ) <= 1,
  );

const typedDefenseBonus = (unit: Unit, damageType: DamageType | undefined): number => {
  const type = damageType ?? 'physical';
  return (
    (unit.defenseBonusVsType?.[type] ?? 0) +
    (unit.equipmentBonuses?.defenseVsType?.[type] ?? 0)
  );
};

/**
 * Варианты выставления миниатюры из Резерва: только своя Зона Расстановки,
 * без чужих следов и Объёмного Ландшафта. «Высокий Полёт» разрешает
 * выставляться в пределах 3 Гексонов от своей Зоны.
 */
const hasHighFlight = (unit: Unit): boolean =>
  hasAbility(unit, 'ВЫСОКИЙ ПОЛЕТ');

/** «Атака с Фланга»: выход на краю поля в конце Хода. */
const hasFlankAttack = (unit: Unit): boolean =>
  hasAbility(unit, 'АТАКА С ФЛАНГА');

/** Уровень «Проводника Смерти» с карты/снаряжения; -1 — способности нет. */
const deathConduitLevel = (unit: Unit): number => {
  const values = [
    ...(unit.abilities ?? []).map(ability => ability.name),
    ...(unit.keywords ?? []),
  ]
    .map(text => /ПРОВОДНИК\s+СМЕРТИ[^0-9]*(\d)/i.exec(text)?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number);
  const stateLevel =
    (unit.deathConduitLevel ?? 0) > 0
      ? unit.deathConduitLevel!
      : -1;
  const parsedLevel = unitProperties(unit).deathConduitLevel ?? -1;
  const baseLevel = Math.max(stateLevel, parsedLevel, ...values, -1);
  return baseLevel > 0
    ? baseLevel + (unit.deathConduitBonus ?? 0)
    : baseLevel;
};

/** Бонус Кубиков Атаки Ближнего Боя с учётом временных эффектов Активации. */
const meleeAttackBonusFor = (unit: Unit): number =>
  (unit.meleeAttackBonus ?? 0) +
  (unit.meleeAttackBonusUntilActivation ?? 0);

/** Уровень «Проводника Жизни» с карты/снаряжения; -1 — способности нет. */
const lifeConduitLevel = (unit: Unit): number => {
  const values = [
    ...(unit.abilities ?? []).map(ability => ability.name),
    ...(unit.keywords ?? []),
  ]
    .map(text => /ПРОВОДНИК\s+ЖИЗНИ[^0-9]*(\d)/i.exec(text)?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number);
  return Math.max(
    unitProperties(unit).lifeConduitLevel ?? -1,
    ...values,
    -1,
  );
};

/** После лечения Проводник Жизни может передать часть Жизней союзнику. */
const queueLifeConduitHeal = (source: Unit, amount: number): void => {
  const level = lifeConduitLevel(source);
  if (level <= 0 || amount <= 0) return;
  const state = useGameStore.getState();
  if (state.pendingLifeConduit) return;
  const allies = deployedUnits(state.units).filter(
    unit =>
      unit.player === source.player &&
      unit.id !== source.id &&
      unit.hp > 0 &&
      !unit.dead &&
      lifeConduitLevel(unit) >= 0 &&
      unitDistance(unit, source, state.hexsonCenters) <= 1,
  );
  if (allies.length === 0) return;
  useGameStore.setState({
    pendingLifeConduit: {
      unitId: source.id,
      player: source.player,
      unitName: source.name,
      kind: 'gain',
      amountMax: Math.min(level, amount),
    },
  });
};

/** Линдвурм: при уходе под землю оставляет Хвост и выходит из-под него. */
const hasLindwurmBody = (unit: Unit): boolean =>
  hasAbility(unit, 'СОТРЯСЕНИЕ ЗЕМЛИ') ||
  hasAbility(unit, 'СОСТАВНАЯ МИНИАТУРА');

const withinHighFlightRange = (
  state: GameState,
  unit: Unit,
  anchor: HexCoord,
): boolean => {
  const zone = state.deploymentZones.find(item => item.player === unit.player);
  if (!zone) return false;
  const anchorHexson = hexsonOf(anchor, state.hexsonCenters);
  return zone.hexsons.some(
    zoneHexson => hexsonDistance(anchorHexson, zoneHexson) <= 3,
  );
};

export const reservePlacementAnchors = (
  state: GameState,
  unit: Unit,
): HexCoord[] => {
  const zone = state.deploymentZones.find(item => item.player === unit.player);
  if (!zone) return [];
  const highFlight = hasHighFlight(unit);
  const hexsonMover = isHexsonMover(unit.size);
  let candidates: HexCoord[];
  if (highFlight) {
    candidates = hexsonMover
      ? Array.from(state.hexsonCenters.keys()).map(key => {
          const [q, r] = key.split(',').map(Number);
          return { q, r };
        })
      : state.grid;
  } else {
    candidates = hexsonMover
      ? zone.hexsons
      : state.grid.filter(hex =>
          fitsInZone(zone, hex, unit.size, unit.orientation),
        );
  }
  const occupied = occupiedHexKeys(deployedUnits(state.units), state.hexsonCenters);
  return candidates.filter(anchor => {
    const footprint = footprintAt(unit, anchor, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (
      highFlight
        ? !withinHighFlightRange(state, unit, footprint.anchor)
        : !fitsInZone(zone, footprint.anchor, unit.size, unit.orientation)
    ) {
      return false;
    }
    if (footprint.hexes.some(hex => occupied.has(hexKey(hex)))) return false;
    if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return false;
    if (
      footprint.hexes.some(hex =>
        state.scenarioMarkers.some(
          marker =>
            marker.kind !== 'common' &&
            markerOnField(marker) &&
            hexKey(marker.position) === hexKey(hex),
        ),
      )
    ) {
      return false;
    }
    return true;
  });
};

/** После третьего Хода невыставленные «Высокие Полёты» уходят в потери. */
const applyHighFlightLosses = (
  units: Unit[],
  stats: Record<PlayerId, PlayerScenarioStats>,
  turn: number,
): {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  logs: string[];
} => {
  const stranded = units.filter(
    unit =>
      unit.reserve &&
      !unit.deployed &&
      !unit.dead &&
      unit.hp > 0 &&
      hasHighFlight(unit),
  );
  if (stranded.length === 0) return { units, stats, logs: [] };
  let nextStats = stats;
  for (const unit of stranded) {
    const opponent = otherPlayer(unit.player);
    nextStats = {
      ...nextStats,
      [opponent]: {
        ...nextStats[opponent],
        lossesPoints: nextStats[opponent].lossesPoints + unit.points,
        lieutenantKills:
          nextStats[opponent].lieutenantKills +
          (unit.scenarioRole === 'lieutenant' ? 1 : 0),
        sergeantKills:
          nextStats[opponent].sergeantKills +
          (unit.scenarioRole === 'sergeant' ? 1 : 0),
        targetKills:
          nextStats[opponent].targetKills +
          (unit.scenarioRole === 'huntTarget' ? 1 : 0),
      },
      [unit.player]: {
        ...nextStats[unit.player],
        leaderAlive: unit.isLeader
          ? false
          : nextStats[unit.player].leaderAlive,
      },
    };
  }
  const ids = new Set(stranded.map(unit => unit.id));
  return {
    units: units.map(unit =>
      ids.has(unit.id)
        ? {
            ...unit,
            reserve: false,
            deployed: false,
            hp: 0,
            dead: true,
            diedTurn: turn,
            activated: true,
          }
        : unit,
    ),
    stats: nextStats,
    logs: stranded.map(
      unit =>
        `«${unit.name}» с «Высоким Полётом» не выставлена за первые 3 Хода и добавлена к потерям.`,
    ),
  };
};

/** Назначает Лейтенанта, Сержанта и Цели Охоты после расстановки. */
const assignScenarioRoles = (
  units: Unit[],
  scenario: ScenarioId,
): { units: Unit[]; logs: string[] } => {
  if (scenario !== 'bloodAndFlame' && scenario !== 'wildHunt') {
    return { units, logs: [] };
  }
  let next = units;
  const logs: string[] = [];
  const assign = (
    player: PlayerId,
    role: NonNullable<Unit['scenarioRole']>,
    candidates: Unit[],
    label: string,
  ): void => {
    const chosen = [...candidates].sort((a, b) => b.points - a.points)[0];
    if (!chosen) {
      logs.push(
        `${playerTitle(player)}: нет подходящей Миниатюры на роль «${label}» (нужна выставленная Миниатюра нужной стоимости).`,
      );
      return;
    }
    next = next.map(unit => (unit.id === chosen.id ? { ...unit, scenarioRole: role } : unit));
    logs.push(`${playerTitle(player)}: «${chosen.name}» назначена целью «${label}».`);
  };

  if (scenario === 'bloodAndFlame') {
    for (const player of ['player1', 'player2'] as PlayerId[]) {
      const onField = next.filter(
        unit =>
          unit.player === player &&
          unit.deployed &&
          !unit.reserve &&
          unit.hp > 0 &&
          !unit.dead &&
          !unit.isLeader,
      );
      const lieutenant = onField.filter(unit => unit.points >= 20);
      assign(player, 'lieutenant', lieutenant, 'Лейтенант');
      const lieutenantId = next.find(
        unit => unit.player === player && unit.scenarioRole === 'lieutenant',
      )?.id;
      const sergeant = onField.filter(
        unit => unit.points >= 10 && unit.id !== lieutenantId,
      );
      assign(player, 'sergeant', sergeant, 'Сержант');
    }
  }

  if (scenario === 'wildHunt') {
    for (const player of ['player1', 'player2'] as PlayerId[]) {
      const candidates = next.filter(
        unit =>
          unit.player === player &&
          unit.deployed &&
          !unit.reserve &&
          unit.hp > 0 &&
          !unit.dead &&
          !unit.isLeader &&
          unit.size !== 'huge' &&
          unit.points >= 15,
      );
      assign(player, 'huntTarget', candidates, 'Цель Охоты');
    }
  }

  return { units: next, logs };
};

/** Четыре маркера Утерянной Реликвии: по одному на Домен, один — Торгвар. */
const shuffleCards = <T,>(items: T[]): T[] => [...items].sort(() => Math.random() - 0.5);

const createRelicDeck = (): DomainSlug[] => {
  const domains: DomainSlug[] = ['torgvar', 'otraaks', 'rouna', 'noktiis'];
  return [...domains].sort(() => Math.random() - 0.5);
};

/** Названия артефактов сценариев — для журнала и подсказок. */
export const ARTIFACT_NAME: Record<ScenarioArtifactId, string> = {
  livingMetalShield: 'Щит Живого Металла',
  bloodStone: 'Кровавый Камень',
  skyWings: 'Крылья Небесных Путей',
  obfuscationSphere: 'Сфера Морока',
  ringOfFour: 'Кольцо Четырех',
  doomBlade: 'Клинок Злого Рока',
  cursedHorn: 'Проклятый Рог Бехиора',
  blackStone: 'Черный Камень Башни Ад’х',
  eternalHungerDagger: 'Кинжал Вечного Голода',
  weaknessRing: 'Кольцо Слабости',
  stoneTorgvar: 'Камень Торгвара',
  stoneOtraaks: 'Камень Отраакса',
  stoneRouna: 'Камень Роуны',
  stoneNoktiis: 'Камень Ноктиис',
};

const RELICS: ScenarioArtifactId[] = [
  'livingMetalShield',
  'bloodStone',
  'skyWings',
  'obfuscationSphere',
  'ringOfFour',
  'doomBlade',
];

// --- Свободные Атаки, Толчок и вспомогательные проверки движения ---

const unitsHexAdjacent = (
  state: GameState,
  a: Unit,
  b: Unit,
): boolean =>
  minHexDistanceBetween(
    unitFootprint(a, state.hexsonCenters),
    unitFootprint(b, state.hexsonCenters),
  ) <= 1;

const adjacentEnemies = (state: GameState, unit: Unit): Unit[] =>
  deployedUnits(state.units).filter(
    item =>
      item.player !== unit.player && unitsHexAdjacent(state, item, unit),
  );

type FreeAttackChoice = {
  tile: ActionTile;
  distance: number;
  kind: 'melee' | 'ranged';
};

/** Действие, которым можно совершить Свободную Атаку по цели. */
const freeAttackChoiceFor = (
  state: GameState,
  unit: Unit,
  target: Unit,
  passHex?: HexCoord,
): FreeAttackChoice | null => {
  const targetAtPass = passHex ? { ...target, position: passHex } : target;
  if (
    unit.defenseArcs &&
    defenseArcFor(unit, targetAtPass, state.hexsonCenters) !== 'front'
  ) {
    return null;
  }
  const meleeDistance = attackDistance(
    unit,
    targetAtPass,
    state.hexsonCenters,
    'melee',
  );
  const hexAdjacent =
    minHexDistanceBetween(
      unitFootprint(unit, state.hexsonCenters),
      unitFootprint(targetAtPass, state.hexsonCenters),
    ) <= 1;
  const melee = unit.attackTiles.find(
    tile =>
      tile.kind === 'meleeAttack' &&
      (!isHexsonMover(unit.size) || hexAdjacent) &&
      targetMaxRange(targetAtPass, tile.range, 'melee') >= meleeDistance,
  );
  if (melee) {
    return { tile: melee, distance: meleeDistance, kind: 'melee' };
  }

  const rangedDistance = attackDistance(
    unit,
    targetAtPass,
    state.hexsonCenters,
    'ranged',
  );
  const ranged = unit.attackTiles.find(
    tile =>
      tile.kind === 'rangedAttack' &&
      tile.assault &&
      targetMaxRange(targetAtPass, tile.range, 'ranged') >= rangedDistance,
  );
  return ranged
    ? { tile: ranged, distance: rangedDistance, kind: 'ranged' }
    : null;
};

/** Ограничения Свободной Атаки: нет Маркеров Состояний, Вихря и Опасного Ландшафта. */
const canPerformFreeAttack = (
  state: GameState,
  unit: Unit,
  activeUnitId: string,
  target: Unit,
  passHex?: HexCoord,
): boolean => {
  if (unit.hp <= 0 || unit.dead || !unit.deployed) return false;
  if (unit.isItem) return false;
  if (unit.statuses.includes('entangled')) return false;
  if (hasUnwieldy(unit) || hasLightStep(target)) return false;
  if (
    unit.stateMarkers.length > 0 &&
    !hasEquipmentSlug(unit, 'blades_of_bloodthirst')
  ) {
    return false;
  }
  if (unit.freeAttacksUsed.includes(activeUnitId)) return false;
  if (unitInWhirlwind(state, unit)) return false;
  if (footprintHazardContacts(state, unit, unit.position).length > 0) return false;
  return Boolean(freeAttackChoiceFor(state, unit, target, passHex));
};

type CombatOutcome = {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  faithMarkers: Record<PlayerId, number>;
  faithByDomain?: Record<PlayerId, Record<DomainSlug, number>>;
  logs: string[];
  killed: boolean;
};

/** Одна Свободная Атака: freeAttacker бьёт target. */
const resolveFreeAttack = (
  state: GameState,
  freeAttacker: Unit,
  targetUnit: Unit,
  activeUnitId: string,
  reason: string,
  passHex?: HexCoord,
  options: { suppressMasteryAgility?: boolean } = {},
): CombatOutcome | null => {
  if (
    !canPerformFreeAttack(
      state,
      freeAttacker,
      activeUnitId,
      targetUnit,
      passHex,
    )
  ) {
    return null;
  }
  const choice = freeAttackChoiceFor(state, freeAttacker, targetUnit, passHex);
  if (!choice) return null;
  let tile = choice.tile;
  if (
    tile.kind === 'rangedAttack' &&
    !tile.effectOnCritical &&
    poisonArrowsProtects(state, freeAttacker)
  ) {
    tile = { ...tile, effectOnCritical: 'poisoned' };
  }

  const target = state.units.find(item => item.id === targetUnit.id);
  if (!target || target.hp <= 0 || target.dead) return null;

  const defenseBonus =
    target.defenseBonus +
    statusDefenseBonus(target) +
    typedDefenseBonus(target, tile.damageType) +
    bigMiniatureDefenseBonus(
      target,
      freeAttacker,
      state.terrain,
      state.hexsonCenters,
      smokeCoverHexsons(state),
    );
  const defenseArc = defenseArcFor(target, freeAttacker, state.hexsonCenters);
  const meleeTile = target.attackTiles.find(item => item.kind === 'meleeAttack');
  const freeMirage = miragePenaltyFor(target, {
    area: Boolean(tile.area),
    multi: Boolean(tile.chain || tile.circular),
  });
  const freeFullEvasion =
    tile.kind === 'rangedAttack' &&
    hasAbility(target, 'МОЛНИЕНОСНЫЕ РЕФЛЕКСЫ');
  const result = resolveAttack(
    {
      action: tile,
      kind: tile.kind === 'meleeAttack' ? 'melee' : 'ranged',
      freeAttack: true,
      evasion: freeFullEvasion,
      fullEvasion: freeFullEvasion,
      suppressMasteryAgility:
        Boolean(options.suppressMasteryAgility) || freeMirage.suppress,
      masteryPenalty: freeMirage.mastery,
      agilityPenalty: freeMirage.agility,
      cleave: Boolean(tile.cleave),
      suppressAttackerFaith: faithCritSuppressed(
        freeAttacker,
        state.units,
        state.hexsonCenters,
      ),
      suppressDefenderFaith: faithCritSuppressed(
        target,
        state.units,
        state.hexsonCenters,
      ),
      ignoreDefenseDice: Boolean(target.noShieldDiceUntilActivation),
      damageBonus:
        tile.kind === 'rangedAttack'
          ? (freeAttacker.rangedDamageBonus ?? 0)
          : 0,
      defenseBonus,
      attackerEffects: freeAttacker.effects,
      defenderEffects: target.effects,
      defenderKeywords: target.keywords,
      defenderWounded: target.hp < target.maxHp,
      defenderStatuses: target.statuses,
      attackerBonuses: {
        concentration: blocksConcentration(target, freeAttacker)
          ? 0
          : freeAttacker.concentration,
        hunger: freeAttacker.statuses.includes('hunger'),
        nearEtherCrystals: false,
        meleeAttackBonus: meleeAttackBonusFor(freeAttacker),
        meleeMasteryBonus: freeAttacker.meleeMasteryBonusUntilActivation ?? 0,
        meleeAgilityBonus: freeAttacker.meleeAgilityBonusUntilActivation ?? 0,
        rangedAttackBonus:
          (freeAttacker.rangedAttackBonus ?? 0) +
          (freeAttacker.rangedAttackBonusUntilActivation ?? 0),
        rangedMasteryBonus:
          freeAttacker.rangedMasteryBonusUntilActivation ?? 0,
        equipmentAgility: freeAttacker.equipmentBonuses?.attackAgility ?? 0,
      },
      defender: {
        name: target.name,
        size: target.size,
        defensePool: scenarioDefensePool(target, defenseArc),
        meleeAction: meleeTile,
        maxHp: target.maxHp,
        properties: unitProperties(target),
        ignoreArmorRules: target.ignoreArmorRules,
        ignoreArmorPiercing: target.ignoreArmorPiercing,
        ignoreCrushing:
          hasWalkingArmor(target) && (tile.damage ?? 0) === 5,
        equipmentBonuses: target.equipmentBonuses,
        technique: target.technique,
        frontArc: defenseArc === 'front',
      },
    },
    target.name,
  );

  let units = state.units.map(item =>
    item.id === freeAttacker.id
      ? { ...item, freeAttacksUsed: [...item.freeAttacksUsed, activeUnitId] }
      : item,
  );
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  let faithByDomain = { ...state.faithByDomain };
  const logs: string[] = [
    `Свободная Атака (${reason}): «${freeAttacker.name}» атакует «${target.name}» действием «${tile.name}».`,
  ];

  const attackerFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    freeAttacker.player,
    result.faithToAttacker,
    freeAttacker.domain,
    freeAttacker,
  );
  faithMarkers = attackerFaith.faithMarkers;
  faithByDomain = attackerFaith.faithByDomain;
  stats = attackerFaith.stats;

  const defenderFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    target.player,
    result.faithToDefender,
    target.domain,
    target,
  );
  faithMarkers = defenderFaith.faithMarkers;
  faithByDomain = defenderFaith.faithByDomain;
  stats = defenderFaith.stats;

  if (result.damageToDefender > 0) {
    const applied = damageUnit(
      { ...state, units, stats },
      target.id,
      result.damageToDefender,
      {
        killer: freeAttacker,
        attackCritical: dealtCriticalDamage(result),
      },
    );
    units = applied.units;
    stats = applied.stats;
    logs.push(...applied.logs);
  }

  if (result.stateMarker && result.damageToDefender > 0) {
    const targetNow = units.find(item => item.id === target.id);
    if (targetNow && targetNow.hp > 0) {
      const applied = addStateMarker(targetNow, result.stateMarker, freeAttacker.size === 'huge');
      if (applied.applied) {
        units = units.map(item => (item.id === target.id ? applied.unit : item));
        logs.push(`Цель получает Маркер Состояния «${result.stateMarker}».`);
      }
    }
  }

  if (
    !result.stateMarker &&
    !result.immune &&
    tile.kind === 'rangedAttack' &&
    tile.effectOnCritical === 'poisoned' &&
    result.attackDice.some(
      die => die.type === 'attack' && die.face === 'critical',
    )
  ) {
    const targetNow = units.find(item => item.id === target.id);
    if (targetNow && targetNow.hp > 0) {
      const applied = addStateMarker(targetNow, 'poisoned', freeAttacker.size === 'huge');
      if (applied.applied) {
        units = units.map(item => (item.id === target.id ? applied.unit : item));
        logs.push('«Ядовитые Стрелы»: цель получает Маркер «Отравление» за критический успех.');
      }
    }
  }

  if (result.effectMarkers.length > 0 || result.effectStatuses.length > 0) {
    const applied = applyCombatEffectConditions(
      units,
      target.id,
      result.effectMarkers,
      result.effectStatuses,
      'Свободная Атака',
    );
    units = applied.units;
    logs.push(...applied.logs);
  }

  logs.push(
    `Бросок атаки: ${describeDice(result.attackDice)}${
      result.defenseDice.length > 0
        ? `; защита: ${describeDice(result.defenseDice)}`
        : ''
    }. Итог: ${result.summary}.`,
  );
  const targetAfter = units.find(item => item.id === target.id);
  return {
    units,
    stats,
    faithMarkers,
    faithByDomain,
    logs,
    killed: isUnitDead(targetAfter),
  };
};

/**
 * Все враги, смежные с миниатюрой, могут совершить по ней Свободную Атаку.
 * Каждый враг — не более одного раза за активацию provokingUnit.
 */
const performFreeAttacks = (
  state: GameState,
  provokingUnitId: string,
  activeUnitId: string,
  reason: string,
): CombatOutcome => {
  let units = state.units;
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  let faithByDomain = { ...state.faithByDomain };
  const logs: string[] = [];

  const provokingSource = state.units.find(unit => unit.id === provokingUnitId);
  const attackers = deployedUnits(state.units).filter(
    item =>
      item.player !== (provokingSource?.player ?? 'player1') &&
      !!provokingSource &&
      unitsAdjacent(item, provokingSource, state.hexsonCenters),
  );

  for (const attacker of attackers) {
    const provoking = units.find(item => item.id === provokingUnitId);
    if (!provoking || provoking.hp <= 0 || provoking.dead) break;
    const outcome = resolveFreeAttack(
      { ...state, units, stats, faithMarkers, faithByDomain },
      units.find(item => item.id === attacker.id) ?? attacker,
      provoking,
      activeUnitId,
      reason,
    );
    if (!outcome) continue;
    units = outcome.units;
    stats = outcome.stats;
    faithMarkers = outcome.faithMarkers;
    faithByDomain = outcome.faithByDomain ?? faithByDomain;
    logs.push(...outcome.logs);
    if (outcome.killed) break;
  }

  return {
    units,
    stats,
    faithMarkers,
    faithByDomain,
    logs,
    killed: isUnitDead(units.find(item => item.id === provokingUnitId)),
  };
};

/**
 * Единичная Атака Ближнего Боя для Кристального Двойника. Копия не имеет
 * снаряжения и маркеров, поэтому вызывающий передаёт отдельную «миниатюру».
 */
const etherealAttackTileFor = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  meleeOnly = false,
): ActionTile | undefined =>
  attacker.attackTiles
    .filter(
      tile =>
        tile.kind === 'meleeAttack' ||
        (!meleeOnly && tile.kind === 'rangedAttack'),
    )
    .filter(tile => {
      const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      return (
        attackDistance(
          attacker,
          target,
          state.hexsonCenters,
          kind,
        ) <= tile.range &&
        canSee(
          attacker,
          target,
          state.terrain,
          state.hexsonCenters,
        ).visible
      );
    })
    .sort(
      (a, b) =>
        (b.damage ?? 0) - (a.damage ?? 0) ||
        (b.pool?.attack ?? 0) - (a.pool?.attack ?? 0),
    )[0];

type EtherealCopySpawnOption = {
  id: string;
  label: string;
  anchor: HexCoord;
  orientation: number;
};

const etherealCopySpawnOptions = (
  state: GameState,
  unit: Unit,
  whirlwindPosition: HexCoord | null | undefined,
): EtherealCopySpawnOption[] => {
  if (!whirlwindPosition) return [];
  const neighbors = hexsonNeighbors(whirlwindPosition).filter(center =>
    state.hexsonCenters.has(hexKey(center)),
  );
  const anchors = isHexsonMover(unit.size)
    ? neighbors
    : neighbors.flatMap(center => hexesOfHexson(center));
  const occupied = deployedUnits(state.units);
  const seen = new Set<string>();
  const options: EtherealCopySpawnOption[] = [];
  for (const anchor of anchors) {
    const orientations: number[] = isHexsonMover(unit.size)
      ? Array.from({ length: orientationCount(unit.size) }, (_, index) => index)
      : [unit.orientation ?? 0];
    for (const orientation of orientations) {
      const footprint = footprintAt(
        unit,
        anchor,
        state.hexsonCenters,
        orientation,
      );
      if (!footprint.hexes.every(inBounds)) continue;
      if (
        occupied.some(existing =>
          unitsOverlap(
            existing,
            { ...unit, position: anchor, orientation },
            state.hexsonCenters,
          ),
        )
      ) {
        continue;
      }
      const id = `${hexKey(anchor)},${orientation}`;
      if (seen.has(id)) continue;
      seen.add(id);
      options.push({
        id,
        label:
          isHexsonMover(unit.size)
            ? `Гексон ${hexKey(anchor)} · ориентация ${orientation + 1}`
            : `Гекс ${hexKey(anchor)}`,
        anchor,
        orientation,
      });
    }
  }
  return options.sort((a, b) => a.id.localeCompare(b.id));
};

const etherealCopySpawnPositions = (
  state: GameState,
  whirlwindPosition: HexCoord | null | undefined,
): HexCoord[] => {
  if (!whirlwindPosition) return [];
  return hexsonNeighbors(whirlwindPosition).filter(center =>
    state.hexsonCenters.has(hexKey(center)),
  );
};

const etherealCopyPosition = (
  state: GameState,
  unit: Unit,
  target: Unit,
  whirlwindPosition: HexCoord | null | undefined,
): HexCoord => {
  const positions = etherealCopySpawnPositions(state, whirlwindPosition);
  const ranked = positions
    .map(position => ({
      position,
      distance: unitDistance(
        { ...unit, position },
        target,
        state.hexsonCenters,
      ),
      canAttack: Boolean(
        etherealAttackTileFor(
          state,
          { ...unit, position },
          target,
        ),
      ),
    }))
    .sort(
      (a, b) =>
        Number(b.canAttack) - Number(a.canAttack) ||
        a.distance - b.distance,
    );
  return ranked[0]?.position ?? unit.position;
};

const resolveEtherealMelee = (
  state: GameState,
  attacker: Unit,
  targetId: string,
  label: string,
  creditFaith: boolean,
  options: {
    evasion?: boolean;
    extraDefenseBonus?: number;
    meleeOnly?: boolean;
  } = {},
): CombatOutcome | null => {
  const target = state.units.find(item => item.id === targetId);
  if (!target || target.hp <= 0 || target.dead) return null;
  const tile = etherealAttackTileFor(
    state,
    attacker,
    target,
    options.meleeOnly,
  );
  if (!tile) return null;
  const attackKind =
    tile.kind === 'rangedAttack' ? 'ranged' : 'melee';

  const defenseBonus =
    target.defenseBonus +
    statusDefenseBonus(target) +
    typedDefenseBonus(target, tile.damageType) +
    bigMiniatureDefenseBonus(
      target,
      attacker,
      state.terrain,
      state.hexsonCenters,
      smokeCoverHexsons(state),
    ) +
    (options.extraDefenseBonus ?? 0);
  const targetMelee = target.attackTiles.find(item => item.kind === 'meleeAttack');
  const defenseArc = defenseArcFor(target, attacker, state.hexsonCenters);
  const result = resolveAttack(
    {
      action: tile,
      kind: attackKind,
      evasion: options.evasion,
      poorVisibility:
        unitInPoorVisibilityZone(state, attacker) ||
        unitInPoorVisibilityZone(state, target),
      defenseBonus,
      attackerEffects: attacker.effects,
      defenderEffects: target.effects,
      defenderKeywords: target.keywords,
      defenderWounded: target.hp < target.maxHp,
      defenderStatuses: target.statuses,
      attackerBonuses: {
        concentration: 0,
        hunger: attacker.statuses.includes('hunger'),
        nearEtherCrystals: false,
        meleeAttackBonus: meleeAttackBonusFor(attacker),
        meleeMasteryBonus: attacker.meleeMasteryBonusUntilActivation ?? 0,
        meleeAgilityBonus: attacker.meleeAgilityBonusUntilActivation ?? 0,
        rangedAttackBonus:
          (attacker.rangedAttackBonus ?? 0) +
          (attacker.rangedAttackBonusUntilActivation ?? 0),
        rangedMasteryBonus:
          attacker.rangedMasteryBonusUntilActivation ?? 0,
        equipmentAgility: attacker.equipmentBonuses?.attackAgility ?? 0,
      },
      defender: {
        name: target.name,
        size: target.size,
        defensePool: scenarioDefensePool(target, defenseArc),
        meleeAction: targetMelee,
        maxHp: target.maxHp,
        properties: unitProperties(target),
        ignoreArmorRules: target.ignoreArmorRules,
        ignoreArmorPiercing: target.ignoreArmorPiercing,
        ignoreCrushing:
          hasWalkingArmor(target) && (tile.damage ?? 0) === 5,
        equipmentBonuses: target.equipmentBonuses,
        technique: target.technique,
        frontArc: defenseArc === 'front',
      },
    },
    target.name,
  );

  let units = state.units;
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  let faithByDomain = { ...state.faithByDomain };
  const logs: string[] = [
    `${label}: «${attacker.name}» атакует «${target.name}» действием «${tile.name}».`,
  ];
  if (creditFaith) {
    const credit = creditFaithMarkers(
      faithMarkers,
      faithByDomain,
      stats,
      attacker.player,
      result.faithToAttacker,
      attacker.domain,
      attacker,
    );
    faithMarkers = credit.faithMarkers;
    faithByDomain = credit.faithByDomain;
    stats = credit.stats;
  }
  const defenderFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    target.player,
    result.faithToDefender,
    target.domain,
    target,
  );
  faithMarkers = defenderFaith.faithMarkers;
  faithByDomain = defenderFaith.faithByDomain;
  stats = defenderFaith.stats;
  if (result.damageToDefender > 0) {
    const applied = damageUnit(
      { ...state, units, stats },
      target.id,
      result.damageToDefender,
      {
        killer: attacker,
        attackCritical: dealtCriticalDamage(result),
      },
    );
    units = applied.units;
    stats = applied.stats;
    logs.push(...applied.logs);
  }
  if (result.stateMarker && result.damageToDefender > 0) {
    const targetNow = units.find(item => item.id === target.id);
    if (targetNow && targetNow.hp > 0) {
      const applied = addStateMarker(targetNow, result.stateMarker, attacker.size === 'huge');
      if (applied.applied) {
        units = units.map(item => (item.id === target.id ? applied.unit : item));
        logs.push(`Цель получает Маркер Состояния «${result.stateMarker}».`);
      }
    }
  }
  if (result.effectMarkers.length > 0 || result.effectStatuses.length > 0) {
    const applied = applyCombatEffectConditions(
      units,
      target.id,
      result.effectMarkers,
      result.effectStatuses,
      label,
    );
    units = applied.units;
    logs.push(...applied.logs);
  }
  logs.push(`Итог: ${result.summary}.`);
  const targetAfter = units.find(item => item.id === target.id);
  return {
    units,
    stats,
    faithMarkers,
    faithByDomain,
    logs,
    killed: isUnitDead(targetAfter),
  };
};

/** Вражеские носители «Печати Искоренения Ереси» в 3 Гексонах от действующей миниатюры. */
const sealBearersFor = (state: GameState, actor: Unit): Unit[] =>
  deployedUnits(state.units).filter(
    unit =>
      unit.player !== actor.player &&
      unit.hp > 0 &&
      !unit.dead &&
      hasEquipmentSlug(unit, 'seal_of_the_eradication_of_heresy') &&
      minHexsonDistanceBetween(
        unitFootprint(unit, state.hexsonCenters),
        unitFootprint(actor, state.hexsonCenters),
      ) <= 3,
  );

/** Есть ли у миниатюры доступная Атака Ближнего Боя по цели. */
const meleeAttackAvailable = (state: GameState, unit: Unit): boolean => {
  const activation = state.activation;
  if (!activation) return false;
  const enemies = deployedUnits(state.units).filter(
    enemy => enemy.player !== unit.player,
  );
  return unit.attackTiles
    .filter(tile => tile.kind === 'meleeAttack')
    .some(melee => {
      if (!checkActionLegality(unit, melee, activation.usage).allowed) {
        return false;
      }
      return enemies.some(enemy => {
        if (unitDistance(unit, enemy, state.hexsonCenters) > melee.range) {
          return false;
        }
        if (!canSeeInState(state, unit, enemy).visible) {
          return false;
        }
        return !isProtectedByDefenderOfWeak(
          enemy,
          unit,
          state.units,
          state.hexsonCenters,
          false,
        );
      });
    });
};

/** Машина с арками: цель должна находиться в передней арке атакующего. */
const inTechniqueFrontArc = (
  attacker: Unit,
  target: Unit,
  hexsonCenters: Set<string>,
): boolean =>
  !attacker.defenseArcs ||
  defenseArcFor(attacker, target, hexsonCenters) === 'front';

/** «Живая Стена» и «Исполин»: союзные миниатюры дают Укрытие как ландшафт. */
const abilityCoverHexsonsFor = (state: GameState, target: Unit): Set<string> => {
  const covers = new Set<string>();
  for (const other of deployedUnits(state.units)) {
    if (
      other.id === target.id ||
      other.player !== target.player ||
      other.hp <= 0 ||
      other.dead
    ) {
      continue;
    }
    const livingWall =
      hasAbility(other, 'ЖИВАЯ СТЕНА') &&
      (target.size === 'infantry' || target.size === 'largeInfantry');
    const giant = hasAbility(other, 'ИСПОЛИН');
    const highPlatform =
      hasAbility(other, 'ВЫСОКАЯ ПЛАТФОРМА (3)') &&
      (target.size === 'infantry' || target.size === 'largeInfantry');
    if (!livingWall && !giant && !highPlatform) continue;
    for (const center of unitFootprint(other, state.hexsonCenters).hexsons) {
      covers.add(hexKey(center));
    }
  }
  return covers;
};

export const canSeeInState = (state: GameState, attacker: Unit, target: Unit) => {
  const extraCovers = abilityCoverHexsonsFor(state, target);
  for (const charge of state.smokeCharges) {
    extraCovers.add(
      hexKey(hexsonOf(charge.position, state.hexsonCenters)),
    );
  }
  // Эфирный Вихрь — Укрывающий Ландшафт для правил видимости.
  for (const whirlwind of state.whirlwinds) {
    extraCovers.add(
      hexKey(hexsonOf(whirlwind.position, state.hexsonCenters)),
    );
  }
  return canSee(
    attacker,
    target,
    state.terrain,
    state.hexsonCenters,
    extraCovers,
  );
};

/**
 * «Оптический Рефлектор»: союзник с правилом Луч/Световое может атаковать
 * врагов в пределах 1 Гекса от союзника с Рефлектором, если сам Рефлектор
 * находится в пределах дальности и видимости этой атаки.
 */
export const opticalReflectorFor = (
  state: GameState,
  attacker: Unit,
  tile: ActionTile,
): Unit | undefined => {
  if (tile.kind !== 'rangedAttack') return undefined;
  if (!(hasKeyword(attacker, 'ЛУК') || hasKeyword(attacker, 'СВЕТОВОЕ'))) {
    return undefined;
  }
  return deployedUnits(state.units).find(
    ally =>
      ally.player === attacker.player &&
      ally.id !== attacker.id &&
      hasAbility(ally, 'ОПТИЧЕСКИЙ РЕФЛЕКТОР') &&
      attackDistance(attacker, ally, state.hexsonCenters, 'ranged') <= tile.range &&
      canSeeInState(state, attacker, ally).visible,
  );
};

/** Враг в пределах 1 Гексона от носителя «Оптического Рефлектора». */
const reflectorCoversTarget = (
  state: GameState,
  target: Unit,
  reflector: Unit,
): boolean =>
  minHexsonDistanceBetween(
    unitFootprint(target, state.hexsonCenters),
    unitFootprint(reflector, state.hexsonCenters),
  ) <= 1;

/** Цель доступна через «Оптический Рефлектор». */
export const reflectorTargetAllowed = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
): boolean => {
  const reflector = opticalReflectorFor(state, attacker, tile);
  return Boolean(
    reflector && reflectorCoversTarget(state, target, reflector),
  );
};

/**
 * «Берегитесь, Милорд!»: пехотного (не Крупного) Лидера нельзя выбрать
 * целью Дистанционной Атаки, если рядом есть пехотный союзник стоимостью
 * не менее 20 очков или с ключевым словом «Щит», который сам является
 * легальной целью.
 */
const protectedByLordGuard = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  legalTargets: Unit[],
): boolean => {
  if (target.player === attacker.player) return false;
  if (!target.isLeader || target.size !== 'infantry') return false;
  return legalTargets.some(
    ally =>
      ally.id !== target.id &&
      ally.player === target.player &&
      (ally.size === 'infantry' || ally.size === 'largeInfantry') &&
      ((ally.points ?? 0) >= 20 || hasKeyword(ally, 'ЩИТ')) &&
      unitsAdjacent(target, ally, state.hexsonCenters),
  );
};

/** «Боевое Безумие»: есть ли доступная цель для обязательной Атаки Ближнего Боя. */
const battleMadnessForced = (state: GameState, unit: Unit): boolean =>
  (hasEquipmentSlug(unit, 'mark_wild_rage') ||
    hasAbility(unit, 'БОЕВОЕ БЕЗУМИЕ') ||
    unit.forcedMeleeUntilActivation === true) &&
  !unit.underground &&
  meleeAttackAvailable(state, unit);

/** Маркер блокируется Защитой от соответствующего источника. */
const etherealMarkerBlocked = (unit: Unit, marker: StateMarker): boolean =>
  isMarkerBlockedByDefense(unitProperties(unit), marker);

/** Союзная Пехотная миниатюра в радиусе Гексонов от точки. */
const etherealFootprintWithin = (
  state: GameState,
  unit: Unit,
  center: HexCoord,
  radius: number,
): boolean =>
  unitFootprint(unit, state.hexsonCenters).hexsons.some(
    hexson => hexsonDistance(hexson, center) <= radius,
  );

/**
 * «Исследовать» измеряется в Гексах (см. раздел «Компоненты игры»):
 * дальность на плитке действия — это число Гексов, а не Гексонов.
 * Вихрь занимает целый Гексон, поэтому расстояние считается до его Гексов,
 * а не до одного центрального Гекса. Без напечатанной дальности доступен
 * смежный с Вихрем Гекс.
 */
export const investigateReaches = (
  state: GameState,
  unit: Unit,
  center: HexCoord,
  range: number,
): boolean => {
  const reach = Math.max(1, range);
  const whirlwindHexes = hexesOfHexson(center);
  return unitFootprint(unit, state.hexsonCenters).hexes.some(unitHex =>
    whirlwindHexes.some(
      whirlwindHex => hexDistance(unitHex, whirlwindHex) <= reach,
    ),
  );
};

/**
 * Swaps anchor of a unit without pathfinding: the caller already checked the
 * destination. Returns null when the footprint does not fit or overlaps.
 */
const teleportEtherealUnit = (
  state: GameState,
  unitId: string,
  destination: HexCoord,
  orientation?: number,
): Unit[] | null => {
  const unit = state.units.find(item => item.id === unitId);
  if (!unit) return null;
  const moved: Unit = {
    ...unit,
    position: destination,
    orientation: orientation ?? unit.orientation,
  };
  const footprint = footprintAt(moved, destination, state.hexsonCenters);
  if (!footprint.hexes.every(inBounds)) return null;
  if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return null;
  const occupied = occupiedHexKeys(
    deployedUnits(state.units).filter(item => item.id !== unitId),
    state.hexsonCenters,
  );
  if (footprint.hexes.some(hex => occupied.has(hexKey(hex)))) return null;
  return state.units.map(item => (item.id === unitId ? moved : item));
};

/**
 * Правила движения по размеру Миниатюры (movement.txt).
 *
 *  - Пехота проходит сквозь союзников, но не через врагов и Объёмный Ландшафт;
 *  - Крупная Пехота — сквозь союзную Пехоту, но не через Крупных/Больших/Огромных;
 *  - Большая — сквозь союзную Пехоту и Крупную Пехоту, не через Больших/Огромных;
 *  - Огромная — сквозь союзную Пехоту и Крупную Пехоту, не через врагов;
 *    Объёмный Ландшафт она разрушает.
 * Остановиться можно только так, чтобы итоговый след целиком помещался на поле.
 */
const movementProfile = (
  state: GameState,
  unit: Unit,
  ignoreBlocking = false,
): {
  step: 'hex' | 'hexson';
  isAnchor: (hex: HexCoord) => boolean;
  canPass: (hex: HexCoord) => boolean;
  canStop: (hex: HexCoord) => boolean;
} => {
  const step: 'hex' | 'hexson' = isHexsonMover(unit.size) ? 'hexson' : 'hex';
  const isAnchor = (hex: HexCoord) =>
    step === 'hexson' ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);

  const footprintAtAnchor = (anchor: HexCoord) =>
    footprintAt(unit, anchor, state.hexsonCenters);

  const overlapsAt = (footprint: ReturnType<typeof footprintAtAnchor>) =>
    deployedUnits(state.units)
      .filter(item => item.id !== unit.id)
      .filter(item =>
        footprintsOverlap(footprint, unitFootprint(item, state.hexsonCenters)),
      );

  const coverAt = (footprint: ReturnType<typeof footprintAtAnchor>) =>
    footprint.hexes.some(hex => isCoverCell(state.terrain, hex));

  const canPass = (anchor: HexCoord): boolean => {
    const footprint = footprintAtAnchor(anchor);
    if (!footprint.hexes.every(inBounds)) return false;
    if (ignoreBlocking) return true;
    // Полёт-Уровень 2: перелёт через ландшафт и любые миниатюры.
    if (flightLevel(unit) >= 2) return true;
    if (coverAt(footprint) && unit.size !== 'huge' && flightLevel(unit) === 0) return false;

    for (const other of overlapsAt(footprint)) {
      // Вражеская Миниатюра останавливает проход для всех размеров.
      if (other.player !== unit.player) return false;

      if (unit.size === 'infantry') continue;
      if (unit.size === 'largeInfantry') {
        if (other.size !== 'infantry') return false;
        continue;
      }
      if (unit.size === 'big') {
        if (other.size === 'big' || other.size === 'huge') return false;
        continue;
      }
      // Огромная проходит только через союзную Пехоту и Крупную Пехоту.
      if (other.size !== 'infantry' && other.size !== 'largeInfantry') return false;
    }
    return true;
  };

  const canStop = (anchor: HexCoord): boolean => {
    const footprint = footprintAtAnchor(anchor);
    if (!footprint.hexes.every(inBounds)) return false;
    // Огромная может завершить движение на Объёмном Ландшафте, разрушив его;
    // летающая миниатюра может приземлиться на ландшафт.
    if (
      coverAt(footprint) &&
      unit.size !== 'huge' &&
      flightLevel(unit) === 0
    ) {
      return false;
    }

    // Связанный Маркер может вытолкнуть только Миниатюра, способная
    // выталкивать Пехоту; Пехотная Миниатюра на него встать не может.
    if (
      footprint.hexes.some(hex =>
        state.scenarioMarkers.some(
          marker =>
            marker.carrierUnitId === null &&
            marker.kind === 'bound' &&
            hexKey(marker.position) === hexKey(hex) &&
            unit.size === 'infantry',
        ),
      )
    ) {
      return false;
    }

    // Эфирная Нежить — не маркер-предмет, а враждебная миниатюра: её нельзя
    // вытолкнуть или разделить с ней Гекс.
    if (
      footprint.hexes.some(hex =>
        state.scenarioMarkers.some(
          marker =>
            marker.kind === 'undead' &&
            hexKey(marker.position) === hexKey(hex),
        ),
      )
    ) {
      return false;
    }

    for (const other of overlapsAt(footprint)) {
      const pushable =
        unit.size === 'largeInfantry'
          ? other.size === 'infantry'
          : unit.size === 'big'
            ? other.size === 'infantry' || other.size === 'largeInfantry'
            : unit.size === 'huge'
              ? other.size !== 'huge'
              : false;
      const abilitiesPushBig =
        other.size === 'big' && hasAbility(unit, 'ВЫТАЛКИВАНИЕ');
      if (!pushable && !abilitiesPushBig) return false;
    }
    return true;
  };

  return { step, isAnchor, canPass, canStop };
};

/**
 * Проверяет ручной маршрут движения: непрерывность, проходимость,
 * допустимость остановки в конце и общую длину.
 */
const validateMovePath = (
  unit: Unit,
  tile: ActionTile,
  profile: ReturnType<typeof movementProfile>,
  path: HexCoord[],
  to: HexCoord,
): string | null => {
  if (path.length < 2) return 'Маршрут должен содержать хотя бы один шаг.';
  if (hexKey(path[0]!) !== hexKey(unit.position)) {
    return 'Маршрут должен начинаться с текущего Гекса.';
  }
  if (hexKey(path[path.length - 1]!) !== hexKey(to)) {
    return 'Конец маршрута не совпадает с выбранным Гексом.';
  }
  if (path.length - 1 > Math.max(0, tile.range)) {
    return `Маршрут длиннее дальности действия (${tile.range}).`;
  }
  const seen = new Set<string>();
  for (let index = 0; index < path.length; index += 1) {
    const cell = path[index]!;
    const key = hexKey(cell);
    if (seen.has(key)) {
      return 'Маршрут не может проходить через один и тот же Гекс дважды.';
    }
    seen.add(key);
    if (!profile.isAnchor(cell)) {
      return 'Маршрут выходит за пределы поля.';
    }
    if (index === 0) continue;
    const previous = path[index - 1]!;
    const neighbors =
      profile.step === 'hexson'
        ? hexsonNeighbors(previous)
        : hexNeighbors(previous);
    if (!neighbors.some(neighbor => hexKey(neighbor) === key)) {
      return 'Шаги маршрута должны быть смежными.';
    }
    if (index < path.length - 1) {
      if (!profile.canPass(cell)) {
        return 'Маршрут проходит через непроходимый Гекс.';
      }
    } else if (!profile.canStop(cell)) {
      return 'Нельзя завершить движение в этом Гексе.';
    }
  }
  return null;
};

/** Находится ли след миниатюры в Гексоне Вихря. */
const footprintInWhirlwind = (
  state: GameState,
  unit: Unit,
  anchor: HexCoord,
  whirlwind: Whirlwind,
): boolean =>
  footprintAt(unit, anchor, state.hexsonCenters).hexsons.some(
    center => hexKey(center) === hexKey(whirlwind.position),
  );

/** Находится ли какая-либо часть следа миниатюры в Вихре. */
const unitInWhirlwind = (state: GameState, unit: Unit): boolean =>
  state.whirlwinds.some(whirlwind =>
    footprintInWhirlwind(state, unit, unit.position, whirlwind),
  );

/** Облако под указанным якорем следа. */
const poisonCloudUnderFootprint = (
  state: GameState,
  unit: Unit,
  anchor: HexCoord,
): PoisonCloud | undefined => {
  const hexsons = footprintAt(unit, anchor, state.hexsonCenters).hexsons;
  return state.poisonClouds.find(cloud =>
    hexsons.some(center => hexKey(center) === hexKey(cloud.position)),
  );
};

/** Выполняются ли для следа условия срабатывания Глубокой Воды. */
const deepWaterAppliesToFootprint = (
  state: GameState,
  unit: Unit,
  anchor: HexCoord,
): boolean => {
  const footprint = footprintAt(unit, anchor, state.hexsonCenters);
  const isDeep = (hex: HexCoord) =>
    terrainAt(state.terrain, hex)?.type === 'deepWater';
  if (unit.size === 'infantry') return footprint.hexes.some(isDeep);
  if (unit.size === 'largeInfantry') {
    return footprint.hexes.filter(isDeep).length >= 2;
  }
  if (unit.size === 'big') {
    return footprint.hexes.every(isDeep);
  }
  return footprint.hexsons.every(center =>
    hexesOfHexson(center).every(isDeep),
  );
};

/**
 * Все опасные клетки под следом миниатюры. Для Глубокой Воды проверяются
 * условия по размеру: Пехотная — свой Гекс, Крупная — 2 из 3, Большая —
 * целый Гексон, Огромная — все занимаемые Гексоны.
 */
const footprintHazardContacts = (
  state: GameState,
  unit: Unit,
  anchor: HexCoord,
): Array<{ terrain: TerrainData; hex: HexCoord }> => {
  const footprint = footprintAt(unit, anchor, state.hexsonCenters);
  const deepWaterApplies = deepWaterAppliesToFootprint(state, unit, anchor);
  const contacts: Array<{ terrain: TerrainData; hex: HexCoord }> = [];
  for (const hex of footprint.hexes) {
    const terrain = terrainAt(state.terrain, hex);
    if (!terrain || !isHazardTerrain(terrain.type)) continue;
    if (terrain.type === 'deepWater' && !deepWaterApplies) continue;
    contacts.push({ terrain, hex });
  }
  return contacts;
};

/**
 * Ищет ближайший свободный якорь для выталкиваемой Миниатюры.
 * Учитывает её собственный след, Объёмный Ландшафт, Маркеры и след,
 * который займёт выталкивающая Миниатюра.
 */
const findPushAnchor = (
  state: GameState,
  units: Unit[],
  unit: Unit,
  avoid: ReturnType<typeof footprintAt>,
): HexCoord | null => {
  const hexsonMover = isHexsonMover(unit.size);
  const neighbors = (hex: HexCoord) =>
    hexsonMover ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const isAnchor = (hex: HexCoord) =>
    hexsonMover ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);

  const isFree = (anchor: HexCoord): boolean => {
    const footprint = footprintAt(unit, anchor, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (footprintsOverlap(footprint, avoid)) return false;
    if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return false;
    if (
      state.scenarioMarkers.some(
        marker =>
          marker.carrierUnitId === null &&
          footprint.hexes.some(hex => hexKey(hex) === hexKey(marker.position)),
      )
    ) {
      return false;
    }
    return !units.some(other => {
      if (other.id === unit.id || other.dead || other.hp <= 0 || !other.deployed) return false;
      return footprintsOverlap(footprint, unitFootprint(other, state.hexsonCenters));
    });
  };

  const visited = new Set<string>([hexKey(unit.position)]);
  const queue: Array<{ hex: HexCoord; dist: number }> = [{ hex: unit.position, dist: 0 }];
  while (queue.length > 0) {
    const { hex, dist } = queue.shift()!;
    if (dist >= 5) continue;
    for (const next of neighbors(hex)) {
      const key = hexKey(next);
      if (visited.has(key) || !isAnchor(next)) continue;
      visited.add(key);
      if (isFree(next)) return next;
      queue.push({ hex: next, dist: dist + 1 });
    }
  }
  return null;
};

/**
 * Выталкивание при завершении движения. Союзные Миниатюры смещаются первыми,
 * затем вражеские. Если места нет, движение невозможно.
 */
const pushOverlappingUnits = (
  state: GameState,
  units: Unit[],
  mover: Unit,
  destination: HexCoord,
): { units: Unit[]; logs: string[]; ok: boolean } => {
  const finalFootprint = footprintAt(mover, destination, state.hexsonCenters);
  const overlapped = deployedUnits(units)
    .filter(
      item =>
        item.id !== mover.id &&
        footprintsOverlap(finalFootprint, unitFootprint(item, state.hexsonCenters)),
    )
    .sort((a, b) => {
      const allyA = a.player === mover.player ? 0 : 1;
      const allyB = b.player === mover.player ? 0 : 1;
      return allyA - allyB;
    });

  let current = units;
  const logs: string[] = [];
  for (const target of overlapped) {
    const anchor = findPushAnchor(state, current, target, finalFootprint);
    if (!anchor) {
      logs.push(`«${target.name}» некуда вытолкнуть — движение отменено.`);
      return { units, logs, ok: false };
    }
    current = current.map(item =>
      item.id === target.id ? { ...item, position: anchor } : item,
    );
    logs.push(
      `«${target.name}» вытолкнута на ${isHexsonMover(target.size) ? 'Гексон' : 'Гекс'} ${hexKey(anchor)}.`,
    );
  }

  return { units: current, logs, ok: true };
};

/** Выталкивает Переносимые Маркеры из итогового следа Миниатюры. */
const pushMarkersFromFootprint = (
  state: GameState,
  units: Unit[],
  footprint: ReturnType<typeof footprintAt>,
): { markers: ScenarioMarker[]; logs: string[]; ok: boolean } => {
  const footprintKeys = new Set(footprint.hexes.map(hexKey));
  const onFootprint = state.scenarioMarkers.filter(
    marker =>
      marker.carrierUnitId === null &&
      marker.kind !== 'common' &&
      marker.kind !== 'undead' &&
      marker.kind !== 'lindwurmTail' &&
      footprintKeys.has(hexKey(marker.position)),
  );
  if (onFootprint.length === 0) {
    return { markers: state.scenarioMarkers, logs: [], ok: true };
  }

  const occupied = occupiedHexKeys(units, state.hexsonCenters);
  let markers = state.scenarioMarkers;
  const logs: string[] = [];

  for (const marker of onFootprint) {
    if (marker.kind === 'bound' && footprint.size === 'infantry') {
      logs.push(`Связанный Маркер нельзя вытолкнуть Пехотной Миниатюрой.`);
      return { markers: state.scenarioMarkers, logs, ok: false };
    }

    const freeHex = (() => {
      const visited = new Set<string>([hexKey(marker.position)]);
      const queue: HexCoord[] = [marker.position];
      for (let depth = 0; queue.length > 0 && depth < 4; depth += 1) {
        const layer = queue.splice(0, queue.length);
        for (const current of layer) {
          for (const next of hexNeighbors(current)) {
            const key = hexKey(next);
            if (visited.has(key) || !inBounds(next)) continue;
            visited.add(key);
            if (
              !footprintKeys.has(key) &&
              !occupied.has(key) &&
              !isCoverCell(state.terrain, next) &&
              !markers.some(
                item => item.carrierUnitId === null && hexKey(item.position) === key,
              )
            ) {
              return next;
            }
            queue.push(next);
          }
        }
      }
      return null;
    })();

    if (!freeHex) {
      logs.push(`Маркер некуда вытолкнуть — движение отменено.`);
      return { markers: state.scenarioMarkers, logs, ok: false };
    }

    markers = markers.map(item =>
      item.id === marker.id ? { ...item, position: freeHex } : item,
    );
    logs.push(`Маркер сценария вытолкнут на ${hexKey(freeHex)}.`);
  }

  return { markers, logs, ok: true };
};

/**
 * Толчок: цель смещается на N гексов от источника; может пройти проверку
 * Уклонения. Большая/Огромная миниатюра при успешном Уклонении остаётся.
 * Перед смещением цель-враг может совершить Свободную Атаку по толкающему.
 */

/** «Притянуть»: после урона цель смещается к атакующему. */
const resolvePull = (
  state: GameState,
  targetId: string,
  puller: Unit,
  reason: string,
): { units: Unit[]; logs: string[] } => {
  const target = state.units.find(item => item.id === targetId);
  if (
    !target ||
    target.hp <= 0 ||
    target.dead ||
    (target.size !== 'infantry' && target.size !== 'big')
  ) {
    return { units: state.units, logs: [] };
  }
  const hexsonMover = target.size === 'big';
  const distance = hexsonMover ? 1 : 3;
  const anchorStep = (hex: HexCoord) =>
    hexsonMover ? hexsonNeighbors(hex) : hexNeighbors(hex);
  const isAnchor = (hex: HexCoord) =>
    hexsonMover ? state.hexsonCenters.has(hexKey(hex)) : inBounds(hex);
  let units = state.units;
  let current = target.position;
  const logs: string[] = [];

  for (let step = 0; step < distance; step += 1) {
    const candidates = anchorStep(current)
      .filter(hex => isAnchor(hex))
      .map(anchor => ({ anchor, footprint: footprintAt(target, anchor, state.hexsonCenters) }))
      .filter(({ footprint }) => {
        if (!footprint.hexes.every(inBounds)) return false;
        if (footprint.hexes.some(hex => isCoverCell(state.terrain, hex))) return false;
        if (
          footprint.hexes.some(hex =>
            state.scenarioMarkers.some(
              marker =>
                marker.carrierUnitId === null &&
                marker.kind !== 'portable' &&
                hexKey(marker.position) === hexKey(hex),
            ),
          )
        ) {
          return false;
        }
        return !deployedUnits(units).some(
          other =>
            other.id !== target.id &&
            footprintsOverlap(
              footprint,
              unitFootprint(other, state.hexsonCenters),
            ),
        );
      })
      .sort(
        (a, b) =>
          hexDistance(a.anchor, puller.position) -
            hexDistance(b.anchor, puller.position) ||
          hexKey(a.anchor).localeCompare(hexKey(b.anchor)),
      )
      .filter(
        ({ anchor }) =>
          hexDistance(anchor, puller.position) <
          hexDistance(current, puller.position),
      );
    const next = candidates[0]?.anchor;
    if (!next) break;
    current = next;
  }

  if (hexKey(current) !== hexKey(target.position)) {
    units = units.map(item =>
      item.id === target.id ? { ...item, position: current } : item,
    );
    logs.push(
      `«${reason}»: «${target.name}» притянута к «${puller.name}» в ${hexKey(current)}.`,
    );
  } else {
    logs.push(`«${reason}»: «${target.name}» не удалось притянуть — путь занят.`);
  }
  return { units, logs };
};

/**
 * Перемещение по Маркеру «Паника»: кратчайший путь к краю своей Зоны
 * Расстановки на дистанцию Шага. Путь обходит Опасный Ландшафт, Укрытия,
 * занятые Гексы, Эфирные Вихри и Гексы, смежные с врагами (Свободные Атаки).
 * Если безопасного пути на всю дистанцию нет, выбирается путь с наименьшим
 * числом угроз и максимальным продвижением.
 */
const panicMovePath = (state: GameState, unit: Unit): HexCoord[] => {
  const zone = state.deploymentZones.find(item => item.player === unit.player);
  if (!zone || zone.hexsons.length === 0) return [];

  const zoneHexes = zone.hexsons
    .flatMap(center => hexesOfHexson(center))
    .filter(hex => inBounds(hex));
  const edgeHexes = zoneHexes.filter(hex =>
    hexNeighbors(hex).some(next => !inBounds(next)),
  );
  const goals = edgeHexes.length > 0 ? edgeHexes : zoneHexes;
  if (goals.length === 0) return [];
  const goal = goals.reduce((best, hex) =>
    hexDistance(hex, unit.position) < hexDistance(best, unit.position) ? hex : best,
  );
  const hexsonMover = isHexsonMover(unit.size);
  const target = hexsonMover
    ? hexsonOf(goal, state.hexsonCenters)
    : goal;
  if (
    hexKey(unit.position) === hexKey(goal) ||
    (hexsonMover &&
      hexKey(hexsonOf(unit.position, state.hexsonCenters)) === hexKey(target))
  ) {
    return [];
  }
  const step = effectiveMovement(unit, terrainAt(state.terrain, unit.position));
  const neighbors = hexsonMover ? hexsonNeighbors : hexNeighbors;

  type Node = {
    hex: HexCoord;
    path: HexCoord[];
    danger: number;
    distance: number;
  };
  const passable = (hex: HexCoord): boolean => {
    if (!inBounds(hex)) return false;
    if (hexsonMover && !state.hexsonCenters.has(hexKey(hex))) return false;
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) return false;
    if (
      unit.size !== 'huge' &&
      footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
    ) {
      return false;
    }
    if (
      footprint.hexes.some(cell => {
        const terrain = terrainAt(state.terrain, cell);
        return Boolean(terrain && isHazardTerrain(terrain.type));
      })
    ) {
      return false;
    }
    return !deployedUnits(state.units).some(
      item =>
        item.id !== unit.id &&
        footprintsOverlap(
          footprint,
          unitFootprint(item, state.hexsonCenters),
        ),
    );
  };
  const dangerAt = (hex: HexCoord): number => {
    const hypothetical = { ...unit, position: hex };
    const enemies = deployedUnits(state.units).filter(
      item => item.player !== unit.player,
    );
    const freeAttack = enemies.filter(enemy =>
      unitsAdjacent(hypothetical, enemy, state.hexsonCenters),
    ).length;
    const whirlwind = state.whirlwinds.some(item =>
      isInWhirlwind(item, hex),
    )
      ? 1
      : 0;
    return freeAttack + whirlwind;
  };

  let frontier: Node[] = [
    {
      hex: unit.position,
      path: [],
      danger: 0,
      distance: hexDistance(unit.position, target),
    },
  ];
  const bestNodes: Node[] = [];
  for (let depth = 0; depth < step; depth += 1) {
    const next: Node[] = [];
    for (const node of frontier) {
      for (const candidate of neighbors(node.hex)) {
        if (!passable(candidate)) continue;
        const nextNode: Node = {
          hex: candidate,
          path: [...node.path, candidate],
          danger: node.danger + dangerAt(candidate),
          distance: hexDistance(candidate, target),
        };
        next.push(nextNode);
        bestNodes.push(nextNode);
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }

  if (bestNodes.length === 0) return [];
  bestNodes.sort(
    (a, b) =>
      a.danger - b.danger ||
      a.distance - b.distance ||
      b.path.length - a.path.length,
  );
  return bestNodes[0]!.path;
};

const resolvePush = (
  state: GameState,
  targetId: string,
  pusher: Unit,
  distance: number,
  activeUnitId: string,
  reason: string,
): CombatOutcome => {
  let units = state.units;
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  const logs: string[] = [];
  const target = units.find(item => item.id === targetId);
  if (!target || target.hp <= 0 || target.dead || distance <= 0) {
    return { units, stats, faithMarkers, logs, killed: false };
  }
  if (target.player === pusher.player) {
    logs.push(
      `Толчок (${reason}): целью действия с правилом «Толчок» может быть только враг — «${target.name}» не смещается.`,
    );
    return { units, stats, faithMarkers, logs, killed: false };
  }

  // «Твёрдая Стойка»: Миниатюру нельзя сдвинуть с занимаемого Гекса/Гексона.
  if (hasToughStance(target, units, state.hexsonCenters)) {
    logs.push(
      `«${target.name}» имеет «Твёрдую Стойку» и не смещается от Толчка.`,
    );
    return { units, stats, faithMarkers, logs, killed: false };
  }

  // «Раздавить»: цель, прошедшая проверку Уклонения, не отвечает Свободной Атакой.
  const crushingPush = hasAbility(pusher, 'РАЗДАВИТЬ');

  // «Натиск Леса»: выталкивание не провоцирует Свободную Атаку по толкающему.
  const forestCharge = hasForestCharge(pusher);
  if (forestCharge) {
    logs.push(
      `«Натиск Леса»: «${target.name}» не совершает Свободную Атаку по «${pusher.name}».`,
    );
  }
  if (hasThreat(pusher)) {
    logs.push(
      `«Угроза»: Свободная Атака по «${pusher.name}» не использует Кубики Мастерства и Ловкости.`,
    );
  }

  // Свободная Атака цели по толкающему (если цель — враг).
  if (
    !crushingPush &&
    !forestCharge &&
    !hasAbility(pusher, 'СОТРЯСЕНИЕ ЗЕМЛИ') &&
    !hasAbility(pusher, 'ТЯЖЕЛАЯ ТУША') &&
    target.player !== pusher.player
  ) {
    const pusherNow = units.find(item => item.id === pusher.id);
    if (pusherNow) {
      const outcome = resolveFreeAttack(
        { ...state, units, stats, faithMarkers },
        target,
        pusherNow,
        activeUnitId,
        `Толчок: ${reason}`,
        undefined,
        { suppressMasteryAgility: hasThreat(pusherNow) },
      );
      if (outcome) {
        units = outcome.units;
        stats = outcome.stats;
        faithMarkers = outcome.faithMarkers;
        logs.push(...outcome.logs);
      }
    }
  }

  const targetNow = units.find(item => item.id === targetId);
  if (!targetNow || targetNow.hp <= 0 || targetNow.dead) {
    return { units, stats, faithMarkers, logs, killed: true };
  }

  const freeHex = (hex: HexCoord, unit: Unit): boolean => {
    if (!inBounds(hex)) return false;
    if (isCoverCell(state.terrain, hex)) return false;
    return !deployedUnits(units).some(
      item => item.id !== unit.id && hexKey(item.position) === hexKey(hex),
    );
  };

  let current = targetNow.position;
  let moved = 0;
  const dodgeDice = rollPool({ attack: 0, agility: targetNow.defensePool.agility, mastery: 0 });
  const dodged = countAnySuccess(dodgeDice) > 0;

  const candidates = (from: HexCoord, unit: Unit): HexCoord[] =>
    hexNeighbors(from)
      .filter(hex => freeHex(hex, unit))
      .filter(hex => hexDistance(hex, pusher.position) > hexDistance(from, pusher.position))
      .sort(
        (a, b) =>
          hexDistance(b, pusher.position) - hexDistance(a, pusher.position),
      );

  if (dodged) {
    logs.push(
      `«${targetNow.name}» проходит проверку Уклонения от Толчка → ${describeDice(dodgeDice)}.`,
    );
    if (targetNow.size === 'big' || targetNow.size === 'huge') {
      logs.push(`«${targetNow.name}» — ${targetNow.size === 'big' ? 'Большая' : 'Огромная'} миниатюра: успешное Уклонение оставляет её на месте.`);
    } else {
      const choice = candidates(current, targetNow)[0];
      if (choice) {
        current = choice;
        moved = 1;
      }
    }
  } else {
    logs.push(
      `«${targetNow.name}» не проходит проверку Уклонения от Толчка → ${describeDice(dodgeDice)}.`,
    );
    for (let step = 0; step < distance; step++) {
      const candidate = candidates(current, targetNow)[0];
      if (!candidate) break;
      current = candidate;
      moved += 1;
    }
  }

  if (moved > 0) {
    units = units.map(item =>
      item.id === targetNow.id ? { ...item, position: current } : item,
    );
    logs.push(
      `Толчок (${reason}): «${targetNow.name}» смещена на ${moved} гекс(а) в ${hexKey(current)}.`,
    );
  } else {
    logs.push(`Толчок (${reason}): «${targetNow.name}» осталась на месте.`);
  }

  if (
    (hasAbility(pusher, 'СОТРЯСЕНИЕ ЗЕМЛИ') ||
      hasAbility(pusher, 'ТЯЖЕЛАЯ ТУША')) &&
    targetNow.hp > 0 &&
    !targetNow.dead
  ) {
    const quakeTile = pusher.attackTiles.find(
      tile => tile.kind === 'meleeAttack',
    );
    if (quakeTile) {
      const quaked = resolveAttack(
        {
          action: quakeTile,
          kind: 'melee',
          attackerEffects: pusher.effects,
          defenderEffects: targetNow.effects,
          defenderKeywords: targetNow.keywords,
          defenderWounded: targetNow.hp < targetNow.maxHp,
          defenderStatuses: targetNow.statuses,
          defender: {
            name: targetNow.name,
            size: targetNow.size,
            defensePool: scenarioDefensePool(targetNow),
            maxHp: targetNow.maxHp,
            properties: unitProperties(targetNow),
            ignoreArmorRules: targetNow.ignoreArmorRules,
            ignoreArmorPiercing: targetNow.ignoreArmorPiercing,
            equipmentBonuses: targetNow.equipmentBonuses,
          },
        },
        targetNow.name,
      );
      if (quaked.damageToDefender > 0) {
        const applied = damageUnit(
          { ...state, units, stats },
          targetNow.id,
          quaked.damageToDefender,
          {
            killer: pusher,
            attackCritical: dealtCriticalDamage(quaked),
          },
        );
        units = applied.units;
        stats = applied.stats;
        logs.push(
          `«${hasAbility(pusher, 'СОТРЯСЕНИЕ ЗЕМЛИ') ? 'Сотрясение Земли' : 'Тяжёлая Туша'}»: «${targetNow.name}» получает ${quaked.damageToDefender} урона.`,
        );
      }
    }
  }

  if (crushingPush && !dodged) {
    const crushed = damageUnit(
      { ...state, units, stats },
      targetNow.id,
      10,
    );
    units = crushed.units;
    stats = crushed.stats;
    logs.push(
      `«Раздавить»: «${targetNow.name}» получает 10 урона кулаком.`,
      ...crushed.logs,
    );
  }

  return {
    units,
    stats,
    faithMarkers,
    logs,
    killed: isUnitDead(units.find(item => item.id === targetNow.id)),
  };
};

/** «Мастер Прорыва»: сдвиг к ближайшему врагу на дистанцию Шага. */
const shiftUnitTowardEnemies = (
  state: GameState,
  units: Unit[],
  unit: Unit,
  distance: number,
): Unit[] => {
  let current = unit.position;
  for (let step = 0; step < distance; step += 1) {
    const enemies = deployedUnits(units).filter(
      enemy => enemy.player !== unit.player,
    );
    if (enemies.length === 0) break;
    const nearest = (pos: HexCoord) =>
      Math.min(...enemies.map(enemy => hexDistance(pos, enemy.position)));
    const occupied = occupiedHexKeys(
      deployedUnits(units).filter(item => item.id !== unit.id),
      state.hexsonCenters,
    );
    const next = hexNeighbors(current)
      .filter(
        hex =>
          inBounds(hex) &&
          !isCoverCell(state.terrain, hex) &&
          !occupied.has(hexKey(hex)) &&
          nearest(hex) < nearest(current),
      )
      .sort((a, b) => nearest(a) - nearest(b))
      .find(hex => {
        const footprint = footprintAt(
          { ...unit, position: hex },
          hex,
          state.hexsonCenters,
        );
        return (
          footprint.hexes.every(inBounds) &&
          !footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
        );
      });
    if (!next) break;
    current = next;
  }
  if (hexKey(current) === hexKey(unit.position)) return units;
  return units.map(item =>
    item.id === unit.id ? { ...item, position: current } : item,
  );
};

/** «Мощная Отдача» и подобные эффекты: сдвиг от цели на N гексов. */
const shiftUnitAwayFrom = (
  state: GameState,
  units: Unit[],
  unit: Unit,
  target: Unit,
  distance: number,
): { units: Unit[]; moved: number } => {
  let current = unit.position;
  let moved = 0;
  for (let step = 0; step < distance; step += 1) {
    const occupied = occupiedHexKeys(
      deployedUnits(units).filter(item => item.id !== unit.id),
      state.hexsonCenters,
    );
    const candidates = hexNeighbors(current)
      .filter(hex => inBounds(hex) && !isCoverCell(state.terrain, hex))
      .filter(hex => !occupied.has(hexKey(hex)))
      .filter(
        hex =>
          hexDistance(hex, target.position) >
          hexDistance(current, target.position),
      )
      .sort(
        (a, b) =>
          hexDistance(b, target.position) - hexDistance(a, target.position),
      );
    const next = candidates.find(hex => {
      const footprint = footprintAt(
        { ...unit, position: hex },
        hex,
        state.hexsonCenters,
      );
      return (
        footprint.hexes.every(inBounds) &&
        !footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
      );
    });
    if (!next) break;
    current = next;
    moved += 1;
  }
  if (moved === 0) return { units, moved };
  return {
    units: units.map(item =>
      item.id === unit.id ? { ...item, position: current } : item,
    ),
    moved,
  };
};

/**
 * Шаг 3 «Расстановка»: чей ход выставлять Миниатюру.
 *
 * Правило: «Начиная с Атакующего Игрока, оба игрока начинают выставлять по
 * одной Миниатюре… по очереди. Если у одного из игроков заканчиваются
 * Миниатюры, второй продолжает выставлять оставшиеся в одиночку».
 */
const nextDeployingPlayer = (units: Unit[], after: PlayerId): PlayerId | null => {
  const pending = (player: PlayerId) =>
    units.filter(
      item =>
        item.player === player &&
        !item.deployed &&
        !item.reserve &&
        !item.flankReady &&
        !item.ambushReady,
    );

  // Связанная группа выставляется одним игроком: сначала Лидер, затем
  // каждый помощник в выбранный соседний Гекс, и только после этого ход
  // расстановки переходит сопернику.
  if (pendingLinkedDeploymentIds(units, after).size > 0) return after;

  const opponent = otherPlayer(after);
  if (pending(opponent).length > 0) return opponent;
  if (pending(after).length > 0) return after;
  return null;
};

/**
 * Бросок Инициативы (structure_game.txt, Шаг 2 и Фаза III).
 *
 * Правило дословно: «Игрок, получивший в результате больше Критических успехов,
 * считается выигравшим Инициативу. При отсутствии или равенстве выпавших
 * Критических Успехов выигравшим считается игрок, получивший больше Успехов.
 * Если все выпавшие значения обоих игроков равны, они заново совершают бросок
 * трех Кубиков Атаки».
 */
const masterOfTricksBonus = (
  units: Unit[],
): Record<PlayerId, number> => ({
  player1: units.some(
    unit =>
      unit.player === 'player1' &&
      !unit.dead &&
      unit.hp > 0 &&
      hasAbility(unit, 'МАСТЕР УЛОВОК'),
  )
    ? 1
    : 0,
  player2: units.some(
    unit =>
      unit.player === 'player2' &&
      !unit.dead &&
      unit.hp > 0 &&
      hasAbility(unit, 'МАСТЕР УЛОВОК'),
  )
    ? 1
    : 0,
});

const rollInitiativePair = (
  bonus: Record<PlayerId, number> = { player1: 0, player2: 0 },
): { rolls: InitiativeRoll[]; winner: PlayerId; equal: boolean } => {
  const rollFor = (player: PlayerId): InitiativeRoll => {
    const extra = bonus[player] ?? 0;
    const rolled = rollPool({ attack: 3 + extra, agility: 0, mastery: 0 });
    const score = (die: (typeof rolled)[number]) =>
      die.face === 'critical' ? 2 : die.face === 'success' ? 1 : 0;
    const dice =
      extra > 0
        ? [...rolled].sort((a, b) => score(b) - score(a)).slice(0, 3)
        : rolled;
    return {
      player,
      dice,
      criticals: dice.filter(die => die.face === 'critical').length,
      successes: dice.filter(die => die.face === 'success').length,
    };
  };

  let p1 = rollFor('player1');
  let p2 = rollFor('player2');
  const allRolls: InitiativeRoll[] = [];

  const sameValues = (a: InitiativeRoll, b: InitiativeRoll): boolean => {
    const left = a.dice.map(die => die.face).sort().join(',');
    const right = b.dice.map(die => die.face).sort().join(',');
    return left === right;
  };

  let attempts = 0;
  while (sameValues(p1, p2) && attempts < INITIATIVE_REROLL_LIMIT) {
    allRolls.push(p1, p2);
    p1 = rollFor('player1');
    p2 = rollFor('player2');
    attempts += 1;
  }

  // Больше Критических Успехов; при равенстве — больше Успехов.
  let winner: PlayerId;
  if (p1.criticals !== p2.criticals) {
    winner = p1.criticals > p2.criticals ? 'player1' : 'player2';
  } else if (p1.successes !== p2.successes) {
    winner = p1.successes > p2.successes ? 'player1' : 'player2';
  } else {
    // Все значения равны — по правилам нужен новый бросок; лимит защищает
    // от бесконечного цикла в headless-симуляции.
    winner = 'player1';
  }

  return { rolls: [...allRolls, p1, p2], winner, equal: sameValues(p1, p2) };
};

export type PendingAttack = {
  attackerId: string;
  targetId: string;
  attackerName: string;
  targetName: string;
  result: AttackResult;
};

/** Почему Вихрь остался на месте при движении в Фазе V. */
export type WhirlwindBlockReason =
  | 'bounds'
  | 'cover'
  | 'whirlwind'
  | 'marker'
  | 'skip'
  | 'hunter';

export type PendingWhirlwindMove = {
  whirlwindId: string;
  dice: DieResult[];
  pair: WhirlwindSymbolPair;
  /** Индекс направления до поворота игроком. */
  directionIndex: number;
  from: HexCoord;
  to: HexCoord;
  blockedBy: WhirlwindBlockReason | null;
};

/** Пошаговое состояние Фазы V: игроки по очереди двигают Вихри. */
export type WhirlwindMovementState = {
  activePlayer: PlayerId;
  /** Неперемещённые Вихри; у Смерча две записи — по одному движению за игрока. */
  remainingIds: string[];
  selectedId: string | null;
  pending: PendingWhirlwindMove | null;
};

type CounterOption = {
  unitId: string;
  name: string;
  tiles: Array<{ id: string; name: string }>;
};

type ActivationState = {
  unitId: string;
  /** Владелец активируемой миниатюры. */
  owner?: PlayerId;
  /** Текущий контролер активации (может быть изменён «Словом Власти»). */
  controller?: PlayerId;
  usage: ActivationUsage;
  selectedActionId: string | null;
  reachable: HexCoord[];
  targetIds: string[];
  /** Опасный ландшафт, уже сработавший в этой Активации (не более раза). */
  hazardsTriggered: TerrainType[];
  /** Гекс и ориентация, с которых началась Активация («Омут Времен»). */
  startPosition?: HexCoord;
  startOrientation?: number;
  /** Вихри, по которым уже сработало Попадание в Вихрь в этой Активации. */
  whirlwindHits?: string[];
  /** Вихри, для которых уже бросали Стабилизацию в этой Активации. */
  whirlwindStabilized?: string[];
  /** Очередь Попаданий в Вихри, ожидающих завершения текущего взаимодействия. */
  pendingWhirlwindHits?: Array<{ context: EtherealContext }>;
  /** Выбранная цель атаки до подтверждения и заявления Реакций (Шаг 6). */
  selectedTargetId: string | null;
  /** Цель подтверждена; теперь можно заявлять Реакции и разрешать атаку. */
  targetConfirmed?: boolean;
  /** Кто может заявить Встречную Атаку по активной миниатюре. */
  counterOptions: CounterOption[];
  /** Заявленные Встречные Атаки — разрешаются одновременно с основной. */
  pendingCounters: Array<{ unitId: string; tileId: string }>;
  /** «Перегрузка» объявлена для следующей Атаки Ближнего Боя. */
  overload?: boolean;
  /** «Безумие»: обязательная атака по выбранной цели. */
  forcedAction?: {
    kind: 'meleeAttack';
    candidateIds: string[];
  };
};

export type GameState = {
  grid: HexCoord[];
  hexsonCenters: Set<string>;
  terrain: Map<string, TerrainData>;
  units: Unit[];
  whirlwinds: Whirlwind[];
  /** «Ядовитые облака» на Гексонах до начала Фазы V. */
  poisonClouds: PoisonCloud[];
  /** «Дымовые заряды» на Гексонах до начала Фазы V. */
  smokeCharges: SmokeCharge[];
  scenarioMarkers: ScenarioMarker[];
  /** Колода «Утерянной Реликвии»: четыре домена, один из них — Торгвар. */
  relicDeck: DomainSlug[];

  activeUnitId: string | null;
  reachable: HexCoord[];
  currentPlayer: PlayerId;
  logs: BattleLog[];
  /** Полный журнал партии: ростеры, все записи, счёт и итоговая статистика. */
  battleJournal: BattleJournal;

  scenario: ScenarioId;
  turn: number;
  phase: TurnPhase;
  /** Победитель броска инициативы — активируется первым. */
  initiativeWinner: PlayerId | null;
  initiativeRolls: InitiativeRoll[];
  /** «Провидение»: дополнительные кубики к следующему броску инициативы. */
  initiativeBonus: Record<PlayerId, number>;
  /** «Провидение»: выбор трёх кубиков из шести. */
  pendingInitiativeChoice: {
    player: PlayerId;
    opponent: PlayerId;
    dice: InitiativeRoll['dice'];
    opponentDice: InitiativeRoll['dice'];
    selected: number[];
  } | null;
  /** Бросок неатакующего действия (например, «Исследовать») до применения. */
  pendingActionRoll: {
    unitId: string;
    actionId: string;
    dice: InitiativeRoll['dice'];
  } | null;
  /** Колода, очередь и текущий контекст Карт Эфирных Явлений. */
  ethereal: EtherealState;
  /** Отложенная реактивация с 1 Маркером Времени после текущей Активации. */
  pendingEtherealReactivation: string | null;
  /** «Жестокий Приказ!»/«Мастер Контроля»: активация сразу после текущей. */
  pendingReactivation?: { unitId: string; player: PlayerId } | null;
  /** «Призрачные Врата»: убранные миниатюры ждут возврата в конце Хода. */
  pendingGhostGate: {
    unitIds: string[];
    /** Игрок, первым завершивший активацию; определяется к концу Хода. */
    firstPlayer: PlayerId | null;
    /** Кто выставляет следующую миниатюру. */
    nextPlayer?: PlayerId;
  } | null;
  /** Игрок, первым завершивший активацию всех своих миниатюр в этом Ходу. */
  firstFinishedPlayer: PlayerId | null;
  /** Связанная/совместная группа, активируемая без передачи хода. */
  pendingActivationGroupId: string | null;
  /** «Офицер»: выбор одного-двух союзников перед началом Активации. */
  pendingOfficerActivation: {
    unitId: string;
    player: PlayerId;
    unitName: string;
    keywords: string[];
    candidates: Array<{ id: string; name: string }>;
    selectedIds: string[];
  } | null;
  /** «М.У.Л.»: в конце расстановки выбирает связанного Персонажа. */
  pendingMulLink: {
    unitId: string;
    player: PlayerId;
    unitName: string;
    candidates: Array<{ id: string; name: string }>;
  } | null;
  /** Общее окно выбора для необязательных способностей. */
  pendingAbilityChoice?: {
    id:
      | 'breath'
      | 'hadir'
      | 'delivery'
      | 'breakthrough'
      | 'cover'
      | 'specialAction';
    unitId: string;
    player: PlayerId;
    title: string;
    description: string;
    options: Array<{
      id: string;
      label: string;
      detail?: string;
      disabled?: boolean;
    }>;
    payload?: Record<string, unknown>;
  } | null;
  /** Фаза V: активный игрок, оставшиеся Вихри и ожидаемый поворот. */
  whirlwindMovement: WhirlwindMovementState | null;
  /** Зарегистрированные отложенные эффекты Карт Богов. */
  cardEffects: RegisteredCardEffect[];
  /** Очередь универсальных событий до разрешения по приоритету. */
  gameEventQueue: GameEvent[];
  /** Общий стек выборов цели/гекса/карты. */
  selectionStack: SelectionRequest[];
  /** Последнее завершённое перемещение — для «Пламенной Земли». */
  lastMove: {
    unitId: string;
    player: PlayerId;
    hexes: number;
  } | null;
  /** Текущая Активация: Маркеры Времени, выбранное Действие, цели. */
  activation: ActivationState | null;
  /** Результат последней атаки — для панели с 11 шагами. */
  pendingAttack: PendingAttack | null;
  /** Пошаговая атака: каждый этап ждёт подтверждения и окна Карт Богов. */
  pendingAttackStage: {
    attackerId: string;
    targetId: string;
    phase: AttackStage;
    attackDice: AttackResult['attackDice'];
    defenseDice?: AttackResult['defenseDice'];
    steps: CombatStepLog[];
    ctx: AttackContext;
    staged: StagedAttack;
  } | null;
  /** Шаг 11 применён; погибшие ждут окна Карт Богов «в момент смерти». */
  pendingStep11: {
    attackerId: string;
    targetId: string;
    kind: 'melee' | 'ranged';
    damageType: DamageType;
    /** Успехи на красных Кубиках Атаки в этом броске. */
    attackSuccesses: number;
    dyingIds: string[];
  } | null;
  /** Выбор защищающегося для следующей атаки: Защита или Уклонение. */
  defenseChoice: 'defend' | 'evasion';
  setDefenseChoice: (choice: 'defend' | 'evasion') => void;
  /** Записать решение агента в машиночитаемый журнал партии. */
  logAgentDecision: (text: string, data?: Record<string, unknown>) => void;
  prepareGodCard: (slug: string) => void;
  godCardStatus: (slug: string) => { allowed: boolean; reason: string | null };
  playGodCard: (targetId?: string) => void;
  cancelGodCard: () => void;
  resolveFaithChoice: (id: string, domain: DomainSlug) => void;
  /** «Печать Истовой Веры»: выбрать домен для полученного Маркера Веры. */
  chooseSealFaithDomain: (domain: DomainSlug) => void;
  /** Подтвердить применение зелья; для «Зелья Чистоты» — выбранный Маркер. */
  confirmPotionUse: (marker?: StateMarker) => void;
  cancelPotionUse: () => void;
  /** «Проводник Жизни»: передать Жизни союзнику или отказаться. */
  resolveLifeConduit: (optionId: string) => void;
  /** «Проводник Смерти»: выбрать врага или отказаться. */
  resolveDeathConduit: (optionId: string) => void;
  /** «Дымовой заряд»: подтвердить Гекс для жетона. */
  resolveSmokeCharge: (hex: HexCoord) => void;
  /** «Предсказать»: оставить верхние карты или отправить их вниз. */
  resolveForetell: (optionId: 'keep' | 'god' | 'ether' | 'both') => void;
  /** «Порча»: сбросить выбранную Карту Бога из руки противника. */
  resolveSpoilage: (cardIndex: number) => void;
  /** «Пир»: перенести выбранный Маркер Состояния или отказаться. */
  resolveFeastTransfer: (
    marker: StateMarker | null,
    allyId: string | null,
  ) => void;
  /** «Взять предмет»: выбрать объект на подсвеченном гексе. */
  selectTakeItemTarget: (optionId: string) => void;
  /** «Взять предмет»: подтвердить выбор. */
  resolveTakeItem: () => void;
  /** «Взять предмет»: отказаться без траты Маркера Времени. */
  cancelTakeItem: () => void;
  /** «Разгул»: отменить Маркер Состояния и потерять статус или оставить его. */
  resolveRampageCancel: (entryId: string, cancel: boolean) => void;
  /** «Опустошение Брюха»: переместить миниатюру на 1 Гекс или пропустить. */
  resolveBellyEmptying: (destination: HexCoord | null) => void;
  chooseWhirlwindDomain: (domain: DomainSlug) => void;
  /** Стабилизация и розыгрыш Попадания в Вихрь после выбора домена. */
  resolveWhirlwindHit: (
    context: EtherealContext,
    domain?: DomainSlug,
    options?: { stabilizationAllowed?: boolean },
  ) => void;
  /** Разрешить следующее Попадание в Вихрь из очереди движения. */
  resolveNextPendingWhirlwindHit: () => void;
  passGodPriority: () => void;
  /** Закрыть окно Карт Богов на границе Активации и продолжить ход. */
  passGodReactionWindow: () => void;
  /** Сбросить снаряжение и применить его разовый эффект. */
  discardEquipment: (
    unitId: string,
    slug: string,
    options?: { allowBot?: boolean },
  ) => void;
  /** Выбрать цель для сбрасываемого снаряжения. */
  chooseEquipmentChoice: (optionId: string) => void;
  /** Применить или отклонить «Печать Искоренения Ереси». */
  resolveFaithActionCancellation: (optionId: string) => void;
  /** Выставить миниатюру после действия «Выйти на поверхность». */
  resolveSurfacePlacement: (hex: HexCoord) => boolean;
  /** Победные Очки и статистика сценария. */
  stats: Record<PlayerId, PlayerScenarioStats>;
  faithMarkers: Record<PlayerId, number>;
  /** Цветные Маркеры Веры по доменам. */
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>;
  /** Криты мультиприверженных миниатюр ждут выбора цвета Веры. */
  pendingFaithChoices: PendingFaithChoice[];
  /** «Печать Истовой Веры» ждёт выбора домена для Маркера Веры. */
  pendingSealFaith: {
    unitId: string;
    player: PlayerId;
    unitName: string;
  } | null;
  /** Зелье ждёт подтверждения; для «Зелья Чистоты» — ещё и выбора Маркера. */
  pendingPotion: {
    unitId: string;
    player: PlayerId;
    unitName: string;
    slug: string;
    name: string;
    markers: StateMarker[];
  } | null;
  /** «Проводник Жизни»: выбор союзника и количества переносимых Жизней. */
  pendingLifeConduit: {
    unitId: string;
    player: PlayerId;
    unitName: string;
    kind: 'loss' | 'gain';
    amountMax: number;
  } | null;
  /** «Проводник Смерти»: выбор врага для ответного урона. */
  pendingDeathConduit: {
    sourceUnitId: string;
    player: PlayerId;
    sourceName: string;
    level: number;
    candidateIds: string[];
  } | null;
  /** «Дымовой заряд»: выбор любого Гекса в пределах дальности атаки. */
  pendingSmokeCharge: {
    player: PlayerId;
    attackerId: string;
    candidateHexes: HexCoord[];
  } | null;
  /** «Предсказать»: верхние карты колод и выбор отправки вниз. */
  pendingForetell: {
    player: PlayerId;
    godCard: GodCardInput | null;
    etherealCard: EtherealPhenomenonSlug | null;
  } | null;
  /** «Порча»: открытая рука противника и выбор сбрасываемой карты. */
  pendingSpoilage: {
    player: PlayerId;
    opponent: PlayerId;
    cards: GodCardInput[];
  } | null;
  /** «Пир»: выбор Маркера Состояния и союзника для переноса. */
  pendingFeast: {
    player: PlayerId;
    sourceUnitId: string;
    sourceName: string;
    markers: StateMarker[];
    allies: Array<{ id: string; name: string }>;
  } | null;
  /** «Взять предмет»: выбор объекта рядом с миниатюрой. */
  pendingTakeItem: {
    player: PlayerId;
    unitId: string;
    actionId: string;
    candidates: TakeItemCandidate[];
    selectedId: string | null;
  } | null;
  /** «Разгул»: можно отменить полученный Маркер Состояния и потерять статус. */
  pendingRampageCancel: Array<{
    id: string;
    unitId: string;
    unitName: string;
    marker: StateMarker;
  }> | null;
  /** «Опустошение Брюха»: необязательные перемещения получивших Голод. */
  pendingBellyEmptying: {
    player: PlayerId;
    unitId: string;
    unitName: string;
    options: HexCoord[];
    remainingIds: string[];
  } | null;
  /** Действие за Веру, эффект которого может отменить «Печать Искоренения Ереси». */
  pendingFaithAction: {
    unitId: string;
    actionId: string;
    player: PlayerId;
    unitName: string;
    actionName: string;
    timeCost: number;
    faithCost: Partial<Record<DomainSlug, number>>;
    bearerIds: string[];
  } | null;
  /** После отказа от Печати действие продолжается без повторных Свободных Атак. */
  sealResumeKey: string | null;
  /** «Выйти на поверхность»: доступные Гексы для выставления. */
  pendingSurface: {
    unitId: string;
    actionId: string;
    options: HexCoord[];
  } | null;
  /** Выбор Приверженности перед взаимодействием с Вихрем. */
  godStack: Array<{ id: string; card: GodCardInput; player: PlayerId; targetId?: string }>;
  godPriority: PlayerId | null;
  godPasses: number;
  resolvingGodCardPlayer: PlayerId | null;
  pendingWhirlwindDomain: {
    unitId: string;
    unitName: string;
    domains: DomainSlug[];
    /** Выбор домена прерывает Попадание в Вихрь и продолжает его после ответа. */
    resume?: {
      context: EtherealContext;
      stabilizationAllowed: boolean;
    };
  } | null;
  /** Выбранный вручную Вихрь для действия «Исследовать». */
  investigateWhirlwindId: string | null;
  chooseInvestigateWhirlwind: (whirlwindId: string) => void;
  whirlwindDomainOverride: DomainSlug | null;
  etherMarkers: Record<PlayerId, number>;
  crystals: Record<PlayerId, number>;
  /** «Заклятый Враг»: кто убил Верену и Вольфа Бальдауф. */
  vendettaKillerIds: { sister?: string; brother?: string };
  godCards: Record<PlayerId, number>;
  /** Колода, рука и сброс Карт Богов. */
  godDeck: Record<PlayerId, GodCardInput[]>;
  godHand: Record<PlayerId, GodCardInput[]>;
  godDiscard: Record<PlayerId, GodCardInput[]>;
  /** Карта из руки, для которой сейчас выбирается цель. */
  pendingGodCard: GodCardInput | null;
  /** Кто разыграл pendingGodCard: он же выбирает цель. */
  pendingGodCardPlayer: PlayerId | null;
  /** «Взмах Хвоста» уже предложен/разрешён при текущем выходе на поверхность. */
  tailSweepSkip?: boolean;
  /** Окно реакции неактивного игрока на начало/конец Активации. */
  godReactionWindow?: {
    player: PlayerId;
    timing: 'activationStart' | 'activationEnd' | 'combat';
    title: string;
    key: string;
    resumeSkipAgility?: boolean;
  } | null;
  /** Окно конца Активации уже закрыто и завершение продолжается. */
  godReactionSkipKey?: string | null;
  score: MatchScore | null;
  matchFinished: boolean;

  // --- Шаги 1–3: подготовка партии ---
  /** Этап подготовки; `complete` — начинается первый Ход. */
  setupStage: SetupStage;
  /** Атакующий Игрок: открывает первый Ход и выбирает зону расстановки. */
  attacker: PlayerId | null;
  /** Выбранная Атакующим зона (вторая достаётся противнику). */
  attackerZone: DeploymentZoneId | null;
  /** Две Зоны Расстановки согласно схеме сценария. */
  deploymentZones: DeploymentZone[];
  /** Чей сейчас выбор миниатюры на Шаге 3. */
  deployingPlayer: PlayerId | null;
  /** Победитель подготовительного броска инициативы (выбирает Атакующего). */
  setupInitiativeWinner: PlayerId | null;

  startGameWithRosters: (
    p1Units: RosterUnitInput[],
    p2Units: RosterUnitInput[],
    options?: {
      scenario?: ScenarioId;
      godCards?: Record<PlayerId, GodCardInput[]>;
      /** Выбранный Опасный Ландшафт; без параметра поле остаётся без него. */
      hazard?: HazardTerrainChoice;
    },
  ) => void;
  resetGame: () => void;
  /** Восстановить партию из снимка localStorage; методы стора не заменяются. */
  hydrateGame: (snapshot: Record<string, unknown>) => void;
  setScenario: (scenario: ScenarioId) => void;

  /** Шаг 2: бросок инициативы перед расстановкой. */
  rollSetupInitiative: () => void;
  /** Шаг 2: победитель инициативы выбирает Атакующего Игрока. */
  chooseAttacker: (attacker: PlayerId) => void;
  /** Шаг 3: Атакующий Игрок выбирает зону расстановки. */
  chooseDeploymentZone: (zone: DeploymentZoneId) => void;
  /** Шаг 3: выставить миниатюру в свой гекс зоны. */
  deployUnit: (unitId: string, hex: HexCoord, orientation?: number) => boolean;
  /** Повернуть линию Крупной Пехоты/Огромной при расстановке. */
  rotateUnit: (unitId: string) => void;
  /** Шаг 3: отправить миниатюру в Резерв. */
  deployToReserve: (unitId: string) => void;
  /** «Атака с Фланга»: оставить миниатюру вне поля до конца Хода. */
  deployToFlank: (unitId: string) => void;
  /** «Атака с Фланга»: открыть выбор Гекса на краю поля. */
  openFlankEntry: (unitId: string) => void;
  placeFlankUnit: (hex: HexCoord) => boolean;
  /** «Засада»/«Лесная Засада»: оставить миниатюру вне поля до конца Хода. */
  deployToAmbush: (unitId: string) => void;
  /** «Засада»/«Лесная Засада»: открыть выбор Гекса рядом с укрытием. */
  openAmbushEntry: (unitId: string) => void;
  placeAmbushUnit: (hex: HexCoord) => boolean;
  /** Шаг 3 завершён: переход к первому Ходу. */
  finishDeployment: () => void;
  /** «М.У.Л.»: связать Автоматон с выбранным Персонажем. */
  confirmMulLink: (candidateId: string) => void;
  /** Резерв: выставление миниатюры из Резерва при её Активации. */
  activateFromReserve: (unitId: string, hex: HexCoord) => boolean;
  /** «Высокий Полёт»: активироваться, но не выставляться на поле. */
  skipReserveDeployment: (unitId: string) => boolean;

  advancePhase: () => void;
  rollInitiative: () => void;
  chooseInitiativeDie: (index: number) => void;
  confirmInitiativeChoice: () => void;
  continueActionRoll: () => void;

  beginActivation: (
    unitId: string,
    timeMarkersOverride?: number,
    options?: { skipOfficerPrompt?: boolean },
  ) => void;
  /** «Офицер»: выбрать/снять союзника для совместной Активации. */
  toggleOfficerAlly: (unitId: string) => void;
  /** «Офицер»: начать Активацию с выбранными союзниками. */
  confirmOfficerActivation: () => void;
  /** «Офицер»: отказаться от совместной Активации до её начала. */
  cancelOfficerActivation: () => void;
  /** Разрешить выбор необязательной способности. */
  resolveAbilityChoice: (optionId: string) => void;
  selectAction: (actionId: string) => void;
  /** Объявить/отменить «Перегрузку» перед Атакой Ближнего Боя. */
  toggleOverload: () => void;
  moveActiveUnit: (to: HexCoord, path?: HexCoord[]) => boolean;
  selectAttackTarget: (targetId: string) => void;
  /** Подтвердить текущий этап; skipAgility — отказаться от Шага 3/7. */
  continueAttack: (skipAgility?: boolean, agilityRerollIds?: string[]) => void;
  /** Потратить Кристаллы Эфира на выбранные кубики (или первый пустой). */
  spendEtherCrystalReroll: (dieIds?: string[]) => void;
  /** Шаг 10: как защищающийся использует Критические Успехи Защиты. */
  setDefenseCriticalStrategy: (strategy: 'cancelCritical' | 'counter') => void;
  confirmAttack: (
    targetId: string,
    options?: {
      evasion?: boolean;
      skipReactions?: boolean;
      skipAgility?: boolean;
      agilityRerollIds?: string[];
      /** Способ Защиты для каждой вторичной цели, выбранный до броска. */
      secondaryDefense?: Record<string, 'defend' | 'evasion'>;
      /** Вторичные цели, зафиксированные до броска атакующего. */
      secondaryAreaTargets?: string[];
      secondaryChainTargets?: string[];
    },
  ) => void;
  declareReaction: (
    unitId: string,
    reaction: 'defend' | 'counterAttack' | 'action',
    tileId?: string,
  ) => void;
  finishActivation: () => void;
  /** Завершить окно Шага 11: обработать смерти и закрыть Активацию. */
  finishStep11: () => void;
  /** Разрешить проваленный бросок «Зомби»/«Сыворотки Не-Жизни». */
  resolvePendingDeathSave: (
    unitId: string,
    choice: 'unlife' | 'serum' | 'death',
  ) => void;
  /** «Возвращение»: выставить возвращённую миниатюру в своей зоне. */
  placeReturnedUnit: (hex: HexCoord) => boolean;
  /** Выбор эффекта «Порчи» или «Назад к Природе». */
  chooseGodChoice: (choiceId: string) => void;
  /** «Безумие»: подтвердить цель вынужденной атаки. */
  chooseForcedActionTarget: (targetId: string) => void;
  /** «Отказ»: отменить выбранную карту из стека. */
  chooseDenialTarget: (entryId: string) => void;
  /** «Призрачные Врата»: выставить следующую убранную миниатюру. */
  placeGhostGateUnit: (hex: HexCoord) => boolean;
  /** Открыть выбор места для следующей убранной миниатюры. */
  openGhostGatePlacement: () => void;
  /** Выбор Гекса/Гексона для Карты Бога. */
  chooseGodHex: (hex: HexCoord, whirlwindId?: string) => void;
  /** «Удар из Тени»: подтвердить цель атаки засады. */
  resolveStrikeShadowTarget: (targetId: string) => void;
  /** Отправить событие в очередь универсальной шины. */
  dispatchGameEvent: (event: GameEvent) => void;
  /** Отправить событие зарегистрированным эффектам Карт Богов. */
  emitCardEffect: (event: CardEffectEvent) => void;
  openSelection: (request: Omit<SelectionRequest, 'id'> & { id?: string }) => void;
  selectSelectionOption: (optionId: string) => void;
  closeSelection: () => void;

  /** Начать розыгрыш Карт Эфирных Явлений по таблице Приверженности. */
  beginEtherealDraw: (
    context: EtherealContext,
    allegiance: 'allied' | 'neutral' | 'hostile',
  ) => void;
  /** Разрешить следующую карту из очереди. */
  resolveNextEthereal: () => void;
  /** Выбор игрока внутри эффекта Карты Эфирного Явления. */
  chooseEtherealOption: (optionId: string) => void;
  /** Разрешить отложенную атаку Кристального Двойника. */
  resolveEtherealCopyAttack: (defense: 'defend' | 'evasion') => void;
  /** Выбрать место появления Кристального Двойника и активировать копию. */
  confirmEtherealCopySpawn: (optionId: string) => void;

  /** Фаза V: инициализировать пошаговое движение Вихрей. */
  startWhirlwindMovement: () => void;
  /** Фаза V: активный игрок выбирает Вихрь. */
  selectWhirlwindForMovement: (whirlwindId: string) => void;
  /** Фаза V: бросок 2 Кубиков Атаки и перемещение выбранного Вихря. */
  rollWhirlwindMovement: () => void;
  /** Фаза V: поворот Вихря после перемещения и передача хода. */
  rotateWhirlwindAfterMove: (orientation: number) => void;
  /** Headless-режим: автоматически разрешить всю Фазу V. */
  moveWhirlwinds: () => void;
  endTurn: () => void;
  finishMatch: () => void;
};

const createNewLog = (text: string, step?: string): BattleLog => ({
  id: Math.random().toString(36).slice(2),
  text,
  timestamp: Date.now(),
  step,
});

/** Дописывает запись в журнал (новые записи сверху). */
function addLogs(entries: Array<string | { text: string; step?: string }>): void {
  if (entries.length === 0) return;
  useGameStore.setState(state => {
    const created = entries.map(entry =>
      typeof entry === 'string' ? createNewLog(entry) : createNewLog(entry.text, entry.step),
    );
    return {
      logs: [...created, ...state.logs].slice(0, 300),
      battleJournal: appendBattleJournalEntries(
        state.battleJournal ?? emptyBattleJournal(),
        created.map(entry => ({
          ...entry,
          turn: state.turn,
          phase: state.phase,
        })),
      ),
    };
  });
}

const log = (text: string, step?: string) => addLogs([{ text, step }]);

/** Ссылка на миниатюру для машиночитаемого события журнала. */
const journalUnitRef = (unit: Unit) => ({
  id: unit.id,
  name: unit.name,
  player: unit.player,
});

/** Ссылка на Действие для машиночитаемого события журнала. */
const journalActionRef = (tile: ActionTile) => ({
  id: tile.id,
  name: tile.name,
  kind: tile.kind,
  timeCost: tile.timeCost,
});

/**
 * Дописывает структурированное событие в журнал. События идут отдельным
 * потоком от текстовых записей: интерфейс показывает текст, а агент и
 * аналитика читают `battleJournal.events`.
 */
const recordJournalEvent = (
  event: Omit<BattleJournalEvent, 'id' | 'timestamp' | 'turn' | 'phase'>,
): void => {
  useGameStore.setState(state => ({
    battleJournal: appendBattleJournalEvents(
      state.battleJournal ?? emptyBattleJournal(),
      [
        {
          ...event,
          id: `event-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          turn: state.turn,
          phase: state.phase,
        },
      ],
    ),
  }));
};

/** Зона Плохой Видимости: Гексон Вихря и Гексоны с дымом/облаком. */
const unitInPoorVisibilityZone = (
  state: GameState,
  unit: Unit,
): boolean => {
  const zones = new Set<string>();
  for (const whirlwind of state.whirlwinds) {
    for (const hexson of poorVisibilityHexsons(whirlwind)) zones.add(hexson);
  }
  for (const cloud of state.poisonClouds) {
    zones.add(hexKey(cloud.position));
  }
  for (const charge of state.smokeCharges) {
    zones.add(hexKey(hexsonOf(charge.position, state.hexsonCenters)));
  }
  return unitFootprint(unit, state.hexsonCenters).hexsons.some(center =>
    zones.has(hexKey(center)),
  );
};

/** Гексоны дымовых зарядов считаются Укрывающим Ландшафтом до конца хода. */
const smokeCoverHexsons = (
  state: Pick<GameState, 'smokeCharges' | 'hexsonCenters'>,
): Set<string> =>
  new Set(
    state.smokeCharges.map(charge =>
      hexKey(hexsonOf(charge.position, state.hexsonCenters)),
    ),
  );

/** «Чутьё Эфира»: проход через обычный Вихрь не вызывает эффектов. */
const ignoresWhirlwindEffects = (
  unit: Unit,
  whirlwind: { domain?: DomainSlug | null },
): boolean =>
  hasAbility(unit, 'ЧУТЬЁ ЭФИРА') && whirlwind.domain !== 'noktiis';

/** Ландшафт под миниатюрой. */
const terrainAt = (terrain: Map<string, TerrainData>, position: HexCoord): TerrainData | undefined =>
  terrain.get(hexKey(position));

const isCoverCell = (terrain: Map<string, TerrainData>, hex: HexCoord): boolean => {
  const cell = terrain.get(hexKey(hex));
  return cell ? cell.type === 'ruins' || cell.type === 'etherCrystals' : false;
};

/** Хватает ли Веры выбранного Домена на оплату Действия. */
const hasActionFaith = (
  state: GameState,
  unit: Unit,
  tile: ActionTile,
): boolean =>
  !tile.faithCost ||
  (state.faithByDomain[unit.player][tile.faithCost.domain] ?? 0) >=
    tile.faithCost.amount;

/** Общие механики особых Действий, которые уже автоматизированы. */
type SpecialActionCategory =
  | 'heal'
  | 'cleanse'
  | 'damage'
  | 'blind'
  | 'swap'
  | 'reactivate'
  | 'order'
  | 'panic'
  | 'panicHex'
  | 'moveAlly'
  | 'whirlwind'
  | 'sacrifice'
  | 'flight'
  | 'airdrop'
  | 'platform'
  | 'telekinesis';

export const specialActionCategory = (
  tile: ActionTile,
): SpecialActionCategory | null => {
  const name = tile.name.toUpperCase();
  if (/ИСЦЕЛЕНИЕ|ПЕРЕВЯЗКА|ЛЕЧЕНИЕ НЕ-ЖИЗНИ|РЕМОНТ МАШИН/i.test(name)) {
    return 'heal';
  }
  if (/ПЕРЕЗАРЯДИТЬ|ПОМОЩЬ|ВЗЯТЬ КАМЕНЬ/i.test(name)) {
    return 'cleanse';
  }
  if (/СКВЕРНА/i.test(name)) return 'damage';
  if (/ВОЛНА СВЕТА/i.test(name)) return 'blind';
  if (/ПОРТАЛЬНЫЙ КАМЕНЬ/i.test(name)) return 'swap';
  if (/ЖЕСТОКИЙ ПРИКАЗ|МАСТЕР КОНТРОЛЯ/i.test(name)) return 'reactivate';
  if (/^ПРИКАЗ!?$/i.test(name.trim())) return 'order';
  if (/УСТРАШАЮЩИЙ РЁВ/i.test(name)) return 'panicHex';
  if (/МЕССА РАЗРУШЕНИЯ|ОЧИЩАЮЩИЙ СВЕТ/i.test(name)) {
    return 'panic';
  }
  if (/НА ПРИСТУП|ПЕСОЧНЫЙ ВИХРЬ/i.test(name)) return 'moveAlly';
  if (/ЗНАНИЕ ОБ ЭФИРЕ/i.test(name)) return 'whirlwind';
  if (/ОЧИСТИТЬ ОТ СТРАХА/i.test(name)) return 'sacrifice';
  if (/ВЗЛЕТЕТЬ\s+В\s+НЕБО/i.test(name)) return 'flight';
  if (/УДАР\s+С\s+НЕБЕС/i.test(name)) return 'airdrop';
  if (/ПОДНЯТЬ\s+НА\s+ПЛАТФОРМУ/i.test(name)) return 'platform';
  if (/ТЕЛЕКИНЕЗ/i.test(name)) return 'telekinesis';
  return null;
};

const specialOrderFaithCost = (tile: ActionTile): number => {
  const match = /Стоимость Веры:\s*(\d+)/i.exec(
    `${tile.description ?? ''} ${tile.name}`,
  );
  return match ? Number(match[1]) : 0;
};

const specialHealKeyword = (tile: ActionTile): string | null => {  if (/НЕ-ЖИЗНИ/i.test(tile.name)) return 'ЗОМБИ';
  if (/РЕМОНТ МАШИН/i.test(tile.name)) return 'МАШИНА';
  return null;
};

const specialCleanseMarkers = (tile: ActionTile): StateMarker[] => {
  if (/ПОМОЩЬ/i.test(tile.name)) return ['bleeding', 'poisoned'];
  if (/ПЕРЕЗАРЯДИТЬ|ВЗЯТЬ КАМЕНЬ/i.test(tile.name)) return ['discharged'];
  return [];
};

/** Союзники, подходящие под особое лечение/снятие маркеров. */
const specialActionTargets = (
  state: GameState,
  unit: Unit,
  tile: ActionTile,
): Unit[] => {
  const category = specialActionCategory(tile);
  if (!category) return [];
  const enemies = deployedUnits(state.units).filter(
    target => target.player !== unit.player && !target.dead && target.hp > 0,
  );
  const allies = deployedUnits(state.units).filter(
    target =>
      target.player === unit.player &&
      !target.isItem &&
      !target.dead &&
      target.hp > 0,
  );
  if (category === 'damage') {
    return enemies.filter(
      enemy =>
        tile.range > 0 &&
        unitDistance(unit, enemy, state.hexsonCenters) <= tile.range,
    );
  }
  if (category === 'swap') {
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) <= tile.range &&
        [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ИМП|КАТТИМП|ЭТТИМП/i.test(keyword),
        ),
    );
  }
  if (category === 'order') {
    const text = `${tile.description ?? ''} ${tile.name}`;
    const infantryOnly = /ПЕХОТН/i.test(text);
    const variableCost = /Стоимость Веры:\s*X/i.test(text);
    const domain = unit.faithDomains?.[0] ?? unit.domain ?? 'torgvar';
    const availableFaith = state.faithByDomain[unit.player][domain] ?? 0;
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      if (
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) > tile.range
      ) {
        return false;
      }
      if (variableCost && ally.hp > availableFaith) return false;
      return (
        !infantryOnly ||
        ally.size === 'infantry' ||
        ally.size === 'largeInfantry'
      );
    });
  }
  if (category === 'reactivate') {
    const incubus = /ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name);
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      if (tile.range > 0 && unitDistance(unit, ally, state.hexsonCenters) > tile.range) {
        return false;
      }
      if (incubus) {
        return [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ИНКУБ/i.test(keyword),
        );
      }
      return (
        (ally.size === 'infantry' || ally.size === 'largeInfantry') &&
        (ally.abilities ?? []).some(ability =>
          /ОПТИЧЕСКИЙ\s+КОНТРОЛ/i.test(ability.name),
        )
      );
    });
  }
  if (category === 'moveAlly') {
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        ally.size === 'infantry' &&
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) <= tile.range,
    );
  }
  if (category === 'platform') {
    return state.units.filter(
      ally =>
        ally.player === unit.player &&
        ally.id !== unit.id &&
        !ally.dead &&
        ally.hp > 0 &&
        (ally.onPlatform ||
          (ally.deployed &&
            ally.size === 'infantry' &&
            unitDistance(unit, ally, state.hexsonCenters) <= 1)),
    );
  }
  if (category === 'sacrifice') {
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        ally.size === 'infantry' &&
        unitDistance(unit, ally, state.hexsonCenters) <= Math.max(1, tile.range) &&
        [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ЧЕЛОВЕК/i.test(keyword),
        ),
    );
  }
  if (
    category === 'panic' ||
    category === 'panicHex' ||
    category === 'blind' ||
    category === 'whirlwind' ||
    category === 'flight' ||
    category === 'airdrop' ||
    category === 'telekinesis'
  ) {
    return [];
  }
  const healKeyword = specialHealKeyword(tile);
  const markers = specialCleanseMarkers(tile);
  return allies.filter(ally => {
    if (tile.range > 0 && unitDistance(unit, ally, state.hexsonCenters) > tile.range) {
      return false;
    }
    if (
      healKeyword &&
      !(ally.keywords ?? []).some(keyword =>
        keyword.toUpperCase().includes(healKeyword),
      ) &&
      !ally.name.toUpperCase().includes(healKeyword)
    ) {
      return false;
    }
    if (category === 'cleanse') {
      return markers.some(marker => ally.stateMarkers.includes(marker));
    }
    return ally.hp < ally.maxHp;
  });
};

/** Есть ли у особого Действия хотя бы один применимый вариант. */
export const specialActionAvailable = (
  state: GameState,
  unit: Unit,
  tile: ActionTile,
): boolean => {
  const category = specialActionCategory(tile);
  if (!category) return false;
  if (category === 'flight') return !unit.airborne;
  if (category === 'airdrop') return Boolean(unit.airborne);
  if (category === 'telekinesis') {
    return state.scenarioMarkers.some(marker => {
      if (!markerOnField(marker) || marker.kind === 'undead') return false;
      if (marker.carrierUnitId) return true;
      return hexDistance(unit.position, marker.position) <= Math.max(1, tile.range);
    });
  }
  if (category === 'whirlwind') return state.whirlwinds.length > 0;
  if (category === 'panic' || category === 'blind' || category === 'panicHex') {
    const radius =
      category === 'blind'
        ? Math.max(1, tile.range)
        : specialActionRadius(tile, 1);
    return deployedUnits(state.units).some(
      enemy =>
        enemy.player !== unit.player &&
        !enemy.dead &&
        enemy.hp > 0 &&
        unitDistance(unit, enemy, state.hexsonCenters) <= radius,
    );
  }
  if (category === 'order') {
    const cost = specialOrderFaithCost(tile);
    if (cost > 0) {
      const domain = unit.faithDomains?.[0] ?? unit.domain ?? 'torgvar';
      if ((state.faithByDomain[unit.player][domain] ?? 0) < cost) {
        return false;
      }
    }
  }
  return specialActionTargets(state, unit, tile).length > 0;
};

/**
 * Начальное состояние Фазы V. Первым двигает игрок, завершивший Активации
 * первым; у Эфирного Смерча — победитель Инициативы, затем его оппонент.
 */
const createWhirlwindMovementState = (args: {
  whirlwinds: Whirlwind[];
  scenario: ScenarioId;
  initiativeWinner: PlayerId | null;
  firstFinishedPlayer: PlayerId | null;
  currentPlayer: PlayerId;
}): WhirlwindMovementState | null => {
  const movable = args.whirlwinds.filter(
    whirlwind =>
      !(
        args.scenario === 'whirlwindHunter' &&
        whirlwind.initial &&
        whirlwind.etherCrystals <= 0
      ),
  );
  if (movable.length === 0) return null;

  const activePlayer =
    args.scenario === 'etherealMaelstrom'
      ? args.initiativeWinner ??
        args.firstFinishedPlayer ??
        args.currentPlayer
      : args.firstFinishedPlayer ??
        args.initiativeWinner ??
        args.currentPlayer;

  return {
    activePlayer,
    remainingIds: movable.flatMap(whirlwind =>
      whirlwind.isMaelstrom
        ? [whirlwind.id, whirlwind.id]
        : [whirlwind.id],
    ),
    selectedId: null,
    pending: null,
  };
};

/** Гексон занят Объёмным Ландшафтом, если в нём есть хотя бы один его гекс. */
const hexsonHasCover = (
  terrain: Map<string, TerrainData>,
  center: HexCoord,
): boolean =>
  hexesOfHexson(center).some(hex => isCoverCell(terrain, hex));

/** В Фазе V сначала нужно закрыть уже открытые эффекты и выборы. */
const hasPendingBeforeWhirlwindMovement = (state: GameState): boolean =>
  Boolean(
    state.ethereal.context ||
      state.ethereal.draws.length > 0 ||
      state.ethereal.resolving ||
      state.ethereal.pendingAttack ||
      state.ethereal.copyActivation ||
      state.selectionStack.length > 0 ||
      state.pendingWhirlwindDomain ||
      state.pendingTakeItem ||
      state.pendingRampageCancel?.length ||
      state.pendingFaithAction ||
      state.pendingSealFaith ||
      state.pendingPotion ||
      state.pendingLifeConduit ||
      state.pendingDeathConduit ||
      state.pendingSmokeCharge ||
      state.pendingForetell ||
      state.pendingSpoilage ||
      state.pendingFeast ||
      state.pendingBellyEmptying ||
      state.pendingAbilityChoice ||
      state.pendingSurface ||
      state.pendingAttackStage ||
      state.pendingStep11 ||
      hasPendingDeathSaves(state),
  );

/** Опасный Ландшафт — часть поверхности поля, его нельзя уничтожить эффектом. */
const isDestructibleLandscape = (type: TerrainType): boolean =>
  type === 'ruins' || type === 'etherCrystals';

/**
 * Гексы одного элемента ландшафта. Объёмный Ландшафт занимает Гексон целиком,
 * Опасный — связный участок гексов одного вида.
 */
const landscapeElementHexes = (
  terrain: Map<string, TerrainData>,
  hex: HexCoord,
  hexsonCenters: Set<string>,
): HexCoord[] => {
  const cell = terrain.get(hexKey(hex));
  if (!cell || cell.type === 'plain') return [];
  if (cell.type === 'ruins' || cell.type === 'etherCrystals') {
    return hexesOfHexson(hexsonOf(hex, hexsonCenters)).filter(
      candidate => terrain.get(hexKey(candidate))?.type === cell.type,
    );
  }
  const result: HexCoord[] = [];
  const queue: HexCoord[] = [hex];
  const seen = new Set<string>([hexKey(hex)]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    result.push(current);
    for (const neighbor of hexNeighbors(current)) {
      const key = hexKey(neighbor);
      if (seen.has(key)) continue;
      if (terrain.get(key)?.type !== cell.type) continue;
      seen.add(key);
      queue.push(neighbor);
    }
  }
  return result;
};

/** Уникальные элементы ландшафта для выбора цели. */
const landscapeElements = (
  terrain: Map<string, TerrainData>,
  hexsonCenters: Set<string>,
): Array<{ hex: HexCoord; type: TerrainType; hexes: HexCoord[] }> => {
  const seen = new Set<string>();
  const result: Array<{ hex: HexCoord; type: TerrainType; hexes: HexCoord[] }> = [];
  for (const [key, cell] of terrain.entries()) {
    if (cell.type === 'plain' || seen.has(key)) continue;
    const [q, r] = key.split(',').map(Number);
    const hexes = landscapeElementHexes(terrain, { q, r }, hexsonCenters);
    for (const elementHex of hexes) seen.add(hexKey(elementHex));
    result.push({ hex: { q, r }, type: cell.type, hexes });
  }
  return result;
};

/**
 * «Походное Снаряжение»: все миниатюры-предметы выставляются одновременно
 * в Зоне Расстановки своего игрока, не участвуя в обычной очереди расстановки.
 */
const autoDeployItemUnits = (
  state: GameState,
): { units: Unit[]; logs: string[] } => {
  const occupied = occupiedHexKeys(
    deployedUnits(state.units),
    state.hexsonCenters,
  );
  let units = state.units;
  const logs: string[] = [];
  for (const item of state.units.filter(
    unit =>
      unit.isItem &&
      !unit.deployed &&
      !unit.reserve &&
      !unit.flankReady,
  )) {
    const zone = state.deploymentZones.find(
      entry => entry.player === item.player,
    );
    if (!zone) {
      logs.push(
        `«${item.name}»: у игрока нет Зоны Расстановки — предмет оставлен вне поля.`,
      );
      continue;
    }
    const hex = state.grid.find(
      candidate =>
        fitsInZone(zone, candidate, item.size, item.orientation) &&
        !occupied.has(hexKey(candidate)) &&
        !state.terrain.has(hexKey(candidate)) &&
        !state.whirlwinds.some(
          whirlwind => hexKey(whirlwind.position) === hexKey(candidate),
        ),
    );
    if (!hex) {
      logs.push(
        `«${item.name}»: в Зоне Расстановки нет свободного Гекса — предмет оставлен вне поля.`,
      );
      continue;
    }
    occupied.add(hexKey(hex));
    units = units.map(unit =>
      unit.id === item.id
        ? {
            ...unit,
            position: hex,
            deployed: true,
            reserve: false,
            activated: true,
            timeMarkers: 0,
            flankReady: false,
          }
        : unit,
    );
    logs.push(
      `«${item.name}» выставлена как Походное Снаряжение в ${hexKey(hex)}.`,
    );
  }
  return { units, logs };
};

/** Зона Расстановки с учётом «Авангарда»: N Гексонов за её пределами. */
export const fitsInDeploymentZone = (
  state: GameState,
  zone: DeploymentZone,
  unit: Unit,
  anchor: HexCoord,
  orientation: number,
): boolean => {
  if (fitsInZone(zone, anchor, unit.size, orientation)) return true;
  const level = avangardLevel(unit);
  if (level <= 0) return false;
  const footprint = footprintAt(
    unit,
    anchor,
    state.hexsonCenters,
    orientation,
  );
  if (!footprint.hexes.every(inBounds)) return false;
  const center = hexsonOf(anchor, state.hexsonCenters);
  return zone.hexsons.some(
    zoneCenter => hexsonDistance(center, zoneCenter) <= level,
  );
};

/** Все миниатюры одной связки: Лидер и его спутники. */
const linkedGroupOf = (units: Unit[], unit: Unit): Unit[] =>
  unit.linkGroupId
    ? units.filter(
        item =>
          item.player === unit.player && item.linkGroupId === unit.linkGroupId,
      )
    : [];

/**
 * Группа общей Активации: либо связка «СВЯЗАННЫЙ», либо «СОВМЕСТНАЯ
 * АКТИВАЦИЯ». Оба правила используют одно окно без передачи хода.
 */
const activationGroupIdOf = (unit: Unit): string | null =>
  unit.temporaryActivationGroupId ??
  unit.linkGroupId ??
  unit.coActivationGroupId ??
  null;

const activationGroupOf = (units: Unit[], unit: Unit): Unit[] => {
  const groupId = activationGroupIdOf(unit);
  if (!groupId) return [];
  return units.filter(
    item =>
      item.player === unit.player && activationGroupIdOf(item) === groupId,
  );
};

const activationGroupLabel = (unit: Unit | undefined): string =>
  unit?.coActivationGroupId || unit?.temporaryActivationGroupId
    ? 'Совместная Активация'
    : 'Связанная группа';

/** Союзники, которых карточные правила тянут в общее окно Активации. */
const autoActivationCompanionsFor = (
  state: GameState,
  unit: Unit,
): Unit[] => {
  if (activationGroupIdOf(unit)) return [];
  const ready = deployedUnits(state.units).filter(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      !other.isItem &&
      !other.activated &&
      other.hp > 0 &&
      !other.dead,
  );
  const near = (other: Unit) => unitDistance(unit, other, state.hexsonCenters) <= 1;
  if (hasAbility(unit, 'БОЕВОЙ ВОЖАК')) {
    return ready
      .filter(other => hasKeyword(other, 'ЗУРБАГ') && near(other))
      .slice(0, 3);
  }
  if (hasAbility(unit, 'ТЕНЬ ШАКТАНА')) {
    return ready.filter(other => /ШАКТАН/i.test(other.name) && near(other));
  }
  if (/ШАКТАН/i.test(unit.name)) {
    return ready.filter(
      other => hasAbility(other, 'ТЕНЬ ШАКТАНА') && near(other),
    );
  }
  if (hasAbility(unit, 'ЗА ТОЛЕРО')) {
    const faithAvailable = Object.values(state.faithByDomain[unit.player]).some(
      amount => amount >= 2,
    );
    if (!faithAvailable) return [];
    return ready
      .filter(
        other =>
          hasKeyword(other, 'ПРИОРАТ НАДЕЖДЫ') &&
          hasKeyword(other, 'КАВАЛЕРИСТ') &&
          near(other),
      )
      .slice(0, 2);
  }
  const hadirLevel = (() => {
    const ability = (unit.abilities ?? []).find(candidate =>
      candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ МАНИПУЛЯТОР'),
    );
    if (!ability) return 0;
    const match = ability.name.match(/УР\.?(\d+)|УРОВЕНЬ\s*(\d+)/i);
    return Number(match?.[1] ?? match?.[2] ?? 1);
  })();
  if (hadirLevel > 0) {
    const range = hadirLevel >= 2 ? 3 : 2;
    return ready.filter(
      other =>
        (other.abilities ?? []).some(candidate =>
          candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ КОНТРОЛЕР'),
        ) && unitDistance(unit, other, state.hexsonCenters) <= range,
    );
  }
  return [];
};

/** Союзники, которых «Офицер» может взять в совместную Активацию. */
const officerCandidatesFor = (state: GameState, officer: Unit): Unit[] => {
  const keywords = officerKeywords(officer.abilities);
  if (keywords.length === 0) return [];
  const officerHexson = hexsonOf(officer.position, state.hexsonCenters);
  return deployedUnits(state.units)
    .filter(
      unit =>
        unit.id !== officer.id &&
        unit.player === officer.player &&
        !unit.isItem &&
        !unit.activated &&
        keywords.every(keyword => hasKeyword(unit, keyword)) &&
        hexsonDistance(
          officerHexson,
          hexsonOf(unit.position, state.hexsonCenters),
        ) <= 1,
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
};

/** «М.У.Л.»: особая связка с выбранным Персонажем в конце расстановки. */
const isMulLinkUnit = (unit: Unit): boolean =>
  (unit.abilities ?? []).some(
    ability =>
      /^СВЯЗАННЫЙ/i.test(ability.name.trim()) &&
      /ПЕРСОНАЖ/i.test(ability.name) &&
      /АВТОМАТОН/i.test(ability.name),
  );

const mulLinkCandidatesFor = (state: GameState, mul: Unit): Unit[] =>
  deployedUnits(state.units)
    .filter(
      unit =>
        unit.id !== mul.id &&
        unit.player === mul.player &&
        !unit.isItem &&
        !unit.linkGroupId &&
        hasKeyword(unit, 'Персонаж'),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

const linkedGroupLeader = (units: Unit[], unit: Unit): Unit | undefined =>
  linkedGroupOf(units, unit).find(item => item.linkRole === 'leader');

const linkedGroupMembers = (units: Unit[], unit: Unit): Unit[] =>
  linkedGroupOf(units, unit).filter(item => item.linkRole === 'member');

const pendingLinkedMembers = (units: Unit[], leader: Unit): Unit[] =>
  linkedGroupMembers(units, leader).filter(
    item =>
      item.compositeRole !== 'tail' &&
      !item.deployed &&
      !item.reserve &&
      !item.flankReady &&
      !item.dead &&
      item.hp > 0,
  );

/**
 * Связанные миниатюры, которых игрок обязан выставить следующими.
 * Пока такой список не пуст, остальная армия ждёт: правило связки требует
 * выставить Лидера и всех его спутников подряд, а не «Лидер, потом вся армия».
 */
export const pendingLinkedDeploymentIds = (
  units: Unit[],
  player: PlayerId,
): Set<string> => {
  const ids = new Set<string>();
  for (const item of units) {
    if (
      item.player !== player ||
      item.deployed ||
      item.reserve ||
      item.flankReady ||
      item.ambushReady ||
      item.dead ||
      item.hp <= 0 ||
      item.linkRole !== 'member' ||
      item.compositeRole === 'tail'
    ) {
      continue;
    }
    if (linkedGroupLeader(units, item)?.deployed) ids.add(item.id);
  }
  return ids;
};

/**
 * Ввод группы из Резерва: связанная группа встаёт рядом с Лидером, участники
 * «Совместной Активации» — в свободные места своей Зоны. Каждый участник,
 * пришедший из Резерва, при своей Активации получит на 1 Маркер меньше.
 */
const placeReserveGroupMembers = (args: {
  state: GameState;
  units: Unit[];
  leader: Unit;
  leaderFootprint: ReturnType<typeof footprintAt>;
}): { units: Unit[]; logs: string[]; error: string | null } => {
  const { state, leader, leaderFootprint } = args;
  const groupId = activationGroupIdOf(leader);
  if (!groupId) return { units: args.units, logs: [], error: null };
  const members = activationGroupOf(args.units, leader).filter(
    unit =>
      unit.id !== leader.id &&
      unit.reserve &&
      !unit.dead &&
      unit.hp > 0,
  );
  if (members.length === 0) {
    return { units: args.units, logs: [], error: null };
  }

  const linked = Boolean(leader.linkGroupId);
  let units = args.units;
  const logs: string[] = [];

  for (const member of members) {
    const currentState = { ...state, units };
    const anchors = reservePlacementAnchors(currentState, member);
    const candidate = anchors
      .map(anchor => ({
        anchor,
        footprint: footprintAt(
          member,
          anchor,
          state.hexsonCenters,
          member.orientation,
        ),
      }))
      .filter(({ footprint }) =>
        linked ? minHexDistanceBetween(footprint, leaderFootprint) <= 1 : true,
      )[0];

    if (!candidate) {
      return {
        units: args.units,
        logs: [],
        error:
          `Не удалось ввести группу «${leader.name}» из Резерва: для «${member.name}» ` +
          (linked
            ? 'нет свободного Гекса в пределах 1 Гекса от Лидера.'
            : 'нет свободного Гекса в Зоне Расстановки.'),
      };
    }

    units = units.map(unit =>
      unit.id === member.id
        ? {
            ...unit,
            position: candidate.anchor,
            orientation: candidate.footprint.orientation,
            deployed: true,
            reserve: false,
            reserveActivationPenalty: true,
            timeMarkers: 0,
            activated: false,
          }
        : unit,
    );
    logs.push(
      `«${member.name}» выставлена из Резерва вместе с «${leader.name}» в ${hexKey(candidate.anchor)}.`,
    );
  }

  return { units, logs, error: null };
};

type BoilerKind = 'soup' | 'fish' | 'sausage';

const boilerKindOf = (item: Unit): BoilerKind | null => {
  if (/Суп|Бул-Рагв/i.test(item.name)) return 'soup';
  if (/Рыб/i.test(item.name)) return 'fish';
  if (/Колбас/i.test(item.name)) return 'sausage';
  return null;
};

const isBoilerItem = (item: Unit): boolean =>
  Boolean(item.isItem && boilerKindOf(item));

const isCondenserItem = (item: Unit): boolean =>
  Boolean(
    item.isItem &&
      (/Конденсатор Молн/i.test(item.name) ||
        item.abilities?.some(ability => /УДАР МОЛНИИ/i.test(ability.name))),
  );

/**
 * Действия, которые миниатюры-предметы дают союзникам:
 *  - Котлы — Брумгарам в пределах 3 Гексов;
 *  - Конденсатор — связанной с ним миниатюре.
 */
const itemActionTilesFor = (state: GameState, unit: Unit): ActionTile[] => {
  if (unit.isItem) return [];
  const tiles: ActionTile[] = [];
  for (const item of state.units) {
    if (
      !item.isItem ||
      item.player !== unit.player ||
      !item.deployed ||
      item.dead ||
      item.hp <= 0
    ) {
      continue;
    }
    const distance = minHexDistanceBetween(
      unitFootprint(unit, state.hexsonCenters),
      unitFootprint(item, state.hexsonCenters),
    );
    if (
      isBoilerItem(item) &&
      unit.keywords?.some(keyword => /Брумгар/i.test(keyword)) &&
      distance <= 3
    ) {
      const kind = boilerKindOf(item)!;
      tiles.push({
        id: `item-boiler:${kind}:${item.id}`,
        name: 'Опустошить котёл',
        kind: 'itemAction',
        timeCost: 1,
        range: 0,
        description: `${item.name} · получить Разгул и бросить 1 красный кубик.`,
      });
    }
    if (isCondenserItem(item) && item.boundToUnitId === unit.id) {
      const lightning = item.attackTiles.find(tile =>
        /УДАР МОЛНИИ/i.test(tile.name),
      );
      if (lightning) {
        tiles.push({
          ...lightning,
          id: `item-lightning:${item.id}`,
          description: `${lightning.description ?? ''} · ${item.name}`.trim(),
        });
      }
    }
  }
  return tiles;
};

/** Свободные смежные Гексы для необязательного движения «Опустошения Брюха». */
const bellyEmptyingDestinations = (
  state: GameState,
  unit: Unit,
  units: Unit[],
): HexCoord[] => {
  const occupied = occupiedHexKeys(
    deployedUnits(units).filter(entry => entry.id !== unit.id),
    state.hexsonCenters,
  );
  return hexNeighbors(unit.position).filter(
    hex =>
      inBounds(hex) &&
      !occupied.has(hexKey(hex)) &&
      !isCoverCell(state.terrain, hex) &&
      !state.whirlwinds.some(
        whirlwind => hexKey(whirlwind.position) === hexKey(hex),
      ),
  );
};

/**
 * «Заряженное оружие»: после Атаки союзника рядом с Конденсатором Молний
 * враг становится целью дополнительной электрической атаки.
 */
const resolveChargedWeapon = (
  state: GameState,
  attackerId: string,
  targetId: string,
): { units: Unit[]; stats: Record<PlayerId, PlayerScenarioStats>; logs: string[] } | null => {
  const attacker = state.units.find(unit => unit.id === attackerId);
  const target = state.units.find(unit => unit.id === targetId);
  const activation = state.activation;
  if (
    !attacker ||
    attacker.isItem ||
    attacker.dead ||
    attacker.hp <= 0 ||
    !target ||
    target.dead ||
    target.hp <= 0 ||
    !activation ||
    activation.unitId !== attacker.id ||
    activation.owner !== attacker.player
  ) {
    return null;
  }
  const condenser = state.units.find(item => {
    if (
      !isCondenserItem(item) ||
      item.player !== attacker.player ||
      !item.deployed ||
      item.dead ||
      item.hp <= 0
    ) {
      return false;
    }
    if (item.boundToUnitId === attacker.id) return true;
    return (
      minHexDistanceBetween(
        unitFootprint(attacker, state.hexsonCenters),
        unitFootprint(item, state.hexsonCenters),
      ) <= 1
    );
  });
  if (!condenser) return null;
  const profile =
    condenser.attackTiles.find(tile => /ЗАРЯЖЕННОЕ ОРУЖИЕ/i.test(tile.name)) ??
    ({
      id: `charged-weapon-${condenser.id}`,
      name: 'Заряженное оружие',
      kind: 'rangedAttack',
      timeCost: 0,
      range: 0,
      damage: 2,
      damageType: 'electric',
      pool: { attack: 2, mastery: 0, agility: 0 },
      chain: 'small',
    } satisfies ActionTile);
  const defenseBonus =
    target.defenseBonus +
    statusDefenseBonus(target) +
    typedDefenseBonus(target, profile.damageType) +
    bigMiniatureDefenseBonus(
      target,
      condenser,
      state.terrain,
      state.hexsonCenters,
      smokeCoverHexsons(state),
    );
  const defenseArc = defenseArcFor(target, condenser, state.hexsonCenters);
  const result = resolveAttack(
    {
      action: profile,
      kind: profile.kind === 'meleeAttack' ? 'melee' : 'ranged',
      defenseBonus,
      attackerEffects: condenser.effects,
      defenderEffects: target.effects,
      defenderKeywords: target.keywords,
      defenderWounded: target.hp < target.maxHp,
      defenderStatuses: target.statuses,
      defender: {
        name: target.name,
        size: target.size,
        defensePool: scenarioDefensePool(target, defenseArc),
        meleeAction: target.attackTiles.find(
          tile => tile.kind === 'meleeAttack',
        ),
        maxHp: target.maxHp,
        properties: unitProperties(target),
        ignoreArmorRules: target.ignoreArmorRules,
        ignoreArmorPiercing: target.ignoreArmorPiercing,
        equipmentBonuses: target.equipmentBonuses,
      },
      attackerBonuses: {
        concentration: 0,
        hunger: false,
        nearEtherCrystals: false,
      },
    },
    target.name,
  );
  if (result.damageToDefender <= 0) {
    return {
      units: state.units,
      stats: state.stats,
      logs: [
        `«Заряженное оружие»: «${target.name}» — ${result.summary}`,
      ],
    };
  }
  const applied = damageUnit(
    state,
    target.id,
    result.damageToDefender,
    { killer: condenser },
  );
  const chain = resolveChainFollowUps(
    { ...state, units: applied.units, stats: applied.stats },
    applied.units,
    applied.stats,
    condenser,
    target,
    profile,
    result.damageToDefender > 0,
  );
  return {
    units: chain.units,
    stats: chain.stats,
    logs: [
      `«Заряженное оружие»: «${condenser.name}» атакует «${target.name}» — ${result.summary}`,
      ...applied.logs,
      ...chain.logs,
    ],
  };
};

/** Пул Защиты с учётом артефактов сценария. */
const scenarioDefensePool = (
  unit: Unit,
  arc: DefenseArc = 'front',
): { defense: number; agility: number } => {
  let defense = defenseDiceForArc(unit, arc);
  let agility = unit.defensePool.agility + (unit.defenseAgilityBonus ?? 0);
  if (unit.scenarioArtifact === 'blackStone') defense = 0;
  if (unit.scenarioArtifact === 'livingMetalShield') {
    defense += 1;
    agility += 1;
  }
  if (unit.scenarioArtifact === 'stoneTorgvar') defense += 1;
  return { defense, agility };
};

/** Плитка атаки с учётом артефактов сценария. */
const scenarioActionTile = (unit: Unit, tile: ActionTile): ActionTile => {
  if (unit.scenarioArtifact === 'weaknessRing') {
    return {
      ...tile,
      pool: {
        attack: tile.pool?.attack ?? 1,
        agility: 0,
        mastery: 0,
      },
    };
  }
  if (unit.scenarioArtifact === 'doomBlade' && tile.kind === 'meleeAttack') {
    return {
      ...tile,
      pool: {
        attack: (tile.pool?.attack ?? 1) + 1,
        agility: tile.pool?.agility ?? 0,
        mastery: tile.pool?.mastery ?? 0,
      },
    };
  }
  return tile;
};

/** Свободный смежный якорь для выхода из Глубокой Воды (сдвиг на 1 Гекс/Гексон). */
const deepWaterShiftHex = (state: GameState, unit: Unit): HexCoord | null => {
  const hexsonMover = isHexsonMover(unit.size);
  const occupied = occupiedHexKeys(state.units, state.hexsonCenters, unit.id);
  const candidates = hexsonMover
    ? hexsonNeighbors(unit.position).filter(hex => state.hexsonCenters.has(hexKey(hex)))
    : hexNeighbors(unit.position);
  return (
    candidates.find(hex => {
      if (!inBounds(hex)) return false;
      const footprint = footprintAt(unit, hex, state.hexsonCenters);
      if (!footprint.hexes.every(inBounds)) return false;
      if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) return false;
      if (
        unit.size !== 'huge' &&
        footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
      ) {
        return false;
      }
      const terrain = terrainAt(state.terrain, hex);
      return !terrain || !isHazardTerrain(terrain.type);
    }) ?? null
  );
};

/**
 * Вихрь накрывает Опасный Ландшафт того же Гексона: свойства ландшафта
 * игнорируются, пока плитка Вихря занимает этот Гексон.
 */
const whirlwindCoversHazardAt = (state: GameState, hex: HexCoord): boolean => {
  const center = hexsonOf(hex, state.hexsonCenters);
  return state.whirlwinds.some(
    whirlwind => hexKey(whirlwind.position) === hexKey(center),
  );
};

/** Эффект Опасного Ландшафта с учётом сдвига из Глубокой Воды. */
const applyHazardEffect = (
  state: GameState,
  unit: Unit,
  terrain: TerrainData,
  hazardHex: HexCoord = unit.position,
): { unit: Unit; logs: string[]; died: boolean } => {
  if (isHazardTerrain(terrain.type) && whirlwindCoversHazardAt(state, hazardHex)) {
    return { unit, logs: [], died: false };
  }
  const effect = terrainActivationEffect(unit, terrain);
  let next = effect.unit;
  const logs = [...effect.logs];
  if (!effect.died && effect.shiftFromDeepWater) {
    const shift = deepWaterShiftHex(
      { ...state, units: state.units.map(item => (item.id === unit.id ? next : item)) },
      next,
    );
    if (shift) {
      logs.push(`Глубокая Вода: «${next.name}» перемещается на смежный гекс ${hexKey(shift)}.`);
      next = { ...next, position: shift };
    } else {
      logs.push(`Глубокая Вода: «${next.name}» не может сместиться — все смежные гексы заняты.`);
    }
  }
  return { unit: next, logs, died: effect.died };
};

/** Профили Атак Пламенной Земли и Губительной Топи из правил. */
const hazardAttackProfile = (terrain: TerrainData): ActionTile | null => {
  if (terrain.type === 'flame') {
    return {
      id: 'hazard-flame-attack',
      name: 'Пламенная Земля',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 2,
      damageType: 'fire',
      pool: { attack: 3, mastery: 0, agility: 0 },
      description: 'Пламенная Земля: 3 красных кубика, 2 урона, огонь.',
    };
  }
  if (terrain.type === 'swamp') {
    return {
      id: 'hazard-swamp-attack',
      name: 'Губительная Топь',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 2,
      damageType: 'poison',
      pool: { attack: 2, mastery: 2, agility: 0 },
      description: 'Губительная Топь: 2 красных и 2 чёрных кубика, 2 урона, яд.',
    };
  }
  return null;
};

/** Дополнительная Атака Опасного Ландшафта после наложения Маркера. */
const resolveHazardAttack = (
  state: GameState,
  target: Unit,
  terrain: TerrainData,
  hazardHex: HexCoord = target.position,
): {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  logs: string[];
} | null => {
  const profile = hazardAttackProfile(terrain);
  if (!profile || target.hp <= 0 || target.dead) return null;
  if (isHazardTerrain(terrain.type) && whirlwindCoversHazardAt(state, hazardHex)) {
    return null;
  }
  const defenseArc = defenseArcFor(target, target, state.hexsonCenters);
  const result = resolveAttack(
    {
      action: profile,
      kind: 'melee',
      defenseBonus:
        target.defenseBonus +
        statusDefenseBonus(target) +
        typedDefenseBonus(target, profile.damageType),
      attackerEffects: [],
      defenderEffects: target.effects,
      defenderKeywords: target.keywords,
      defenderWounded: target.hp < target.maxHp,
      defenderStatuses: target.statuses,
      defender: {
        name: target.name,
        size: target.size,
        defensePool: scenarioDefensePool(target, defenseArc),
        meleeAction: target.attackTiles.find(
          tile => tile.kind === 'meleeAttack',
        ),
        maxHp: target.maxHp,
        properties: unitProperties(target),
        ignoreArmorRules: target.ignoreArmorRules,
        ignoreArmorPiercing: target.ignoreArmorPiercing,
        equipmentBonuses: target.equipmentBonuses,
      },
      attackerBonuses: {
        concentration: 0,
        hunger: false,
        nearEtherCrystals: false,
      },
    },
    target.name,
  );
  const logs = [
    `${profile.name}: Атака по «${target.name}» — ${result.summary.replace(/,\s*\+\d+\s+Веры.*$/i, '')}`,
  ];
  if (result.damageToDefender <= 0) {
    return { units: state.units, stats: state.stats, logs };
  }
  const applied = damageUnit(state, target.id, result.damageToDefender);
  return {
    units: applied.units,
    stats: applied.stats,
    logs: [...logs, ...applied.logs],
  };
};

/** Стоимость потерь погибшей миниатюры и её влияние на сценарий. */
const onUnitDeath = (
  state: GameState,
  unit: Unit,
): { units: Unit[]; stats: Record<PlayerId, PlayerScenarioStats>; logs: string[] } => {
  const opponent = otherPlayer(unit.player);
  const logs: string[] = [`«${unit.name}» уничтожена.`];

  // «Составная Миниатюра»: Хвост убирается вместе с телом Линдвурма.
  if (
    hasAbility(unit, 'СОСТАВНАЯ МИНИАТЮРА') ||
    /ЛИНДВУРМ/i.test(unit.name)
  ) {
    useGameStore.setState(current => ({
      scenarioMarkers: current.scenarioMarkers.filter(
        marker => marker.id !== `lindwurm-tail-${unit.id}`,
      ),
    }));
  }

  // «Подрыв Мины»: гибель Кёфера взрывается по всем врагам в 1 Гексе.
  if (hasAbility(unit, 'ПОДРЫВ МИНЫ')) {
    const victims = deployedUnits(state.units).filter(
      enemy =>
        enemy.player !== unit.player &&
        enemy.id !== unit.id &&
        unitDistance(enemy, unit, state.hexsonCenters) <= 1,
    );
    if (victims.length > 0) {
      const ids = new Set(victims.map(enemy => enemy.id));
      state = {
        ...state,
        units: state.units.map(ally =>
          ids.has(ally.id)
            ? {
                ...ally,
                hp: Math.max(0, ally.hp - 3),
                dead: ally.hp - 3 <= 0 ? true : ally.dead,
              }
            : ally,
        ),
      };
      logs.push(
        `«Подрыв Мины»: «${unit.name}» наносит 3 урона всем врагам в пределах 1 Гекса.`,
      );
    }
  }

  // «Возвратить к Не-Жизни»: союзный пехотинец может восстать Возвратившимся.
  if (hasKeyword(unit, 'ЖИВОЙ') && unit.size === 'infantry') {
    const unlifeHolders = deployedUnits(state.units).filter(
      ally =>
        ally.player === unit.player &&
        ally.id !== unit.id &&
        hasAbility(ally, 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ'),
    );
    const returner = unlifeHolders.find(ally => {
      if (ally.unlifeUsedActivation) return false;
      const assistant = deployedUnits(state.units).find(
        other =>
          other.player === ally.player &&
          other.linkGroupId &&
          other.linkGroupId === ally.linkGroupId &&
          hasAbility(other, 'ПОМОЩНИК'),
      );
      return (
        unitDistance(assistant ?? ally, unit, state.hexsonCenters) <= 3
      );
    });
    if (returner) {
      // Одна попытка за текущую Активацию — не за Активацию Некро-Алхимика:
      // смерть может произойти в чужой ход, и отметка сбрасывается в начале
      // любой следующей Активации.
      const usedReturner: Unit = { ...returner, unlifeUsedActivation: true };
      state = {
        ...state,
        units: state.units.map(item =>
          item.id === returner.id ? usedReturner : item,
        ),
      };
      const roll = rollPool({ attack: 1, agility: 0, mastery: 0 });
      if (countAnySuccess(roll) > 0) {
        const returned = makeTransformedUnit(
          summonTemplates.untoten,
          unit,
          unit.position,
        );
        return {
          units: state.units.map(item =>
            item.id === unit.id ? returned : item,
          ),
          stats: state.stats,
          logs: [
            ...logs,
            `«Возвратить к Не-Жизни»: бросок 1 Кубика Атаки — ${describeDice(roll)} — «${unit.name}» становится Возвратившимся Мод.1.`,
          ],
        };
      }
      logs.push(
        `«Возвратить к Не-Жизни»: бросок 1 Кубика Атаки — ${describeDice(roll)} — провал, «${unit.name}» остаётся мёртвым.`,
      );
    } else if (unlifeHolders.length > 0) {
      logs.push(
        unlifeHolders.some(ally => ally.unlifeUsedActivation)
          ? `«Возвратить к Не-Жизни» уже срабатывала в этой Активации — «${unit.name}» не трансформируется.`
          : `«Возвратить к Не-Жизни»: «${unit.name}» вне радиуса 3 Гексов от носителя способности.`,
      );
    }
  }

  // «Вытягивание Жизни»: Кристоф лечится, когда рядом погибает Нежить.
  if (hasKeyword(unit, 'НЕЖИТЬ')) {
    const kristoff = deployedUnits(state.units).find(
      ally =>
        hasAbility(ally, 'ВЫТЯГИВАНИЕ ЖИЗНИ') &&
        unitDistance(ally, unit, state.hexsonCenters) <= 1 &&
        ally.hp > 0,
    );
    if (kristoff) {
      state = {
        ...state,
        units: state.units.map(ally =>
          ally.id === kristoff.id
            ? { ...ally, hp: Math.min(ally.maxHp, ally.hp + 1) }
            : ally,
        ),
      };
      logs.push(
        `«Вытягивание Жизни»: «${kristoff.name}» восстанавливает 1 Жизнь.`,
      );
    }
  }

  // «Благословение Дэа’Мор»: гибель союзного Великого Терновника лечит.
  if (
    unit.player &&
    hasKeyword(unit, 'ВЕЛИКИЙ ТЕРНОВНИК')
  ) {
    const dalHiar = deployedUnits(state.units).find(
      ally =>
        ally.player === unit.player &&
        hasAbility(ally, 'БЛАГОСЛОВЕНИЕ ДЭА’МОР') &&
        unitDistance(ally, unit, state.hexsonCenters) <= 1,
    );
    if (dalHiar) {
      const roll = rollPool({ attack: 3, agility: 0, mastery: 0 });
      const successes = countAnySuccess(roll);
      const healed = Math.min(successes, dalHiar.maxHp - dalHiar.hp);
      const crit = countCriticals(roll) > 0;
      const marker = dalHiar.stateMarkers[0];
      const next: Unit = {
        ...dalHiar,
        hp: dalHiar.hp + healed,
        stateMarkers:
          crit && marker
            ? dalHiar.stateMarkers.filter(item => item !== marker)
            : dalHiar.stateMarkers,
      };
      state = {
        ...state,
        units: state.units.map(ally =>
          ally.id === dalHiar.id ? next : ally,
        ),
      };
      logs.push(
        `«Благословение Дэа’Мор»: ${describeDice(roll)} — восстановлено ${healed} Жизней${
          crit && marker ? ` и снят Маркер «${STATE_MARKER_LABEL[marker]}»` : ''
        }.`,
      );
    }
  }

  const stats: Record<PlayerId, PlayerScenarioStats> = {
    ...state.stats,
    [opponent]: {
      ...state.stats[opponent],
      lossesPoints: state.stats[opponent].lossesPoints + unit.points,
      lieutenantKills:
        state.stats[opponent].lieutenantKills +
        (unit.scenarioRole === 'lieutenant' ? 1 : 0),
      sergeantKills:
        state.stats[opponent].sergeantKills +
        (unit.scenarioRole === 'sergeant' ? 1 : 0),
      targetKills:
        state.stats[opponent].targetKills +
        (unit.scenarioRole === 'huntTarget' ? 1 : 0),
    },
    [unit.player]: {
      ...state.stats[unit.player],
      leaderAlive: unit.isLeader ? false : state.stats[unit.player].leaderAlive,
    },
  };

  let units = state.units;
  let currentStats = stats;

  // «Смертельный Финал»: погибшая миниатюра атакует всех в пределах
  // 1 Гекса профилем из своей карточки — 3 Яда, 2 Кубика Атаки.
  if (hasAbility(unit, 'СМЕРТЕЛЬНЫЙ ФИНАЛ') && !unit.deathFinaleResolved) {
    const finaleTile: ActionTile = {
      id: `${unit.id}-death-finale`,
      name: 'Смертельный Финал',
      kind: 'meleeAttack',
      timeCost: 0,
      range: 1,
      damage: 3,
      damageType: 'physical',
      effectOnCritical: 'poisoned',
      pool: { attack: 2, agility: 0, mastery: 0 },
    };
    const finaleAttacker: Unit = {
      ...unit,
      hp: 0,
      dead: false,
      deathFinaleResolved: true,
    };
    units = units.map(item =>
      item.id === unit.id ? finaleAttacker : item,
    );
    const targets = deployedUnits(units).filter(
      target =>
        target.id !== unit.id &&
        minHexDistanceBetween(
          unitFootprint(unit, state.hexsonCenters),
          unitFootprint(target, state.hexsonCenters),
        ) <= 1,
    );
    logs.push(
      `«${unit.name}» срабатывает «Смертельный Финал»: цель — все в пределах 1 Гекса.`,
    );
    for (const target of targets) {
      const defenseArc = defenseArcFor(
        target,
        finaleAttacker,
        state.hexsonCenters,
      );
      const result = resolveAttack(
        {
          action: finaleTile,
          kind: 'melee',
          attackerEffects: unit.effects,
          defenderEffects: target.effects,
          defenderKeywords: target.keywords,
          defenderWounded: target.hp < target.maxHp,
          defenderStatuses: target.statuses,
          defenseBonus:
            target.defenseBonus +
            statusDefenseBonus(target) +
            typedDefenseBonus(target, finaleTile.damageType) +
            bigMiniatureDefenseBonus(
              target,
              finaleAttacker,
              state.terrain,
              state.hexsonCenters,
              smokeCoverHexsons(state),
            ),
          defender: {
            name: target.name,
            size: target.size,
            defensePool: scenarioDefensePool(target, defenseArc),
            meleeAction: target.attackTiles.find(
              tile => tile.kind === 'meleeAttack',
            ),
            maxHp: target.maxHp,
            properties: unitProperties(target),
            ignoreArmorRules: target.ignoreArmorRules,
            ignoreArmorPiercing: target.ignoreArmorPiercing,
            equipmentBonuses: target.equipmentBonuses,
            technique: target.technique,
            frontArc: defenseArc === 'front',
          },
        },
        target.name,
      );
      if (result.damageToDefender > 0) {
        const applied = damageUnit(
          { ...state, units, stats: currentStats },
          target.id,
          result.damageToDefender,
          {
            killer: unit,
            attackCritical: dealtCriticalDamage(result),
          },
        );
        units = applied.units;
        currentStats = applied.stats;
        logs.push(
          `«Смертельный Финал»: «${target.name}» получает ${result.damageToDefender} урона.`,
          ...applied.logs,
        );
        if (result.stateMarker) {
          const targetNow = units.find(item => item.id === target.id);
          if (targetNow && targetNow.hp > 0) {
            const marker = addStateMarker(
              targetNow,
              result.stateMarker,
              unit.size === 'huge',
            );
            if (marker.applied) {
              units = units.map(item =>
                item.id === target.id ? marker.unit : item,
              );
              logs.push(
                `«Смертельный Финал»: «${target.name}» получает Маркер «${STATE_MARKER_LABEL[result.stateMarker]}».`,
              );
            }
          }
        }
      } else {
        logs.push(
          `«Смертельный Финал»: «${target.name}» не получает урон.`,
        );
      }
    }
  }

  // Потеря Лидера Экспедиции: Тест на Панику у всех оставшихся миниатюр.
  units = units.map(item =>
    item.id === unit.id
      ? {
          ...item,
          hp: 0,
          dead: true,
          diedTurn: state.turn,
          timeMarkers: 0,
          deathFinaleResolved: true,
        }
      : item,
  );

  if (unit.isLeader) {
    logs.push(
      `Лидер Экспедиции ${playerLabel(unit.player)} погиб — все миниатюры проходят Тест на Панику.`,
    );
    const panicPassed = new Set<string>();
    const panicFailures = new Map<string, string>();
    for (const item of units) {
      if (item.player !== unit.player || item.dead || item.hp <= 0) continue;
      if (isPanicImmuneWithAura(item, units, state.hexsonCenters)) {
        logs.push(
          `«${item.name}»: Тест на Панику автоматически пройден (иммунитет к Панике).`,
        );
        panicPassed.add(item.id);
        continue;
      }
      if (hasLeaderGuardAura(item, units, state.hexsonCenters)) {
        logs.push(
          `«${item.name}»: Тест на Панику автоматически пройден («Лидер Гвардии» в пределах 2 Гексонов).`,
        );
        panicPassed.add(item.id);
        continue;
      }
      // «Кровь и Пламя»: Лейтенант, Сержант и союзники в 1 Гексоне
      // от них проходят Тест на Панику автоматически при потере Лидера.
      const commandAura =
        state.scenario === 'bloodAndFlame' &&
        units.some(other => {
          if (
            other.id === item.id ||
            other.player !== item.player ||
            other.hp <= 0 ||
            other.dead ||
            (other.scenarioRole !== 'lieutenant' && other.scenarioRole !== 'sergeant')
          ) {
            return false;
          }
          return (
            minHexsonDistanceBetween(
              unitFootprint(item, state.hexsonCenters),
              unitFootprint(other, state.hexsonCenters),
            ) <= 1
          );
        });
      const championGlove =
        item.keywords?.some(keyword => /Зурбаг/i.test(keyword)) &&
        units.some(other => {
          if (
            other.player !== item.player ||
            other.hp <= 0 ||
            other.dead ||
            !hasEquipmentSlug(other, 'champions_glove')
          ) {
            return false;
          }
          return (
            minHexsonDistanceBetween(
              unitFootprint(item, state.hexsonCenters),
              unitFootprint(other, state.hexsonCenters),
            ) <= 2
          );
        });
      if (commandAura || championGlove) {
        logs.push(
          `«${item.name}»: Тест на Панику автоматически пройден${
            championGlove
              ? ' («Перчатка Чемпиона» в пределах 2 Гексонов)'
              : ' (в 1 Гексоне от Лейтенанта/Сержанта)'
          }.`,
        );
        panicPassed.add(item.id);
        continue;
      }
      const dice = rollPool({
        attack: 0,
        agility: 0,
        mastery: 0,
        defense: panicDefenseDice(item, units, state.hexsonCenters),
      });
      if (countAnySuccess(dice) > 0) {
        logs.push(`«${item.name}»: Тест на Панику → ${describeDice(dice)} — пройден.`);
        panicPassed.add(item.id);
      } else {
        panicFailures.set(item.id, describeDice(dice));
      }
    }

    // «Присутствие Лидера» может спасти Линейную Пехоту даже после
    // собственного броска: важен лишь успешный Тест носителя правила.
    for (const [id, dice] of [...panicFailures]) {
      const item = units.find(unitItem => unitItem.id === id);
      if (!item) continue;
      if (
        isProtectedByPresenceLeader(
          item,
          units,
          state.hexsonCenters,
          panicPassed,
        )
      ) {
        logs.push(
          `«${item.name}»: Тест на Панику → ${dice} — провален, но «Присутствие Лидера» в том же Гексоне считается успешным прохождением.`,
        );
        panicPassed.add(item.id);
        panicFailures.delete(id);
      }
    }

    units = units.map(item => {
      const dice = panicFailures.get(item.id);
      if (!dice) return item;
      logs.push(
        `«${item.name}»: Тест на Панику → ${dice} — провален, Маркер «Паника».`,
      );
      return addStateMarker(item, 'panic').unit;
    });
  }

  // «Живые Врата»: при гибели источника уничтожаются созданные им призывы.
  const dependents = units.filter(
    item =>
      item.hp > 0 &&
      !item.dead &&
      item.summoned?.dependsOnSource === true &&
      item.summoned.sourceUnitId === unit.id,
  );
  if (dependents.length > 0) {
    const dependentIds = new Set(dependents.map(item => item.id));
    units = units.map(item =>
      dependentIds.has(item.id)
        ? {
            ...item,
            hp: 0,
            dead: true,
            diedTurn: state.turn,
            timeMarkers: 0,
            activated: true,
            deathFinaleResolved: true,
          }
        : item,
    );
    logs.push(
      ...dependents.map(
        item =>
          `«${unit.name}» погиб — призванная «${item.name}» уничтожена.`,
      ),
    );
  }

  return { units, stats: currentStats, logs };
};

/** Способность спасения от смерти, доступная миниатюре в этом Ходу. */
const deathSaveAbilityFor = (
  unit: Unit,
  turn: number,
): DeathSaveAbility | null => {
  if (hasAbility(unit, 'ЗОМБИ') && unit.zombieSaveTurn !== turn) return 'zombie';
  if (
    hasAbility(unit, 'СЫВОРОТКА НЕ-ЖИЗНИ') &&
    unit.serumSaveTurn !== turn
  ) {
    return 'serum';
  }
  return null;
};

const hasImprovedSerum = (unit: Unit): boolean =>
  Boolean(
    unit.equipment?.some(
      item => item.slug === 'improved_serum' && !item.discarded,
    ),
  );

const canPlayUnlife = (state: GameState, unit: Unit): boolean =>
  state.godHand[unit.player].some(card => {
    if (card.slug !== 'unlife') return false;
    const cost = reduceDomainCost(
      godCardDomainCost(card),
      hasEquipmentSlug(unit, 'amulet_divine_gaze') ? 1 : 0,
    );
    return canPayDomainCost(unit.player, cost, state.faithByDomain);
  });

/**
 * Бросок «Зомби»/«Сыворотки Не-Жизни» в момент смерти. Успех оставляет
 * миниатюру с 1 Жизнью; провал открывает окно реакции, если у игрока есть
 * «Не-Жизнь» или «Усиленная Сыворотка». Иначе смерть применяется сразу.
 */
const resolveDeathSave = (
  state: GameState,
  units: Unit[],
  unitId: string,
  stats: Record<PlayerId, PlayerScenarioStats>,
  logs: string[],
  suppressDeathSave = false,
): {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  logs: string[];
} => {
  const unit = units.find(item => item.id === unitId);
  if (!unit || unit.dead || unit.pendingDeathSave) {
    return { units, stats, logs };
  }

  const ability = suppressDeathSave
    ? null
    : deathSaveAbilityFor(unit, state.turn);
  if (!ability) {
    const death = onUnitDeath({ ...state, units, stats }, unit);
    return {
      units: death.units,
      stats: death.stats,
      logs: [...logs, ...death.logs],
    };
  }

  const roll = rollPool({ attack: 0, agility: 0, mastery: 0, defense: 1 });
  const criticalOnly = ability === 'serum';
  const success = criticalOnly
    ? countCriticals(roll) > 0
    : countAnySuccess(roll) > 0;
  const abilityName =
    ability === 'zombie' ? 'Зомби' : 'Сыворотка Не-Жизни';
  const turnField =
    ability === 'zombie'
      ? { zombieSaveTurn: state.turn }
      : { serumSaveTurn: state.turn };

  if (success) {
    const survived: Unit = {
      ...unit,
      hp: 1,
      dead: false,
      activated: true,
      ...turnField,
    };
    return {
      units: units.map(item => (item.id === unitId ? survived : item)),
      stats,
      logs: [
        ...logs,
        `«${abilityName}»: ${describeDice(roll)} — «${unit.name}» остаётся с 1 Жизнью и считается активированной.`,
      ],
    };
  }

  const nextLogs = [
    ...logs,
    `«${abilityName}»: ${describeDice(roll)} — провал.`,
  ];
  const reactionAvailable =
    canPlayUnlife(state, unit) ||
    (ability === 'serum' && hasImprovedSerum(unit));

  if (!reactionAvailable) {
    const death = onUnitDeath(
      { ...state, units, stats },
      { ...unit, ...turnField },
    );
    return {
      units: death.units,
      stats: death.stats,
      logs: [...nextLogs, ...death.logs],
    };
  }

  const pending: Unit = {
    ...unit,
    hp: 0,
    dead: false,
    ...turnField,
    pendingDeathSave: { ability, roll },
  };
  return {
    units: units.map(item => (item.id === unitId ? pending : item)),
    stats,
    logs: [
      ...nextLogs,
      `«${unit.name}»: можно разыграть «Не-Жизнь»${
        ability === 'serum' ? ' или сбросить «Усиленную Сыворотку»' : ''
      }, иначе миниатюра погибнет.`,
    ],
  };
};

/** Применяет повреждение к миниатюре и, при необходимости, смерть. */
const damageUnit = (
  state: GameState,
  unitId: string,
  damage: number,
  options: {
    deferDeath?: boolean;
    /** Атакующий для эффектов, зависящих от убийцы. */
    killer?: Unit;
    /** Урон от Критического Успеха Атаки. */
    attackCritical?: boolean;
    /** Урон от Проводника Смерти не запускает Проводник повторно. */
    conduitDamage?: boolean;
    /** Вид урона: учитывается Иммунитет цели. */
    damageType?: DamageType;
  } = {},
): { units: Unit[]; stats: Record<PlayerId, PlayerScenarioStats>; logs: string[] } => {
  const target = state.units.find(unit => unit.id === unitId);
  if (!target || damage <= 0) {
    return { units: state.units, stats: state.stats, logs: [] };
  }

  if (
    options.damageType &&
    isImmuneToSources(unitProperties(target), [options.damageType])
  ) {
    return {
      units: state.units,
      stats: state.stats,
      logs: [
        `«${target.name}»: Иммунитет к виду урона «${options.damageType}» — урон не применён.`,
      ],
    };
  }

  if (damage === 1 && !options.attackCritical && hasWalkingArmor(target)) {
    return {
      units: state.units,
      stats: state.stats,
      logs: [
        `«Ходячая Броня»: «${target.name}» игнорирует 1 урон (не критический).`,
      ],
    };
  }

  if (
    target.hp - damage <= 0 &&
    hasAbility(target, 'АМУЛЕТ ЗАПРЕТНОГО ИМЕНИ')
  ) {
    const seal = deployedUnits(state.units).find(
      ally =>
        ally.player === target.player &&
        ally.id !== target.id &&
        ally.hp > 0 &&
        !ally.dead &&
        hasAbility(ally, 'ПЕЧАТЬ ЗАПРЕТНОГО ИМЕНИ'),
    );
    if (seal) {
      const death = onUnitDeath(
        { ...state, units: state.units },
        seal,
      );
      return {
        units: death.units,
        stats: death.stats,
        logs: [
          `«Печать Запретного Имени»: «${seal.name}» пожертвована; урон по «${target.name}» игнорирован.`,
          ...death.logs,
        ],
      };
    }
  }

  if (damage <= 3 && hasEquipmentSlug(target, 'garkrand_seal')) {
    const ally = state.units.find(
      unit =>
        unit.id !== target.id &&
        unit.player === target.player &&
        unit.hp > 0 &&
        !unit.dead &&
        !hasEquipmentSlug(unit, 'garkrand_seal') &&
        unitDistance(unit, target, state.hexsonCenters) <= 1,
    );
    if (ally) {
      const stateWithoutSeal: GameState = {
        ...state,
        units: state.units.map(unit =>
          unit.id === target.id
            ? {
                ...unit,
                equipment: (unit.equipment ?? []).map(item =>
                  item.slug === 'garkrand_seal'
                    ? { ...item, discarded: true }
                    : item,
                ),
              }
            : unit,
        ),
      };
      const applied = damageUnit(stateWithoutSeal, ally.id, damage);
      return {
        units: applied.units,
        stats: applied.stats,
        logs: [
          `«Печать Сотника»: «${target.name}» сбрасывает печать и переносит ${damage} урона на «${ally.name}».`,
          ...applied.logs,
        ],
      };
    }
  }

  let hp = Math.max(0, target.hp - damage);
  const logs = [`«${target.name}» получает ${damage} урона (Жизни ${hp}/${target.maxHp}).`];

  // «Хадир-айн: Автоиньектор»: реакция на 3+ урона.
  let autoinjectorRemovedMarker: StateMarker | undefined;
  if (damage >= 3 && hasAbility(target, 'ХАДИР-АЙН: АВТОИНЬЕКТОР')) {
    const injection = rollPool({ attack: 0, agility: 0, mastery: 0, defense: 1 });
    const face = injection[0]?.face ?? 'blank';
    const healed = face === 'blank' ? 1 : 2;
    const before = hp;
    hp = Math.min(target.maxHp, hp + healed);
    const marker =
      face === 'success' || face === 'critical'
        ? target.stateMarkers[0]
        : undefined;
    logs.push(
      `«Автоиньектор»: ${describeDice(injection)} — восстановлено ${hp - before} Жизней${
        face === 'critical' ? ' (Критический Успех)' : ''
      }${marker ? `; снят Маркер «${STATE_MARKER_LABEL[marker]}»` : ''}.`,
    );
    autoinjectorRemovedMarker = marker;
  }

  if (hp <= 0 && hasEquipmentSlug(target, 'scions_mask')) {
    const imp = state.units.find(
      unit =>
        unit.id !== target.id &&
        unit.player === target.player &&
        unit.hp > 0 &&
        !unit.dead &&
        (/Имп/i.test(unit.name) ||
          unit.keywords?.some(keyword => /Имп/i.test(keyword))),
    );
    if (imp && unitDistance(imp, target, state.hexsonCenters) <= 3) {
      const death = onUnitDeath(
        { ...state, units: state.units },
        imp,
      );
      return {
        units: death.units.map(unit =>
          unit.id === target.id
            ? {
                ...unit,
                hp: 1,
                dead: false,
                position: imp.position,
              }
            : unit,
        ),
        stats: death.stats,
        logs: [
          ...logs,
          `«Маска Отпрыска»: вместо «${target.name}» погибает «${imp.name}»; носитель занимает его место.`,
          ...death.logs,
        ],
      };
    }
  }

  // «Камень Ноктиис»: если носитель должен умереть, один раз в ход
  // бросается Кубик Защиты; успех оставляет миниатюру с 1 Жизнью.
  if (
    hp <= 0 &&
    target.scenarioArtifact === 'stoneNoktiis' &&
    target.artifactTriggerTurn !== state.turn
  ) {
    const roll = rollPool({ attack: 0, agility: 0, mastery: 0, defense: 1 });
    if (countAnySuccess(roll) > 0) {
      hp = 1;
      const saved: Unit = {
        ...target,
        hp,
        artifactTriggerTurn: state.turn,
      };
      return {
        units: state.units.map(unit => (unit.id === unitId ? saved : unit)),
        stats: state.stats,
        logs: [
          ...logs,
          `Камень Ноктиис: ${describeDice(roll)} — «${target.name}» остаётся с 1 Жизнью.`,
        ],
      };
    }
    logs.push(`Камень Ноктиис: ${describeDice(roll)} — успеха нет.`);
  }

  const damaged: Unit = {
    ...target,
    hp,
    ...(autoinjectorRemovedMarker
      ? {
          stateMarkers: target.stateMarkers.filter(
            item => item !== autoinjectorRemovedMarker,
          ),
        }
      : {}),
  };
  if (hp > 0 && !options.conduitDamage) {
    const level = lifeConduitLevel(target);
    const lost = target.hp - hp;
    if (level > 0 && lost > 0 && !useGameStore.getState().pendingLifeConduit) {
      const allies = deployedUnits(state.units).filter(
        unit =>
          unit.player === target.player &&
          unit.id !== target.id &&
          unit.hp > 0 &&
          !unit.dead &&
          lifeConduitLevel(unit) >= 0 &&
          unitDistance(unit, target, state.hexsonCenters) <= 1,
      );
      if (allies.length > 0) {
        useGameStore.setState({
          pendingLifeConduit: {
            unitId: target.id,
            player: target.player,
            unitName: target.name,
            kind: 'loss',
            amountMax: Math.min(level, lost),
          },
        });
      }
    }
  }
  if (!target.dead && options.killer && !options.conduitDamage) {
    let level = deathConduitLevel(target);
    if (
      level > 0 &&
      hasKeyword(target, 'ДРИАДИНТА') &&
      deployedUnits(state.units).some(
        ally =>
          ally.player === target.player &&
          hasAbility(ally, 'ВОЛНЫ БОЛИ') &&
          unitDistance(ally, target, state.hexsonCenters) <= 2,
      )
    ) {
      level += 1;
    }
    if (level > 0) {
      const chain: Unit[] = [target];
      const queue: Unit[] = [target];
      while (queue.length > 0) {
        const node = queue.shift()!;
        for (const ally of deployedUnits(state.units)) {
          if (
            ally.player !== target.player ||
            chain.some(item => item.id === ally.id) ||
            deathConduitLevel(ally) < 0
          ) {
            continue;
          }
          if (unitDistance(node, ally, state.hexsonCenters) <= 1) {
            chain.push(ally);
            queue.push(ally);
          }
        }
      }
      const victims = deployedUnits(state.units).filter(
        enemy =>
          enemy.player !== target.player &&
          chain.some(
            node => unitDistance(enemy, node, state.hexsonCenters) <= 1,
          ),
      );
      if (
        victims.length > 0 &&
        !useGameStore.getState().pendingDeathConduit
      ) {
        useGameStore.setState({
          pendingDeathConduit: {
            sourceUnitId: target.id,
            player: target.player,
            sourceName: target.name,
            level,
            candidateIds: victims.map(enemy => enemy.id),
          },
        });
      }
    }
  }
  if (
    options.attackCritical &&
    hp > 0 &&
    hasAbility(target, 'УПРАВЛЯЕМЫЙ') &&
    !target.transformed
  ) {
    const roll = rollPool({ attack: 0, agility: 2, mastery: 0 });
    if (countAnySuccess(roll) === 0) {
      const guardian = makeTransformedUnit(
        summonTemplates.thicketGuardian,
        target,
        target.position,
        { hp, keepMarkers: true },
      );
      return {
        units: state.units.map(unit =>
          unit.id === unitId ? guardian : unit,
        ),
        stats: state.stats,
        logs: [
          ...logs,
          `«Управляемый»: ${describeDice(roll)} — «${target.name}» трансформируется в Обезумевшего Стража Чащи, сохраняя Жизни и Маркеры.`,
        ],
      };
    }
    logs.push(
      `«Управляемый»: ${describeDice(roll)} — трансформации удалось избежать.`,
    );
  }

  if (hp > 0) {
    return {
      units: state.units.map(unit => (unit.id === unitId ? damaged : unit)),
      stats: state.stats,
      logs,
    };
  }

  // «Семена Смерти»: пехотный враг, убитый критическим уроном, становится
  // союзным Альрауном, Семя Терновника, вместо обычной смерти.
  if (
    options.killer &&
    options.attackCritical &&
    target.size === 'infantry' &&
    target.player !== options.killer.player &&
    !target.transformed &&
    (hasAbility(options.killer, 'СЕМЕНА СМЕРТИ') ||
      hasEquipmentSlug(options.killer, 'thorny_mace'))
  ) {
    const transformed: Unit = {
      ...makeSummonedUnit(
        summonTemplates.thornling,
        options.killer.player,
        target.position,
        'Альраун, Семя Терновника',
        {
          kind: 'seeds_of_death',
          sourceUnitId: options.killer.id,
          sourceName: options.killer.name,
        },
      ),
      orientation: target.orientation,
      transformed: true,
    };
    return {
      units: state.units.map(unit =>
        unit.id === unitId ? transformed : unit,
      ),
      stats: state.stats,
      logs: [
        ...logs,
        `«${target.name}» убит критическим уроном и трансформируется в «Альраун, Семя Терновника» под контролем ${playerLabel(options.killer.player)}.`,
      ],
    };
  }

  // «Пилотируемый»: вместо смерти появляется Пилот-инженер или Глашатай.
  if (hasAbility(target, 'ПИЛОТИРУЕМЫЙ') && !target.transformed) {
    const pilotAbility = (target.abilities ?? []).find(ability =>
      /ПИЛОТИРУЕМЫЙ/i.test(ability.name),
    );
    const isHerald = /Глашата/i.test(pilotAbility?.text ?? '');
    const template = isHerald
      ? summonTemplates.heraldOfPrelats
      : summonTemplates.pilot;
    const roll = rollPool({ attack: 5, agility: 0, mastery: 0 });
    const hits = countAnySuccess(roll);
    const transformedHp = 5 - hits;
    if (transformedHp <= 0) {
      return {
        units: state.units.filter(unit => unit.id !== unitId),
        stats: state.stats,
        logs: [
          ...logs,
          `«Пилотируемый»: «${target.name}» уничтожен; ${describeDice(roll)} — ${hits} успехов, «${template.name}» погибает.`,
        ],
      };
    }
    const pilot = makeTransformedUnit(
      template,
      target,
      target.position,
      { hp: transformedHp },
    );
    return {
      units: state.units.map(unit => (unit.id === unitId ? pilot : unit)),
      stats: state.stats,
      logs: [
        ...logs,
        `«Пилотируемый»: «${target.name}» уничтожен; ${describeDice(roll)} — «${template.name}» появляется с ${transformedHp} Жизнями.`,
      ],
    };
  }

  // «Трансформация: Келлантра, Ярость Леса»: избыточный урон пропадает.
  if (
    hasAbility(target, 'ТРАНСФОРМАЦИЯ: КЕЛЛАНТРА, ЯРОСТЬ ЛЕСА') &&
    !target.transformed
  ) {
    const kellantra = makeTransformedUnit(
      summonTemplates.kellantra,
      target,
      target.position,
    );
    return {
      units: state.units.map(unit =>
        unit.id === unitId ? kellantra : unit,
      ),
      stats: state.stats,
      logs: [
        ...logs,
        `«Трансформация»: «${target.name}» становится Келлантрой, Яростью Леса.`,
      ],
    };
  }

  // «Несущий Жизнь»: критически убитый пехотный враг становится Альрауном.
  if (
    options.killer &&
    options.attackCritical &&
    target.size === 'infantry' &&
    target.player !== options.killer.player &&
    !target.transformed &&
    hasAbility(options.killer, 'НЕСУЩИЙ ЖИЗНЬ')
  ) {
    const alraune = {
      ...makeSummonedUnit(
        summonTemplates.alraune,
        options.killer.player,
        target.position,
        'Альраун, Семя Аэнта',
        {
          kind: 'life_bringer',
          sourceUnitId: options.killer.id,
          sourceName: options.killer.name,
        },
      ),
      orientation: target.orientation,
      transformed: true,
    };
    return {
      units: state.units.map(unit =>
        unit.id === unitId ? alraune : unit,
      ),
      stats: state.stats,
      logs: [
        ...logs,
        `«Несущий Жизнь»: «${target.name}» становится Альрауном под контролем ${playerLabel(options.killer.player)}.`,
      ],
    };
  }

  if (options.deferDeath) {
    return {
      units: state.units.map(unit =>
        unit.id === unitId ? { ...damaged, hp: 0, dead: false } : unit,
      ),
      stats: state.stats,
      logs,
    };
  }

  return resolveDeathSave(
    state,
    state.units.map(unit => (unit.id === unitId ? damaged : unit)),
    unitId,
    state.stats,
    logs,
    Boolean(options.killer && hasAbility(options.killer, 'КРЕПКИЕ ЧЕЛЮСТИ')),
  );
};

/**
 * «Взмах Хвоста»: перед тем как Хвост покидает Гексон, он атакует всех
 * врагов вокруг себя. Профиль карточки: Круговая атака, 2 Кубика Атаки
 * и 1 Мастерство, 3 урона, яд.
 */
const tailSweep = (
  state: GameState,
  tail: Unit,
): { units: Unit[]; stats: Record<PlayerId, PlayerScenarioStats>; logs: string[] } | null => {
  if (!hasAbility(tail, 'ВЗМАХ ХВОСТА')) return null;
  const tailFootprint = unitFootprint(tail, state.hexsonCenters);
  const enemies = deployedUnits(state.units).filter(enemy => {
    if (enemy.player === tail.player) return false;
    return (
      minHexDistanceBetween(
        tailFootprint,
        unitFootprint(enemy, state.hexsonCenters),
      ) <= 1
    );
  });
  if (enemies.length === 0) return null;
  let units = state.units;
  let stats = state.stats;
  const logs: string[] = [];
  for (const enemy of enemies) {
    const attack = rollPool({ attack: 2, mastery: 1, agility: 0 });
    const defense = rollPool({
      attack: 0,
      mastery: 0,
      defense: enemy.defensePool.defense,
      agility: enemy.defensePool.agility,
    });
    const hits = Math.max(0, countAnySuccess(attack) - countAnySuccess(defense));
    if (hits <= 0) {
      logs.push(`«Взмах Хвоста»: «${enemy.name}» отбивает атаку.`);
      continue;
    }
    const result = damageUnit(
      { ...state, units, stats },
      enemy.id,
      hits * 3,
      { damageType: 'poison' },
    );
    units = result.units;
    stats = result.stats;
    logs.push(
      ...result.logs,
      `«Взмах Хвоста»: «${enemy.name}» получает ${hits * 3} урона (яд).`,
    );
  }
  return { units, stats, logs };
};

/**
 * «Ядовитое облако»: размещает маркер в Гексоне цели и сразу применяет
 * эффект ко всем миниатюрам в этом Гексоне.
 */
const applyPoisonCloud = (
  state: GameState,
  units: Unit[],
  stats: Record<PlayerId, PlayerScenarioStats>,
  attacker: Unit,
  target: Unit,
  level: 1 | 2,
): {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  poisonClouds: PoisonCloud[];
  logs: string[];
} => {
  const center = hexsonOf(target.position, state.hexsonCenters);
  const centerKey = hexKey(center);
  const previous = state.poisonClouds.find(
    cloud => hexKey(cloud.position) === centerKey,
  );
  const poisonClouds: PoisonCloud[] = [
    ...state.poisonClouds.filter(
      cloud => hexKey(cloud.position) !== centerKey,
    ),
    {
      id: previous?.id ?? `poison-cloud-${centerKey}-${state.turn}`,
      position: center,
      level,
      owner: attacker.player,
      sourceUnitId: attacker.id,
      createdTurn: state.turn,
    },
  ];
  const logs = [
    `«${attacker.name}»: «Ядовитое Облако» Ур.${level} накрыло Гексон ${centerKey}.`,
    'Гексон с Ядовитым Облаком — Зона Плохой Видимости, но не Укрытие.',
  ];
  const affectedIds = deployedUnits(units)
    .filter(
      mini =>
        !mini.isItem &&
        unitFootprint(mini, state.hexsonCenters).hexsons.some(
          hexson => hexKey(hexson) === centerKey,
        ),
    )
    .map(mini => mini.id);
  let nextUnits = units;
  let nextStats = stats;
  for (const unitId of affectedIds) {
    const current = nextUnits.find(unit => unit.id === unitId);
    if (!current || current.hp <= 0 || current.dead || current.isItem) continue;
    if (hasAbility(current, 'ЗАЩИТНАЯ МАСКА')) {
      logs.push(`«${current.name}»: «Защитная Маска» игнорирует Ядовитое Облако.`);
      continue;
    }
    const damaged = damageUnit(
      { ...state, units: nextUnits, stats: nextStats },
      unitId,
      level,
      { deferDeath: true, killer: attacker },
    );
    nextUnits = damaged.units;
    nextStats = damaged.stats;
    logs.push(...damaged.logs);
    const after = nextUnits.find(unit => unit.id === unitId);
    if (!after || after.hp <= 0 || after.dead) continue;
    const marked = addStateMarker(
      after,
      'poisoned',
      attacker.size === 'huge',
    );
    nextUnits = nextUnits.map(unit =>
      unit.id === unitId ? marked.unit : unit,
    );
    if (marked.applied) {
      logs.push(`«${after.name}» получает Маркер «Отравление» от Ядовитого Облака.`);
    } else if (marked.reason) {
      logs.push(marked.reason);
    }
  }
  return { units: nextUnits, stats: nextStats, poisonClouds, logs };
};

/**
 * «Дымовой заряд»: жетон ставится в выбранный Гекс в пределах дальности.
 * Гексон с жетоном даёт Укрытие и Плохую Видимость до начала Фазы V.
 */
const placeSmokeCharge = (
  state: GameState,
  attacker: Unit,
  position: HexCoord,
): { smokeCharges: SmokeCharge[]; logs: string[] } => {
  const key = hexKey(position);
  const previous = state.smokeCharges.find(
    charge => hexKey(charge.position) === key,
  );
  return {
    smokeCharges: [
      ...state.smokeCharges.filter(
        charge => hexKey(charge.position) !== key,
      ),
      {
        id: previous?.id ?? `smoke-charge-${key}-${state.turn}`,
        position,
        owner: attacker.player,
        sourceUnitId: attacker.id,
        createdTurn: state.turn,
      },
    ],
    logs: [
      `«${attacker.name}»: «Дымовой заряд» накрыл Гекс ${key}.`,
    ],
  };
};

/** Все Гексы в пределах дальности атаки — для выбора «Дымового заряда». */
const smokeChargeCandidates = (
  state: GameState,
  attacker: Unit,
  range: number,
): HexCoord[] => {
  const footprint = unitFootprint(attacker, state.hexsonCenters);
  const centers = [...footprint.hexsons];
  return state.grid.filter(hex => {
    const center = hexsonOf(hex, state.hexsonCenters);
    return centers.some(item => hexsonDistance(item, center) <= range);
  });
};

/** Был ли в итоговом уроне Критический Успех Атаки. */
const dealtCriticalDamage = (result: AttackResult): boolean =>
  result.remainingAttack.some(
    die => die.type === 'attack' && die.face === 'critical',
  );

type EndTurnScenarioResult = {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  scenarioMarkers: ScenarioMarker[];
  logs: Array<{ text: string; step?: string }>;
};

/**
 * Сценарные правила Фазы VI: Доминация, Саботаж, Смертоносный Туман
 * и ход Эфирной Нежити. Возвращает изменения до перехода к следующему ходу.
 */
const applyEndTurnScenarioRules = (state: GameState): EndTurnScenarioResult => {
  let units = state.units;
  let stats = state.stats;
  let markers = state.scenarioMarkers;
  const logs: Array<{ text: string; step?: string }> = [];

  const applyDamage = (unitId: string, amount: number, label: string): void => {
    const target = units.find(unit => unit.id === unitId);
    if (!target || target.hp <= 0 || target.dead) return;
    const result = damageUnit({ ...state, units, stats }, unitId, amount);
    units = result.units;
    stats = result.stats;
    logs.push(...result.logs.map(text => ({ text: `${label}: ${text}`, step: 'Фаза VI' })));
  };

  if (state.scenario === 'domination') {
    const before = markers.map(marker => `${marker.id}:${marker.owner ?? 'neutral'}`).join('|');
    markers = updateDominationMarkers(markers, units, state.hexsonCenters);
    const after = markers.map(marker => `${marker.id}:${marker.owner ?? 'neutral'}`).join('|');
    if (before !== after) {
      logs.push({ text: 'Доминация: маркеры перешли под контроль игроков, чьи миниатюры остались в их Гексонах.', step: 'Фаза VI' });
    }
    if ([2, 4, 6].includes(state.turn)) {
      const player1Points = markers.filter(
        marker => marker.kind === 'common' && marker.owner === 'player1',
      ).length;
      const player2Points = markers.filter(
        marker => marker.kind === 'common' && marker.owner === 'player2',
      ).length;
      stats = {
        ...stats,
        player1: {
          ...stats.player1,
          dominationPoints: stats.player1.dominationPoints + player1Points,
        },
        player2: {
          ...stats.player2,
          dominationPoints: stats.player2.dominationPoints + player2Points,
        },
      };
      logs.push({
        text: `Доминация, конец хода ${state.turn}: Игрок 1 +${player1Points} ПО, Игрок 2 +${player2Points} ПО.`,
        step: 'Фаза VI',
      });
    }
  }

  if (state.scenario === 'sabotage') {
    for (const marker of [...markers]) {
      if (marker.kind !== 'common' || !marker.homeOwner) continue;
      const markerCenter = hexsonOf(marker.position, state.hexsonCenters);
      const markerHexson = hexKey(markerCenter);
      const charges = markers.filter(
        item =>
          item.isCharge &&
          hexKey(hexsonOf(item.position, state.hexsonCenters)) === markerHexson,
      );
      if (charges.length === 0) continue;

      const destroyers = new Set(
        charges
          .map(charge => charge.owner)
          .filter((owner): owner is PlayerId => owner !== null),
      );
      for (const destroyer of destroyers) {
        const beneficiary =
          destroyer === marker.homeOwner ? otherPlayer(marker.homeOwner) : destroyer;
        stats = {
          ...stats,
          [beneficiary]: {
            ...stats[beneficiary],
            enemyMarkersDestroyed: stats[beneficiary].enemyMarkersDestroyed + 1,
          },
        };
      }
      markers = markers.filter(
        item =>
          item.id !== marker.id &&
          !(
            item.isCharge &&
            hexKey(hexsonOf(item.position, state.hexsonCenters)) === markerHexson
          ),
      );

      const stateMarker =
        STATE_MARKER_ORDER[Math.floor(Math.random() * STATE_MARKER_ORDER.length)] ??
        'burning';
      const damageType: Record<StateMarker, string> = {
        burning: 'Огненный',
        slowed: 'Холод',
        poisoned: 'Ядовитый',
        stunned: 'Электрический',
        bleeding: 'Физический',
        panic: 'Ментальный',
        discharged: 'Электрический',
      };
      const affected = deployedUnits(units).filter(
        unit =>
          hexDistance(
            hexsonOf(unit.position, state.hexsonCenters),
            markerCenter,
          ) <= 1,
      );
      for (const unit of affected) {
        const inCenter =
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === markerHexson;
        if (inCenter) {
          const marked = addStateMarker(unit, stateMarker);
          units = units.map(item => (item.id === unit.id ? marked.unit : item));
          if (marked.applied) {
            logs.push({
              text: `Саботаж: «${unit.name}» получает Маркер «${STATE_MARKER_LABEL[stateMarker]}».`,
              step: 'Фаза VI',
            });
          }
        }
        applyDamage(unit.id, 2, `Саботаж (${damageType[stateMarker]} урон)`);
      }
      logs.push({
        text: `Саботаж: заряд уничтожил маркер Игрока ${marker.homeOwner === 'player1' ? '1' : '2'} в Гексоне ${markerHexson}; задето миниатюр: ${affected.length}.`,
        step: 'Фаза VI',
      });
    }
  }

  if (state.scenario === 'embraceOfDeath' && state.turn >= 2) {
    const threshold = state.turn <= 3 ? 1 : state.turn <= 5 ? 2 : 3;
    const ys = state.grid.map(hex => hexToPixel(hex).y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    let affected = 0;
    for (const unit of deployedUnits(units)) {
      const y = hexToPixel(unit.position).y;
      const edgeDistance = Math.min(y - minY, maxY - y) / (HEX_SIZE * 1.5);
      if (edgeDistance > threshold) continue;
      const marked = addStateMarker(unit, 'poisoned');
      units = units.map(item => (item.id === unit.id ? marked.unit : item));
      affected += 1;
      applyDamage(unit.id, 2, 'Смертоносный Туман (Ядовитый урон)');
    }
    logs.push({
      text: `Смертоносный Туман: конец хода ${state.turn}, зона ${threshold} Гекс. от длинных краёв, задето миниатюр: ${affected}.`,
      step: 'Фаза VI',
    });
  }

  if (state.scenario === 'embraceOfDeath') {
    const undead = markers.find(marker => marker.kind === 'undead' && (marker.hp ?? 0) > 0);
    const targets = deployedUnits(units);
    if (undead && targets.length > 0) {
      const nearest = [...targets].sort(
        (a, b) => hexDistance(undead.position, a.position) - hexDistance(undead.position, b.position),
      )[0];
      let position = undead.position;
      for (let stepIndex = 0; stepIndex < 4; stepIndex++) {
        const options = hexNeighbors(position).filter(inBounds);
        if (options.length === 0) break;
        const bestDistance = Math.min(
          ...options.map(option => hexDistance(option, nearest.position)),
        );
        const best = options.filter(
          option => hexDistance(option, nearest.position) === bestDistance,
        );
        const next = best[Math.floor(Math.random() * best.length)];
        if (hexDistance(next, nearest.position) >= hexDistance(position, nearest.position)) {
          break;
        }
        position = next;
      }
      markers = markers.map(marker =>
        marker.id === undead.id ? { ...marker, position } : marker,
      );
      if (hexDistance(position, undead.position) > 0) {
        logs.push({
          text: `Эфирная Нежить перемещается к «${nearest.name}»: ${hexKey(undead.position)} → ${hexKey(position)}.`,
          step: 'Фаза VI',
        });
      }
      const targetFootprint = unitFootprint(nearest, state.hexsonCenters);
      if (targetFootprint.hexes.some(hex => hexDistance(hex, position) <= 1)) {
        const attackDice = rollPool({ attack: 3, agility: 2, mastery: 1 });
        const nearestDefense = scenarioDefensePool(nearest);
        const defenseDice = rollPool({
          attack: 0,
          agility: nearestDefense.agility,
          mastery: 0,
          defense: nearestDefense.defense,
        });
        const attackSuccesses = attackDice.filter(
          die => (die.type === 'attack' || die.type === 'mastery') && die.face !== 'blank',
        ).length;
        const defenseSuccesses = defenseDice.filter(
          die => (die.type === 'defense' || die.type === 'agility') && die.face !== 'blank',
        ).length;
        const damage = Math.max(0, attackSuccesses - defenseSuccesses) * 2;
        logs.push({
          text: `Эфирная Нежить атакует «${nearest.name}»: 3 Кубика Атаки → ${describeDice(attackDice)}; защита → ${describeDice(defenseDice)}; ${damage} урона.`,
          step: 'Фаза VI',
        });
        if (damage > 0) applyDamage(nearest.id, damage, 'Удар Когтями');
      }
    }
  }

  return { units, stats, scenarioMarkers: markers, logs };
};

/** Применяет Маркеры и Статусы, полученные из эффектов атаки. */
const applyCombatEffectConditions = (
  units: Unit[],
  targetId: string,
  markers: StateMarker[],
  statuses: MiniStatus[],
  sourceLabel: string,
): { units: Unit[]; logs: string[] } => {
  let current = units;
  const logs: string[] = [];

  for (const marker of markers) {
    const target = current.find(unit => unit.id === targetId);
    if (!target || target.hp <= 0 || target.dead) break;
    if (marker === 'bleeding' && target.scenarioArtifact === 'stoneTorgvar') {
      logs.push(`«${target.name}» не получает Маркер «Кровотечение» (Камень Торгвара).`);
      continue;
    }
    const applied = addStateMarker(target, marker);
    if (applied.applied) {
      current = current.map(unit => (unit.id === targetId ? applied.unit : unit));
      logs.push(`«${target.name}» получает Маркер «${marker}» от эффекта (${sourceLabel}).`);
    } else if (applied.reason) {
      logs.push(applied.reason);
    }
  }

  for (const status of statuses) {
    const target = current.find(unit => unit.id === targetId);
    if (!target || target.hp <= 0 || target.dead) break;
    const gained = gainStatus(target, status);
    current = current.map(unit => (unit.id === targetId ? gained.unit : unit));
    logs.push(gained.log);
  }

  return { units: current, logs };
};

/** Применяет эффекты начала/конца Активации к самой Миниатюре. */
const applyActivationEffectWindow = (
  unit: Unit,
  trigger: 'activationStart' | 'activationEnd',
): { unit: Unit; logs: string[] } => {
  const operations = effectOperationsFor(unit.effects, { trigger });
  if (operations.length === 0) return { unit, logs: [] };

  let current = unit;
  const logs: string[] = [];
  const heal = healAmountFromOperations(operations);
  if (heal > 0) {
    const healed = Math.min(heal, current.maxHp - current.hp);
    current = { ...current, hp: current.hp + healed };
    queueLifeConduitHeal(current, healed);
    logs.push(`Эффект Активации лечит ${healed} Жизней (${current.hp}/${current.maxHp}).`);
  }
  for (const marker of markersFromOperations(operations)) {
    const applied = addStateMarker(current, marker);
    if (applied.applied) {
      current = applied.unit;
      logs.push(`Эффект Активации накладывает Маркер «${marker}».`);
    } else if (applied.reason) {
      logs.push(applied.reason);
    }
  }
  for (const status of statusesFromOperations(operations)) {
    const gained = gainStatus(current, status);
    current = gained.unit;
    logs.push(gained.log);
  }
  return { unit: current, logs };
};

/** Все миниатюры одной из сторон убиты — партия переходит к завершению. */
const isSideWiped = (units: Unit[]): boolean =>
  (['player1', 'player2'] as PlayerId[]).some(
    player =>
      !units.some(
        unit =>
          unit.player === player &&
          !unit.isItem &&
          (unit.hp > 0 || Boolean(unit.pendingDeathSave)) &&
          !unit.dead,
      ),
  );

/** Есть миниатюры, ожидающие реакции на проваленный бросок спасения. */
const hasPendingDeathSaves = (state: GameState): boolean =>
  state.units.some(unit => Boolean(unit.pendingDeathSave) && !unit.dead);

/**
 * Снимок состояния до применения эффектов начала Активации.
 * Позволяет отменить ошибочно выбранную миниатюру, пока не сделано
 * ни одного Действия, и начать Активацию другой миниатюры с чистого листа.
 */
let activationStartSnapshot: GameState | null = null;
let activationStartUnitId: string | null = null;
let etherealCopyReturn: {
  copyId: string;
  activation: ActivationState | null;
  activeUnitId: string | null;
  currentPlayer: PlayerId;
  pendingActivationGroupId: string | null;
} | null = null;

/** Можно ли ещё сменить активную миниатюру без потери Действий. */
const canSwitchActivation = (state: GameState): boolean => {
  const activation = state.activation;
  if (!activation) return false;
  if (
    activation.usage.actionIds.length > 0 ||
    activation.usage.attackUsed ||
    activation.usage.timeSpent > 0
  ) {
    return false;
  }
  if (
    activation.selectedActionId ||
    activation.selectedTargetId ||
    activation.targetIds.length > 0 ||
    activation.reachable.length > 0 ||
    activation.counterOptions.length > 0 ||
    activation.pendingCounters.length > 0 ||
    activation.overload ||
    activation.forcedAction
  ) {
    return false;
  }
  if (
    activation.controller &&
    activation.owner &&
    activation.controller !== activation.owner
  ) {
    return false;
  }
  if (
    state.pendingActionRoll ||
    state.pendingAttack ||
    state.pendingAttackStage ||
    state.pendingStep11 ||
    state.pendingWhirlwindDomain ||
    state.pendingFaithAction ||
    state.pendingSurface ||
    state.pendingFaithChoices.length > 0 ||
    state.pendingSealFaith ||
    state.pendingPotion ||
    state.pendingLifeConduit ||
    state.pendingDeathConduit ||
    state.pendingForetell ||
    state.pendingSpoilage ||
    state.pendingFeast ||
    state.pendingTakeItem ||
    Boolean(state.pendingRampageCancel?.length) ||
    state.pendingBellyEmptying ||
    state.pendingAbilityChoice ||
    state.pendingGodCard ||
    state.ethereal.context ||
    state.ethereal.draws.length > 0 ||
    state.ethereal.resolving ||
    state.selectionStack.length > 0 ||
    hasPendingDeathSaves(state)
  ) {
    return false;
  }
  return true;
};

/** Миниатюра выбыла из игры (с учётом отложенного окна спасения). */
const isUnitDead = (unit: Unit | undefined): boolean =>
  !unit || Boolean(unit.dead) || (unit.hp <= 0 && !unit.pendingDeathSave);

/**
 * Контекст атаки для разрешения и для предварительного показа пула кубиков.
 * Должен собираться одинаково в обоих случаях, иначе тултип разойдётся с броском.
 */
const buildAttackContextFor = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
  options: { evasion?: boolean; reaction?: boolean } = {},
): {
  context: AttackContext;
  poorVisibility: boolean;
  fearBlocks: boolean;
  noDamage: boolean;
} => {
  const poorVisibility =
    !hasOculars(attacker) &&
    (unitInPoorVisibilityZone(state, attacker) ||
      unitInPoorVisibilityZone(state, target));
  const nearEtherCrystals =
    state.terrain.get(hexKey(attacker.position))?.type === 'etherCrystals' ||
    hexNeighbors(attacker.position).some(
      hex => state.terrain.get(hexKey(hex))?.type === 'etherCrystals',
    );
  const rangedTarget = tile.kind === 'rangedAttack';
  const defenseBonus =
    target.defenseBonus +
    statusDefenseBonus(target) +
    typedDefenseBonus(target, tile.damageType) +
    bigMiniatureDefenseBonus(
      target,
      attacker,
      state.terrain,
      state.hexsonCenters,
      smokeCoverHexsons(state),
    ) +
    (rangedTarget
      ? defensiveLinkBonus(target, state.units, state.hexsonCenters) +
        (hasDustShield(target) ? 2 : 0)
      : 0) +
    (tile.kind === 'meleeAttack' &&
    attacker.maxHp <= 3 &&
    hasSmallTargetDefense(target)
      ? 1
      : 0);
  const defenseArc = defenseArcFor(target, attacker, state.hexsonCenters);
  const meleeTile = target.attackTiles.find(
    item => item.kind === 'meleeAttack',
  );
  const noDamage = Boolean(tile.noDamageAttack);
  const crushing =
    !noDamage &&
    !target.ignoreArmorRules &&
    (tile.damage ?? 0) >= target.maxHp;
  const fullEvasion =
    !noDamage &&
    rangedTarget &&
    hasAbility(target, 'МОЛНИЕНОСНЫЕ РЕФЛЕКСЫ');
  const evasion =
    !noDamage && (Boolean(options.evasion) || crushing || fullEvasion);
  const fearBlocks = blocksConcentration(target, attacker);
  const overload =
    !options.reaction &&
    state.activation?.overload &&
    tile.kind === 'meleeAttack'
      ? overloadProfile(attacker)
      : null;
  const attackerBallad = inspiringBalladBonus(
    attacker,
    state.units,
    state.hexsonCenters,
  );
  const defenderBallad = inspiringBalladBonus(
    target,
    state.units,
    state.hexsonCenters,
  );
  const partnerReroll = partnerRerollFor(
    attacker,
    state.units,
    state.hexsonCenters,
  );
  const beastReroll = beastTongueRerollFor(target, attacker);
  const attackingLink = attackingLinkBonus(
    attacker,
    state.units,
    state.hexsonCenters,
  );
  const ordaBonus = zurbagOrdaBonus(
    attacker,
    target,
    state.units,
    state.hexsonCenters,
  );
  const vendettaBonus =
    (hasAbility(attacker, 'ЗАКЛЯТЫЙ ВРАГ: УБИЙЦА СЕСТРЫ') &&
    state.vendettaKillerIds?.sister === target.id
      ? 1
      : 0) +
    (hasAbility(attacker, 'ЗАКЛЯТЫЙ ВРАГ: УБИЙЦА БРАТА') &&
    state.vendettaKillerIds?.brother === target.id
      ? 1
      : 0);
  const charging =
    Boolean(tile.charge) &&
    Boolean(state.activation?.usage.actionIds.includes('run'));
  const chargeBonus = charging ? tile.charge : undefined;
  const chargeAura =
    charging && tile.charge
      ? chargeAuraBonus(attacker, state.units, state.hexsonCenters)
      : 0;
  const mirage = miragePenaltyFor(target, {
    area: Boolean(tile.area),
    multi: Boolean(tile.chain || tile.circular),
  });
  const blurredTarget =
    rangedTarget &&
    hasAbility(target, 'РАЗМЫТЫЙ ОБЛИК') &&
    !isThreatDetected(target, state.units, state.hexsonCenters);
  const conquerorRed =
    hasAbility(attacker, 'МЫ-ПОКОРИТЕЛИ!') &&
    !attacker.weConquerorsRedUsed &&
    (state.crystals[attacker.player] ?? 0) > 0;
  const conquerorWhite =
    hasAbility(target, 'МЫ-ПОКОРИТЕЛИ!') &&
    !target.weConquerorsWhiteUsed &&
    (state.crystals[target.player] ?? 0) > 0;

  return {
    context: {
      action: tile,
      kind:
        tile.kind === 'meleeAttack' || tile.kind === 'counterAttack'
          ? 'melee'
          : 'ranged',
      evasion,
      fullEvasion,
      noDefense: noDamage,
      suppressMasteryAgility: mirage.suppress,
      masteryPenalty: mirage.mastery,
      agilityPenalty: mirage.agility,
      suppressAttackerFaith: faithCritSuppressed(
        attacker,
        state.units,
        state.hexsonCenters,
      ),
      suppressDefenderFaith: faithCritSuppressed(
        target,
        state.units,
        state.hexsonCenters,
      ),
      rerollAllAttackOnce:
        rangedTarget &&
        hasAbility(attacker, 'БЫСТРАЯ ПЕРЕЗАРЯДКА') &&
        !attacker.quickReloadUsed,
      ignoreDefenseDice: Boolean(target.noShieldDiceUntilActivation),
      damageBonus:
        (tile.kind === 'rangedAttack'
          ? (attacker.rangedDamageBonus ?? 0)
          : 0) + (overload?.damage ?? 0),
      overloadAttack: overload?.attack ?? 0,
      overloadBreaching: overload?.breaching ?? false,
      cleave: Boolean(tile.cleave || overload?.cleave),
      poorVisibility,
      attackerEffects: attacker.effects,
      defenderEffects: target.effects,
      defenderKeywords: target.keywords,
      defenderWounded: target.hp < target.maxHp,
      defenderStatuses: target.statuses,
      attackerBonuses: {
        concentration: fearBlocks ? 0 : attacker.concentration,
        hunger: attacker.statuses.includes('hunger'),
        nearEtherCrystals,
        conditionalMastery: attackingLink,
        meleeAttackBonus:
          meleeAttackBonusFor(attacker) +
          ordaBonus +
          vendettaBonus +
          (tile.control ? (attacker.hadirControlAttack ?? 0) : 0) +
          (chargeBonus?.attack ?? 0) +
          chargeAura,
        meleeMasteryBonus:
          (attacker.meleeMasteryBonusUntilActivation ?? 0) +
          (tile.control ? (attacker.hadirControlMastery ?? 0) : 0) +
          (chargeBonus?.mastery ?? 0),
        meleeAgilityBonus:
          (attacker.meleeAgilityBonusUntilActivation ?? 0) +
          (tile.control ? (attacker.hadirControlAgility ?? 0) : 0) +
          (chargeBonus?.agility ?? 0),
        rangedAttackBonus:
          (attacker.rangedAttackBonus ?? 0) +
          (attacker.rangedAttackBonusUntilActivation ?? 0) +
          ordaBonus +
          vendettaBonus +
          (tile.control ? (attacker.hadirControlAttack ?? 0) : 0),
        rangedMasteryBonus:
          (attacker.rangedMasteryBonusUntilActivation ?? 0) +
          (tile.control ? (attacker.hadirControlMastery ?? 0) : 0),
        equipmentAgility:
          (attacker.equipmentBonuses?.attackAgility ?? 0) + attackerBallad,
      },
      rerolls: {
        attackerStep4: partnerReroll + (conquerorRed ? 1 : 0),
        defenderStep5: beastReroll + (blurredTarget ? 99 : 0),
        defenderStep8: conquerorWhite ? 1 : 0,
      },
      defenseBonus,
      defender: {
        name: target.name,
        size: target.size,
        defensePool: {
          ...scenarioDefensePool(target, defenseArc),
          agility:
            scenarioDefensePool(target, defenseArc).agility + defenderBallad,
        },
        meleeAction: meleeTile,
        maxHp: target.maxHp,
        properties: unitProperties(target),
        ignoreArmorRules: target.ignoreArmorRules,
        ignoreArmorPiercing: target.ignoreArmorPiercing,
        ignoreCrushing:
          hasWalkingArmor(target) && (tile.damage ?? 0) === 5,
        equipmentBonuses: target.equipmentBonuses,
        technique: target.technique,
        frontArc: defenseArc === 'front',
      },
    },
    poorVisibility,
    fearBlocks,
    noDamage,
  };
};

/** «Капитан Гвардии» разрешает Гвардейцам Реакции даже с маркером/в вихре. */
const guardCaptainAuraFor = (state: GameState, unit: Unit): boolean => {
  if (!unit.keywords?.some(keyword => /Гвардеец/i.test(keyword))) return false;
  return deployedUnits(state.units).some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      hasAbility(other, 'КАПИТАН ГВАРДИИ') &&
      unitDistance(other, unit, state.hexsonCenters) <= 2,
  );
};

/** Общие ограничения Реакций: не активирована, без маркеров, вихря и опасного ландшафта. */
const reactionEligibilityFor = (
  state: GameState,
  unit: Unit,
): { allowed: boolean; reason: string | null } => {
  if (unit.isItem) {
    return { allowed: false, reason: 'миниатюра-предмет не реагирует' };
  }
  if (unit.statuses.includes('entangled')) {
    return { allowed: false, reason: 'миниатюра опутана' };
  }
  if (unit.activated) {
    return { allowed: false, reason: 'миниатюра уже активирована' };
  }
  if (
    hasAbility(unit, 'ЖИВЫЕ «ВРАТА»') &&
    sourceHasActiveSummon(state, unit.id)
  ) {
    return {
      allowed: false,
      reason: 'под контролем находится призванная миниатюра',
    };
  }
  const guardAura = guardCaptainAuraFor(state, unit);
  if (unit.stateMarkers.length > 0 && !guardAura) {
    return { allowed: false, reason: 'на миниатюре есть Маркер Состояния' };
  }
  if (unitInWhirlwind(state, unit) && !guardAura) {
    return { allowed: false, reason: 'миниатюра находится в Эфирном Вихре' };
  }
  if (
    footprintHazardContacts(state, unit, unit.position).some(
      contact => !whirlwindCoversHazardAt(state, contact.hex),
    )
  ) {
    return { allowed: false, reason: 'миниатюра на Опасном Ландшафте' };
  }
  return { allowed: true, reason: null };
};

type ChainFollowUpResult = {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  logs: string[];
  counterDamage: number;
};

/**
 * «Атака по Цели»: после урона по предыдущей цели атакуем ближайшую
 * миниатюру в 1 Гексоне (Большая) или в 2 Гексах (Малая), уменьшая
 * базовый пул Атаки на 1, затем на 2.
 */
const resolveChainFollowUps = (
  state: GameState,
  units: Unit[],
  stats: Record<PlayerId, PlayerScenarioStats>,
  attacker: Unit,
  primaryTarget: Unit,
  tile: ActionTile,
  primaryDamaged: boolean,
  deferDeath = true,
  plannedTargetIds?: string[],
  defenseChoices?: Record<string, 'defend' | 'evasion'>,
): ChainFollowUpResult => {
  let currentUnits = units;
  let currentStats = stats;
  const logs: string[] = [];
  let counterDamage = 0;
  if (!tile.chain || !primaryDamaged) {
    return { units: currentUnits, stats: currentStats, logs, counterDamage };
  }

  const distanceTo = (from: Unit, to: Unit): number =>
    tile.chain === 'large'
      ? minHexsonDistanceBetween(
          unitFootprint(from, state.hexsonCenters),
          unitFootprint(to, state.hexsonCenters),
        )
      : minHexDistanceBetween(
          unitFootprint(from, state.hexsonCenters),
          unitFootprint(to, state.hexsonCenters),
        );
  const limit = tile.chain === 'large' ? 1 : 2;
  let previous =
    currentUnits.find(unit => unit.id === primaryTarget.id) ?? primaryTarget;

  for (let step = 1; step <= 2; step += 1) {
    const planned = plannedTargetIds?.[step - 1]
      ? currentUnits.find(unit => unit.id === plannedTargetIds[step - 1])
      : undefined;
    const nearest = planned && !planned.dead && planned.hp > 0
      ? planned
      : plannedTargetIds
        ? undefined
        : deployedUnits(currentUnits)
      .filter(
        candidate =>
          candidate.player === primaryTarget.player &&
          candidate.player !== attacker.player &&
          candidate.id !== attacker.id &&
          candidate.id !== previous.id &&
          !(
            tile.damageType === 'electric' &&
            unitProperties(candidate).chainImmuneElectric
          ) &&
          distanceTo(previous, candidate) <= limit,
      )
      .map(candidate => ({
        unit: candidate,
        distance: distanceTo(previous, candidate),
      }))
      .sort(
        (a, b) =>
          a.distance - b.distance || a.unit.id.localeCompare(b.unit.id),
      )[0]?.unit;
    if (!nearest) break;

    const chainTile: ActionTile = {
      ...tile,
      id: `${tile.id}-chain-${step}`,
      pool: tile.pool
        ? {
            ...tile.pool,
            attack: Math.max(0, tile.pool.attack - step),
          }
        : tile.pool,
    };
    const { context } = buildAttackContextFor(
      { ...state, units: currentUnits, stats: currentStats },
      attacker,
      nearest,
      chainTile,
      {
        reaction: true,
        evasion: defenseChoices?.[nearest.id] === 'evasion',
      },
    );
    const result = resolveAttack(context, nearest.name);
    counterDamage += result.damageToAttacker;
    if (nearest.damageImmunities?.includes(result.damageType)) {
      logs.push(
        `Цепь (${step}): у «${nearest.name}» Иммунитет к виду урона «${result.damageType}» — цепь прерывается.`,
      );
      break;
    }
    if (result.damageToDefender <= 0) {
      logs.push(
        `Цепь (${step}): «${nearest.name}» урона не получает — цепь прерывается.`,
      );
      break;
    }
    const applied = damageUnit(
      { ...state, units: currentUnits, stats: currentStats },
      nearest.id,
      result.damageToDefender,
      {
        deferDeath,
        killer: attacker,
        attackCritical: dealtCriticalDamage(result),
      },
    );
    currentUnits = applied.units;
    currentStats = applied.stats;
    logs.push(
      `Цепь (${step}): «${nearest.name}» получает ${result.damageToDefender} урона.`,
      ...applied.logs,
    );
    previous = nearest;
  }

  return {
    units: currentUnits,
    stats: currentStats,
    logs,
    counterDamage,
  };
};

export type SecondaryTargetCandidates = {
  area: Unit[];
  chain: Unit[];
};

/**
 * Кандидаты вторичных целей, определяемые до броска атакующего:
 * площадь/регион/поле — по зоне, цепь — по порядку ближайших enemies.
 * Союзники атакующего в площадь не попадают.
 */
export const secondaryTargetCandidates = (
  state: GameState,
  attacker: Unit,
  primaryTarget: Unit,
  tile: ActionTile,
): SecondaryTargetCandidates => {
  const enemies = deployedUnits(state.units).filter(
    unit =>
      unit.player !== attacker.player &&
      unit.id !== attacker.id &&
      unit.id !== primaryTarget.id,
  );
  let area: Unit[] = [];
  if (tile.area) {
    const primaryHexson = hexKey(
      hexsonOf(primaryTarget.position, state.hexsonCenters),
    );
    area = enemies.filter(candidate => {
      if (tile.area === 'field') return true;
      if (tile.area === 'area') {
        return (
          hexKey(hexsonOf(candidate.position, state.hexsonCenters)) ===
          primaryHexson
        );
      }
      return (
        minHexsonDistanceBetween(
          unitFootprint(primaryTarget, state.hexsonCenters),
          unitFootprint(candidate, state.hexsonCenters),
        ) <= 2
      );
    });
  }

  let chain: Unit[] = [];
  if (tile.chain) {
    const distanceTo = (from: Unit, to: Unit): number =>
      tile.chain === 'large'
        ? minHexsonDistanceBetween(
            unitFootprint(from, state.hexsonCenters),
            unitFootprint(to, state.hexsonCenters),
          )
        : minHexDistanceBetween(
            unitFootprint(from, state.hexsonCenters),
            unitFootprint(to, state.hexsonCenters),
          );
    const limit = tile.chain === 'large' ? 1 : 2;
    let previous = primaryTarget;
    const used = new Set<string>([primaryTarget.id]);
    for (let step = 1; step <= 2; step += 1) {
      const nearest = enemies
        .filter(
          candidate =>
            candidate.player === primaryTarget.player &&
            !used.has(candidate.id) &&
            !(
              tile.damageType === 'electric' &&
              unitProperties(candidate).chainImmuneElectric
            ) &&
            distanceTo(previous, candidate) <= limit,
        )
        .sort(
          (a, b) =>
            distanceTo(previous, a) - distanceTo(previous, b) ||
            a.id.localeCompare(b.id),
        )[0];
      if (!nearest) break;
      chain.push(nearest);
      used.add(nearest.id);
      previous = nearest;
    }
  }

  return { area, chain };
};

/** Варианты Встречной Атаки по активной миниатюре (Шаг 6). */
const counterOptionsFor = (state: GameState, attacker: Unit): CounterOption[] =>
  attacker.equipmentBonuses?.noCounter
    ? []
    : deployedUnits(state.units)
    .filter(candidate => {
      if (candidate.player === attacker.player) return false;
      if (!reactionEligibilityFor(state, candidate).allowed) return false;
      if (
        candidate.defenseArcs &&
        defenseArcFor(candidate, attacker, state.hexsonCenters) !== 'front'
      ) {
        return false;
      }
      return candidate.attackTiles.some(tile => {
        if (
          tile.reaction ||
          (tile.kind !== 'meleeAttack' &&
            !(tile.kind === 'rangedAttack' && tile.assault))
        ) {
          return false;
        }
        const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
        return (
          targetMaxRange(attacker, tile.range, kind) >=
          attackDistance(candidate, attacker, state.hexsonCenters, kind)
        );
      });
    })
    .map(candidate => ({
      unitId: candidate.id,
      name: candidate.name,
      tiles: candidate.attackTiles
        .filter(tile => {
          if (
            tile.reaction ||
            (tile.kind !== 'meleeAttack' &&
              !(tile.kind === 'rangedAttack' && tile.assault))
          ) {
            return false;
          }
          const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
          return (
            targetMaxRange(attacker, tile.range, kind) >=
            attackDistance(candidate, attacker, state.hexsonCenters, kind)
          );
        })
        .map(tile => ({ id: tile.id, name: tile.name })),
    }))
    .filter(option => option.tiles.length > 0);

/**
 * «Стена Копий»: +1 красный кубик за каждого союзника с этим правилом в
 * смежном Гексе, если враг находится в пределах дистанции его атак.
 */
const spearWallBonusFor = (
  state: GameState,
  reactor: Unit,
  attacker: Unit,
): number => {
  if (!hasAbility(reactor, 'СТЕНА КОПИЙ')) return 0;
  const helpers = state.units.filter(ally => {
    if (
      ally.id === reactor.id ||
      ally.player !== reactor.player ||
      ally.hp <= 0 ||
      ally.dead ||
      !ally.deployed ||
      !hasAbility(ally, 'СТЕНА КОПИЙ') ||
      !unitsAdjacent(reactor, ally, state.hexsonCenters)
    ) {
      return false;
    }
    return ally.attackTiles.some(
      tile =>
        tile.kind === 'meleeAttack' &&
        targetMaxRange(attacker, tile.range, 'melee') >=
          attackDistance(ally, attacker, state.hexsonCenters, 'melee'),
    );
  });
  return Math.min(2, helpers.length);
};

/** «Стена Копий»: Первый Удар по Крупным, Большим и Огромным врагам. */
const spearWallFirstStrikeFor = (reactor: Unit, attacker: Unit): boolean =>
  hasAbility(reactor, 'СТЕНА КОПИЙ') &&
  (attacker.size === 'largeInfantry' ||
    attacker.size === 'big' ||
    attacker.size === 'huge');

/** Маркер виден на поле: переносимый у носителя убирается с поля. */
const markerOnField = (marker: ScenarioMarker): boolean =>
  !(marker.kind === 'portable' && marker.carrierUnitId);

/** Одна миниатюра не может держать больше одного маркера. */
const markerCarrierBusy = (marker: ScenarioMarker, unitId: string): boolean =>
  marker.carrierUnitId !== null && marker.carrierUnitId === unitId;

/** «Вместительный» разрешает нести два Переносимых Маркера. */
export const markerCarryLimit = (unit: Unit): number =>
  hasAbility(unit, 'ВМЕСТИТЕЛЬНЫЙ') ? 2 : 1;

/** Можно ли взять маркер действием «Взять предмет». */
const canCarryMarker = (marker: ScenarioMarker, unit: Unit, markers: ScenarioMarker[]): boolean => {
  if (marker.carrierUnitId) return false;
  if (marker.kind === 'common' || marker.kind === 'undead') return false;
  if (marker.kind === 'lindwurmTail') return false;
  if (marker.kind === 'bound' && marker.homeOwner !== unit.player) return false;
  if (marker.kind === 'portable') {
    const carriedPortable = markers.filter(
      item => item.carrierUnitId === unit.id && item.kind === 'portable',
    ).length;
    return carriedPortable < markerCarryLimit(unit);
  }
  return !markers.some(item => markerCarrierBusy(item, unit.id));
};

export type TakeItemCandidate = {
  id: string;
  targetId: string;
  kind: 'marker' | 'item';
  hex: HexCoord;
  label: string;
};

/**
 * Свободный Гекс для связанного предмета рядом с Миниатюрой.
 * Для Больших и Огромных миниатюр учитывается весь след, а не только
 * якорь: иначе предмет, лежащий под своим же следом, нельзя взять.
 */
const itemSlotFor = (
  state: GameState,
  unit: Unit,
  item: Unit,
): HexCoord | null => {
  const occupied = occupiedHexKeys(
    deployedUnits(state.units).filter(entry => entry.id !== item.id),
    state.hexsonCenters,
  );
  const footprint = unitFootprint(unit, state.hexsonCenters);
  const ownKeys = new Set(footprint.hexes.map(hexKey));
  const ring: HexCoord[] = [];
  for (const hex of footprint.hexes) {
    for (const next of hexNeighbors(hex)) {
      if (ownKeys.has(hexKey(next))) continue;
      if (ring.some(entry => hexKey(entry) === hexKey(next))) continue;
      ring.push(next);
    }
  }
  return (
    ring.find(hex => {
      if (!inBounds(hex)) return false;
      if (occupied.has(hexKey(hex))) return false;
      if (isCoverCell(state.terrain, hex)) return false;
      return !state.units.some(
        entry =>
          entry.id !== item.id &&
          !entry.dead &&
          entry.deployed &&
          hexKey(entry.position) === hexKey(hex),
      );
    }) ?? null
  );
};

/**
 * Объекты, которые «Взять предмет» реально может взять. Используется и
 * движком при открытии окна, и ботом при выборе действия — иначе бот видит
 * действие доступным, а разрешение каждый раз проваливается.
 */
export const takeItemCandidates = (
  state: GameState,
  unit: Unit,
): TakeItemCandidate[] => {
  const footprintKeys = new Set(
    unitFootprint(unit, state.hexsonCenters).hexes.map(hexKey),
  );
  // Объект нельзя ставить под миниатюру, поэтому «Взять предмет»
  // ищет его в следе или в смежном гексе.
  const pickupKeys = new Set([
    ...footprintKeys,
    ...hexNeighbors(unit.position).map(hexKey),
  ]);
  const occupied = new Set(
    occupiedHexKeys(
      deployedUnits(state.units).filter(item => item.id !== unit.id),
      state.hexsonCenters,
    ),
  );
  const candidates: TakeItemCandidate[] = [];
  for (const marker of state.scenarioMarkers) {
    if (
      !markerOnField(marker) ||
      !pickupKeys.has(hexKey(marker.position)) ||
      occupied.has(hexKey(marker.position)) ||
      !canCarryMarker(marker, unit, state.scenarioMarkers)
    ) {
      continue;
    }
    candidates.push({
      id: `marker:${marker.id}`,
      targetId: marker.id,
      kind: 'marker',
      hex: { ...marker.position },
      label:
        marker.artifactId
          ? ARTIFACT_NAME[marker.artifactId]
          : marker.kind === 'portable'
            ? 'Переносимый маркер'
            : marker.kind === 'bound'
              ? 'Связанный маркер'
              : 'Пленник',
    });
  }
  for (const item of state.units) {
    if (
      !item.isItem ||
      item.boundToUnitId ||
      item.hp <= 0 ||
      item.dead ||
      !item.deployed ||
      !pickupKeys.has(hexKey(item.position)) ||
      !itemSlotFor(state, unit, item)
    ) {
      continue;
    }
    candidates.push({
      id: `item:${item.id}`,
      targetId: item.id,
      kind: 'item',
      hex: { ...item.position },
      label: `Предмет: «${item.name}»`,
    });
  }
  return candidates;
};

/**
 * Маркеры, которые можно выбрать целью Атаки:
 *  - «Жатва Отраакса»: вражеские Связанные Маркеры-Пленники;
 *  - «В Объятия Смерти»: Эфирная Нежить (враждебна обоим игрокам).
 * Остальные Пленники не могут быть изначальной целью атак.
 */
const isAttackableMarker = (
  marker: ScenarioMarker,
  unit: Unit,
  tile: ActionTile,
  state: GameState,
): boolean => {
  if (!tile.damage || tile.damage <= 0) return false;
  if (!markerOnField(marker) || (marker.hp ?? 0) <= 0) return false;
  const valid =
    (marker.kind === 'bound' && marker.homeOwner && marker.homeOwner !== unit.player) ||
    marker.kind === 'undead';
  if (!valid) return false;
  const distance = Math.min(
    ...unitFootprint(unit, state.hexsonCenters).hexes.map(hex =>
      hexDistance(hex, marker.position),
    ),
  );
  return distance <= tile.range;
};

const markerBlockedKeys = (
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
  ignoreMarkerId: string,
  ignoreUnitId: string,
): Set<string> => {
  const blocked = occupiedHexKeys(
    deployedUnits(units).filter(unit => unit.id !== ignoreUnitId),
    hexsonCenters,
  );
  for (const marker of markers) {
    if (marker.id === ignoreMarkerId || !markerOnField(marker)) continue;
    // Общие маркеры не занимают гекс: миниатюры могут стоять на них.
    if (marker.kind === 'common') continue;
    blocked.add(hexKey(marker.position));
  }
  return blocked;
};

/** Свободный смежный гекс для Связанного Маркера или Пленника. */
const findMarkerAdjacentHex = (
  carrier: Unit,
  marker: ScenarioMarker,
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
  terrain: Map<string, TerrainData>,
): HexCoord | null => {
  const blocked = markerBlockedKeys(markers, units, hexsonCenters, marker.id, carrier.id);
  const candidates = hexNeighbors(carrier.position)
    .filter(inBounds)
    .filter(hex => !blocked.has(hexKey(hex)))
    .filter(hex => !isCoverCell(terrain, hex));
  if (candidates.length === 0) return null;
  // Предпочитаем гекс, ближайший к текущему положению маркера.
  return candidates.sort((a, b) => {
    const distance = hexDistance(a, marker.position) - hexDistance(b, marker.position);
    return distance !== 0 ? distance : hexKey(a).localeCompare(hexKey(b));
  })[0];
};

/** Ставит Связанный Маркер/Пленника в смежный гекс; если места нет — оставляет. */
const placeAdjacentMarker = (
  marker: ScenarioMarker,
  carrier: Unit,
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
  terrain: Map<string, TerrainData>,
): ScenarioMarker => {
  const footprintKeys = new Set(
    unitFootprint(carrier, hexsonCenters).hexes.map(hexKey),
  );
  const blocked = markerBlockedKeys(markers, units, hexsonCenters, marker.id, carrier.id);
  const currentFree =
    hexNeighbors(carrier.position).some(
      hex => hexKey(hex) === hexKey(marker.position),
    ) &&
    !footprintKeys.has(hexKey(marker.position)) &&
    !blocked.has(hexKey(marker.position));
  if (currentFree) return { ...marker, position: marker.position };
  const adjacent = findMarkerAdjacentHex(
    carrier,
    marker,
    markers,
    units,
    hexsonCenters,
    terrain,
  );
  return adjacent ? { ...marker, position: adjacent } : marker;
};

/**
 * Переносимые Маркеры следуют за носителем. Связанные Маркеры и Пленники
 * остаются на поле и занимают любой смежный со связанной миниатюрой гекс.
 * При гибели носителя Переносимый Маркер остаётся на его гексе.
 */
const syncScenarioMarkers = (
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
  terrain: Map<string, TerrainData>,
): ScenarioMarker[] => {
  let current = markers;
  for (const marker of markers) {
    if (!marker.carrierUnitId) continue;
    const carrier = units.find(unit => unit.id === marker.carrierUnitId);
    const alive = Boolean(carrier && carrier.hp > 0 && !carrier.dead);
    if (!alive) {
      current = current.map(item =>
        item.id !== marker.id
          ? item
          : {
              ...item,
              carrierUnitId: null,
              owner: item.kind === 'bound' ? item.homeOwner ?? null : null,
              ...(item.kind === 'portable'
                ? { position: carrier?.position ?? item.position }
                : {}),
            },
      );
      continue;
    }
    if (marker.kind === 'portable') {
      current = current.map(item =>
        item.id === marker.id
          ? { ...item, position: carrier!.position, owner: carrier!.player }
          : item,
      );
    } else {
      const placed = placeAdjacentMarker(
        marker,
        carrier!,
        current,
        units,
        hexsonCenters,
        terrain,
      );
      current = current.map(item =>
        item.id === marker.id ? { ...placed, owner: carrier!.player } : item,
      );
    }
  }
  return current;
};

/** Связанные миниатюры-предметы следуют за носителем, занимая смежный Гекс. */
const syncBoundItemUnits = (
  units: Unit[],
  hexsonCenters: Set<string>,
  terrain: Map<string, TerrainData>,
): Unit[] => {
  let current = units;
  for (const item of units.filter(
    unit => unit.isItem && unit.boundToUnitId,
  )) {
    const carrier = current.find(
      unit => unit.id === item.boundToUnitId,
    );
    if (!carrier || carrier.hp <= 0 || carrier.dead) {
      current = current.map(unit =>
        unit.id === item.id ? { ...unit, boundToUnitId: null } : unit,
      );
      continue;
    }
    const adjacent = unitFootprint(carrier, hexsonCenters).hexes.some(
      hex => hexDistance(hex, item.position) <= 1,
    );
    if (adjacent && !isCoverCell(terrain, item.position)) continue;
    const occupied = occupiedHexKeys(
      current.filter(
        unit =>
          unit.id !== item.id &&
          unit.deployed &&
          !unit.dead &&
          unit.hp > 0,
      ),
      hexsonCenters,
    );
    const slot = hexNeighbors(carrier.position).find(
      hex =>
        inBounds(hex) &&
        !occupied.has(hexKey(hex)) &&
        !isCoverCell(terrain, hex),
    );
    if (slot) {
      current = current.map(unit =>
        unit.id === item.id ? { ...unit, position: slot } : unit,
      );
    }
  }
  return current;
};

const occupantsOfMarkerHexson = (
  marker: ScenarioMarker,
  units: Unit[],
  hexsonCenters: Set<string>,
): Unit[] => {
  const markerHexson = hexKey(hexsonOf(marker.position, hexsonCenters));
  return deployedUnits(units).filter(unit =>
    unitFootprint(unit, hexsonCenters).hexsons.some(
      center => hexKey(center) === markerHexson,
    ),
  );
};

/** Владелец общего маркера по занимаемым гексонам (сценарий «Источник»). */
const occupancyMarkerOwner = (
  marker: ScenarioMarker,
  units: Unit[],
  hexsonCenters: Set<string>,
): PlayerId | null => {
  const occupants = occupantsOfMarkerHexson(marker, units, hexsonCenters);
  if (occupants.length === 0) return null;
  const players = new Set(occupants.map(unit => unit.player));
  if (players.size === 1) return occupants[0].player;
  const points = (player: PlayerId): number =>
    occupants
      .filter(unit => unit.player === player)
      .reduce((sum, unit) => sum + unit.points, 0);
  const player1Points = points('player1');
  const player2Points = points('player2');
  return player1Points === player2Points
    ? null
    : player1Points > player2Points
      ? 'player1'
      : 'player2';
};

/**
 * Итоговое владение маркерами. Для «Доминации» статус меняется только
 * в конце хода, поэтому здесь он не пересчитывается.
 */
const refreshMarkerOwnership = (
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
  scenario: ScenarioId,
): ScenarioMarker[] =>
  markers.map(marker => {
    if (marker.carrierUnitId) {
      const carrier = units.find(unit => unit.id === marker.carrierUnitId);
      return carrier && carrier.hp > 0 && !carrier.dead
        ? { ...marker, owner: carrier.player }
        : { ...marker, carrierUnitId: null, owner: null };
    }
    if (marker.kind === 'bound') {
      return { ...marker, owner: marker.homeOwner ?? null };
    }
    if (marker.kind === 'portable' || marker.kind === 'prisoner') {
      return { ...marker, owner: null };
    }
    if (marker.kind === 'undead') return { ...marker, owner: null };
    if (marker.kind !== 'common') return marker;
    if (scenario === 'domination') return marker;
    if (scenario === 'sabotage') {
      return { ...marker, owner: marker.homeOwner ?? marker.owner };
    }
    return { ...marker, owner: occupancyMarkerOwner(marker, units, hexsonCenters) };
  });

/**
 * «Доминация»: в конце хода маркер становится союзным игроку, если в его
 * Гексоне есть только миниатюры этого игрока. Смешанный/пустой Гексон
 * оставляет статус без изменений.
 */
const updateDominationMarkers = (
  markers: ScenarioMarker[],
  units: Unit[],
  hexsonCenters: Set<string>,
): ScenarioMarker[] =>
  markers.map(marker => {
    if (marker.kind !== 'common') return marker;
    const occupants = occupantsOfMarkerHexson(marker, units, hexsonCenters);
    if (occupants.length === 0) return marker;
    const players = new Set(occupants.map(unit => unit.player));
    if (players.size !== 1) return marker;
    return { ...marker, owner: occupants[0].player };
  });


/** Начисляет Маркеры Веры игроку за критические успехи его миниатюры. */
const creditFaithMarkers = (
  faithMarkers: Record<PlayerId, number>,
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>,
  stats: Record<PlayerId, PlayerScenarioStats>,
  player: PlayerId,
  amount: number,
  domain: DomainSlug = 'torgvar',
  unit?: Unit,
): {
  faithMarkers: Record<PlayerId, number>;
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>;
  stats: Record<PlayerId, PlayerScenarioStats>;
} => {
  if (amount <= 0) return { faithMarkers, faithByDomain, stats };
  if (unit && hasFavoredByOraaks(unit)) amount += 1;
  let chosen = domain;
  if (unit && Array.isArray(unit.faithDomains)) {
    if (unit.faithDomains.length === 0) {
      return { faithMarkers, faithByDomain, stats };
    }
    chosen = unit.faithDomains.includes(domain) ? domain : unit.faithDomains[0];
    if (unit.faithDomains.length > 1) {
      useGameStore.setState(state => ({
        pendingFaithChoices: [
          ...state.pendingFaithChoices,
          {
            id: `faith-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            player,
            unitId: unit.id,
            unitName: unit.name,
            amount,
            fromDomain: chosen,
            domains: [...unit.faithDomains!],
          },
        ],
      }));
    }
  }
  return {
    faithMarkers: { ...faithMarkers, [player]: faithMarkers[player] + amount },
    faithByDomain: {
      ...faithByDomain,
      [player]: {
        ...faithByDomain[player],
        [chosen]: (faithByDomain[player][chosen] ?? 0) + amount,
      },
    },
    stats: {
      ...stats,
      [player]: {
        ...stats[player],
        faithEtherMarkers: stats[player].faithEtherMarkers + amount,
      },
    },
  };
};

export const godCardCost = (card: GodCardInput): number => {
  if (typeof card.faithCost === 'number') return card.faithCost;
  if (card.faithCost && typeof card.faithCost === 'object') {
    return Object.values(card.faithCost).reduce((sum, value) => sum + value, 0);
  }
  return 0;
};

const DOMAIN_BY_TAG: Record<string, DomainSlug> = {
  Торгвар: 'torgvar',
  Отраакс: 'otraaks',
  Роуна: 'rouna',
  Ноктиис: 'noktiis',
};

/** Домены armybuilder → боевые домены. */
const DOMAIN_ALIASES: Record<string, DomainSlug> = {
  creation: 'torgvar',
  destruction: 'otraaks',
  life: 'rouna',
  death: 'noktiis',
  torgvar: 'torgvar',
  otraaks: 'otraaks',
  rouna: 'rouna',
  noktiis: 'noktiis',
  созидание: 'torgvar',
  разрушение: 'otraaks',
  жизнь: 'rouna',
  смерть: 'noktiis',
};

const normalizeDomain = (value: string | null | undefined): DomainSlug | undefined => {
  if (!value) return undefined;
  return DOMAIN_ALIASES[value.toLowerCase()];
};

const godCardDomainCost = (card: GodCardInput): Partial<Record<DomainSlug, number>> => {
  if (card.faithCost && typeof card.faithCost === 'object') {
    const normalized: Partial<Record<DomainSlug, number>> = {};
    for (const [key, amount] of Object.entries(card.faithCost)) {
      const domain = normalizeDomain(key);
      if (domain) normalized[domain] = (normalized[domain] ?? 0) + amount;
    }
    return normalized;
  }
  if (typeof card.faithCost === 'number') {
    const rawDomain =
      card.domains?.[0] ?? card.tags.map(tag => DOMAIN_BY_TAG[tag]).find(Boolean);
    const domain = normalizeDomain(rawDomain);
    return domain ? { [domain]: card.faithCost } : {};
  }
  return {};
};

const reduceDomainCost = (
  cost: Partial<Record<DomainSlug, number>>,
  reduction: number,
): Partial<Record<DomainSlug, number>> => {
  if (reduction <= 0) return cost;
  const entries = Object.entries(cost) as Array<[DomainSlug, number]>;
  const domain = entries.find(([, amount]) => amount > 0)?.[0];
  if (!domain) return cost;
  const remaining = Math.max(0, (cost[domain] ?? 0) - reduction);
  return { ...cost, [domain]: remaining };
};

const canPayDomainCost = (
  player: PlayerId,
  cost: Partial<Record<DomainSlug, number>>,
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>,
): boolean =>
  Object.entries(cost).every(
    ([domain, amount]) =>
      (faithByDomain[player][domain as DomainSlug] ?? 0) >= amount,
  );

const payDomainCost = (
  player: PlayerId,
  cost: Partial<Record<DomainSlug, number>>,
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>,
): Record<PlayerId, Record<DomainSlug, number>> => ({
  ...faithByDomain,
  [player]: {
    ...faithByDomain[player],
    ...Object.fromEntries(
      Object.entries(cost).map(([domain, amount]) => [
        domain,
        (faithByDomain[player][domain as DomainSlug] ?? 0) - amount,
      ]),
    ),
  },
});

export const canPayGodCard = (
  player: PlayerId,
  card: GodCardInput,
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>,
  /** Скидка «Амулета Божественного Взора»; 0, пока цель не выбрана. */
  reduction = 0,
): boolean =>
  canPayDomainCost(
    player,
    reduceDomainCost(godCardDomainCost(card), reduction),
    faithByDomain,
  );

const payGodCardDomain = (
  player: PlayerId,
  card: GodCardInput,
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>,
): Record<PlayerId, Record<DomainSlug, number>> => {
  const cost = godCardDomainCost(card);
  return {
    ...faithByDomain,
    [player]: {
      ...faithByDomain[player],
      ...Object.fromEntries(
        Object.entries(cost).map(([domain, amount]) => [
          domain,
          (faithByDomain[player][domain as DomainSlug] ?? 0) - amount,
        ]),
      ),
    },
  };
};

const NO_TARGET_GOD_CARDS = new Set([
  'growth_of_faith', 'foretell', 'recover', 'wave_of_life', 'fire_rain',
  'dictates_of_life', 'feast_of_zurbags', 'word_of_war', 'punishment',
  'spoilage', 'counterattack', 'shield_of_fire',
  'interference', 'luck', 'reconnaissance',
  'quicksand', 'light_mirage', 'rift', 'decay', 'dust_fist',
  'call_of_the_aether', 'ritual_of_pain', 'providence', 'denial',
  'tornado', 'ghost_gate',
]);
const ALLY_TARGET_GOD_CARDS = new Set([
  'sun_mark',
  'will_of_light',
  'strengthen_the_armor',
  'gift_of_life',
  'unlife',
]);

export const godCardNeedsTarget = (card: GodCardInput): boolean =>
  !NO_TARGET_GOD_CARDS.has(card.slug) &&
  !/все Миниатюры|все Союзники|все Пехотные|все Большие/i.test(card.effectText ?? '');

/** «Возвращение»: убитая в текущем Ходу союзная Пехота [Живой], не трансформированная. */
export const canReturnUnit = (
  unit: Unit,
  player: PlayerId,
  turn: number,
): boolean =>
  unit.player === player &&
  Boolean(unit.dead) &&
  unit.diedTurn === turn &&
  !unit.transformed &&
  unit.size === 'infantry' &&
  Boolean(unit.keywords?.some(keyword => /Живой/i.test(keyword)));

const godCardWindow = (
  card: GodCardInput,
  state: GameState,
): { allowed: boolean; reason: string | null } => {
  const text = (card.conditionText ?? '').toLowerCase();
  const activation = state.activation;
  if (card.slug === 'unlife') {
    return {
      allowed: false,
      reason:
        '«Не-Жизнь» разыгрывается в отдельном окне после провального броска «Зомби» или «Сыворотки Не-Жизни».',
    };
  }
  if (state.pendingStep11 && !/момент смерти|конце шага 11/.test(text)) {
    return {
      allowed: false,
      reason: 'Сейчас открыто только окно смерти Шага 11.',
    };
  }
  if (/в начале активации/.test(text)) {
    return activation && activation.usage.actionIds.length === 0
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только в начале Активации, до первого Действия.' };
  }
  if (/в конце активации/.test(text)) {
    return activation
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только во время Активации.' };
  }
  if (/в начале или в конце хода/.test(text)) {
    return state.phase === 'startOfTurn' ||
      state.phase === 'drawGodCard' ||
      state.phase === 'endOfTurn'
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только в начале или в конце Хода.' };
  }
  if (/в начале хода/.test(text)) {
    return state.phase === 'startOfTurn' || state.phase === 'drawGodCard'
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только в начале Хода.' };
  }
  if (/в конце хода/.test(text)) {
    return state.phase === 'endOfTurn'
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только в конце Хода.' };
  }
  if (/после заявления/.test(text)) {
    return state.godStack.length > 0
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только в ответ на уже разыгранную карту.' };
  }
  if (/момент смерти|конце шага 11/.test(text)) {
    return state.pendingStep11
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только после применения урона Шага 11.' };
  }
  if (/перед совершением броска/.test(text)) {
    return state.activation &&
      (!state.activation.selectedActionId || state.activation.targetConfirmed)
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только до заявления Действия или после подтверждения цели.' };
  }
  if (/после броска|перед бросом защиты|после броска защиты|перед получением урона|после получения урона/.test(text)) {
    return state.pendingAttack
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Только после/перед соответствующим броском или уроном.' };
  }
  return { allowed: true, reason: null };
};

const SUPPORTED_GOD_CARDS = new Set([
  'healing', 'recovery', 'wave_of_life', 'growth_of_faith',
  'lightning', 'disease', 'ignition', 'poison_vine', 'slow_down', 'blindness',
  'thorn', 'despair', 'hellfire', 'sphere_of_fire', 'chain_lightning',
  'fire_rain', 'blackthorn_embrace', 'inspiration', 'battle_rage',
  'enchant_weapon', 'accuracy', 'will_of_light', 'strengthen_the_armor',
  'agility', 'champion_of_death', 'foretell', 'recover',
  'flesh_into_light', 'shield_of_faith', 'punishment', 'restlessness',
  'vengeance_of_thorns', 'return',
  'shackles_of_light', 'word_of_war', 'acceleration', 'feast_of_zurbags',
  'roasting_ritual', 'dictates_of_life', 'back_to_nature', 'breath_of_death',
  'word_of_death', 'approach_of_doom', 'extinction', 'spoilage',
  'break_the_armor', 'sun_mark', 'counterattack', 'shield_of_fire',
  'interference', 'luck', 'current_of_chaos', 'ray_of_chaos',
  'wave_of_fear', 'masters_word', 'spur', 'feast', 'reconnaissance',
  'quicksand', 'light_mirage', 'rift', 'decay', 'dust_fist', 'call_of_the_aether',
  'blades_of_flame', 'searing_beam', 'ritual_of_pain',
  'hungry_twin', 'woody_twin', 'plant_a_seed', 'death_march',
  'word_of_power', 'madness', 'providence', 'denial',
  'tornado', 'teleport', 'power_of_hooves', 'belly_emptying', 'sudden_attack',
  'flight', 'blurred_appearance', 'gift_of_life', 'thick_skin',
  'vargat_gift', 'arist_hammer', 'blackthorn_champion',
  'wrath_of_blackthorn', 'seeds_of_death', 'strike_from_the_shadows',
  'unlife', 'ghost_gate', 'flaming_earth', 'revelry_breakthrough',
]);

const GOD_START_WINDOW_RE =
  /в начале активации (вражеской|любой) миниатюры/i;
const GOD_END_WINDOW_RE =
  /в конце активации (вражеской|любой) миниатюры/i;

/** Карты, которые игрок может разыграть в окне начала/конца Активации. */
const godCardsForWindow = (
  state: GameState,
  player: PlayerId,
  timing: 'activationStart' | 'activationEnd',
): GodCardInput[] => {
  if (
    useAgentConfigStore.getState().controllers[player]?.kind !== 'human'
  ) {
    return [];
  }
  const pattern =
    timing === 'activationStart' ? GOD_START_WINDOW_RE : GOD_END_WINDOW_RE;
  return state.godHand[player].filter(
    card =>
      pattern.test(card.conditionText ?? '') &&
      SUPPORTED_GOD_CARDS.has(card.slug) &&
      canPayGodCard(player, card, state.faithByDomain),
  );
};

const GOD_COMBAT_DEFENSE_RE =
  /перед совершением броска кубиков защиты|перед получением урона/i;
const GOD_COMBAT_DAMAGE_RE = /перед получением урона/i;

/** Окно защищающегося человека перед Броском Защиты или уроном. */
const godCombatWindowFor = (
  state: GameState,
  stage: { phase: string; attackerId: string; targetId: string },
): {
  player: PlayerId;
  timing: 'combat';
  title: string;
  key: string;
  resumeSkipAgility: boolean;
} | null => {
  if (
    stage.phase !== 'attackerReroll' &&
    stage.phase !== 'comparison'
  ) {
    return null;
  }
  const target = state.units.find(unit => unit.id === stage.targetId);
  if (
    !target ||
    useAgentConfigStore.getState().controllers[target.player]?.kind !==
      'human'
  ) {
    return null;
  }
  const pattern =
    stage.phase === 'attackerReroll'
      ? GOD_COMBAT_DEFENSE_RE
      : GOD_COMBAT_DAMAGE_RE;
  const cards = state.godHand[target.player].filter(
    card =>
      pattern.test(card.conditionText ?? '') &&
      SUPPORTED_GOD_CARDS.has(card.slug) &&
      canPayGodCard(
        target.player,
        card,
        state.faithByDomain,
        hasEquipmentSlug(target, 'amulet_divine_gaze') ? 1 : 0,
      ),
  );
  if (cards.length === 0) return null;
  return {
    player: target.player,
    timing: 'combat',
    title:
      stage.phase === 'attackerReroll'
        ? 'Перед Броском Защиты: можно разыграть Карту Бога'
        : 'Перед получением урона: можно разыграть Карту Бога',
    key: `combat:${stage.attackerId}:${stage.targetId}:${stage.phase}`,
    resumeSkipAgility: false,
  };
};

/**
 * Целевые и фазовые проверки Карт Богов. Возвращает причину отказа
 * или null, если карту можно разыграть.
 */
const godCardPlayGuard = (
  state: GameState,
  card: GodCardInput,
  target: Unit | undefined,
  player: PlayerId,
): string | null => {
  const canTargetDying =
    (card.slug === 'restlessness' || card.slug === 'vengeance_of_thorns') &&
    Boolean(target && state.pendingStep11?.dyingIds.includes(target.id));
  const canReturnTarget =
    card.slug === 'return' &&
    Boolean(target && canReturnUnit(target, player, state.turn));
  if (
    target &&
    (target.hp <= 0 || target.dead) &&
    !canTargetDying &&
    !canReturnTarget
  ) {
    return 'Цель уже погибла и не может быть выбрана этой картой.';
  }
  const allyCard =
    /Союзн/i.test(`${card.conditionText ?? ''} ${card.effectText ?? ''}`) ||
    ALLY_TARGET_GOD_CARDS.has(card.slug);
  if (target && allyCard && target.player !== player) {
    return 'Карта выбирает целью союзную миниатюру.';
  }
  if (
    target &&
    !allyCard &&
    target.player === player &&
    !/любой Миниатюры/i.test(card.effectText ?? '')
  ) {
    return 'Карта выбирает целью вражескую миниатюру.';
  }
  if (
    target &&
    target.player !== player &&
    unitProperties(target).godCardTargetImmune
  ) {
    return `«${target.name}» имеет правило «Любимец Богов» и не может быть целью Карт Богов оппонента.`;
  }
  if (
    card.slug === 'strike_from_the_shadows' &&
    target &&
    (!target.reserve || !hasAbility(target, 'ЛЕСНАЯ ЗАСАДА'))
  ) {
    return '«Удар из Тени»: цель должна быть союзником с правилом «Лесная Засада» в Резерве.';
  }
  if (card.slug === 'counterattack') {
    const attackStage = state.pendingAttackStage;
    const defender = attackStage
      ? state.units.find(unit => unit.id === attackStage.targetId)
      : undefined;
    if (
      !attackStage ||
      !defender ||
      defender.player !== player ||
      !(
        attackStage.phase === 'comparison' ||
        attackStage.phase === 'defenseAgility' ||
        attackStage.phase === 'defenderDefenseReroll' ||
        attackStage.phase === 'attackerDefenseReroll'
      )
    ) {
      return '«Контрудар»: играется защищающимся после Броска Защиты.';
    }
  }
  if (card.slug === 'interference' || card.slug === 'luck') {
    const attackStage = state.pendingAttackStage;
    if (
      !attackStage ||
      !['attackAgility', 'attackerReroll', 'defenderReroll'].includes(
        attackStage.phase,
      )
    ) {
      return `«${card.name}»: играется после Броска Атаки, до Броска Защиты.`;
    }
  }
  if (card.slug === 'shield_of_fire') {
    const attackStage = state.pendingAttackStage;
    const defender = attackStage
      ? state.units.find(unit => unit.id === attackStage.targetId)
      : undefined;
    const attackSuccesses = attackStage
      ? attackStage.attackDice.filter(
          die =>
            die.type === 'attack' &&
            (die.face === 'success' || die.face === 'critical'),
        ).length
      : 0;
    if (
      !attackStage ||
      !defender ||
      defender.player !== player ||
      attackStage.phase === 'damage' ||
      attackSuccesses === 0
    ) {
      return '«Щит Огня»: играется защищающимся после Броска Атаки, если есть успехи.';
    }
  }
  if (card.slug === 'word_of_power' && target) {
    if (
      !state.activation ||
      state.activation.unitId !== target.id ||
      target.player === player ||
      (target.size !== 'infantry' && target.size !== 'largeInfantry') ||
      target.keywords?.some(keyword => /Персонаж/i.test(keyword))
    ) {
      return '«Слово Власти»: целью должна быть активная вражеская Пехотная или Крупная Пехотная миниатюра без ключевого слова Персонаж.';
    }
  }
  if (card.slug === 'shackles_of_light' && target) {
    if (
      !state.activation ||
      state.activation.unitId !== target.id ||
      (target.size !== 'infantry' && target.size !== 'largeInfantry')
    ) {
      return '«Оковы Света»: целью должна быть активная вражеская Пехотная или Крупная Пехотная миниатюра.';
    }
  }
  if (card.slug === 'feast' && target) {
    const brugmar = target.keywords?.some(keyword =>
      /Брумгар/i.test(keyword),
    );
    if (!brugmar || target.statuses.includes('rampage')) {
      return '«Пир»: целью должен быть союзник [Брумгар], не имеющий статуса «Разгул».';
    }
  }
  return null;
};

/** Подписи причин, по которым Вихрь не может войти в Гексон. */
const WHIRLWIND_BLOCK_LABEL: Record<WhirlwindBlockReason, string> = {
  bounds: 'за краем поля',
  cover: 'Объёмный Ландшафт',
  whirlwind: 'другой Эфирный Вихрь',
  marker: 'Маркер Сценария',
  skip: 'Кулон Эфирного Стасиса',
  hunter: 'Вихрь без Кристаллов Эфира',
};

type WhirlwindStepResult = {
  whirlwind: Whirlwind;
  dice: DieResult[];
  pair: WhirlwindSymbolPair;
  directionIndex: number;
  blockedBy: WhirlwindBlockReason | null;
  units: Unit[];
  stats: GameState['stats'];
  logs: string[];
};

/**
 * Один бросок 2 Кубиков Атаки для движения Вихря: пара символов, направление
 * с учётом ориентации, проверка препятствий и урон Эфирного Смерча.
 * Фаза V и эффект «Течение Хаоса» используют этот расчёт.
 */
const resolveWhirlwindStep = (
  state: GameState,
  whirlwind: Whirlwind,
): WhirlwindStepResult => {
  const dice = rollPool({ attack: 2, agility: 0, mastery: 0 });
  const pair = whirlwindSymbolPairFor(dice);
  const orientation =
    (((whirlwind.orientation ?? 2) % HEXSON_DIRS.length) +
      HEXSON_DIRS.length) %
    HEXSON_DIRS.length;
  const directionIndex = whirlwindDirectionIndex(orientation, pair);
  const destination = {
    q: whirlwind.position.q + HEXSON_DIRS[directionIndex].q,
    r: whirlwind.position.r + HEXSON_DIRS[directionIndex].r,
  };
  const forbidden = new Set(
    state.scenario === 'source' ||
      state.scenario === 'domination' ||
      state.scenario === 'sabotage'
      ? state.scenarioMarkers
          .filter(marker => marker.kind === 'common')
          .map(marker => hexKey(hexsonOf(marker.position, state.hexsonCenters)))
      : [],
  );

  let blockedBy: WhirlwindBlockReason | null = null;
  let to = whirlwind.position;
  if (whirlwind.skipNextMove) {
    blockedBy = 'skip';
  } else if (
    state.scenario === 'whirlwindHunter' &&
    whirlwind.initial &&
    whirlwind.etherCrystals <= 0
  ) {
    blockedBy = 'hunter';
  } else if (
    !inBounds(destination) ||
    !state.hexsonCenters.has(hexKey(destination))
  ) {
    blockedBy = 'bounds';
  } else if (forbidden.has(hexKey(destination))) {
    blockedBy = 'marker';
  } else if (
    state.whirlwinds.some(
      item =>
        item.id !== whirlwind.id &&
        hexKey(item.position) === hexKey(destination),
    )
  ) {
    blockedBy = 'whirlwind';
  } else if (hexsonHasCover(state.terrain, destination)) {
    blockedBy = 'cover';
  } else {
    to = destination;
  }

  let units = state.units;
  let stats = state.stats;
  const logs: string[] = [];
  if (to !== whirlwind.position && whirlwind.isMaelstrom) {
    const affected = deployedUnits(units).filter(unit =>
      unitFootprint(unit, state.hexsonCenters).hexsons.some(
        center => hexKey(center) === hexKey(to),
      ),
    );
    for (const unit of affected) {
      const attackDice = rollPool({ attack: 3, agility: 0, mastery: 0 });
      const defensePool = scenarioDefensePool(unit);
      const defenseDice = rollPool({
        attack: 0,
        agility: defensePool.agility,
        mastery: 0,
        defense: defensePool.defense,
      });
      const attackSuccesses = attackDice.filter(
        die => die.type === 'attack' && die.face !== 'blank',
      ).length;
      const defenseSuccesses = defenseDice.filter(
        die => die.type === 'defense' && die.face !== 'blank',
      ).length;
      const damage = Math.max(0, attackSuccesses - defenseSuccesses);
      logs.push(
        `Эфирный Смерч задел «${unit.name}»: 3 Кубика Атаки → ${describeDice(attackDice)}; защита → ${describeDice(defenseDice)}; ${damage} эфирного урона.`,
      );
      if (damage > 0) {
        const resultDamage = damageUnit(
          { ...state, units, stats },
          unit.id,
          damage,
        );
        units = resultDamage.units;
        stats = resultDamage.stats;
        logs.push(...resultDamage.logs);
      }
    }
  }

  return {
    whirlwind: {
      ...whirlwind,
      position: to,
      ...(whirlwind.skipNextMove ? { skipNextMove: false } : {}),
    },
    dice,
    pair,
    directionIndex,
    blockedBy,
    units,
    stats,
    logs,
  };
};

/** Текст перемещения Вихря для журнала. */
const whirlwindStepText = (
  whirlwind: Whirlwind,
  step: WhirlwindStepResult,
): string =>
  `Вихрь в ${hexKey(whirlwind.position)} ${
    step.blockedBy
      ? `остаётся на месте (${WHIRLWIND_BLOCK_LABEL[step.blockedBy]})`
      : 'перемещён на 1 Гексон'
  }`;

/**
 * Атака, напечатанная в тексте способности («Контратака», «Кулаки Молний»).
 * Проводится тем же боевым движком, но без отдельной Плитки Действия.
 */
const resolveAbilityAttack = (
  state: GameState,
  attacker: Unit,
  target: Unit,
  tile: ActionTile,
  reason: string,
): {
  units: Unit[];
  stats: Record<PlayerId, PlayerScenarioStats>;
  faithMarkers: Record<PlayerId, number>;
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>;
  logs: string[];
} => {
  const { context } = buildAttackContextFor(state, attacker, target, tile, {
    reaction: true,
  });
  const result = resolveAttack(context, target.name);
  let units = state.units;
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  let faithByDomain = { ...state.faithByDomain };
  const logs = [
    `«${reason}»: «${attacker.name}» атакует «${target.name}» (${describeDice(result.attackDice)}).`,
  ];

  const attackerFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    attacker.player,
    result.faithToAttacker,
    attacker.domain,
    attacker,
  );
  faithMarkers = attackerFaith.faithMarkers;
  faithByDomain = attackerFaith.faithByDomain;
  stats = attackerFaith.stats;

  const defenderFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    target.player,
    result.faithToDefender,
    target.domain,
    target,
  );
  faithMarkers = defenderFaith.faithMarkers;
  faithByDomain = defenderFaith.faithByDomain;
  stats = defenderFaith.stats;

  if (result.damageToDefender > 0) {
    const applied = damageUnit(
      { ...state, units, stats },
      target.id,
      result.damageToDefender,
      {
        killer: attacker,
        attackCritical: dealtCriticalDamage(result),
      },
    );
    units = applied.units;
    stats = applied.stats;
    logs.push(...applied.logs);
  }

  if (result.stateMarker && result.damageToDefender > 0) {
    const targetNow = units.find(item => item.id === target.id);
    if (targetNow && targetNow.hp > 0) {
      const marker = addStateMarker(
        targetNow,
        result.stateMarker,
        attacker.size === 'huge',
      );
      if (marker.applied) {
        units = units.map(item =>
          item.id === target.id ? marker.unit : item,
        );
        logs.push(`Цель получает Маркер «${STATE_MARKER_LABEL[result.stateMarker]}».`);
      }
    }
  }

  if (result.effectMarkers.length > 0 || result.effectStatuses.length > 0) {
    const applied = applyCombatEffectConditions(
      units,
      target.id,
      result.effectMarkers,
      result.effectStatuses,
      reason,
    );
    units = applied.units;
    logs.push(...applied.logs);
  }

  if (tile.chain && result.damageToDefender > 0) {
    const chained = resolveChainFollowUps(
      { ...state, units, stats },
      units,
      stats,
      attacker,
      target,
      tile,
      true,
    );
    units = chained.units;
    stats = chained.stats;
    logs.push(...chained.logs);
  }

  logs.push(`Итог: ${result.summary}.`);
  return { units, stats, faithMarkers, faithByDomain, logs };
};

export const useGameStore = create<GameState>((set, get) => ({
  grid: initialHexes,
  hexsonCenters: initialHexsonCenters,
  terrain: generateBattleTerrain(initialHexes, initialHexsonCenters, {
    coverKind: 'ruins',
    coverCount: 3,
  }),
  units: [],
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  scenarioMarkers: [],
  relicDeck: [],

  activeUnitId: null,
  reachable: [],
  currentPlayer: 'player1',
  logs: [],
  battleJournal: emptyBattleJournal(),

  scenario: 'meetingEngagement',
  turn: 1,
  phase: 'startOfTurn',
  initiativeWinner: null,
  initiativeRolls: [],
  initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
  activation: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  stats: { player1: emptyStats(), player2: emptyStats() },
  faithMarkers: { player1: 0, player2: 0 },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  etherMarkers: { player1: 0, player2: 0 },
  crystals: { player1: 0, player2: 0 },
  vendettaKillerIds: {},
  godCards: { player1: 0, player2: 0 },
  godDeck: { player1: [], player2: [] },
  godHand: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  pendingGodCard: null,

  pendingGodCardPlayer: null,
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingFaithChoices: [],
  pendingSealFaith: null,
  pendingPotion: null,
  pendingLifeConduit: null,
  pendingDeathConduit: null,
        pendingSmokeCharge: null,
  pendingForetell: null,
  pendingSpoilage: null,
  pendingFeast: null,
  pendingTakeItem: null,
  pendingRampageCancel: null,
  pendingBellyEmptying: null,
  pendingAbilityChoice: null,
  pendingFaithAction: null,
  sealResumeKey: null,
  pendingSurface: null,
  godStack: [],
  godPriority: null,
  godPasses: 0,
  resolvingGodCardPlayer: null,
  pendingWhirlwindDomain: null,
  investigateWhirlwindId: null,
  whirlwindDomainOverride: null,
  score: null,
  matchFinished: false,

  setupStage: 'scenario',
  attacker: null,
  attackerZone: null,
  deploymentZones: [],
  deployingPlayer: null,
  setupInitiativeWinner: null,

  startGameWithRosters: (p1Units, p2Units, options = {}) => {
    archiveStoredBattleJournal();
    archiveBattleJournal(get().battleJournal);
    const grantDeploymentAbilities = (army: Unit[]): Unit[] => {
      let result = [...army];
      for (const guide of army.filter(unit =>
        hasAbility(unit, 'ПРОВОДНИК ИЗ ПУСТОШЕЙ'),
      )) {
        const index = result.findIndex(
          unit =>
            unit.player === guide.player &&
            unit.id !== guide.id &&
            unit.size === 'infantry' &&
            !hasAbility(unit, 'АВАНГАРД - УРОВЕНЬ 1') &&
            !hasAbility(unit, 'АВАНГАРД - УРОВЕНЬ 2'),
        );
        if (index >= 0) {
          result[index] = {
            ...result[index],
            abilities: [
              ...(result[index].abilities ?? []),
              { name: 'АВАНГАРД - УРОВЕНЬ 1', text: '' },
            ],
          };
        }
      }
      // «Бросок Малого Голема»: Осадный Голем получает метательное действие.
      const smallGolem = result.find(unit =>
        /МАЛЫЙ ГОЛЕМ/i.test(unit.name),
      );
      if (smallGolem) {
        result = result.map(unit => {
          if (
            unit.player !== smallGolem.player ||
            !/ОСАДНЫЙ ГОЛЕМ/i.test(unit.name) ||
            unit.attackTiles.some(tile => tile.id === 'ability:throw_golem')
          ) {
            return unit;
          }
          return {
            ...unit,
            attackTiles: [
              ...unit.attackTiles,
              {
                id: 'ability:throw_golem',
                name: 'Бросок Камня',
                kind: 'rangedAttack',
                timeCost: 1,
                range: 4,
                damage: 5,
                damageType: 'physical',
                pool: { attack: 1, mastery: 0, agility: 0 },
                description:
                  'Малый Голем наносит удар; после атаки он смещается к цели.',
              },
            ],
          };
        });
      }

      // «Пища Брумгаров»: котлы дают союзным Брумгарам действие.
      for (const boiler of result.filter(unit =>
        (unit.abilities ?? []).some(ability =>
          ability.name.toUpperCase().includes('ПИЩА БРУМГАРОВ'),
        ),
      )) {
        const meal = boiler.attackTiles.find(tile =>
          /ОПУСТОШИТЬ КОТЕЛ/i.test(tile.name),
        );
        if (!meal) continue;
        result = result.map(unit =>
          unit.player === boiler.player &&
          hasKeyword(unit, 'БРУМГАР') &&
          !(unit.attackTiles ?? []).some(tile =>
            tile.id.startsWith(`boiler:${boiler.id}:`),
          )
            ? {
                ...unit,
                attackTiles: [
                  ...unit.attackTiles,
                  {
                    ...meal,
                    id: `boiler:${boiler.id}:${meal.id}`,
                    name: `${meal.name} (${boiler.name})`,
                  },
                ],
              }
            : unit,
        );
      }
      // «Лидер Стаи»: Зурбаги теряют «Совместную Актив.
      if (
        result.some(
          unit => unit.isLeader && hasAbility(unit, 'ЛИДЕР СТАИ'),
        )
      ) {
        result = result.map(unit =>
          hasKeyword(unit, 'ЗУРБАГ')
            ? { ...unit, coActivationGroupId: undefined }
            : unit,
        );
      }
      return result;
    };
    activationStartSnapshot = null;
    activationStartUnitId = null;
    const scenario = options.scenario ?? get().scenario;
    const definition = SCENARIOS[scenario];

    // Шаг 1: подготовка поля строго по «Схеме Расстановки» сценария.
    const centers = Array.from(initialHexsonCenters).map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    });
    const field = prepareScenarioField(scenario, initialHexes, centers, {
      hazard: options.hazard,
    });

    const center = field.center;
    const deck1 = shuffleCards(options.godCards?.player1 ?? []);
    const deck2 = shuffleCards(options.godCards?.player2 ?? []);
    const hand1 = deck1.slice(0, 2);
    const hand2 = deck2.slice(0, 2);
    const army1 = grantDeploymentAbilities(
      p1Units.map((template, index) =>
        unitFromRoster(template, 'player1', center, index),
      ),
    );
    const army2 = grantDeploymentAbilities(
      p2Units.map((template, index) =>
        unitFromRoster(template, 'player2', center, index),
      ),
    );

    set({
      terrain: field.terrain,
      units: [...army1, ...army2],
      whirlwinds: field.whirlwinds,
      poisonClouds: [],
      smokeCharges: [],
      scenarioMarkers: field.markers,
      battleJournal: createBattleJournal({
        scenario,
        hazard: options.hazard ?? 'none',
        player1Units: p1Units,
        player2Units: p2Units,
        godCards: options.godCards,
      }),
      relicDeck: scenario === 'lostRelic' ? createRelicDeck() : [],
      deploymentZones: field.zones,
      scenario,
      turn: 1,
      phase: 'startOfTurn',
      currentPlayer: 'player1',
      initiativeWinner: null,
      initiativeRolls: [],
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
      activeUnitId: null,
      activation: null,
      reachable: [],
      pendingAttack: null,
      pendingAttackStage: null,
      pendingStep11: null,
      stats: { player1: emptyStats(), player2: emptyStats() },
      faithMarkers: { player1: 0, player2: 0 },
      faithByDomain: {
        player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
        player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      },
      etherMarkers: { player1: 0, player2: 0 },
      crystals: { player1: 0, player2: 0 },
  vendettaKillerIds: {},
      godCards: { player1: hand1.length, player2: hand2.length },
      godDeck: { player1: deck1.slice(2), player2: deck2.slice(2) },
      godHand: { player1: hand1, player2: hand2 },
      godDiscard: { player1: [], player2: [] },
      pendingGodCard: null,

      pendingGodCardPlayer: null,
      godReactionWindow: null,
      godReactionSkipKey: null,
      pendingFaithChoices: [],
      pendingSealFaith: null,
      pendingPotion: null,
      pendingLifeConduit: null,
      pendingDeathConduit: null,
        pendingSmokeCharge: null,
      pendingForetell: null,
      pendingSpoilage: null,
      pendingFeast: null,
      pendingTakeItem: null,
      pendingRampageCancel: null,
      pendingBellyEmptying: null,
      pendingAbilityChoice: null,
  pendingFaithAction: null,
  sealResumeKey: null,
  pendingSurface: null,
      godStack: [],
      godPriority: null,
      godPasses: 0,
      resolvingGodCardPlayer: null,
      pendingWhirlwindDomain: null,
      investigateWhirlwindId: null,
      whirlwindDomainOverride: null,
      matchFinished: false,
      setupStage: 'initiative',
      attacker: null,
      attackerZone: null,
      deployingPlayer: null,
      setupInitiativeWinner: null,
      logs: [
        createNewLog(`Сценарий «${definition.name}»: ${definition.summary}`, 'Шаг 1'),
        createNewLog(
          `Поле подготовлено по схеме сценария: ${field.whirlwinds.length} Эфирных Вихрей, ${field.markers.length} Маркеров Сценария.`,
          'Шаг 1',
        ),
        createNewLog(
          `Шаг 2: бросьте инициативу тремя Кубиками Атаки. Победитель выберет Атакующего Игрока.`,
          'Шаг 2',
        ),
      ],
    });

    recordJournalEvent({
      type: 'battle_start',
      step: 'Шаг 1',
      data: {
        scenario,
        hazard: options.hazard ?? 'none',
        player1Units: army1.length,
        player2Units: army2.length,
        whirlwinds: field.whirlwinds.length,
        scenarioMarkers: field.markers.length,
        deploymentZones: field.zones.length,
      },
    });
  },

  setDefenseChoice: choice => set({ defenseChoice: choice }),

  logAgentDecision: (text, data) => {
    recordJournalEvent({
      type: 'agent_decision',
      step: 'Агент',
      data: { text, ...data },
    });
  },

  godCardStatus: slug => {
    const state = get();
    const preferred =
      state.godReactionWindow?.player ??
      state.godPriority ??
      state.currentPlayer;
    const player = (
      [
        preferred,
        otherPlayer(preferred),
        'player1',
        'player2',
      ] as PlayerId[]
    ).find(candidate =>
      state.godHand[candidate].some(item => item.slug === slug),
    ) ?? preferred;
    const card = state.godHand[player].find(item => item.slug === slug);
    if (!card) return { allowed: false, reason: 'Этой Карты Бога нет в руке.' };
    if (!SUPPORTED_GOD_CARDS.has(card.slug)) {
      return { allowed: false, reason: 'Карта отсутствует в реестре эффектов.' };
    }
    if (state.godReactionWindow) {
      const pattern =
        state.godReactionWindow.timing === 'activationStart'
          ? GOD_START_WINDOW_RE
          : state.godReactionWindow.timing === 'activationEnd'
            ? GOD_END_WINDOW_RE
            : GOD_COMBAT_DEFENSE_RE;
      if (!pattern.test(card.conditionText ?? '')) {
        return {
          allowed: false,
          reason: 'Сейчас открыто окно Карт Богов для другого момента.',
        };
      }
    }
    if (!canPayGodCard(player, card, state.faithByDomain)) {
      const need = Object.entries(godCardDomainCost(card)) as Array<
        [DomainSlug, number]
      >;
      const needText = need
        .filter(([, amount]) => amount > 0)
        .map(([domain, amount]) => `${DOMAIN_LABEL[domain]} — ${amount}`)
        .join(', ');
      const haveText = (
        Object.entries(state.faithByDomain[player]) as Array<
          [DomainSlug, number]
        >
      )
        .map(([domain, amount]) => `${DOMAIN_LABEL[domain]} ${amount}`)
        .join(', ');
      return {
        allowed: false,
        reason:
          `Не хватает цветных Маркеров Веры. Нужно: ${needText || '—'}. ` +
          `Есть: ${haveText}. Всего Маркеров Веры: ${state.faithMarkers[player]}.`,
      };
    }
    return godCardWindow(card, state);
  },

  prepareGodCard: slug => {
    const state = get();
    if (state.resolvingGodCardPlayer && state.pendingGodCard) {
      log('Сначала завершите разрешение текущей Карты Бога.', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (['godHex', 'godChoice', 'returnHex', 'madnessTarget', 'denialTarget', 'strikeShadowTarget'].includes(String(currentSelection(state.selectionStack)?.payload?.purpose ?? ''))) {
      log('Сначала разрешите выбор текущей Карты Богов.', 'Карты Богов');
      return;
    }
    const preferred =
      state.godReactionWindow?.player ??
      state.godPriority ??
      state.currentPlayer;
    const player = (
      [
        preferred,
        otherPlayer(preferred),
        'player1',
        'player2',
      ] as PlayerId[]
    ).find(candidate =>
      state.godHand[candidate].some(item => item.slug === slug),
    ) ?? preferred;
    const card = state.godHand[player].find(item => item.slug === slug);
    if (!card) {
      log('Этой Карты Бога нет в руке.', 'Карты Богов');
      return;
    }
    if (!SUPPORTED_GOD_CARDS.has(card.slug)) {
      log(
        '«' + card.name + '»: карта отсутствует в реестре эффектов.',
        'Карты Богов',
      );
      return;
    }
    const cost = godCardCost(card);
    if (!canPayGodCard(player, card, state.faithByDomain)) {
      log(
        '«' +
          card.name +
          '»: не хватает цветных Маркеров Веры (нужно ' +
          cost +
          '). Есть: ' +
          Object.entries(state.faithByDomain[player])
            .map(([domain, amount]) => domain + ' ' + amount)
            .join(', '),
        'Карты Богов',
      );
      return;
    }
    const window = godCardWindow(card, state);
    if (!window.allowed) {
      log('«' + card.name + '»: ' + window.reason, 'Карты Богов');
      return;
    }
    set({ pendingGodCard: card, pendingGodCardPlayer: player });
    log('«' + card.name + '»: выберите цель карты (стоимость ' + cost + ' Веры).', 'Карты Богов');
  },

  cancelGodCard: () => {
    const state = get();
    if (!state.pendingGodCard) return;
    set({
      pendingGodCard: null,
      pendingGodCardPlayer: null,
      resolvingGodCardPlayer: null,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.source !== 'godCard',
      ),
      ...(state.godStack.length === 0
        ? { godPriority: null, godPasses: 0 }
        : {}),
    });
    log('Розыгрыш Карты Бога отменён.', 'Карты Богов');
  },

  discardEquipment: (unitId, slug, options = {}) => {
    const state = get();
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    const unit = state.units.find(item => item.id === unitId);
    const equipment = unit?.equipment?.find(item => item.slug === slug && !item.discarded);
    if (!unit || !equipment) return;
    if (
      !options.allowBot &&
      useAgentConfigStore.getState().controllers[unit.player]?.kind !== 'human'
    ) {
      log(
        'Снаряжение миниатюры, которой управляет бот, нельзя сбросить вручную.',
        'Снаряжение',
      );
      return;
    }
    if (state.setupStage !== 'complete' || state.matchFinished) return;
    if (unit.hp <= 0 || unit.dead) {
      log('Снаряжение нельзя применить к погибшей миниатюре.', 'Снаряжение');
      return;
    }
    const supported = new Set([
      ...Object.keys(POTION_MARKER),
      'healing_potion',
      'potion_of_purity',
      'seal_faith',
      'seal_chasm_wings',
      'call_of_the_roots',
      'seal_fire_defence',
      'antidote',
      'food_supplies',
      'reinforced_plates',
      'stasis_pendant',
      'improved_serum',
      'fate_cards',
      'portal_stone',
      'wild_force_pendant',
      'inevitable_merger',
      'planned_ambush',
      'absorption_sphere',
    ]);
    if (!supported.has(slug)) {
      // Общий разбор сбрасываемого снаряжения: снятие Маркера, лечение
      // и базовый бонус Защиты. Остальные эффекты остаются в журнале.
      const text = `${equipment.effectText ?? ''} ${equipment.name}`;
      let next = { ...unit };
      const entries: string[] = [];
      const marker = next.stateMarkers[0];
      if (marker && /(убрать|снять|уберите).{0,24}маркер|маркер.{0,24}(убрать|снять)/i.test(text)) {
        next = removeStateMarker(next, marker);
        entries.push(`Снят Маркер «${STATE_MARKER_LABEL[marker]}».`);
      }
      if (/(исцел|восстанов|лечен)/i.test(text)) {
        const amount = /2\s*Жизн/i.test(text) ? 2 : 1;
        const healed = Math.min(amount, next.maxHp - next.hp);
        next = { ...next, hp: next.hp + healed };
        if (healed > 0) {
          queueLifeConduitHeal(next, healed);
          entries.push(`Восстановлено ${healed} Жизней.`);
        }
      }
      if (/\+1\s*(белый|кубик\S*\s*Защиты)|Защит/i.test(text)) {
        next = { ...next, defenseBonus: next.defenseBonus + 1 };
        entries.push('+1 Защиты до конца Активации.');
      }
      next = {
        ...next,
        equipment: (next.equipment ?? []).map(item =>
          item.slug === slug ? { ...item, discarded: true } : item,
        ),
      };
      set({
        units: state.units.map(item =>
          item.id === unit.id ? next : item,
        ),
      });
      log(
        `«${equipment.name}» сброшено. ${entries.join(' ') || equipment.effectText || ''}`.trim(),
        'Снаряжение',
      );
      return;
    }
    if (POTION_SLUGS.has(slug)) {
      if (state.pendingPotion) {
        log('Сначала подтвердите применение текущего зелья.', 'Снаряжение');
        return;
      }
      if (slug === 'potion_of_purity' && unit.stateMarkers.length === 0) {
        log('«Зелье Чистоты»: у носителя нет Маркеров Состояния.', 'Снаряжение');
        return;
      }
      set({
        pendingPotion: {
          unitId: unit.id,
          player: unit.player,
          unitName: unit.name,
          slug,
          name: equipment.name,
          markers: [...unit.stateMarkers],
        },
      });
      log(
        `«${equipment.name}»: подтвердите применение${slug === 'potion_of_purity' ? ' и выберите снимаемый Маркер' : ''}.`,
        'Снаряжение',
      );
      return;
    }
    if (slug === 'antidote') {
      const next = unit.stateMarkers.includes('poisoned')
        ? removeStateMarker(unit, 'poisoned')
        : { ...unit, defenseBonus: unit.defenseBonus + 1 };
      set({
        units: state.units.map(item =>
          item.id === unit.id
            ? {
                ...next,
                equipment: (next.equipment ?? []).map(equipment =>
                  equipment.slug === 'antidote'
                    ? { ...equipment, discarded: true }
                    : equipment,
                ),
              }
            : item,
        ),
      });
      log(
        `«Противоядие»: «${unit.name}» ${unit.stateMarkers.includes('poisoned') ? 'снимает Отравление' : 'получает +1 Защиты до конца Активации'}.`,
        'Снаряжение',
      );
      return;
    }

    if (slug === 'absorption_sphere') {
      const request = currentSelection(state.selectionStack);
      if (
        request?.payload?.purpose === 'ethereal' &&
        request.payload.stage === 'absorption' &&
        request.options.some(option => option.id === unit.id)
      ) {
        get().chooseEtherealOption(unit.id);
        return;
      }
      log(
        '«Сфера Поглощения»: сбрасывается в момент негативного эффекта Вихря в пределах 2 Гексонов.',
        'Снаряжение',
      );
      return;
    }
    const openTargetChoice = (
      kind: string,
      title: string,
      options: Array<{ id: string; label: string }>,
    ): void => {
      get().openSelection({
        kind: 'option',
        title,
        required: true,
        options,
        payload: {
          purpose: 'equipmentChoice',
          kind,
          unitId: unit.id,
          slug,
        },
      });
    };

    let next: Unit = { ...unit };
    let faithByDomain = { ...state.faithByDomain };
    let faithMarkers = { ...state.faithMarkers };
    const entries: string[] = ['«' + equipment.name + '» сброшена.'];
    let rerollInitiative = false;
    let pendingSealFaith = state.pendingSealFaith;
    if (slug === 'seal_faith') {
      if (state.activation?.unitId !== unit.id) {
        log(
          '«Печать Истовой Веры»: сбрасывается только во время Активации носителя.',
          'Снаряжение',
        );
        return;
      }
      if (state.pendingSealFaith) {
        log('Сначала выберите домен для предыдущей Печати Истовой Веры.', 'Снаряжение');
        return;
      }
      if (next.timeMarkers < 1) {
        log('«Печать Истовой Веры»: нужен 1 Маркер Времени.', 'Снаряжение');
        return;
      }
      next = { ...next, timeMarkers: next.timeMarkers - 1 };
      pendingSealFaith = {
        unitId: unit.id,
        player: unit.player,
        unitName: unit.name,
      };
      entries.push('Потрачен 1 Маркер Времени; выберите домен для Маркера Веры.');
    } else if (slug === 'seal_chasm_wings') {
      const hadRun = next.runMovement !== undefined;
      next = {
        ...next,
        movement: next.movement + 1,
        runMovement: (next.runMovement ?? next.movement * 2) + 1,
        movementBonus: (next.movementBonus ?? 0) + 1,
        runBonus: hadRun ? (next.runBonus ?? 0) + 1 : next.runBonus,
      };
      entries.push('Шаг и Бег +1 Гексон до конца Активации.');
    } else if (slug === 'call_of_the_roots') {
      const hadRun = next.runMovement !== undefined;
      next = {
        ...next,
        movement: next.movement + 2,
        runMovement: (next.runMovement ?? next.movement * 2) + 2,
        movementBonus: (next.movementBonus ?? 0) + 2,
        runBonus: hadRun ? (next.runBonus ?? 0) + 2 : next.runBonus,
      };
      entries.push('Шаг и Бег +2 Гекса до конца Активации.');
    } else if (slug === 'seal_fire_defence') {
      next = { ...next, defenseBonus: next.defenseBonus + 2 };
      entries.push('+2 Защиты до конца Активации.');
    } else if (slug === 'improved_serum') {
      log(
        '«Усиленная Сыворотка» сбрасывается только после провального броска «Сыворотки Не-Жизни» — в окне спасения от смерти.',
        'Снаряжение',
      );
      return;
    } else if (slug === 'planned_ambush') {
      if (state.phase !== 'initiative') {
        log(
          '«Спланированная Засада»: сбрасывается в Фазе III перед броском инициативы.',
          'Снаряжение',
        );
        return;
      }
      if (unit.flankEntryTurn !== state.turn - 1) {
        log(
          '«Спланированная Засада»: носитель не выходил с фланга в прошлом Ходу.',
          'Снаряжение',
        );
        return;
      }
      rerollInitiative = true;
      entries.push('Инициатива будет переброшена.');
    } else if (slug === 'inevitable_merger') {
      if (state.turn !== 3 || state.phase !== 'startOfTurn') {
        log(
          '«Неизбежное Слияние»: сбрасывается в начале 3-го Хода.',
          'Снаряжение',
        );
        return;
      }
      const valafarTiles: ActionTile[] = [
        {
          id: 'valafar-axe',
          name: 'Удар Секирой',
          kind: 'meleeAttack',
          timeCost: 1,
          range: 2,
          damage: 3,
          damageType: 'physical',
          pool: { attack: 3, mastery: 2, agility: 1 },
          armorPiercing: 2,
          breaching: true,
          description: 'Пробивание; Бронебойный Ур.2.',
        },
        {
          id: 'valafar-whirl',
          name: 'Круговая Атака',
          kind: 'meleeAttack',
          timeCost: 1,
          range: 1,
          damage: 3,
          damageType: 'physical',
          pool: { attack: 2, mastery: 2, agility: 1 },
          breaching: true,
          area: 'area',
          description: 'Пробивание; Круговая атака.',
        },
        {
          id: 'valafar-concentrate',
          name: 'Концентрация',
          kind: 'concentrate',
          timeCost: 1,
          range: 0,
          pool: { attack: 1, mastery: 0, agility: 0 },
        },
        {
          id: 'valafar-defend',
          name: 'Защита',
          kind: 'defend',
          timeCost: 0,
          range: 0,
          reaction: true,
        },
      ];
      next = {
        ...next,
        name: 'Валафар, Кровавый Истязатель',
        maxHp: 8,
        hp: 8,
        movement: 4,
        runMovement: 7,
        size: 'infantry',
        defensePool: { defense: 1, agility: 1 },
        attackTiles: valafarTiles,
        cardActions: true,
        keywords: ['Живой', 'Демон', 'Бездна', 'Воин', 'Персонаж', 'Секира'],
        abilities: [
          { name: 'ЗАЩИТА ОТ ОГНЯ УРОВЕНЬ 1', text: '+1 кубик Защиты от огня.' },
          { name: 'БЕССТРАШИЕ', text: 'Иммунитет к Панике, Страху и Ужасу.' },
        ],
        transformed: true,
        stateMarkers: [],
        statuses: [],
        timeMarkers: 2,
        activated: false,
      };
      entries.push('«Неизбежное Слияние»: носитель трансформирован в Валафара.');
    } else if (slug === 'wild_force_pendant') {
      const covers = landscapeElements(state.terrain, state.hexsonCenters).filter(
        element => element.type === 'ruins' || element.type === 'etherCrystals',
      );
      if (covers.length === 0) {
        log('«Кулон Дикой Силы»: на поле нет Объёмного Ландшафта.', 'Снаряжение');
        return;
      }
      openTargetChoice(
        'wildForce',
        '«Кулон Дикой Силы»: выберите Объёмный Ландшафт',
        covers.map(element => ({
          id: hexKey(element.hex),
          label: `${TERRAIN_LABEL[element.type]} ${hexKey(element.hex)}`,
        })),
      );
      return;
    } else if (slug === 'portal_stone') {
      const partners = state.units.filter(
        item =>
          item.player === unit.player &&
          item.id !== unit.id &&
          item.hp > 0 &&
          !item.dead &&
          (/Абгорр/i.test(item.name) || /Чазз/i.test(item.name)),
      );
      if (partners.length === 0) {
        log('«Портальный камень»: нет союзного Абгорра или Чазза.', 'Снаряжение');
        return;
      }
      openTargetChoice(
        'portalStone',
        '«Портальный камень»: выберите союзника для обмена местами',
        partners.map(item => ({ id: item.id, label: item.name })),
      );
      return;
    } else if (slug === 'fate_cards') {
      const stage = state.pendingAttackStage;
      const pendingRoll = state.pendingActionRoll;
      if (stage && stage.attackerId === unit.id) {
        const attackDice = stage.attackDice.map(die =>
          die.type === 'attack' ? rerollDie(die) : die,
        );
        const steps = [
          ...stage.steps,
          {
            step: 2,
            title: 'Карты Судьбы',
            detail: `Все Кубики Атаки переброшены → ${describeDice(attackDice)}`,
          },
        ];
        set({
          pendingAttackStage: {
            ...stage,
            attackDice,
            steps,
            staged: { ...stage.staged, attackDice, steps },
          },
        });
        entries.push('«Карты Судьбы»: все Кубики Атаки носителя переброшены.');
      } else if (pendingRoll && pendingRoll.unitId === unit.id) {
        const dice = pendingRoll.dice.map(die =>
          die.type === 'attack' ? rerollDie(die) : die,
        );
        set({
          pendingActionRoll: { ...pendingRoll, dice },
        });
        entries.push(
          `«Карты Судьбы»: Кубики Атаки действия переброшены → ${describeDice(dice)}.`,
        );
      } else {
        log(
          '«Карты Судьбы»: можно сбросить только во время действия носителя с Кубиками Атаки.',
          'Снаряжение',
        );
        return;
      }
    } else if (slug === 'reinforced_plates') {
      next = { ...next, ignoreArmorPiercing: true };
      entries.push('Игнорирует Бронебойность и Пробивание до конца Активации.');
    } else if (slug === 'stasis_pendant') {
      const candidates = state.whirlwinds.filter(
        whirlwind =>
          whirlwind.position &&
          hexsonDistance(
            hexsonOf(unit.position, state.hexsonCenters),
            whirlwind.position,
          ) <= 1,
      );
      if (candidates.length === 0) {
        log('«Кулон Эфирного Стасиса»: в пределах 1 Гексона нет Вихря.', 'Снаряжение');
        return;
      }
      openTargetChoice(
        'stasisPendant',
        '«Кулон Эфирного Стасиса»: выберите Вихрь',
        candidates.map(whirlwind => ({
          id: whirlwind.id,
          label: `Вихрь ${whirlwind.position.q},${whirlwind.position.r} · Эфир ${whirlwind.etherCrystals}`,
        })),
      );
      return;
    } else if (slug === 'food_supplies') {
      const gained = gainStatus(next, 'rampage');
      next = gained.unit;
      entries.push(gained.log);
    }
    const equipmentNext = (next.equipment ?? []).map(item =>
      item.slug === slug ? { ...item, discarded: true } : item,
    );
    next = { ...next, equipment: equipmentNext };
    set({
      units: state.units.map(item => (item.id === unit.id ? next : item)),
      faithMarkers,
      faithByDomain,
      pendingSealFaith,
    });
    addLogs(entries.map(text => ({ text, step: 'Снаряжение' })));
    if (rerollInitiative) {
      set({ initiativeWinner: null, initiativeRolls: [] });
      get().rollInitiative();
    }
  },

  chooseEquipmentChoice: optionId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; kind?: string; unitId?: string; slug?: string }
      | undefined;
    if (
      !request ||
      payload?.purpose !== 'equipmentChoice' ||
      !payload.kind ||
      !payload.unitId ||
      !payload.slug ||
      !request.options.some(option => option.id === optionId)
    ) {
      return;
    }
    const unit = state.units.find(item => item.id === payload.unitId);
    if (!unit) return;

    const discardItem = (target: Unit): Unit => ({
      ...target,
      equipment: (target.equipment ?? []).map(item =>
        item.slug === payload.slug
          ? { ...item, discarded: true }
          : item,
      ),
    });

    if (payload.kind === 'portalStone') {
      const partner = state.units.find(
        item => item.id === optionId && item.id !== unit.id,
      );
      if (!partner) return;
      const units = state.units.map(item => {
        if (item.id === unit.id) {
          return { ...discardItem(item), position: partner.position };
        }
        if (item.id === partner.id) {
          return { ...item, position: unit.position };
        }
        return item;
      });
      set({
        units,
        selectionStack: popSelection(state.selectionStack),
      });
      log(
        `«Портальный камень»: «${unit.name}» и «${partner.name}» поменялись местами.`,
        'Снаряжение',
      );
      return;
    }

    if (payload.kind === 'stasisPendant') {
      const whirlwind = state.whirlwinds.find(item => item.id === optionId);
      if (!whirlwind) return;
      set({
        units: state.units.map(item =>
          item.id === unit.id ? discardItem(item) : item,
        ),
        whirlwinds: state.whirlwinds.map(item =>
          item.id === whirlwind.id ? { ...item, skipNextMove: true } : item,
        ),
        selectionStack: popSelection(state.selectionStack),
      });
      log(
        `«Кулон Эфирного Стасиса»: Вихрь ${whirlwind.position.q},${whirlwind.position.r} пропустит следующее движение.`,
        'Снаряжение',
      );
      return;
    }

    if (payload.kind === 'wildForce') {
      if (!state.terrain.has(optionId)) return;
      const [q, r] = optionId.split(',').map(Number);
      const elementHexes = landscapeElementHexes(
        state.terrain,
        { q, r },
        state.hexsonCenters,
      );
      const terrain = new Map(state.terrain);
      for (const elementHex of elementHexes) {
        terrain.delete(hexKey(elementHex));
      }
      let units = state.units;
      let stats = state.stats;
      const targets = units.filter(
        item =>
          item.id !== unit.id &&
          item.hp > 0 &&
          !item.dead &&
          elementHexes.some(elementHex => hexDistance(item.position, elementHex) <= 1),
      );
      const damageLogs: string[] = [];
      for (const target of targets) {
        const applied = damageUnit(
          { ...state, units, stats },
          target.id,
          1,
        );
        units = applied.units;
        stats = applied.stats;
        damageLogs.push(...applied.logs);
      }
      units = units.map(item =>
        item.id === unit.id ? discardItem(item) : item,
      );
      set({
        units,
        stats,
        terrain,
        selectionStack: popSelection(state.selectionStack),
      });
      addLogs([
        {
          text: `«Кулон Дикой Силы»: уничтожен Объёмный Ландшафт в ${optionId}; задето миниатюр: ${targets.length}.`,
          step: 'Снаряжение',
        },
        ...damageLogs.map(text => ({ text, step: 'Снаряжение' })),
      ]);
      return;
    }
  },

  resolveFaithActionCancellation: optionId => {
    const state = get();
    const pending = state.pendingFaithAction;
    if (!pending) return;
    if (optionId === 'decline') {
      set({
        pendingFaithAction: null,
        sealResumeKey: `${pending.unitId}:${pending.actionId}`,
      });
      log(
        `«Печать Искоренения Ереси» не применена — действие «${pending.actionName}» продолжается.`,
        'Снаряжение',
      );
      get().selectAction(pending.actionId);
      return;
    }

    const bearer = state.units.find(
      item => item.id === optionId && pending.bearerIds.includes(item.id),
    );
    const actor = state.units.find(item => item.id === pending.unitId);
    const activation = state.activation;
    if (!bearer || !actor || !activation) return;
    if (actor.timeMarkers < pending.timeCost) {
      log('«Печать Искоренения Ереси»: недостаточно Маркеров Времени у действующей миниатюры.', 'Снаряжение');
      return;
    }
    if (
      !canPayDomainCost(
        pending.player,
        pending.faithCost,
        state.faithByDomain,
      )
    ) {
      log('«Печать Искоренения Ереси»: действующей миниатюре не хватает Веры.', 'Снаряжение');
      return;
    }

    const totalFaith = Object.values(pending.faithCost).reduce(
      (sum, amount) => sum + (amount ?? 0),
      0,
    );
    const faithByDomain = payDomainCost(
      pending.player,
      pending.faithCost,
      state.faithByDomain,
    );
    const faithMarkers = {
      ...state.faithMarkers,
      [pending.player]: Math.max(
        0,
        state.faithMarkers[pending.player] - totalFaith,
      ),
    };
    const units = state.units.map(item => {
      if (item.id === actor.id) {
        return {
          ...item,
          timeMarkers: Math.max(0, item.timeMarkers - pending.timeCost),
        };
      }
      if (item.id === bearer.id) {
        return {
          ...item,
          equipment: (item.equipment ?? []).map(equipment =>
            equipment.slug === 'seal_of_the_eradication_of_heresy'
              ? { ...equipment, discarded: true }
              : equipment,
          ),
        };
      }
      return item;
    });

    set({
      units,
      faithByDomain,
      faithMarkers,
      pendingFaithAction: null,
      sealResumeKey: null,
      activation: {
        ...activation,
        usage: {
          actionIds: [...activation.usage.actionIds, pending.actionId],
          attackUsed: activation.usage.attackUsed,
          timeSpent: activation.usage.timeSpent + pending.timeCost,
        },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
      },
      reachable: [],
    });
    log(
      `«Печать Искоренения Ереси»: «${bearer.name}» сбрасывает печать и отменяет эффект действия «${pending.actionName}» у «${actor.name}». Стоимость действия оплачена.`,
      'Снаряжение',
    );
  },

  resolveSurfacePlacement: hex => {
    const state = get();
    const pending = state.pendingSurface;
    if (!pending) return false;
    const unit = state.units.find(item => item.id === pending.unitId);
    const activation = state.activation;
    if (!unit || !activation) return false;
    const tile = unit.attackTiles.find(item => item.id === pending.actionId);
    if (!tile) return false;
    if (unit.timeMarkers < tile.timeCost) {
      log('«Выйти на поверхность»: недостаточно Маркеров Времени.', 'Снаряжение');
      return false;
    }
    const orientation = unit.burrowOriginOrientation ?? unit.orientation;
    // Для Большой и Огромной Миниатюры клик по любому Гексу следа сводится
    // к якорю-центру Гексона; позиция миниатюры всегда должна быть якорем.
    const destination = footprintAt(
      unit,
      hex,
      state.hexsonCenters,
      orientation,
    ).anchor;
    if (!pending.options.some(option => hexKey(option) === hexKey(destination))) {
      return false;
    }
    const movedUnit: Unit = {
      ...unit,
      position: destination,
      orientation,
      underground: false,
      burrowOrigin: undefined,
      burrowOriginOrientation: undefined,
      timeMarkers: unit.timeMarkers - tile.timeCost,
    };
    const lindwurm = hasLindwurmBody(unit);
    let units = state.units;
    let stats = state.stats;
    let scenarioMarkers = state.scenarioMarkers;
    const quakeLogs: string[] = [];

    if (lindwurm) {
      const finalFootprint = footprintAt(
        unit,
        destination,
        state.hexsonCenters,
        orientation,
      );
      if (!finalFootprint.hexes.every(inBounds)) return false;
      if (finalFootprint.hexes.some(cell => isCoverCell(state.terrain, cell))) {
        return false;
      }
      const pushedIds = deployedUnits(state.units)
        .filter(
          other =>
            other.id !== unit.id &&
            footprintsOverlap(
              finalFootprint,
              unitFootprint(other, state.hexsonCenters),
            ),
        )
        .map(other => other.id);
      const pushed = pushOverlappingUnits(
        state,
        state.units,
        movedUnit,
        destination,
      );
      if (!pushed.ok) {
        log('«Выйти на поверхность»: выталкивание невозможно.', 'Снаряжение');
        return false;
      }
      units = pushed.units.map(item =>
        item.id === unit.id ? movedUnit : item,
      );
      quakeLogs.push(...pushed.logs);
      scenarioMarkers = state.scenarioMarkers.filter(
        marker => marker.id !== `lindwurm-tail-${unit.id}`,
      );

      // «Сотрясение Земли»: все вытолкнутые становятся целью одной атаки.
      if (pushedIds.length > 0) {
        const quakeTile: ActionTile = {
          id: 'lindwurm-earthquake',
          name: 'Сотрясение Земли',
          kind: 'meleeAttack',
          timeCost: 0,
          range: 1,
          damage: 3,
          damageType: 'physical',
          pool: { attack: 2, agility: 0, mastery: 0 },
        };
        let firstResult: AttackResult | null = null;
        for (const targetId of pushedIds) {
          const current = units.find(item => item.id === targetId);
          if (!current || current.hp <= 0 || current.dead) continue;
          const quakeContext = buildAttackContextFor(
            { ...state, units, stats },
            movedUnit,
            current,
            quakeTile,
            { reaction: true },
          ).context;
          const quakeResult = resolveAttack(
            firstResult
              ? {
                  ...quakeContext,
                  attackDiceReady: true,
                  initialAttackDice: [...firstResult.attackDice],
                }
              : quakeContext,
            current.name,
          );
          if (!firstResult) firstResult = quakeResult;
          if (quakeResult.damageToDefender > 0) {
            const applied = damageUnit(
              { ...state, units, stats },
              current.id,
              quakeResult.damageToDefender,
              {
                killer: movedUnit,
                attackCritical: dealtCriticalDamage(quakeResult),
              },
            );
            units = applied.units;
            stats = applied.stats;
            quakeLogs.push(
              `«Сотрясение Земли»: «${current.name}» получает ${quakeResult.damageToDefender} урона.`,
              ...applied.logs,
            );
          } else {
            quakeLogs.push(
              `«Сотрясение Земли»: «${current.name}» урона не получает.`,
            );
          }
        }
      }
    } else {
      const occupied = occupiedHexKeys(
        deployedUnits(state.units),
        state.hexsonCenters,
      );
      if (
        footprintAt(unit, destination, state.hexsonCenters, orientation).hexes.some(
          cell => occupied.has(hexKey(cell)),
        )
      ) {
        return false;
      }
      if (
        footprintAt(unit, destination, state.hexsonCenters, orientation).hexes.some(
          cell => isCoverCell(state.terrain, cell),
        )
      ) {
        return false;
      }
      units = state.units.map(item =>
        item.id === unit.id ? movedUnit : item,
      );
    }

    const tailPart = state.units.find(
      item =>
        item.compositeRole === 'tail' &&
        item.compositeGroupId === unit.compositeGroupId &&
        item.deployed,
    );
    if (tailPart) {
      units = units.map(item =>
        item.id === tailPart.id
          ? { ...item, deployed: false, reserve: false, onPlatform: false }
          : item,
      );
    }

    set({
      units,
      stats,
      scenarioMarkers,
      pendingSurface: null,
      activation: {
        ...activation,
        usage: {
          actionIds: [...activation.usage.actionIds, tile.id],
          attackUsed: activation.usage.attackUsed,
          timeSpent: activation.usage.timeSpent + tile.timeCost,
        },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
      },
      reachable: [],
    });
    addLogs([
      {
        text: `«${unit.name}» выходит на поверхность в ${hexKey(destination)}.`,
        step: 'Снаряжение',
      },
      ...quakeLogs.map(text => ({ text, step: 'Снаряжение' })),
    ]);
    if (isSideWiped(units)) get().finishMatch();
    return true;
  },

  resolveFaithChoice: (id, domain) => {
    const state = get();
    const choice = state.pendingFaithChoices.find(item => item.id === id);
    if (!choice || !choice.domains.includes(domain)) return;
    const pools = { ...state.faithByDomain[choice.player] };
    if (choice.fromDomain !== domain) {
      const available = pools[choice.fromDomain] ?? 0;
      const moved = Math.min(choice.amount, available);
      pools[choice.fromDomain] = available - moved;
      pools[domain] = (pools[domain] ?? 0) + moved;
    }
    set({
      faithByDomain: { ...state.faithByDomain, [choice.player]: pools },
      pendingFaithChoices: state.pendingFaithChoices.filter(item => item.id !== id),
    });
    log(
      `${playerTitle(choice.player)}: Вера за «${choice.unitName}» направлена в домен ${domain}.`,
      'Вера',
    );
  },

  chooseSealFaithDomain: domain => {
    const state = get();
    const pending = state.pendingSealFaith;
    if (!pending || !(domain in DOMAIN_LABEL)) return;
    const faithByDomain = {
      ...state.faithByDomain,
      [pending.player]: {
        ...state.faithByDomain[pending.player],
        [domain]: state.faithByDomain[pending.player][domain] + 1,
      },
    };
    const faithMarkers = {
      ...state.faithMarkers,
      [pending.player]: state.faithMarkers[pending.player] + 1,
    };
    set({
      faithByDomain,
      faithMarkers,
      pendingSealFaith: null,
    });
    log(
      `«Печать Истовой Веры»: «${pending.unitName}» получает 1 Маркер Веры домена «${DOMAIN_LABEL[domain]}».`,
      'Снаряжение',
    );
  },

  confirmPotionUse: marker => {
    const state = get();
    const pending = state.pendingPotion;
    if (!pending) return;
    const unit = state.units.find(item => item.id === pending.unitId);
    if (!unit || unit.hp <= 0 || unit.dead) {
      set({ pendingPotion: null });
      log('Зелье не применено: миниатюра погибла до подтверждения.', 'Снаряжение');
      return;
    }
    const equipment = unit.equipment?.find(
      item => item.slug === pending.slug && !item.discarded,
    );
    if (!equipment) {
      set({ pendingPotion: null });
      return;
    }

    let next: Unit = { ...unit };
    const entries: string[] = [`«${pending.name}» применена.`];
    if (pending.slug === 'potion_of_purity') {
      if (!marker || !pending.markers.includes(marker)) return;
      if (!next.stateMarkers.includes(marker)) {
        set({ pendingPotion: null });
        return;
      }
      next = removeStateMarker(next, marker);
      entries.push(`Снят Маркер «${STATE_MARKER_LABEL[marker]}».`);
    } else if (pending.slug === 'healing_potion') {
      if (next.stateMarkers.includes('bleeding')) {
        next = removeStateMarker(next, 'bleeding');
        entries.push('Снят Маркер «Кровотечение».');
      } else {
        const healed = Math.min(2, next.maxHp - next.hp);
        next = { ...next, hp: next.hp + healed };
        queueLifeConduitHeal(next, healed);
        entries.push(`Восстановлено ${healed} Жизни.`);
      }
    } else {
      const markerToRemove = POTION_MARKER[pending.slug];
      if (markerToRemove) {
        const had = next.stateMarkers.includes(markerToRemove);
        next = removeStateMarker(next, markerToRemove);
        next = { ...next, defenseBonus: next.defenseBonus + 1 };
        entries.push(
          had
            ? `Снят Маркер «${STATE_MARKER_LABEL[markerToRemove]}»; +1 Защиты до конца Активации.`
            : '+1 Защиты до конца Активации.',
        );
      }
    }

    // «Запас Зелий»: при успехе зелёного кубика зелье остаётся в снаряжении.
    let discardPotion = true;
    if (hasAbility(unit, 'ЗАПАС ЗЕЛИЙ')) {
      const stashRoll = rollPool({ attack: 0, agility: 1, mastery: 0 });
      discardPotion = countAnySuccess(stashRoll) === 0;
      entries.push(
        `«Запас Зелий»: ${describeDice(stashRoll)} — ${
          discardPotion
            ? 'зелье сбрасывается.'
            : 'зелье не сбрасывается и остаётся доступным.'
        }`,
      );
    } else {
      entries.push('Зелье сбрасывается.');
    }

    next = {
      ...next,
      equipment: (next.equipment ?? []).map(item =>
        item.slug === pending.slug && discardPotion
          ? { ...item, discarded: true }
          : item,
      ),
    };
    set({
      units: state.units.map(item =>
        item.id === unit.id ? next : item,
      ),
      pendingPotion: null,
    });
    addLogs(entries.map(text => ({ text, step: 'Снаряжение' })));
  },

  cancelPotionUse: () => {
    if (!get().pendingPotion) return;
    set({ pendingPotion: null });
    log('Применение зелья отменено.', 'Снаряжение');
  },

  resolveLifeConduit: optionId => {
    const state = get();
    const pending = state.pendingLifeConduit;
    if (!pending) return;
    if (optionId === 'cancel') {
      set({ pendingLifeConduit: null });
      log('«Проводник Жизни»: передача Жизней отменена.', 'Снаряжение');
      return;
    }
    // ID миниатюры может содержать двоеточия (`p1-hero:richard-0`),
    // поэтому отделяем количество от ID по последнему двоеточию.
    const separator = optionId.lastIndexOf(':');
    if (separator <= 0) return;
    const allyId = optionId.slice(0, separator);
    const amount = Number(optionId.slice(separator + 1));
    if (
      !allyId ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      amount > pending.amountMax
    ) {
      return;
    }
    const source = state.units.find(unit => unit.id === pending.unitId);
    const ally = state.units.find(unit => unit.id === allyId);
    if (
      !source ||
      !ally ||
      source.hp <= 0 ||
      source.dead ||
      ally.hp <= 0 ||
      ally.dead ||
      lifeConduitLevel(ally) < 0 ||
      unitDistance(source, ally, state.hexsonCenters) > 1
    ) {
      set({ pendingLifeConduit: null });
      return;
    }
    if (pending.kind === 'gain') {
      const transferable = Math.min(
        amount,
        ally.maxHp - ally.hp,
        Math.max(0, source.hp - 1),
      );
      if (transferable <= 0) {
        set({ pendingLifeConduit: null });
        return;
      }
      const units = state.units.map(unit => {
        if (unit.id === source.id) {
          return { ...unit, hp: unit.hp - transferable };
        }
        if (unit.id === ally.id) {
          return { ...unit, hp: unit.hp + transferable };
        }
        return unit;
      });
      set({ units, pendingLifeConduit: null });
      log(
        `«Проводник Жизни»: «${source.name}» передаёт ${transferable} полученных Жизней «${ally.name}».`,
        'Снаряжение',
      );
      return;
    }
    const lostToTransfer = Math.min(amount, source.maxHp - source.hp);
    if (lostToTransfer <= 0) {
      set({ pendingLifeConduit: null });
      return;
    }
    const applied = damageUnit(
      { ...state, units: state.units },
      ally.id,
      lostToTransfer,
      { conduitDamage: true },
    );
    const units = applied.units.map(unit =>
      unit.id === source.id
        ? {
            ...unit,
            hp: Math.min(unit.maxHp, unit.hp + lostToTransfer),
          }
        : unit,
    );
    set({
      units,
      stats: applied.stats,
      pendingLifeConduit: null,
    });
    addLogs([
      {
        text: `«Проводник Жизни»: «${source.name}» передаёт ${lostToTransfer} Жизни «${ally.name}».`,
        step: 'Снаряжение',
      },
      ...applied.logs.map(text => ({ text, step: 'Снаряжение' })),
    ]);
    if (isSideWiped(units)) get().finishMatch();
  },

  resolveDeathConduit: optionId => {
    const state = get();
    const pending = state.pendingDeathConduit;
    if (!pending) return;
    if (optionId === 'cancel') {
      set({ pendingDeathConduit: null });
      log('«Проводник Смерти»: ответный урон отменён.', 'Снаряжение');
      return;
    }
    if (!pending.candidateIds.includes(optionId)) return;
    const victim = state.units.find(
      unit =>
        unit.id === optionId &&
        unit.player !== pending.player &&
        unit.hp > 0 &&
        !unit.dead,
    );
    if (!victim) {
      set({ pendingDeathConduit: null });
      return;
    }
    const applied = damageUnit(
      { ...state, units: state.units },
      victim.id,
      pending.level,
      { conduitDamage: true },
    );
    let units = applied.units;
    const patron = deployedUnits(units).find(
      ally =>
        hasAbility(ally, 'ЛЮБИМИЦА ТЕРНОВНИКА') &&
        ally.player !== victim.player &&
        unitDistance(ally, victim, state.hexsonCenters) <= 1,
    );
    if (patron) {
      units = units.map(unit =>
        unit.id === patron.id
          ? {
              ...unit,
              hp: Math.min(unit.maxHp, unit.hp + pending.level),
            }
          : unit,
      );
    }
    set({
      units,
      stats: applied.stats,
      pendingDeathConduit: null,
        pendingSmokeCharge: null,
    });
    addLogs([
      {
        text: `«Проводник Смерти»: «${pending.sourceName}» наносит ${pending.level} урона «${victim.name}».`,
        step: 'Снаряжение',
      },
      ...(patron
        ? [
            {
              text: `«Любимица Терновника»: «${patron.name}» восстанавливает ${pending.level} Жизней.`,
              step: 'Снаряжение',
            },
          ]
        : []),
      ...applied.logs.map(text => ({ text, step: 'Снаряжение' })),
    ]);
    if (isSideWiped(applied.units)) get().finishMatch();
  },

  resolveSmokeCharge: hex => {
    const state = get();
    const pending = state.pendingSmokeCharge;
    if (!pending) return;
    const key = hexKey(hex);
    if (!pending.candidateHexes.some(item => hexKey(item) === key)) return;
    const attacker = state.units.find(
      item => item.id === pending.attackerId,
    );
    if (!attacker) {
      set({ pendingSmokeCharge: null });
      return;
    }
    const smoke = placeSmokeCharge(state, attacker, hex);
    set({
      smokeCharges: smoke.smokeCharges,
      pendingSmokeCharge: null,
    });
    addLogs(smoke.logs.map(text => ({ text, step: 'Шаг 11' })));
    recordJournalEvent({
      type: 'action',
      step: 'Шаг 11',
      player: pending.player,
      actor: journalUnitRef(attacker),
      data: { action: 'smokeCharge', hex: key },
    });
  },

  resolveForetell: optionId => {
    const state = get();
    const pending = state.pendingForetell;
    if (!pending) return;
    if (optionId === 'keep') {
      set({ pendingForetell: null });
      log('«Предсказать»: верхние карты колод оставлены на месте.', 'Карты Богов');
      return;
    }
    const moveGod = optionId === 'god' || optionId === 'both';
    const moveEthereal = optionId === 'ether' || optionId === 'both';
    let godDeck = state.godDeck;
    if (moveGod && pending.godCard) {
      const deck = [...state.godDeck[pending.player]];
      const first = deck.shift();
      if (first) deck.push(first);
      godDeck = { ...state.godDeck, [pending.player]: deck };
    }
    let ethereal = state.ethereal;
    if (moveEthereal && pending.etherealCard) {
      const deck = [...state.ethereal.deck];
      const first = deck.shift();
      if (first) deck.push(first);
      ethereal = { ...state.ethereal, deck };
    }
    set({ godDeck, ethereal, pendingForetell: null });
    log(
      `«Предсказать»: ${moveGod && pending.godCard ? `Карта Богов «${pending.godCard.name}» отправлена вниз` : 'Карта Богов оставлена сверху'}; ${moveEthereal && pending.etherealCard ? `Карта Эфирных Явлений «${ETHEREAL_PHENOMENA[pending.etherealCard].name}» отправлена вниз` : 'Карта Эфирных Явлений оставлена сверху'}.`,
      'Карты Богов',
    );
  },

  resolveSpoilage: cardIndex => {
    const state = get();
    const pending = state.pendingSpoilage;
    if (!pending) return;
    const hand = state.godHand[pending.opponent];
    const card = pending.cards[cardIndex];
    if (!card || !hand[cardIndex]) return;
    set({
      godHand: {
        ...state.godHand,
        [pending.opponent]: hand.filter((_, index) => index !== cardIndex),
      },
      godDiscard: {
        ...state.godDiscard,
        [pending.opponent]: [...state.godDiscard[pending.opponent], card],
      },
      pendingSpoilage: null,
    });
    log(
      `«Порча»: карта «${card.name}» сброшена из руки ${playerTitle(pending.opponent)}.`,
      'Карты Богов',
    );
  },

  resolveFeastTransfer: (marker, allyId) => {
    const state = get();
    const pending = state.pendingFeast;
    if (!pending) return;
    if (!marker || !allyId) {
      set({ pendingFeast: null });
      log('«Пир»: перенос Маркера отменён.', 'Карты Богов');
      return;
    }
    if (
      !pending.markers.includes(marker) ||
      !pending.allies.some(ally => ally.id === allyId)
    ) {
      return;
    }
    const source = state.units.find(unit => unit.id === pending.sourceUnitId);
    const ally = state.units.find(unit => unit.id === allyId);
    if (
      !source ||
      !ally ||
      !source.stateMarkers.includes(marker) ||
      !ally.deployed ||
      ally.dead ||
      ally.hp <= 0
    ) {
      set({ pendingFeast: null });
      log('«Пир»: перенос невозможен — выбранная миниатюра больше не подходит.', 'Карты Богов');
      return;
    }
    const applied = addStateMarker(ally, marker);
    if (!applied.applied) {
      set({ pendingFeast: null });
      log(
        `«Пир»: Маркер не перенесён — ${applied.reason ?? 'получатель не может его получить'}.`,
        'Карты Богов',
      );
      return;
    }
    set({
      units: state.units.map(unit => {
        if (unit.id === source.id) {
          return {
            ...unit,
            stateMarkers: unit.stateMarkers.filter(item => item !== marker),
          };
        }
        if (unit.id === ally.id) return applied.unit;
        return unit;
      }),
      pendingFeast: null,
    });
    log(
      `«Пир»: Маркер «${STATE_MARKER_LABEL[marker]}» перемещён с «${source.name}» на «${ally.name}».`,
      'Карты Богов',
    );
  },

  selectTakeItemTarget: optionId => {
    const state = get();
    const pending = state.pendingTakeItem;
    if (!pending || !pending.candidates.some(item => item.id === optionId)) {
      return;
    }
    set({ pendingTakeItem: { ...pending, selectedId: optionId } });
  },

  cancelTakeItem: () => {
    const state = get();
    const pending = state.pendingTakeItem;
    if (!pending) return;
    const activation = state.activation;
    set({
      pendingTakeItem: null,
      reachable: [],
      activation:
        activation && activation.unitId === pending.unitId
          ? {
              ...activation,
              selectedActionId: null,
              reachable: [],
              targetIds: [],
              selectedTargetId: null,
              counterOptions: [],
              pendingCounters: [],
            }
          : activation,
    });
    log('«Взять предмет»: действие отменено.', 'Шаг 6');
  },

  resolveRampageCancel: (entryId, cancel) => {
    const state = get();
    const entries = state.pendingRampageCancel ?? [];
    const entry = entries.find(item => item.id === entryId);
    if (!entry) return;
    const normalize = (list: typeof entries) =>
      list.length > 0 ? list : null;
    const unit = state.units.find(item => item.id === entry.unitId);
    if (
      !unit ||
      unit.dead ||
      unit.hp <= 0 ||
      !unit.statuses.includes('rampage')
    ) {
      set({
        pendingRampageCancel: normalize(
          entries.filter(item => item.id !== entryId),
        ),
      });
      log(
        'Окно «Разгула» больше не актуально: миниатюра не имеет статуса.',
        'Статусы',
      );
      return;
    }
    if (!cancel) {
      set({
        pendingRampageCancel: normalize(
          entries.filter(item => item.id !== entryId),
        ),
      });
      log(
        `«${unit.name}» оставляет Маркер «${STATE_MARKER_LABEL[entry.marker]}» и сохраняет «Разгул».`,
        'Статусы',
      );
      return;
    }
    if (!unit.stateMarkers.includes(entry.marker)) {
      set({
        pendingRampageCancel: normalize(
          entries.filter(item => item.id !== entryId),
        ),
      });
      log(
        `Маркер «${STATE_MARKER_LABEL[entry.marker]}» уже снят — «Разгул» не отменяется.`,
        'Статусы',
      );
      return;
    }
    const updated: Unit = {
      ...unit,
      stateMarkers: unit.stateMarkers.filter(marker => marker !== entry.marker),
      statuses: unit.statuses.filter(status => status !== 'rampage'),
    };
    set({
      units: state.units.map(item =>
        item.id === unit.id ? updated : item,
      ),
      pendingRampageCancel: normalize(
        entries.filter(item => item.unitId !== unit.id),
      ),
    });
    log(
      `«${unit.name}» отменяет Маркер «${STATE_MARKER_LABEL[entry.marker]}» и теряет «Разгул».`,
      'Статусы',
    );
  },

  resolveBellyEmptying: destination => {
    const state = get();
    const pending = state.pendingBellyEmptying;
    if (!pending) return;
    const unit = state.units.find(item => item.id === pending.unitId);
    if (!unit || unit.hp <= 0 || unit.dead) {
      set({ pendingBellyEmptying: null });
      log('«Опустошение Брюха»: миниатюра больше не может двигаться.', 'Карты Богов');
      return;
    }
    if (
      destination &&
      !pending.options.some(
        hex => hexKey(hex) === hexKey(destination),
      )
    ) {
      return;
    }
    let units = state.units;
    let stats = state.stats;
    const logs: string[] = [];
    if (destination) {
      const engaged = deployedUnits(units).some(
        enemy =>
          enemy.player !== unit.player &&
          unitsAdjacent(unit, enemy, state.hexsonCenters),
      );
      if (engaged) {
        const outcome = performFreeAttacks(
          { ...state, units, stats },
          unit.id,
          unit.id,
          'Опустошение Брюха',
        );
        units = outcome.units;
        stats = outcome.stats;
        logs.push(...outcome.logs);
      }
      const current = units.find(item => item.id === unit.id);
      if (current && current.hp > 0 && !current.dead) {
        units = units.map(item =>
          item.id === unit.id ? { ...item, position: destination } : item,
        );
        units = syncBoundItemUnits(
          units,
          state.hexsonCenters,
          state.terrain,
        );
        logs.push(
          `«${unit.name}» перемещается на ${hexKey(destination)} по «Опустошению Брюха».`,
        );
      } else {
        logs.push(
          `«${unit.name}» погибает от Свободных Атак до перемещения.`,
        );
      }
    } else {
      logs.push(`«${unit.name}» остаётся на месте.`);
    }
    const remainingIds = pending.remainingIds;
    const nextId = remainingIds.find(id =>
      units.some(
        item =>
          item.id === id &&
          item.player === pending.player &&
          item.hp > 0 &&
          !item.dead,
      ),
    );
    const nextUnit = nextId
      ? units.find(item => item.id === nextId)
      : undefined;
    set({
      units,
      stats,
      scenarioMarkers: syncScenarioMarkers(
        state.scenarioMarkers,
        units,
        state.hexsonCenters,
        state.terrain,
      ),
      pendingBellyEmptying: nextUnit
        ? {
            player: pending.player,
            unitId: nextUnit.id,
            unitName: nextUnit.name,
            options: bellyEmptyingDestinations(state, nextUnit, units),
            remainingIds: remainingIds.slice(
              remainingIds.indexOf(nextUnit.id) + 1,
            ),
          }
        : null,
    });
    addLogs(logs.map(text => ({ text, step: 'Карты Богов' })));
    if (isSideWiped(units)) get().finishMatch();
  },

  resolveTakeItem: () => {
    const state = get();
    const pending = state.pendingTakeItem;
    if (!pending || !pending.selectedId) return;
    const candidate = pending.candidates.find(
      item => item.id === pending.selectedId,
    );
    const unit = state.units.find(item => item.id === pending.unitId);
    const activation = state.activation;
    if (
      !candidate ||
      !unit ||
      unit.hp <= 0 ||
      unit.dead ||
      !unit.deployed ||
      !activation ||
      activation.unitId !== unit.id
    ) {
      set({ pendingTakeItem: null });
      log('«Взять предмет»: выбор больше не действителен.', 'Шаг 6');
      return;
    }
    const tile = actionById(
      unit,
      pending.actionId,
      terrainAt(state.terrain, unit.position),
    );
    if (!tile) {
      set({ pendingTakeItem: null });
      log('«Взять предмет»: действие больше недоступно.', 'Шаг 6');
      return;
    }

    let scenarioMarkers = state.scenarioMarkers;
    let units = state.units;
    const entries: string[] = [];
    let success = false;

    if (candidate.kind === 'marker') {
      const marker = scenarioMarkers.find(
        item => item.id === candidate.targetId,
      );
      if (
        !marker ||
        !markerOnField(marker) ||
        !canCarryMarker(marker, unit, scenarioMarkers)
      ) {
        set({ pendingTakeItem: null });
        log('«Взять предмет»: объект больше нельзя взять.', 'Шаг 6');
        return;
      }
      let markerAfterReveal = marker;
      if (!marker.revealed) {
        const revealedArtifact = marker.artifactId;
        if (state.scenario === 'lostRelic' && !revealedArtifact) {
          scenarioMarkers = scenarioMarkers.filter(
            item => item.id !== marker.id,
          );
          entries.push(
            '«Взять предмет»: хранилище пусто — Реликвии здесь нет, маркер убран с поля.',
          );
          success = true;
        } else if (revealedArtifact) {
          markerAfterReveal = { ...marker, revealed: true };
          entries.push(
            `«Взять предмет»: маркер перевёрнут — ${ARTIFACT_NAME[revealedArtifact]}.`,
          );
          if (state.scenario === 'cursedArtifact') {
            entries.push(
              'Проклятый Артефакт остаётся у носителя до конца партии.',
            );
          }
          success = true;
        }
      }
      if (scenarioMarkers.some(item => item.id === marker.id)) {
        const next =
          markerAfterReveal.kind === 'portable'
            ? {
                ...markerAfterReveal,
                carrierUnitId: unit.id,
                owner: unit.player,
                position: unit.position,
              }
            : {
                ...markerAfterReveal,
                carrierUnitId: unit.id,
                owner: unit.player,
                position:
                  findMarkerAdjacentHex(
                    unit,
                    markerAfterReveal,
                    scenarioMarkers,
                    units,
                    state.hexsonCenters,
                    state.terrain,
                  ) ?? markerAfterReveal.position,
              };
        scenarioMarkers = scenarioMarkers.map(item =>
          item.id === marker.id ? next : item,
        );
        entries.push(
          markerAfterReveal.kind === 'portable'
            ? `«${unit.name}» берёт ${
                markerAfterReveal.artifactId
                  ? ARTIFACT_NAME[markerAfterReveal.artifactId]
                  : 'маркер сценария'
              } и несёт его собой.`
            : markerAfterReveal.kind === 'bound'
              ? `«${unit.name}» связывает маркер: он занимает смежный гекс.`
              : `«${unit.name}» берёт Пленника: он занимает смежный гекс под контролем.`,
        );
        success = true;
      }
    } else {
      const item = units.find(entry => entry.id === candidate.targetId);
      if (
        !item ||
        !item.isItem ||
        item.boundToUnitId ||
        item.hp <= 0 ||
        item.dead ||
        !item.deployed
      ) {
        set({ pendingTakeItem: null });
        log('«Взять предмет»: объект больше нельзя взять.', 'Шаг 6');
        return;
      }
      const slot = itemSlotFor(state, unit, item);
      if (!slot) {
        set({ pendingTakeItem: null });
        log(
          '«Взять предмет»: рядом с носителем нет свободного Гекса для связанного предмета.',
          'Шаг 6',
        );
        return;
      }
      units = units.map(entry =>
        entry.id === item.id
          ? {
              ...entry,
              boundToUnitId: unit.id,
              position: slot,
              deployed: true,
              reserve: false,
              activated: true,
              timeMarkers: 0,
              flankReady: false,
            }
          : entry,
      );
      entries.push(
        `«${unit.name}» берёт предмет «${item.name}»: он становится связанным и занимает ${hexKey(slot)}.`,
      );
      const carrierAfter = units.find(entry => entry.id === unit.id);
      if (carrierAfter) {
        const granted = itemActionTilesFor(
          { ...state, units },
          carrierAfter,
        ).filter(
          tile =>
            !(carrierAfter.temporaryActionTiles ?? []).some(
              existing => existing.id === tile.id,
            ),
        );
        if (granted.length > 0) {
          units = units.map(entry =>
            entry.id === unit.id
              ? {
                  ...entry,
                  temporaryActionTiles: [
                    ...(entry.temporaryActionTiles ?? []),
                    ...granted,
                  ],
                }
              : entry,
          );
        }
      }
      success = true;
    }

    if (!success) {
      set({ pendingTakeItem: null });
      log('«Взять предмет»: объект не был взят.', 'Шаг 6');
      return;
    }

    const carriedArtifact = scenarioMarkers.find(
      marker =>
        marker.kind === 'portable' &&
        marker.carrierUnitId === unit.id &&
        marker.artifactId,
    )?.artifactId;
    units = units.map(entry =>
      entry.id === unit.id
        ? {
            ...entry,
            timeMarkers: entry.timeMarkers - tile.timeCost,
            scenarioArtifact: carriedArtifact ?? entry.scenarioArtifact,
          }
        : entry,
    );
    set({
      scenarioMarkers: syncScenarioMarkers(
        scenarioMarkers,
        units,
        state.hexsonCenters,
        state.terrain,
      ),
      units,
      activation: {
        ...activation,
        usage: {
          actionIds: [...activation.usage.actionIds, tile.id],
          attackUsed: activation.usage.attackUsed,
          timeSpent: activation.usage.timeSpent + tile.timeCost,
        },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
      },
      reachable: [],
      pendingTakeItem: null,
    });
    addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
    if (isSideWiped(units)) get().finishMatch();
  },

  resolveWhirlwindHit: (context, domain, options = {}) => {
    const state = get();
    const found = state.whirlwinds.find(
      item => item.id === context.whirlwindId,
    );
    if (!found) {
      log('Вихрь больше не на поле — взаимодействие отменено.', 'Эфирные Явления');
      get().resolveNextPendingWhirlwindHit();
      return;
    }
    let whirlwind = found;
    let whirlwinds = state.whirlwinds;
    const senseUnit = state.units.find(item => item.id === context.unitId);
    if (senseUnit && hasAbility(senseUnit, 'ЧУТЬЕ ЖИЗНИ')) {
      whirlwind = { ...whirlwind, domain: 'rouna' };
      whirlwinds = whirlwinds.map(item =>
        item.id === whirlwind.id ? whirlwind : item,
      );
      log(
        `«Чутьё Жизни»: Вихрь получает Приверженность Жизнь.`,
        'Эфирные Явления',
      );
    }
    const activation = state.activation;
    const stabilizationAllowed =
      options.stabilizationAllowed ??
      (activation ? (activation.whirlwindStabilized ?? []).length === 0 : true);
    let stabilized = false;

    if (
      !whirlwind.domain &&
      domain &&
      stabilizationAllowed &&
      state.scenario !== 'whirlwindHunter' &&
      state.scenario !== 'etherealMaelstrom'
    ) {
      const stab = rollPool({ attack: 1, agility: 0, mastery: 0 });
      const face = stab[0]?.face ?? 'blank';
      const stabilizedDomain =
        face === 'critical'
          ? HOSTILE_DOMAINS[domain] ?? null
          : face === 'blank'
            ? domain
            : null;
      whirlwind = { ...whirlwind, domain: stabilizedDomain };
      whirlwinds = whirlwinds.map(item =>
        item.id === whirlwind.id ? whirlwind : item,
      );
      stabilized = true;
      log(
        `Стабилизация Вихря при взаимодействии: ${describeDice(stab)} → ${stabilizedDomain ? DOMAIN_LABEL[stabilizedDomain] : 'без приверженности'}.`,
        'Эфирные Явления',
      );
    }

    let activationPatch: Partial<GameState> = {};
    if (
      activation &&
      context.activeUnitId &&
      !(activation.whirlwindHits ?? []).includes(whirlwind.id)
    ) {
      activationPatch = {
        activation: {
          ...activation,
          whirlwindHits: [...(activation.whirlwindHits ?? []), whirlwind.id],
          whirlwindStabilized: stabilized
            ? [...(activation.whirlwindStabilized ?? []), whirlwind.id]
            : activation.whirlwindStabilized,
        },
      };
    } else if (activation && stabilized) {
      activationPatch = {
        activation: {
          ...activation,
          whirlwindStabilized: [
            ...(activation.whirlwindStabilized ?? []),
            whirlwind.id,
          ],
        },
      };
    }

    set({ whirlwinds, ...activationPatch });
    const current = get();
    const updated =
      current.whirlwinds.find(item => item.id === whirlwind.id) ?? whirlwind;
    recordJournalEvent({
      type: 'whirlwind',
      step: 'Эфирные Явления',
      player: context.player,
      actor: senseUnit ? journalUnitRef(senseUnit) : undefined,
      data: {
        stage: 'hit',
        whirlwindId: updated.id,
        position: updated.position,
        domain: updated.domain ?? null,
        requestedDomain: domain ?? null,
        stabilized,
        allegiance: allegianceFor(updated, domain),
        activeUnitId: context.activeUnitId ?? null,
      },
    });
    get().beginEtherealDraw(
      {
        ...context,
        domain,
        whirlwindPosition: updated.position,
      },
      allegianceFor(updated, domain),
    );
    const afterDraw = get();
    if (!afterDraw.ethereal.context && !afterDraw.pendingWhirlwindDomain) {
      afterDraw.resolveNextPendingWhirlwindHit();
    }
  },

  resolveNextPendingWhirlwindHit: () => {
    const state = get();
    const activation = state.activation;
    const queue = activation?.pendingWhirlwindHits ?? [];
    if (!activation || queue.length === 0) return;
    if (state.ethereal.context || state.pendingWhirlwindDomain) return;
    const [next, ...rest] = queue;
    const unit = state.units.find(item => item.id === next.context.unitId);
    if (!unit || unit.hp <= 0 || unit.dead) {
      set({
        activation: {
          ...activation,
          pendingWhirlwindHits: [],
        },
      });
      return;
    }
    set({
      activation: {
        ...activation,
        pendingWhirlwindHits: rest,
      },
    });
    const domains = unitFaithDomainsForInteraction(unit);
    const chosenDomain =
      state.whirlwindDomainOverride ??
      (domains.length === 1 ? domains[0] : undefined);
    const stabilizationAllowed =
      (activation.whirlwindStabilized ?? []).length === 0;
    log(
      `«${unit.name}» входит в Эфирный Вихрь или покидает его — Попадание в Вихрь.`,
      'Эфирные Явления',
    );
    if (domains.length > 1 && !state.whirlwindDomainOverride) {
      set({
        pendingWhirlwindDomain: {
          unitId: unit.id,
          unitName: unit.name,
          domains,
          resume: { context: next.context, stabilizationAllowed },
        },
      });
      log(
        `«${unit.name}» имеет несколько Приверженностей: выберите домен до взаимодействия с Вихрем.`,
        'Эфирные Явления',
      );
      return;
    }
    get().resolveWhirlwindHit(next.context, chosenDomain, {
      stabilizationAllowed,
    });
  },

  chooseInvestigateWhirlwind: whirlwindId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string; actionId?: string }
      | undefined;
    if (
      !request ||
      payload?.purpose !== 'investigateWhirlwind' ||
      !payload.actionId ||
      !request.options.some(option => option.id === whirlwindId)
    ) {
      return;
    }
    set({
      investigateWhirlwindId: whirlwindId,
      selectionStack: popSelection(state.selectionStack),
    });
    get().selectAction(payload.actionId);
  },

  chooseWhirlwindDomain: domain => {
    const state = get();
    const pending = state.pendingWhirlwindDomain;
    if (!pending || !pending.domains.includes(domain)) return;
    set({ pendingWhirlwindDomain: null, whirlwindDomainOverride: domain });
    if (pending.resume) {
      get().resolveWhirlwindHit(
        pending.resume.context,
        domain,
        { stabilizationAllowed: pending.resume.stabilizationAllowed },
      );
      return;
    }
    get().selectAction('investigate');
  },

  playGodCard: targetId => {
    const state = get();
    const card = state.pendingGodCard;
    if (!card) {
      if (state.resolvingGodCardPlayer) {
        set({ resolvingGodCardPlayer: null });
        log(
          'Разрешение Карты Бога сброшено: карта уже не ожидает выбора.',
          'Карты Богов',
        );
      }
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (['godHex', 'godChoice', 'returnHex', 'madnessTarget', 'denialTarget', 'strikeShadowTarget'].includes(String(currentSelection(state.selectionStack)?.payload?.purpose ?? ''))) {
      log('Сначала разрешите выбор текущей Карты Богов.', 'Карты Богов');
      return;
    }
    const resolving = Boolean(state.resolvingGodCardPlayer);
    const player =
      state.resolvingGodCardPlayer ??
      state.pendingGodCardPlayer ??
      state.godPriority ??
      state.currentPlayer;
    const target = targetId ? state.units.find(unit => unit.id === targetId) : undefined;
    const amuletReduction =
      target && hasEquipmentSlug(target, 'amulet_divine_gaze') ? 1 : 0;
    let domainCost = reduceDomainCost(
      godCardDomainCost(card),
      amuletReduction,
    );
    const fogTax =
      target &&
      target.player !== player &&
      deployedUnits(state.units).some(
        watcher =>
          watcher.player !== player &&
          hasAbility(watcher, 'ЖУТКИЙ ТУМАН') &&
          unitDistance(watcher, target, state.hexsonCenters) <= 1,
      )
        ? 2
        : 0;
    if (fogTax > 0) {
      const domain = (Object.entries(domainCost).find(
        ([, amount]) => amount > 0,
      )?.[0] ?? 'noktiis') as DomainSlug;
      domainCost = {
        ...domainCost,
        [domain]: (domainCost[domain] ?? 0) + fogTax,
      };
    }
    const cost = Object.values(domainCost).reduce((sum, value) => sum + value, 0);
    if (!resolving && !canPayDomainCost(player, domainCost, state.faithByDomain)) {
      log('Не хватает цветных Маркеров Веры.', 'Карты Богов');
      return;
    }
    if (!target && godCardNeedsTarget(card)) {
      log('Выберите цель Карты Бога.', 'Карты Богов');
      return;
    }
    const playGuard = godCardPlayGuard(state, card, target, player);
    if (playGuard) {
      log(playGuard, 'Карты Богов');
      return;
    }

    if (!resolving) {
      const hand = state.godHand[player];
      const cardIndex = hand.findIndex(item => item.slug === card.slug);
      const entry = {
        id: `god-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        card,
        player,
        targetId,
      };
      set({
        godStack: [...state.godStack, entry],
        godPriority: otherPlayer(player),
        godPasses: 0,
        faithMarkers: { ...state.faithMarkers, [player]: state.faithMarkers[player] - cost },
        faithByDomain: payDomainCost(player, domainCost, state.faithByDomain),
        godHand: {
          ...state.godHand,
          [player]: cardIndex >= 0 ? hand.filter((_, index) => index !== cardIndex) : hand,
        },
        pendingGodCard: null,

        pendingGodCardPlayer: null,
      });
      log(
        `«${card.name}» отправлена в «Ожидающие срабатывания». Приоритет ответа: ${playerTitle(otherPlayer(player))}.`,
        'Карты Богов',
      );
      recordJournalEvent({
        type: 'god_card',
        step: 'Карты Богов',
        player,
        target: target ? journalUnitRef(target) : undefined,
        data: {
          slug: card.slug,
          name: card.name,
          stage: 'queued',
          cost,
          domains: card.domains,
        },
      });
      return;
    }

    let units = state.units;
    let stats = state.stats;
    let faith = { ...state.faithMarkers };
    let faithByDomain = { ...state.faithByDomain };
    let cardEffects = [...state.cardEffects];
    let pendingEtherealReactivation = state.pendingEtherealReactivation;
    let whirlwinds = state.whirlwinds;
    let godDiscard = { ...state.godDiscard };
    let godHand = { ...state.godHand };
    let etherealAfterCard:
      | {
          context: EtherealContext;
          allegiance: 'allied' | 'neutral' | 'hostile';
        }
      | null = null;
    let strikeShadowPlacement:
      | { unitId: string; player: PlayerId; options: HexCoord[] }
      | null = null;
    let godHexChoice:
      | {
          title: string;
          options: Array<{ id: string; label: string }>;
          hexKind: string;
          targetId?: string;
        }
      | null = null;
    const entries = ['«' + card.name + '» разыграна за ' + cost + ' Веры.'];
    const applyDamage = (id: string, amount: number) => {
      const result = damageUnit({ ...state, units, stats }, id, amount);
      units = result.units;
      stats = result.stats;
      entries.push(...result.logs);
    };
    const addMarkers = (id: string, markers: StateMarker[]) => {
      const unit = units.find(item => item.id === id);
      if (!unit) return;
      let next = unit;
      for (const marker of markers) {
        const applied = addStateMarker(next, marker);
        next = applied.unit;
        if (applied.applied) {
          entries.push('«' + next.name + '» получает Маркер «' + STATE_MARKER_LABEL[marker] + '».');
        }
      }
      units = units.map(item => (item.id === id ? next : item));
    };
    const heal = (id: string, amount: number) => {
      const targetUnit = units.find(item => item.id === id);
      if (!targetUnit) return;
      if (targetUnit.isItem) {
        entries.push(
          `«${targetUnit.name}» — Походное Снаряжение: не может быть целью лечения.`,
        );
        return;
      }
      const healed = Math.min(amount, targetUnit.maxHp - targetUnit.hp);
      const healedUnit = { ...targetUnit, hp: targetUnit.hp + healed };
      units = units.map(item => (item.id === id ? healedUnit : item));
      queueLifeConduitHeal(healedUnit, healed);
      entries.push('Восстановлено ' + healed + ' Жизней.');
    };

    const simpleEffect = SIMPLE_GOD_CARD_EFFECTS[card.slug];
    if (simpleEffect) {
      for (const operation of simpleEffect) {
        if (operation.op === 'recoverGodCard') {
          const discard = godDiscard[player];
          if (discard.length === 0) {
            entries.push('Сброс пуст.');
          } else {
            const recovered = discard[discard.length - 1]!;
            godDiscard = {
              ...godDiscard,
              [player]: discard.slice(0, -1),
            };
            godHand = {
              ...godHand,
              [player]: [...godHand[player], recovered],
            };
            entries.push(`Из сброса возвращена карта «${recovered.name}».`);
          }
          continue;
        }
        if (operation.op === 'panicAll') {
          const panicPassed = new Set<string>();
          const panicFailures = new Map<
            string,
            { unit: Unit; dice: string; hadPanic: boolean }
          >();
          for (const unit of deployedUnits(units)) {
            const current = units.find(item => item.id === unit.id);
            if (!current || current.hp <= 0 || current.dead) continue;
            if (isPanicImmuneWithAura(current, units, state.hexsonCenters)) {
              entries.push(
                `«${current.name}»: Тест на Панику автоматически пройден.`,
              );
              panicPassed.add(current.id);
              continue;
            }
            const dice = rollPool({
              attack: 0,
              agility: 0,
              mastery: 0,
              defense: panicDefenseDice(
                current,
                units,
                state.hexsonCenters,
              ),
            });
            if (countAnySuccess(dice) > 0) {
              entries.push(`«${current.name}»: Тест на Панику пройден.`);
              panicPassed.add(current.id);
            } else {
              panicFailures.set(current.id, {
                unit: current,
                dice: describeDice(dice),
                hadPanic: current.stateMarkers.includes('panic'),
              });
            }
          }
          for (const [id, failure] of [...panicFailures]) {
            if (
              isProtectedByPresenceLeader(
                failure.unit,
                units,
                state.hexsonCenters,
                panicPassed,
              )
            ) {
              entries.push(
                `«${failure.unit.name}»: «Присутствие Лидера» в том же Гексоне — Тест на Панику считается пройденным.`,
              );
              panicPassed.add(id);
              panicFailures.delete(id);
            }
          }
          for (const [id, failure] of panicFailures) {
            const applied = addStateMarker(failure.unit, 'panic');
            units = units.map(item => (item.id === id ? applied.unit : item));
            entries.push(
              `«${failure.unit.name}»: Тест на Панику → ${failure.dice} — провален, Маркер «Паника».`,
            );
            if (failure.hadPanic) applyDamage(id, 1);
          }
          continue;
        }
        if (operation.op === 'faith') {
          faith = { ...faith, [player]: faith[player] + operation.amount };
          entries.push(`Получено ${operation.amount} Маркера Веры.`);
          continue;
        }
        if (operation.op === 'teamIgnoreArmor') {
          const keywordMatcher = new RegExp(operation.keyword, 'i');
          units = units.map(item =>
            item.player === player &&
            item.keywords?.some(keyword => keywordMatcher.test(keyword))
              ? { ...item, ignoreArmorRules: true }
              : item,
          );
          entries.push(
            `Союзники ${operation.keyword} игнорируют Бронебойность, Пробивание и Сокрушительный Урон.`,
          );
          continue;
        }
        if (operation.op === 'attackBonusAll') {
          units = units.map(item =>
            item.hp > 0 && !item.dead && item.deployed
              ? {
                  ...item,
                  meleeAttackBonus:
                    (item.meleeAttackBonus ?? 0) + operation.melee,
                  rangedAttackBonus:
                    (item.rangedAttackBonus ?? 0) + operation.ranged,
                }
              : item,
          );
          entries.push(
            `До конца Хода все миниатюры получают +${operation.melee} к Атакам Ближнего Боя и +${operation.ranged} к Дистанционным Атакам.`,
          );
          continue;
        }
        if (operation.op === 'maxHpAllLiving') {
          units = units.map(item => {
            if (
              item.hp <= 0 ||
              item.dead ||
              !item.deployed ||
              !item.keywords?.some(keyword => /Живой/i.test(keyword))
            ) {
              return item;
            }
            const gain =
              item.size === 'big' || item.size === 'huge'
                ? operation.large
                : operation.small;
            return {
              ...item,
              hp: item.hp + gain,
              maxHp: item.maxHp + gain,
            };
          });
          entries.push(
            `Все Живые получают +${operation.small} Жизни, Большие и Огромные — +${operation.large} Жизни.`,
          );
          continue;
        }
        if (operation.op === 'statusTeam') {
          const keywordMatcher = new RegExp(operation.keyword, 'i');
          units = units.map(item => {
            if (
              item.player !== player ||
              !item.deployed ||
              item.hp <= 0 ||
              item.dead ||
              !item.keywords?.some(keyword => keywordMatcher.test(keyword))
            ) {
              return item;
            }
            const gained = gainStatus(item, operation.status);
            entries.push(gained.log);
            return gained.unit;
          });
          continue;
        }
        if (operation.op === 'counterattackStage') {
          const stage = state.pendingAttackStage;
          if (!stage) {
            entries.push('«Контрудар»: нет активной атаки.');
            continue;
          }
          const ctx = { ...stage.ctx, defenseSuccessesAsCriticals: true };
          set({
            pendingAttackStage: {
              ...stage,
              ctx,
              staged: { ...stage.staged, ctx },
            },
          });
          entries.push(
            'Успехи Кубиков Защиты будут считаться Критическими для ответного урона.',
          );
          continue;
        }
        if (operation.op === 'rerollAttackDice') {
          const stage = state.pendingAttackStage;
          if (!stage) {
            entries.push(`«${card.name}»: нет активной атаки.`);
            continue;
          }
          const attackDice = stage.attackDice.map(die => {
            if (die.type !== 'attack') return die;
            const successful = die.face === 'success' || die.face === 'critical';
            return successful === operation.successful ? rerollDie(die) : die;
          });
          const steps = [
            ...stage.steps,
            {
              step: 2,
              title: card.name,
              detail: `${operation.successful ? 'Переброшены все успешные' : 'Переброшены все неуспешные'} Кубики Атаки → ${describeDice(attackDice)}`,
            },
          ];
          set({
            pendingAttackStage: {
              ...stage,
              attackDice,
              steps,
              staged: { ...stage.staged, attackDice, steps },
            },
          });
          entries.push(
            `${operation.successful ? 'Перебрасываются все успешные' : 'Перебрасываются все неуспешные'} Кубики Атаки.`,
          );
          continue;
        }
        if (operation.op === 'blackthornWrath') {
          let boosted = 0;
          units = units.map(unit => {
            if (
              unit.hp <= 0 ||
              unit.dead ||
              !unit.deployed ||
              deathConduitLevel(unit) <= 0
            ) {
              return unit;
            }
            boosted += 1;
            return {
              ...unit,
              deathConduitBonus: (unit.deathConduitBonus ?? 0) + 1,
            };
          });
          let changedWhirlwinds = 0;
          whirlwinds = whirlwinds.map(whirlwind => {
            if (!whirlwind.domain) return whirlwind;
            changedWhirlwinds += 1;
            return { ...whirlwind, domain: 'rouna' as DomainSlug };
          });
          entries.push(
            `Проводники Смерти усилены: ${boosted}. Приверженность Вихрей изменена на Жизнь: ${changedWhirlwinds}.`,
          );
          continue;
        }
        if (operation.op === 'initiativeBonus') {
          set({
            initiativeBonus: {
              ...state.initiativeBonus,
              [player]: (state.initiativeBonus[player] ?? 0) + operation.amount,
            },
          });
          entries.push(
            `«${card.name}»: +${operation.amount} Кубика к следующему Броску Инициативы.`,
          );
          continue;
        }
        if (operation.op === 'denyCard') {
          const eligible = state.godStack.filter(
            entry => entry.card.limit !== 1,
          );
          if (eligible.length === 0) {
            entries.push(
              '«Отказ»: в стеке нет карт Обычной или Необычной уникальности.',
            );
          } else {
            get().openSelection({
              kind: 'card',
              title: 'Отказ: выберите карту для отмены',
              required: true,
              options: eligible.map(entry => ({
                id: entry.id,
                label: `${entry.card.name} — X = ${godCardCost(entry.card)}`,
              })),
              payload: { purpose: 'denialTarget', player },
            });
            entries.push('«Отказ»: выберите карту в стеке.');
          }
          continue;
        }
        if (operation.op === 'punishment') {
          const stage = state.pendingAttackStage;
          if (stage && stage.ctx.kind === 'melee') {
            const ctx = { ...stage.ctx, redirectDamageToAttacker: true };
            set({
              pendingAttackStage: {
                ...stage,
                ctx,
                staged: { ...stage.staged, ctx },
              },
            });
            entries.push(
              'Весь урон Атаки Ближнего Боя будет нанесён атакующему.',
            );
          } else {
            entries.push('«Наказание»: нет подходящей Атаки Ближнего Боя.');
          }
          continue;
        }
        if (operation.op === 'unlifeWindow') {
          entries.push(
            '«Не-Жизнь» разыгрывается в окне после провального броска «Зомби» или «Сыворотки Не-Жизни».',
          );
          continue;
        }
        if (operation.op === 'shieldOfFire') {
          const stage = state.pendingAttackStage;
          const defenderUnit = stage
            ? units.find(unit => unit.id === stage.targetId)
            : undefined;
          const attackerUnit = stage
            ? units.find(unit => unit.id === stage.attackerId)
            : undefined;
          const successes = stage
            ? stage.attackDice.filter(
                die =>
                  die.type === 'attack' &&
                  (die.face === 'success' || die.face === 'critical'),
              ).length
            : 0;
          if (
            !stage ||
            !defenderUnit ||
            !attackerUnit ||
            successes <= 0
          ) {
            entries.push('«Щит Огня»: нет подходящей атаки для ответа.');
            continue;
          }
          const shieldTile: ActionTile = {
            id: 'shield_of_fire',
            name: 'Щит Огня',
            kind: 'meleeAttack',
            timeCost: 0,
            range: 1,
            damage: successes,
            pool: { attack: 2, agility: 0, mastery: 0 },
          };
          const shieldResult = resolveAttack(
            {
              action: shieldTile,
              kind: 'melee',
              godCardAttack: true,
              rerollSuccessfulAttackDice: symbolOfFaithProtects(
                state,
                attackerUnit,
              ),
              attackerEffects: defenderUnit.effects,
              defenderEffects: attackerUnit.effects,
              defenderKeywords: attackerUnit.keywords,
              defenderWounded: attackerUnit.hp < attackerUnit.maxHp,
              defenderStatuses: attackerUnit.statuses,
              defenseBonus:
                attackerUnit.defenseBonus +
                statusDefenseBonus(attackerUnit) +
                typedDefenseBonus(attackerUnit, 'physical') +
                bigMiniatureDefenseBonus(
                  attackerUnit,
                  defenderUnit,
                  state.terrain,
                  state.hexsonCenters,
                  smokeCoverHexsons(state),
                ),
              defender: {
                name: attackerUnit.name,
                size: attackerUnit.size,
                defensePool: scenarioDefensePool(attackerUnit),
                maxHp: attackerUnit.maxHp,
                properties: unitProperties(attackerUnit),
                ignoreArmorRules: attackerUnit.ignoreArmorRules,
                ignoreArmorPiercing: attackerUnit.ignoreArmorPiercing,
                equipmentBonuses: attackerUnit.equipmentBonuses,
              },
            },
            attackerUnit.name,
          );
          entries.push(
            `«Щит Огня»: ${defenderUnit.name} отвечает по ${attackerUnit.name} с уроном ${successes}.`,
          );
          if (shieldResult.damageToDefender > 0) {
            const applied = damageUnit(
              { ...state, units, stats },
              attackerUnit.id,
              shieldResult.damageToDefender,
            );
            units = applied.units;
            stats = applied.stats;
            entries.push(...applied.logs);
          }
          entries.push(shieldResult.summary);
          continue;
        }
        if (operation.op === 'spoilage') {
          const opponent = otherPlayer(player);
          const handOpponent = state.godHand[opponent];
          if (handOpponent.length === 0) {
            entries.push('У противника нет Карт Богов в руке.');
            continue;
          }
          set({
            pendingSpoilage: {
              player,
              opponent,
              cards: [...handOpponent],
            },
          });
          get().openSelection({
            kind: 'option',
            title: `${card.name}: выберите карту из руки противника`,
            required: true,
            options: handOpponent.map((item, index) => ({
              id: `card-${index}`,
              label: item.name,
            })),
            payload: {
              purpose: 'godChoice',
              choiceKind: 'spoilage',
              player,
              cards: handOpponent,
            },
          });
          entries.push(
            `«Порча»: противник показывает руку — ${handOpponent
              .map(item => `«${item.name}»`)
              .join(', ')}. Выберите карту для сброса.`,
          );
          continue;
        }
        if (operation.op === 'foretell') {
          const topGod = state.godDeck[player][0] ?? null;
          const topEthereal = state.ethereal.deck[0] ?? null;
          if (!topGod && !topEthereal) {
            entries.push('«Предсказать»: обе колоды пусты.');
            continue;
          }
          set({
            pendingForetell: {
              player,
              godCard: topGod,
              etherealCard: topEthereal,
            },
          });
          entries.push(
            `«Предсказать»: верх колоды Богов — ${
              topGod ? `«${topGod.name}»` : 'пусто'
            }; верх колоды Эфирных Явлений — ${
              topEthereal
                ? `«${ETHEREAL_PHENOMENA[topEthereal].name}»`
                : 'пусто'
            }.`,
          );
          continue;
        }
        if (operation.op === 'reconnaissance') {
          const opponent = otherPlayer(player);
          cardEffects = [
            ...cardEffects,
            {
              id: makeCardEffectId(),
              cardSlug: card.slug,
              cardName: card.name,
              player,
              trigger: 'activationEnd',
              duration: 'activation',
              data: { action: 'returnActivationPriority' },
            },
          ];
          entries.push(
            `Разведка: рука оппонента — ${
              state.godHand[opponent].map(item => item.name).join(', ') ||
              'пуста'
            }.`,
          );
          if (state.activation && state.activation.owner === opponent) {
            entries.push(
              `Очередь Активации после этой Активации снова перейдёт к ${playerTitle(opponent)}.`,
            );
          }
          continue;
        }
        if ('target' in operation && operation.target === 'allUnits') {
          for (const unit of deployedUnits(units)) {
            if (operation.op === 'damage') applyDamage(unit.id, operation.amount);
          }
          continue;
        }
        if ('target' in operation && operation.target === 'allAllies') {
          for (const unit of deployedUnits(units).filter(
            item => item.player === player,
          )) {
            if (operation.op === 'heal') heal(unit.id, operation.amount);
          }
          continue;
        }
        if (operation.op === 'openGodHexChoice') {
          const centerHexes = Array.from(state.hexsonCenters).flatMap(
            centerKey => {
              const [q, r] = centerKey.split(',').map(Number);
              return hexesOfHexson({ q, r });
            },
          );
          let options = centerHexes.map(hex => ({
            id: hexKey(hex),
            label: `${hex.q},${hex.r}`,
          }));
          let title = `${card.name}: выберите Гекс`;
          let targetId: string | undefined;
          if (operation.kind === 'rift' || operation.kind === 'decay') {
            title = `${card.name}: выберите элемент ландшафта`;
            options = [
              ...[...state.terrain.entries()]
                .filter(([, terrain]) =>
                  isDestructibleLandscape(terrain.type),
                )
                .map(([key]) => ({
                  id: key,
                  label: `Ландшафт ${key}`,
                })),
              ...state.whirlwinds.map(whirlwind => ({
                id: `whirlwind:${whirlwind.id}`,
                label: `Эфирный Вихрь ${hexKey(whirlwind.position)}`,
              })),
            ];
          } else if (operation.kind === 'callAether') {
            options = Array.from(state.hexsonCenters).flatMap(centerKey => {
              const [q, r] = centerKey.split(',').map(Number);
              const center = { q, r };
              const cells = hexesOfHexson(center);
              const blocked = cells.some(
                hex =>
                  isCoverCell(state.terrain, hex) ||
                  state.whirlwinds.some(
                    item => hexKey(item.position) === hexKey(hex),
                  ),
              );
              const enemyInside = deployedUnits(state.units).some(
                unit =>
                  unit.player !== player &&
                  hexKey(hexsonOf(unit.position, state.hexsonCenters)) ===
                    centerKey,
              );
              return blocked || enemyInside
                ? []
                : cells.map(hex => ({
                    id: hexKey(hex),
                    label: `${hex.q},${hex.r}`,
                  }));
            });
          } else if (operation.kind === 'teleport') {
            if (!target) {
              entries.push('«Телепорт»: не выбрана союзная миниатюра.');
              continue;
            }
            targetId = target.id;
            const occupied = occupiedHexKeys(
              deployedUnits(state.units),
              state.hexsonCenters,
            );
            options = hexNeighbors(target.position)
              .filter(
                hex =>
                  inBounds(hex) &&
                  !occupied.has(hexKey(hex)) &&
                  !isCoverCell(state.terrain, hex),
              )
              .map(hex => ({
                id: hexKey(hex),
                label: `${hex.q},${hex.r}`,
              }));
          }
          if (options.length === 0) {
            entries.push(`«${card.name}»: нет подходящих целей.`);
            continue;
          }
          godHexChoice = {
            title,
            options,
            hexKind: operation.kind,
            targetId,
          };
          entries.push(`${title}.`);
          continue;
        }
        if (!target) continue;
        if (operation.op === 'returnUnit') {
          const returned = units.find(unit => unit.id === target.id);
          const zone = state.deploymentZones.find(
            item => item.player === player,
          );
          if (!returned || !zone || !canReturnUnit(returned, player, state.turn)) {
            entries.push('«Возвращение»: цель нельзя вернуть в игру.');
            continue;
          }
          const occupied = occupiedHexKeys(
            deployedUnits(units),
            state.hexsonCenters,
          );
          const options = state.grid.filter(hex => {
            const footprint = footprintAt(
              returned,
              hex,
              state.hexsonCenters,
            );
            return (
              footprint.hexes.every(inBounds) &&
              fitsInZone(
                zone,
                footprint.anchor,
                returned.size,
                footprint.orientation,
              ) &&
              !footprint.hexes.some(cell => occupied.has(hexKey(cell))) &&
              !footprint.hexes.some(cell =>
                isCoverCell(state.terrain, cell),
              ) &&
              !footprint.hexes.some(cell =>
                state.scenarioMarkers.some(
                  marker =>
                    hexKey(marker.position) === hexKey(cell) &&
                    marker.kind !== 'portable',
                ),
              )
            );
          });
          if (options.length === 0) {
            entries.push(
              '«Возвращение»: в Зоне Расстановки нет свободного Гекса.',
            );
            continue;
          }
          get().openSelection({
            kind: 'hex',
            title: `Возвращение: выставьте «${returned.name}»`,
            required: true,
            options: options.map(hex => ({
              id: hexKey(hex),
              label: `${hex.q},${hex.r}`,
            })),
            payload: {
              purpose: 'returnHex',
              unitId: returned.id,
              player,
            },
          });
          entries.push(
            `«${returned.name}» возвращается в игру: выберите Гекс в своей Зоне Расстановки.`,
          );
          continue;
        }
        if (operation.op === 'restlessness') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  name: 'Возвратившийся Мод.1',
                  hp: 1,
                  dead: false,
                  diedTurn: undefined,
                  transformed: true,
                  timeMarkers: 0,
                  activated: true,
                }
              : item,
          );
          if (state.pendingStep11) {
            set({
              pendingStep11: {
                ...state.pendingStep11,
                dyingIds: state.pendingStep11.dyingIds.filter(
                  id => id !== target.id,
                ),
              },
            });
          }
          entries.push(
            `«${target.name}» не погибает, а Трансформируется в «Возвратившийся Мод.1» с 1 Жизнью.`,
          );
          continue;
        }
        if (operation.op === 'flamingEarth') {
          const move = state.lastMove;
          if (!move || move.unitId !== target.id || move.hexes <= 0) {
            entries.push(
              '«Пламенная Земля»: цель не совершала Шаг или Бег.',
            );
            continue;
          }
          const dice = rollPool({
            attack: 0,
            agility: 0,
            mastery: 0,
            defense: move.hexes,
          });
          const failed = dice.filter(
            die => die.face !== 'success' && die.face !== 'critical',
          ).length;
          entries.push(
            `«Пламенная Земля»: ${describeDice(dice)} — провалов ${failed}.`,
          );
          if (failed > 0) applyDamage(target.id, failed);
          continue;
        }
        if (operation.op === 'revelryBreakthrough') {
          const targetDomains = unitFaithDomainsForInteraction(target);
          const targetDomain =
            targetDomains.length > 0 ? targetDomains[0] : target.domain;
          const virtualWhirlwind: Whirlwind = {
            id: `virtual-revelry-${target.id}`,
            position: target.position,
            etherCrystals: 0,
            allegiance: null,
            domain: 'otraaks',
          };
          etherealAfterCard = {
            context: {
              unitId: target.id,
              player: target.player,
              whirlwindId: virtualWhirlwind.id,
              whirlwindPosition: target.position,
              source: 'vortexHit',
              domain: targetDomain,
              startPosition: state.activation?.startPosition,
              startOrientation: state.activation?.startOrientation,
            },
            allegiance: allegianceFor(virtualWhirlwind, targetDomain),
          };
          entries.push(
            `«${target.name}» считается исследователем, попавшим в Вихрь с приверженностью Разрушение. Немедленно отыгрываются эффекты Попадания в Вихрь.`,
          );
          continue;
        }
        if (operation.op === 'attackNearest') {
          const enemy = deployedUnits(units)
            .filter(
              unit =>
                unit.player !== player &&
                unitDistance(target, unit, state.hexsonCenters) <=
                  operation.maxDistance,
            )
            .sort(
              (a, b) =>
                unitDistance(target, a, state.hexsonCenters) -
                unitDistance(target, b, state.hexsonCenters),
            )[0];
          const melee = target.attackTiles.find(
            tile => tile.kind === 'meleeAttack',
          );
          if (melee && enemy) {
            const sudden = resolveAttack(
              {
                action: melee,
                kind: 'melee',
                attackerEffects: target.effects,
                defenderEffects: enemy.effects,
                defenderKeywords: enemy.keywords,
                defenderWounded: enemy.hp < enemy.maxHp,
                defenderStatuses: enemy.statuses,
                defender: {
                  name: enemy.name,
                  size: enemy.size,
                  defensePool: scenarioDefensePool(enemy),
                  maxHp: enemy.maxHp,
                  properties: unitProperties(enemy),
                  ignoreArmorRules: enemy.ignoreArmorRules,
                  ignoreArmorPiercing: enemy.ignoreArmorPiercing,
                  equipmentBonuses: enemy.equipmentBonuses,
                },
              },
              enemy.name,
            );
            if (sudden.damageToDefender > 0) {
              applyDamage(enemy.id, sudden.damageToDefender);
            }
            entries.push(`Внезапная Атака: ${sudden.summary}`);
          } else {
            entries.push(
              '«Внезапная Атака»: нет цели в пределах указанной дистанции.',
            );
          }
          continue;
        }
        if (operation.op === 'mastersWord') {
          const hasController =
            target.abilities?.some(ability =>
              /Оптический Контролёр/i.test(
                `${ability.name} ${ability.text}`,
              ),
            ) ||
            target.keywords?.some(keyword =>
              /Оптический Контролёр/i.test(keyword),
            );
          if (!hasController) {
            entries.push(
              '«Слово Хозяина»: цель не имеет правила Оптический Контролёр.',
            );
            continue;
          }
          if (
            target.size !== 'infantry' &&
            target.size !== 'largeInfantry'
          ) {
            entries.push(
              '«Слово Хозяина»: целью должен быть Пехотный или Крупный Пехотный союзник.',
            );
            continue;
          }
          if (!target.deployed || target.underground) {
            entries.push(
              '«Слово Хозяина»: цель должна находиться на поле.',
            );
            continue;
          }
          if (!state.activation || state.activation.owner !== player) {
            entries.push(
              '«Слово Хозяина»: карта играется в конце Активации союзной Миниатюры.',
            );
            continue;
          }
          pendingEtherealReactivation = target.id;
          entries.push(
            `«${target.name}» реактивируется с 1 Маркером Времени после завершения текущей Активации.`,
          );
          continue;
        }
        if (operation.op === 'spur') {
          if (target.keywords?.some(keyword => /Персонаж/i.test(keyword))) {
            entries.push('«Подстегнуть»: цель не может быть Персонажем.');
            continue;
          }
          if (
            !state.activation ||
            state.activation.unitId !== target.id ||
            state.activation.owner !== player
          ) {
            entries.push(
              '«Подстегнуть»: карта играется в конце Активации выбранной союзной Миниатюры.',
            );
            continue;
          }
          const dice = rollPool({ attack: 4, agility: 0, mastery: 0 });
          const successes = countAnySuccess(dice);
          entries.push(
            `«Подстегнуть»: ${describeDice(dice)} — успехов ${successes}.`,
          );
          if (successes > 0) applyDamage(target.id, successes);
          const after = units.find(unit => unit.id === target.id);
          if (after && after.hp > 0 && !after.dead) {
            pendingEtherealReactivation = target.id;
            entries.push(
              `«${target.name}» реактивируется с 1 Маркером Времени после завершения текущей Активации.`,
            );
          }
          continue;
        }
        if (operation.op === 'feast') {
          const brugmar = target.keywords?.some(keyword =>
            /Брумгар/i.test(keyword),
          );
          if (!brugmar) {
            entries.push('«Пир»: цель должна быть Брумгаром.');
            continue;
          }
          if (!target.statuses.includes('rampage')) {
            const gained = gainStatus(target, 'rampage');
            units = units.map(unit =>
              unit.id === target.id ? gained.unit : unit,
            );
            entries.push(gained.log);
          }
          const updatedTarget =
            units.find(unit => unit.id === target.id) ?? target;
          const allies = units
            .filter(
              unit =>
                unit.id !== target.id &&
                unit.player === target.player &&
                unit.hp > 0 &&
                !unit.dead &&
                unit.deployed &&
                unitDistance(unit, target, state.hexsonCenters) <= 3,
            )
            .map(unit => ({ id: unit.id, name: unit.name }));
          if (
            updatedTarget.stateMarkers.length > 0 &&
            allies.length > 0
          ) {
            set({
              pendingFeast: {
                player,
                sourceUnitId: target.id,
                sourceName: target.name,
                markers: [...updatedTarget.stateMarkers],
                allies,
              },
            });
            entries.push(
              '«Пир»: выберите Маркер Состояния и союзника для переноса или откажитесь.',
            );
          } else if (updatedTarget.stateMarkers.length === 0) {
            entries.push(
              '«Пир»: у цели нет Маркеров Состояния для переноса.',
            );
          } else {
            entries.push(
              '«Пир»: в пределах 3 Гексов нет союзника для переноса Маркера.',
            );
          }
          continue;
        }
        if (operation.op === 'randomMarkers') {
          const rolled = Array.from({ length: operation.count }, () =>
            STATE_MARKER_ORDER[
              Math.floor(Math.random() * STATE_MARKER_ORDER.length)
            ],
          );
          addMarkers(target.id, rolled);
          entries.push(
            `«${card.name}»: выпали «${rolled
              .map(marker => STATE_MARKER_LABEL[marker])
              .join('», «')}».`,
          );
          continue;
        }
        if (operation.op === 'chaosRay') {
          const marker =
            STATE_MARKER_ORDER[
              Math.floor(Math.random() * STATE_MARKER_ORDER.length)
            ];
          addMarkers(target.id, [marker]);
          const damageType: DamageType =
            marker === 'burning'
              ? 'fire'
              : marker === 'poisoned'
                ? 'poison'
                : 'physical';
          const ray: ActionTile = {
            id: 'ray_of_chaos',
            name: 'Луч Хаоса',
            kind: 'rangedAttack',
            timeCost: 0,
            range: 1,
            damage: 2,
            damageType,
            pool: { attack: 1, agility: 0, mastery: 0 },
          };
          const rayResult = resolveAttack(
            {
              action: ray,
              kind: 'ranged',
              godCardAttack: true,
              defenderEffects: target.effects,
              rerollSuccessfulAttackDice: symbolOfFaithProtects(state, target),
              defenderKeywords: target.keywords,
              defenderWounded: target.hp < target.maxHp,
              defenderStatuses: target.statuses,
              defenseBonus:
                target.defenseBonus +
                statusDefenseBonus(target) +
                typedDefenseBonus(target, damageType),
              defender: {
                name: target.name,
                size: target.size,
                defensePool: scenarioDefensePool(target),
                maxHp: target.maxHp,
                properties: unitProperties(target),
                ignoreArmorRules: target.ignoreArmorRules,
                ignoreArmorPiercing: target.ignoreArmorPiercing,
                equipmentBonuses: target.equipmentBonuses,
              },
            },
            target.name,
          );
          if (rayResult.damageToDefender > 0) {
            applyDamage(target.id, rayResult.damageToDefender);
          }
          entries.push(rayResult.summary);
          continue;
        }
        if (operation.op === 'godAttack') {
          if (operation.markerBefore) {
            addMarkers(target.id, operation.markerBefore);
          }
          const struck = units.find(unit => unit.id === target.id) ?? target;
          const attack: ActionTile = {
            ...operation.action,
            id: `${card.slug}-attack`,
          };
          const result = resolveAttack(
            {
              action: attack,
              kind: attack.kind === 'rangedAttack' ? 'ranged' : 'melee',
              godCardAttack: true,
              defenderEffects: struck.effects,
              rerollSuccessfulAttackDice: symbolOfFaithProtects(state, struck),
              defenderKeywords: struck.keywords,
              defenderWounded: struck.hp < struck.maxHp,
              defenderStatuses: struck.statuses,
              defenseBonus:
                struck.defenseBonus +
                statusDefenseBonus(struck) +
                (attack.damageType
                  ? typedDefenseBonus(struck, attack.damageType)
                  : 0),
              defender: {
                name: struck.name,
                size: struck.size,
                defensePool: scenarioDefensePool(struck),
                maxHp: struck.maxHp,
                properties: unitProperties(struck),
                ignoreArmorRules: struck.ignoreArmorRules,
                ignoreArmorPiercing: struck.ignoreArmorPiercing,
                equipmentBonuses: struck.equipmentBonuses,
              },
            },
            struck.name,
          );
          if (result.damageToDefender > 0) {
            applyDamage(struck.id, result.damageToDefender);
          }
          entries.push(result.summary);
          if (operation.blindNearby) {
            const nearby = units.filter(
              unit =>
                unit.id !== struck.id &&
                unit.player !== player &&
                unit.hp > 0 &&
                !unit.dead &&
                hexDistance(unit.position, struck.position) <=
                  operation.blindNearby!,
            );
            for (const enemy of nearby) {
              const evasion = rollPool({
                attack: 0,
                agility: 1,
                mastery: 0,
              });
              if (countAnySuccess(evasion) === 0) {
                units = units.map(unit =>
                  unit.id === enemy.id
                    ? {
                        ...unit,
                        statuses: [
                          ...new Set([...unit.statuses, 'blinded' as const]),
                        ],
                      }
                    : unit,
                );
                entries.push(`«${enemy.name}» ослеплён «${card.name}».`);
              }
            }
          }
          if (operation.burningIfFlammable) {
            const after = units.find(unit => unit.id === struck.id);
            if (
              after &&
              after.hp > 0 &&
              after.statuses.includes('flammable')
            ) {
              addMarkers(struck.id, ['burning']);
            }
          }
          continue;
        }
        if (operation.op === 'backToNature') {
          const enemy = units.find(unit => unit.id === target.id);
          if (!enemy) {
            entries.push('«Назад к Природе»: цель не найдена.');
            continue;
          }
          const hasEquipment = (enemy.equipment ?? []).some(
            item => !item.discarded,
          );
          const isMachine = enemy.keywords?.some(keyword =>
            /Машина/i.test(keyword),
          );
          const options: Array<{ id: string; label: string }> = [];
          if (hasEquipment) {
            options.push({
              id: 'destroy-equipment',
              label: 'Уничтожить снаряжение',
            });
          }
          if (isMachine) {
            options.push({ id: 'damage-machine', label: '2 урона Машине' });
          }
          if (options.length === 0) {
            entries.push(
              '«Назад к Природе»: у цели нет снаряжения или правила Машина.',
            );
            continue;
          }
          get().openSelection({
            kind: 'option',
            title: `${card.name}: выберите один эффект`,
            required: true,
            options,
            payload: {
              purpose: 'godChoice',
              choiceKind: 'nature',
              player,
              targetId: enemy.id,
            },
          });
          entries.push('Выберите один эффект «Назад к Природе».');
          continue;
        }
        if (operation.op === 'takeControl') {
          const currentTarget =
            units.find(item => item.id === target.id) ?? target;
          if (
            !state.activation ||
            state.activation.unitId !== currentTarget.id ||
            currentTarget.player === player
          ) {
            entries.push(
              '«Слово Власти»: цель должна быть активной вражеской миниатюрой.',
            );
            continue;
          }
          units = units.map(item =>
            item.id === currentTarget.id
              ? {
                  ...item,
                  player,
                  originalPlayer: item.originalPlayer ?? item.player,
                }
              : item,
          );
          set({
            currentPlayer: player,
            activation: {
              ...state.activation,
              owner: currentTarget.player,
              controller: player,
            },
          });
          entries.push(
            `«Слово Власти»: ${playerTitle(player)} контролирует активацию «${currentTarget.name}» до её конца.`,
          );
          continue;
        }
        if (operation.op === 'forcedMeleeAttack') {
          const currentTarget =
            units.find(item => item.id === target.id) ?? target;
          const melee = currentTarget.attackTiles.find(
            tile => tile.kind === 'meleeAttack',
          );
          if (state.activation?.unitId !== currentTarget.id || !melee) {
            entries.push(
              '«Безумие»: цель должна быть активной миниатюрой с Атакой Ближнего Боя.',
            );
            continue;
          }
          const near = deployedUnits(units)
            .filter(unit => unit.id !== currentTarget.id)
            .map(unit => ({
              unit,
              distance: unitDistance(
                currentTarget,
                unit,
                state.hexsonCenters,
              ),
            }))
            .filter(entry => entry.distance <= melee.range);
          if (near.length === 0) {
            entries.push('«Безумие»: в пределах Атаки Ближнего Боя нет целей.');
            continue;
          }
          const closest = Math.min(...near.map(entry => entry.distance));
          const candidates = near
            .filter(entry => entry.distance === closest)
            .map(entry => entry.unit);
          set({
            activation: {
              ...state.activation,
              forcedAction: {
                kind: 'meleeAttack',
                candidateIds: candidates.map(unit => unit.id),
              },
            },
          });
          get().openSelection({
            kind: 'unit',
            title: 'Безумие: выберите цель вынужденной атаки',
            required: true,
            options: candidates.map(unit => ({
              id: unit.id,
              label: `${unit.name} (${unit.hp}/${unit.maxHp})`,
            })),
            payload: {
              purpose: 'madnessTarget',
              unitId: currentTarget.id,
              player: currentTarget.player,
            },
          });
          entries.push(
            '«Безумие»: выберите ближайшую миниатюру для вынужденной атаки.',
          );
          continue;
        }
        if (operation.op === 'summonTwin') {
          const currentTarget =
            units.find(item => item.id === target.id) ?? target;
          if (
            operation.requiresSize &&
            !operation.requiresSize.includes(currentTarget.size)
          ) {
            entries.push(`«${card.name}»: цель неподходящего размера.`);
            continue;
          }
          if (operation.requiresKeyword) {
            const keywordMatcher = new RegExp(
              operation.requiresKeyword,
              'i',
            );
            if (
              !currentTarget.keywords?.some(keyword =>
                keywordMatcher.test(keyword),
              )
            ) {
              entries.push(
                `«${card.name}»: цель должна иметь ключевое слово «${operation.requiresKeyword}».`,
              );
              continue;
            }
          }
          if (
            operation.requiresStatus &&
            !currentTarget.statuses.includes(operation.requiresStatus)
          ) {
            entries.push(
              `«${card.name}»: цель должна иметь статус «${MINI_STATUS_LABEL[operation.requiresStatus]}».`,
            );
            continue;
          }
          const slot =
            operation.placement === 'adjacent'
              ? freeAdjacentHex({ ...state, units }, currentTarget)
              : freeHexWithinRange(
                  { ...state, units },
                  currentTarget,
                  operation.maxHexDistance ?? 3,
                );
          if (!slot) {
            entries.push(`«${card.name}»: нет свободного Гекса для копии.`);
            continue;
          }
          const twin: Unit = {
            ...currentTarget,
            id: `summon-${operation.variant}-${Date.now()}`,
            name:
              operation.variant === 'woody'
                ? 'Древесный Двойник'
                : 'Голодный Близнец',
            position: slot,
            deployed: true,
            reserve: false,
            activated: true,
            timeMarkers: 0,
            freeAttacksUsed: [],
            summoned: {
              kind:
                operation.variant === 'woody'
                  ? 'woody_twin'
                  : 'hungry_twin',
              sourceUnitId: currentTarget.id,
              sourceName: currentTarget.name,
              ...(operation.upkeep
                ? {
                    upkeepDomain: operation.upkeep.domain,
                    upkeepAmount: operation.upkeep.amount,
                  }
                : {}),
            },
          };
          if (operation.variant === 'woody') {
            twin.hp = currentTarget.maxHp;
            twin.maxHp = currentTarget.maxHp;
            twin.stateMarkers = [];
            twin.statuses = [];
            units = [...units, twin];
            entries.push(`Призван «Древесный Двойник» в ${hexKey(slot)}.`);
            continue;
          }
          twin.statuses = [
            ...new Set([...currentTarget.statuses, 'hunger' as const]),
          ];
          units = [...units, twin];
          if (operation.attackNearest) {
            const melee = twin.attackTiles.find(
              tile => tile.kind === 'meleeAttack',
            );
            const enemy = deployedUnits(units)
              .filter(unit => unit.player !== player)
              .sort(
                (a, b) =>
                  unitDistance(twin, a, state.hexsonCenters) -
                  unitDistance(twin, b, state.hexsonCenters),
              )[0];
            if (
              melee &&
              enemy &&
              unitDistance(twin, enemy, state.hexsonCenters) <= melee.range
            ) {
              const attack = resolveAttack(
                {
                  action: melee,
                  kind: 'melee',
                  attackerEffects: twin.effects,
                  defenderEffects: enemy.effects,
                  defenderKeywords: enemy.keywords,
                  defenderWounded: enemy.hp < enemy.maxHp,
                  defenderStatuses: enemy.statuses,
                  defender: {
                    name: enemy.name,
                    size: enemy.size,
                    defensePool: scenarioDefensePool(enemy),
                    maxHp: enemy.maxHp,
                    properties: unitProperties(enemy),
                    ignoreArmorRules: enemy.ignoreArmorRules,
                    ignoreArmorPiercing: enemy.ignoreArmorPiercing,
                    equipmentBonuses: enemy.equipmentBonuses,
                  },
                },
                enemy.name,
              );
              if (attack.damageToDefender > 0) {
                applyDamage(enemy.id, attack.damageToDefender);
              }
              entries.push(attack.summary);
            }
          }
          units = units.filter(unit => unit.id !== twin.id);
          entries.push('Голодный Близнец исчез.');
          continue;
        }
        if (operation.op === 'summonAlraun') {
          if (
            activeSummonsOf(units, player, 'alraune').length >= operation.limit
          ) {
            entries.push(
              `«${card.name}»: лимит призванных Альраунов уже достигнут.`,
            );
            continue;
          }
          const slot = freeAdjacentHex({ ...state, units }, target);
          if (!slot) {
            entries.push(`«${card.name}»: нет свободного смежного Гекса.`);
            continue;
          }
          units = [
            ...units,
            makeSummonedUnit(
              summonTemplates.alraune,
              player,
              slot,
              summonTemplates.alraune.name,
              {
                kind: 'alraune',
                sourceUnitId: target.id,
                sourceName: target.name,
              },
            ),
          ];
          entries.push(
            `Призван «${summonTemplates.alraune.name}» в ${hexKey(slot)}.`,
          );
          continue;
        }
        if (operation.op === 'summonUntoten') {
          const occupied = new Set(
            occupiedHexKeys(deployedUnits(units), state.hexsonCenters),
          );
          let summoned = 0;
          for (const slot of hexNeighbors(target.position)) {
            if (
              summoned >= operation.count ||
              !inBounds(slot) ||
              occupied.has(hexKey(slot)) ||
              isCoverCell(state.terrain, slot)
            ) {
              continue;
            }
            units = [
              ...units,
              makeSummonedUnit(
                summonTemplates.untoten,
                player,
                slot,
                summonTemplates.untoten.name,
                {
                  kind: 'untoten',
                  sourceUnitId: target.id,
                  sourceName: target.name,
                },
              ),
            ];
            occupied.add(hexKey(slot));
            summoned += 1;
          }
          entries.push(`Марш Смерти: призвано миниатюр — ${summoned}.`);
          continue;
        }
        if (operation.op === 'meleeModifier') {
          const currentTarget =
            units.find(item => item.id === target.id) ?? target;
          if (
            operation.requiresStatus &&
            !currentTarget.statuses.includes(operation.requiresStatus)
          ) {
            entries.push(
              `«${card.name}»: цель должна иметь статус «${MINI_STATUS_LABEL[operation.requiresStatus]}».`,
            );
            continue;
          }
          if (
            operation.requiresDeathConduit &&
            deathConduitLevel(currentTarget) <= 0
          ) {
            entries.push(
              `«${card.name}»: цель должна иметь правило Проводник Смерти.`,
            );
            continue;
          }
          const stepBonus =
            operation.stepBonus &&
            operation.stepBonus.sizes.includes(currentTarget.size)
              ? operation.stepBonus.amount
              : 0;
          units = units.map(item =>
            item.id === currentTarget.id
              ? {
                  ...item,
                  meleeAttackBonusUntilActivation:
                    (item.meleeAttackBonusUntilActivation ?? 0) +
                    (operation.attack ?? 0),
                  meleeMasteryBonusUntilActivation:
                    (item.meleeMasteryBonusUntilActivation ?? 0) +
                    (operation.mastery ?? 0),
                  meleeAgilityBonusUntilActivation:
                    (item.meleeAgilityBonusUntilActivation ?? 0) +
                    (operation.agility ?? 0),
                  ...(operation.lifeDrain
                    ? { meleeLifeDrainUntilActivation: true }
                    : {}),
                  ...(operation.deathConduitBonus
                    ? {
                        deathConduitBonus:
                          (item.deathConduitBonus ?? 0) +
                          operation.deathConduitBonus,
                      }
                    : {}),
                  movement: item.movement + stepBonus,
                  movementBonus: (item.movementBonus ?? 0) + stepBonus,
                }
              : item,
          );
          if (operation.onKill === 'rampage') {
            cardEffects = [
              ...cardEffects,
              {
                id: makeCardEffectId(),
                cardSlug: card.slug,
                cardName: card.name,
                player,
                trigger: 'unitKilled',
                duration: 'activation',
                targetUnitId: currentTarget.id,
                data: { action: 'rampageOnKill' },
              },
            ];
          }
          const parts: string[] = [];
          if (operation.attack) {
            parts.push(`+${operation.attack} Кубик Атаки`);
          }
          if (operation.mastery) {
            parts.push(`+${operation.mastery} Кубик Мастерства`);
          }
          if (operation.agility) {
            parts.push(`+${operation.agility} Кубик Ловкости`);
          }
          if (operation.lifeDrain) {
            parts.push('Вытягивание Жизни');
          }
          if (operation.deathConduitBonus) {
            parts.push(
              `+${operation.deathConduitBonus} уровень Проводника Смерти`,
            );
          }
          if (stepBonus) {
            parts.push(`+${stepBonus} Гекс к Шагу`);
          }
          entries.push(
            `«${currentTarget.name}» получает ${parts.join(', ')} до конца Активации.`,
          );
          continue;
        }
        if (operation.op === 'vengeanceOfThorns') {
          const pending = state.pendingStep11;
          const killer = pending
            ? units.find(item => item.id === pending.attackerId)
            : undefined;
          const meleeTile = target.attackTiles.find(
            item => item.kind === 'meleeAttack',
          );
          if (
            !pending ||
            pending.kind !== 'melee' ||
            target.size !== 'infantry' ||
            !killer ||
            !meleeTile
          ) {
            entries.push(
              '«Месть Шипов»: нет подходящей погибающей Пехоты или убийцы.',
            );
            continue;
          }
          const vengeance = resolveAttack(
            {
              action: meleeTile,
              kind: 'melee',
              attackerEffects: target.effects,
              defenderEffects: killer.effects,
              defenderKeywords: killer.keywords,
              defenderWounded: killer.hp < killer.maxHp,
              defenderStatuses: killer.statuses,
              defenseBonus:
                killer.defenseBonus +
                statusDefenseBonus(killer) +
                typedDefenseBonus(killer, meleeTile.damageType) +
                bigMiniatureDefenseBonus(
                  killer,
                  target,
                  state.terrain,
                  state.hexsonCenters,
                  smokeCoverHexsons(state),
                ),
              defender: {
                name: killer.name,
                size: killer.size,
                defensePool: scenarioDefensePool(killer),
                meleeAction: killer.attackTiles.find(
                  item => item.kind === 'meleeAttack',
                ),
                maxHp: killer.maxHp,
                properties: unitProperties(killer),
                ignoreArmorRules: killer.ignoreArmorRules,
                ignoreArmorPiercing: killer.ignoreArmorPiercing,
                equipmentBonuses: killer.equipmentBonuses,
              },
            },
            killer.name,
          );
          entries.push(
            `«${target.name}» перед смертью совершает Атаку Ближнего Боя по «${killer.name}».`,
          );
          if (vengeance.damageToDefender > 0) {
            const applied = damageUnit(
              { ...state, units, stats },
              killer.id,
              vengeance.damageToDefender,
            );
            units = applied.units;
            stats = applied.stats;
            entries.push(...applied.logs);
          }
          entries.push(`Итог: ${vengeance.summary}.`);
          continue;
        }
        if (operation.op === 'seedsOfDeath') {
          applyDamage(target.id, 1);
          cardEffects = [
            ...cardEffects,
            {
              id: makeCardEffectId(),
              cardSlug: card.slug,
              cardName: card.name,
              player,
              trigger: 'activationEnd',
              duration: 'activation',
              data: {
                action: 'summonAlraunAtActivationEnd',
                targetUnitId: target.id,
              },
            },
          ];
          entries.push(
            'Семена Смерти: если цель погибнет до конца Активации, будет призван Альраун.',
          );
          continue;
        }
        if (operation.op === 'strikeFromShadows') {
          const options = strikeShadowHexes({ ...state, units }, target);
          if (options.length === 0) {
            entries.push(
              '«Удар из Тени»: нет свободного Гекса, смежного с Объёмным Ландшафтом.',
            );
            continue;
          }
          strikeShadowPlacement = {
            unitId: target.id,
            player,
            options,
          };
          entries.push(
            `«${target.name}» выходит из Лесной Засады: выберите свободный Гекс рядом с Объёмным Ландшафтом.`,
          );
          continue;
        }
        if (operation.op === 'grantAction') {
          const action: ActionTile = {
            ...operation.action,
            id: `${card.slug}-${target.id}`,
          };
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  temporaryActionTiles: [
                    ...(item.temporaryActionTiles ?? []),
                    action,
                  ],
                }
              : item,
          );
          entries.push(
            `«${target.name}» получает действие «${action.name}».`,
          );
        } else if (operation.op === 'damage') {
          applyDamage(target.id, operation.amount);
        } else if (operation.op === 'heal') {
          heal(target.id, operation.amount);
        } else if (operation.op === 'marker') {
          addMarkers(target.id, operation.markers);
        } else if (operation.op === 'status') {
          units = units.map(item => {
            if (item.id !== target.id) return item;
            const gained = gainStatus(item, operation.status);
            entries.push(gained.log);
            return gained.unit;
          });
        } else if (operation.op === 'slow') {
          units = units.map(item =>
            item.id === target.id
              ? { ...item, slowPenalty: operation.amount }
              : item,
          );
        } else if (operation.op === 'concentration') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  concentration: item.concentration + operation.amount,
                  defenseBonus:
                    item.defenseBonus + (operation.defense ?? 0),
                }
              : item,
          );
        } else if (operation.op === 'immunity') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  damageImmunities: [
                    ...new Set([
                      ...(item.damageImmunities ?? []),
                      ...operation.sources,
                    ]),
                  ],
                }
              : item,
          );
          entries.push(
            `«${target.name}» получает Иммунитет к источникам: ${operation.sources.join(', ')}.`,
          );
        } else if (operation.op === 'defenseVsType') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  defenseBonusVsType: {
                    ...item.defenseBonusVsType,
                    ...Object.fromEntries(
                      operation.sources.map(source => [
                        source,
                        (item.defenseBonusVsType?.[source] ?? 0) +
                          operation.amount,
                      ]),
                    ),
                  },
                }
              : item,
          );
        } else if (operation.op === 'noShieldDice') {
          units = units.map(item =>
            item.id === target.id
              ? { ...item, noShieldDiceUntilActivation: true }
              : item,
          );
          entries.push(
            `«${target.name}» до конца Активации не использует Кубики Защиты.`,
          );
        } else if (operation.op === 'rangedDamage') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  rangedDamageBonus:
                    (item.rangedDamageBonus ?? 0) + operation.amount,
                }
              : item,
          );
          entries.push(
            `«${target.name}»: +${operation.amount} к урону Дистанционных Атак до конца Активации.`,
          );
        } else if (operation.op === 'flight') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  flightLevel: 2,
                  movement: item.movement + 1,
                  runMovement:
                    item.runMovement !== undefined
                      ? item.runMovement + 1
                      : undefined,
                  movementBonus: (item.movementBonus ?? 0) + 1,
                  runBonus:
                    item.runMovement !== undefined
                      ? (item.runBonus ?? 0) + 1
                      : item.runBonus,
                }
              : item,
          );
          entries.push(
            `«${target.name}» получает Полёт-Уровень 2 и +1 к движению.`,
          );
        } else if (operation.op === 'untargetableRanged') {
          units = units.map(item =>
            item.id === target.id
              ? { ...item, untargetableByRangedUntilActivation: true }
              : item,
          );
          entries.push(
            `«${target.name}» не может быть целью Дистанционных Атак.`,
          );
        } else if (operation.op === 'giftOfLife') {
          if (target.keywords?.some(keyword => /Нежить/i.test(keyword))) {
            applyDamage(target.id, 1);
            entries.push(`Дар Жизни: «${target.name}» получает 1 урон.`);
          } else {
            heal(target.id, 1);
            entries.push(
              `Дар Жизни: «${target.name}» восстанавливает 1 Жизнь.`,
            );
          }
        } else if (operation.op === 'powerOfHooves') {
          const bonus =
            target.size === 'infantry' || target.size === 'largeInfantry'
              ? 1
              : 0;
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  movement: item.movement + bonus,
                  runMovement:
                    item.runMovement !== undefined
                      ? item.runMovement + bonus
                      : undefined,
                  movementBonus: (item.movementBonus ?? 0) + bonus,
                  runBonus:
                    item.runMovement !== undefined
                      ? (item.runBonus ?? 0) + bonus
                      : item.runBonus,
                }
              : item,
          );
          entries.push(
            `«${target.name}» может Бегать даже в Разгуле; +${bonus} к Движению и Бегу.`,
          );
        } else if (operation.op === 'damageByDiscard') {
          const discarded = godDiscard[player]?.filter(
            item => item.slug === operation.cardSlug,
          ).length ?? 0;
          applyDamage(target.id, operation.base + discarded);
        } else if (operation.op === 'execute') {
          const living =
            !operation.livingOnly ||
            target.keywords?.some(keyword => /Живой/i.test(keyword));
          const halfHp =
            !operation.halfHpOrLess ||
            target.hp * 2 <= target.maxHp;
          if (
            operation.sizes.includes(target.size) &&
            living &&
            halfHp
          ) {
            applyDamage(target.id, target.hp);
          }
        } else if (operation.op === 'defenseBonus') {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  defenseBonus: item.defenseBonus + operation.amount,
                }
              : item,
          );
        } else if (operation.op === 'movementBonus') {
          const bonus =
            target.size === 'big' || target.size === 'huge'
              ? operation.large
              : operation.small;
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  movement: item.movement + bonus,
                  runMovement:
                    item.runMovement !== undefined
                      ? item.runMovement + bonus
                      : undefined,
                  movementBonus: (item.movementBonus ?? 0) + bonus,
                  runBonus:
                    item.runMovement !== undefined
                      ? (item.runBonus ?? 0) + bonus
                      : item.runBonus,
                }
              : item,
          );
          entries.push(
            `«${target.name}» получает +${bonus} к Шагу${target.runMovement !== undefined ? ' и Бегу' : ''} до конца Активации.`,
          );
        } else if (operation.op === 'exhaust') {
          units = units.map(item =>
            item.id === target.id
              ? { ...item, activated: true, timeMarkers: 0 }
              : item,
          );
        }
      }
    }

    set({
      units,
      stats: {
        ...stats,
        [player]: {
          ...stats[player],
          godCardsPlayed: stats[player].godCardsPlayed + 1,
        },
      },
      faithMarkers: faith,
      faithByDomain,
      cardEffects,
      pendingEtherealReactivation,
      whirlwinds,
      godHand,
      godDiscard: {
        ...godDiscard,
        [player]: [...godDiscard[player], card],
      },
      pendingGodCard: null,

      pendingGodCardPlayer: null,
      resolvingGodCardPlayer: null,
    });
    if (godHexChoice) {
      get().openSelection({
        kind: 'hex',
        title: godHexChoice.title,
        required: true,
        options: godHexChoice.options,
        payload: {
          purpose: 'godHex',
          player,
          cardName: card.name,
          hexKind: godHexChoice.hexKind,
          targetId: godHexChoice.targetId,
        },
      });
    }
    if (card.slug === 'break_the_armor') {
      const current = get();
      const attackStage = current.pendingAttackStage;
      if (attackStage && attackStage.targetId === target?.id) {
        const ctx = { ...attackStage.ctx, ignoreDefenseDice: true };
        set({
          pendingAttackStage: {
            ...attackStage,
            ctx,
            staged: { ...attackStage.staged, ctx },
          },
        });
      }
    }
    if (card.slug === 'sun_mark') {
      const current = get();
      const attackStage = current.pendingAttackStage;
      const marked = target
        ? current.units.find(unit => unit.id === target.id)
        : undefined;
      if (
        attackStage &&
        marked &&
        attackStage.attackerId === marked.id &&
        attackStage.ctx.kind === 'ranged'
      ) {
        const ctx = {
          ...attackStage.ctx,
          damageBonus: marked.rangedDamageBonus ?? 0,
        };
        set({
          pendingAttackStage: {
            ...attackStage,
            ctx,
            staged: { ...attackStage.staged, ctx },
          },
        });
      }
    }
    if (card.slug === 'shackles_of_light' && target) {
      const current = get();
      if (current.activation?.unitId === target.id) {
        current.finishActivation();
      }
    }
    addLogs(entries.map(text => ({ text, step: 'Карты Богов' })));
    recordJournalEvent({
      type: 'god_card',
      step: 'Карты Богов',
      player,
      target: target ? journalUnitRef(target) : undefined,
      data: {
        slug: card.slug,
        name: card.name,
        stage: 'resolved',
        cost,
        domains: card.domains,
      },
    });
    if (strikeShadowPlacement) {
      get().openSelection({
        kind: 'hex',
        title: '«Удар из Тени»: выберите Гекс рядом с Объёмным Ландшафтом',
        required: true,
        options: strikeShadowPlacement.options.map(hex => ({
          id: hexKey(hex),
          label: `${hex.q},${hex.r}`,
        })),
        payload: {
          purpose: 'godHex',
          player: strikeShadowPlacement.player,
          hexKind: 'strikeShadow',
          targetId: strikeShadowPlacement.unitId,
        },
      });
    }
    if (etherealAfterCard) {
      get().beginEtherealDraw(
        etherealAfterCard.context,
        etherealAfterCard.allegiance,
      );
    }
    if (isSideWiped(get().units)) get().finishMatch();
  },

  passGodPriority: () => {
    const state = get();
    if (state.godStack.length === 0) return;
    if (
      currentSelection(state.selectionStack)?.payload?.purpose ===
      'denialTarget'
    ) {
      log('Сначала выберите карту для «Отказа».', 'Карты Богов');
      return;
    }
    const priority = state.godPriority ?? otherPlayer(state.currentPlayer);
    if (state.godPasses === 0) {
      set({
        godPriority: otherPlayer(priority),
        godPasses: 1,
      });
      log(
        `${playerTitle(priority)} пропускает ответ. Приоритет: ${playerTitle(otherPlayer(priority))}.`,
        'Карты Богов',
      );
      return;
    }
    const entry = state.godStack[state.godStack.length - 1];
    set({
      godStack: state.godStack.slice(0, -1),
      godPriority: otherPlayer(entry.player),
      godPasses: 0,
      pendingGodCard: entry.card,
      resolvingGodCardPlayer: entry.player,
    });
    log(`Разрешается верхняя карта: «${entry.card.name}».`, 'Карты Богов');
    get().playGodCard(entry.targetId);
    set(current => ({
      godPriority: current.godStack.length > 0 ? otherPlayer(entry.player) : null,
      godPasses: 0,
    }));
  },

  passGodReactionWindow: () => {
    const state = get();
    const window = state.godReactionWindow;
    if (!window) return;
    set({
      godReactionWindow: null,
      godPriority: null,
      ...(window.timing !== 'activationStart'
        ? { godReactionSkipKey: window.key }
        : {}),
    });
    log(
      `${playerTitle(window.player)} пропускает окно Карт Богов: ${window.title}.`,
      'Карты Богов',
    );
    if (window.timing === 'activationEnd') {
      get().finishActivation();
    } else if (window.timing === 'combat') {
      get().continueAttack(window.resumeSkipAgility ?? false);
    }
  },

  resetGame: () => {
    archiveBattleJournal(get().battleJournal);
    set({
      units: [],
      whirlwinds: [],
      scenarioMarkers: [],
      relicDeck: [],
      activeUnitId: null,
      activation: null,
      reachable: [],
      currentPlayer: 'player1',
      turn: 1,
      phase: 'startOfTurn',
      initiativeWinner: null,
      initiativeRolls: [],
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
      pendingAttack: null,
      pendingAttackStage: null,
      pendingStep11: null,
      stats: { player1: emptyStats(), player2: emptyStats() },
      faithMarkers: { player1: 0, player2: 0 },
      faithByDomain: {
        player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
        player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      },
      etherMarkers: { player1: 0, player2: 0 },
      crystals: { player1: 0, player2: 0 },
  vendettaKillerIds: {},
      godCards: { player1: 0, player2: 0 },
  godDeck: { player1: [], player2: [] },
  godHand: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
      pendingGodCard: null,

      pendingGodCardPlayer: null,
      godReactionWindow: null,
      godReactionSkipKey: null,
      pendingFaithChoices: [],
      pendingSealFaith: null,
      pendingPotion: null,
      pendingLifeConduit: null,
      pendingDeathConduit: null,
        pendingSmokeCharge: null,
      pendingForetell: null,
      pendingSpoilage: null,
      pendingFeast: null,
      pendingTakeItem: null,
      pendingRampageCancel: null,
      pendingBellyEmptying: null,
      pendingAbilityChoice: null,
  pendingFaithAction: null,
  sealResumeKey: null,
  pendingSurface: null,
      godStack: [],
      godPriority: null,
      godPasses: 0,
      resolvingGodCardPlayer: null,
      pendingWhirlwindDomain: null,
      investigateWhirlwindId: null,
      whirlwindDomainOverride: null,
      score: null,
      matchFinished: false,
      setupStage: 'scenario',
      attacker: null,
      attackerZone: null,
      deploymentZones: [],
      deployingPlayer: null,
      setupInitiativeWinner: null,
      logs: [],
      poisonClouds: [],
      smokeCharges: [],
      battleJournal: emptyBattleJournal(),
    });
  },

  hydrateGame: snapshot => {
    const current = get() as unknown as Record<string, unknown>;
    const source = { ...snapshot };
    // Совместимость со снимком до переименования поля.
    if (
      source.pendingActivationGroupId == null &&
      typeof source.pendingLinkedGroupId === 'string'
    ) {
      source.pendingActivationGroupId = source.pendingLinkedGroupId;
    }
    delete source.pendingLinkedGroupId;

    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) {
      // Защита от сохранения/подмены методов стора в localStorage.
      if (typeof current[key] !== 'function') data[key] = value;
    }
    // Снимки до появления Ядовитых Облаков не содержат поле.
    if (source.poisonClouds === undefined) data.poisonClouds = [];
    if (source.smokeCharges === undefined) data.smokeCharges = [];
    // Старые снимки не содержат полного журнала партии.
    if (source.battleJournal === undefined || source.battleJournal === null) {
      data.battleJournal = emptyBattleJournal();
    } else {
      data.battleJournal = normalizeBattleJournal(
        source.battleJournal as BattleJournal | LegacyBattleJournal,
      );
    }
    // Снимки, созданные до появления портрета Возвратившегося, получают его
    // при загрузке, чтобы миниатюра не отображалась без иконки.
    if (Array.isArray(data.units)) {
      data.units = (data.units as Unit[]).map(unit =>
        unit.name === 'Возвратившийся Мод.1' && !unit.imageUrl
          ? {
              ...unit,
              imageUrl:
                'https://assets.torn-world.com/images/units/untoten_1.webp',
              cardImageUrl:
                'https://assets.torn-world.com/images/cards/units/untoten_1.webp',
              cardBackImageUrl:
                'https://assets.torn-world.com/images/cards/units/back_images/untoten_1.webp',
            }
          : unit,
      );
    }
    // Старые сохранения могли получить Веру за жертву только в общий счёт,
    // без цвета домена. При загрузке приписываем такие Маркеры домену Лидера,
    // чтобы их можно было тратить на Карты Богов.
    if (Array.isArray(data.units) && data.faithMarkers && data.faithByDomain) {
      const units = data.units as Unit[];
      const totals = {
        ...(data.faithMarkers as Record<PlayerId, number>),
      };
      const byDomain = {
        ...(data.faithByDomain as Record<
          PlayerId,
          Record<DomainSlug, number>
        >),
      };
      for (const player of ['player1', 'player2'] as const) {
        const domains = { ...byDomain[player] };
        const assigned = Object.values(domains).reduce(
          (sum, amount) => sum + (amount ?? 0),
          0,
        );
        const unassigned = (totals[player] ?? 0) - assigned;
        if (unassigned > 0) {
          const owner =
            units.find(unit => unit.player === player && unit.isLeader) ??
            units.find(unit => unit.player === player);
          const domain = owner?.faithDomains?.[0] ?? 'torgvar';
          domains[domain] = (domains[domain] ?? 0) + unassigned;
          byDomain[player] = domains;
        }
      }
      data.faithByDomain = byDomain;
    }
    // Снимок может быть сделан до первого Действия: откат Активации
    // привязан к модульным переменным и после перезагрузки не восстанавливается.
    activationStartSnapshot = null;
    activationStartUnitId = null;
    set(data as Partial<GameState>);
  },

  setScenario: scenario => {
    const state = get();

    // Партия уже идёт: сценарий меняется только «на бумаге».
    if (state.setupStage === 'complete') {
      set({ scenario });
      log(`Выбран сценарий «${SCENARIOS[scenario].name}».`, 'Шаг 1');
      return;
    }

    // Шаг 3 уже начался — зоны закреплены за игроками, менять схему нельзя.
    if (state.setupStage === 'deployment') {
      log('Сценарий нельзя изменить после начала Расстановки.', 'Шаг 1');
      return;
    }

    // Шаг 1: поле пересобирается по «Схеме Расстановки» нового сценария,
    // поэтому результаты Шага 2 и выбора зоны сбрасываются.
    const centers = Array.from(initialHexsonCenters).map(key => {
      const [q, r] = key.split(',').map(Number);
      return { q, r };
    });
    const field = prepareScenarioField(scenario, initialHexes, centers);

    set({
      scenario,
      terrain: field.terrain,
      whirlwinds: field.whirlwinds,
      poisonClouds: [],
      smokeCharges: [],
      scenarioMarkers: field.markers,
      relicDeck: scenario === 'lostRelic' ? createRelicDeck() : [],
      deploymentZones: field.zones,
      units: state.units.map(unit => ({
        ...unit,
        deployed: false,
        reserve: false,
        position: field.center,
        scenarioRole: undefined,
        scenarioArtifact: undefined,
      })),
      setupStage: 'initiative',
      attacker: null,
      attackerZone: null,
      deployingPlayer: null,
      setupInitiativeWinner: null,
      initiativeRolls: [],
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
    });

    addLogs([
      { text: `Выбран сценарий «${SCENARIOS[scenario].name}».`, step: 'Шаг 1' },
      {
        text: `Поле пересобрано по схеме сценария: ${field.whirlwinds.length} Эфирных Вихрей, ${field.markers.length} Маркеров Сценария.`,
        step: 'Шаг 1',
      },
      {
        text: 'Шаг 2: бросьте инициативу заново — победитель выберет Атакующего Игрока.',
        step: 'Шаг 2',
      },
    ]);
  },

  rollSetupInitiative: () => {
    const state = get();
    if (state.setupStage !== 'initiative') {
      log('Бросок инициативы выполняется на Шаге 2 подготовки.', 'Шаг 2');
      return;
    }

    const tricks = masterOfTricksBonus(state.units);
    const { rolls, winner, equal } = rollInitiativePair({
      player1: state.initiativeBonus.player1 + tricks.player1,
      player2: state.initiativeBonus.player2 + tricks.player2,
    });
    const [p1, p2] = rolls.slice(-2);

    set({
      setupInitiativeWinner: winner,
      setupStage: 'attacker',
      initiativeRolls: rolls,
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
    });

    addLogs([
      { text: `Игрок 1: 3 Кубика Атаки → ${describeDice(p1.dice)}.`, step: 'Шаг 2' },
      { text: `Игрок 2: 3 Кубика Атаки → ${describeDice(p2.dice)}.`, step: 'Шаг 2' },
      {
        text: `Критические Успехи: ${p1.criticals} : ${p2.criticals}; Успехи: ${p1.successes} : ${p2.successes}.`,
        step: 'Шаг 2',
      },
      ...(equal
        ? [{ text: 'Все значения кубиков равны — переброс не дал результата, инициатива отдана Игроку 1 по лимиту перебросов.', step: 'Шаг 2' }]
        : []),
      {
        text: `Инициативу выигрывает ${playerTitle(winner)} и выбирает Атакующего Игрока.`,
        step: 'Шаг 2',
      },
    ]);

    recordJournalEvent({
      type: 'initiative',
      step: 'Шаг 2',
      data: {
        stage: 'setup',
        rolls: rolls.map(roll => ({
          player: roll.player,
          dice: roll.dice,
          criticals: roll.criticals,
          successes: roll.successes,
        })),
        winner,
        equal,
      },
    });
  },

  chooseAttacker: attacker => {
    const state = get();
    if (state.setupStage !== 'attacker') {
      log('Атакующий Игрок выбирается сразу после броска инициативы.', 'Шаг 2');
      return;
    }

    set({ attacker, setupStage: 'zone' });
    log(
      `Атакующим Игроком становится ${playerTitle(attacker)}. Он выбирает Зону Расстановки.`,
      'Шаг 2',
    );
    recordJournalEvent({
      type: 'setup',
      step: 'Шаг 2',
      player: attacker,
      data: { stage: 'attacker', attacker },
    });
  },

  chooseDeploymentZone: zoneId => {
    const state = get();
    const attacker = state.attacker;
    if (state.setupStage !== 'zone' || !attacker) {
      log('Зона расстановки выбирается после назначения Атакующего Игрока.', 'Шаг 3');
      return;
    }

    const opponent = otherPlayer(attacker);
    const deploymentZones = state.deploymentZones.map(zone => ({
      ...zone,
      player: zone.id === zoneId ? attacker : opponent,
    }));

    set({
      deploymentZones,
      attackerZone: zoneId,
      deployingPlayer: attacker,
      setupStage: 'deployment',
    });

    addLogs([
      {
        text: `${playerTitle(attacker)} выбирает зону расстановки и выставляет первую Миниатюру.`,
        step: 'Шаг 3',
      },
      {
        text: 'Игроки выставляют по одной Миниатюре по очереди, начиная с Атакующего Игрока.',
        step: 'Шаг 3',
      },
    ]);

    recordJournalEvent({
      type: 'setup',
      step: 'Шаг 3',
      player: attacker,
      data: {
        stage: 'zone',
        zoneId,
        zones: deploymentZones.map(zone => ({
          id: zone.id,
          player: zone.player,
        })),
      },
    });
  },

  deployUnit: (unitId, hex, orientation) => {
    const state = get();
    if (state.setupStage !== 'deployment') return false;

    const unit = state.units.find(item => item.id === unitId);
    if (!unit || unit.deployed || unit.reserve) return false;
    if (unit.isItem) {
      log(
        'Миниатюры-предметы выставляются автоматически вместе с Походным Снаряжением.',
        'Шаг 3',
      );
      return false;
    }
    if (unit.player !== state.deployingPlayer) {
      log(`Сейчас выставляет Миниатюры ${playerTitle(state.deployingPlayer!)}.`, 'Шаг 3');
      return false;
    }

    // Связка выставляется подряд: пока ждут спутники уже выставленного
    // Лидера, остальные миниатюры игрока выставить нельзя.
    const pendingLinked = pendingLinkedDeploymentIds(state.units, unit.player);
    if (pendingLinked.size > 0 && !pendingLinked.has(unit.id)) {
      const names = state.units
        .filter(item => pendingLinked.has(item.id))
        .map(item => `«${item.name}»`)
        .join(', ');
      log(
        `Сначала выставьте связанных миниатюр: ${names}.`,
        'Шаг 3',
      );
      return false;
    }

    const zone = state.deploymentZones.find(item => item.player === unit.player);
    const footprint = footprintAt(
      unit,
      hex,
      state.hexsonCenters,
      orientation,
    );
    if (!footprint.hexes.every(inBounds)) {
      log('След Миниатюры выходит за пределы поля.', 'Шаг 3');
      return false;
    }
    if (
      !zone ||
      !fitsInDeploymentZone(
        state,
        zone,
        unit,
        footprint.anchor,
        footprint.orientation,
      )
    ) {
      log(
        `«${unit.name}» не помещается в Зоне Расстановки: Гекс/Гексон вне зоны или Миниатюра не помещается целиком.`,
        'Шаг 3',
      );
      return false;
    }

    if (unit.linkRole === 'member') {
      const leader = linkedGroupLeader(state.units, unit);
      if (!leader?.deployed) {
        log(
          `Сначала выставьте Лидера связки «${leader?.name ?? '—'}», затем помощника.`,
          'Шаг 3',
        );
        return false;
      }
      const leaderFootprint = footprintAt(
        leader,
        leader.position,
        state.hexsonCenters,
        leader.orientation,
      );
      if (minHexDistanceBetween(footprint, leaderFootprint) > 1) {
        log(
          `«${unit.name}» должна стоять в пределах 1 Гекса от Лидера связки.`,
          'Шаг 3',
        );
        return false;
      }
    }

    const occupied = deployedUnits(state.units).some(item =>
      footprintsOverlap(footprint, unitFootprint(item, state.hexsonCenters)),
    );
    if (occupied) {
      log('След Миниатюры пересекается с уже выставленной Миниатюрой.', 'Шаг 3');
      return false;
    }

    const units = state.units.map(item =>
      item.id === unitId
        ? { ...item, position: footprint.anchor, orientation: footprint.orientation, deployed: true, reserve: false }
        : item,
    );

    const nextPlayer = nextDeployingPlayer(units, unit.player);
    set({
      units,
      deployingPlayer: nextPlayer,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'deployHex',
      ),
    });

    addLogs([
      {
        text: `«${unit.name}» выставлена${nextPlayer ? '' : ' — все Миниатюры на поле'}.`,
        step: 'Шаг 3',
      },
    ]);

    recordJournalEvent({
      type: 'deployment',
      step: 'Шаг 3',
      player: unit.player,
      actor: journalUnitRef(unit),
      to: footprint.anchor,
      data: {
        size: unit.size,
        orientation: footprint.orientation,
        footprintHexes: footprint.hexes.length,
        nextPlayer,
        reserve: false,
      },
    });

    if (!nextPlayer) {
      log('Все Миниатюры выставлены. Завершите расстановку.', 'Шаг 3');
    }

    return true;
  },

  rotateUnit: unitId => {
    const state = get();
    const unit = state.units.find(item => item.id === unitId);
    if (!unit) return;
    if (
      !unit.defenseArcs &&
      unit.size !== 'largeInfantry' &&
      unit.size !== 'huge'
    ) {
      log('Поворот доступен только Крупной Пехоте и Огромным Миниатюрам.', 'Шаг 3');
      return;
    }
    if (
      unit.deployed &&
      state.setupStage !== 'deployment' &&
      !unit.defenseArcs &&
      !(
        (unit.size === 'largeInfantry' || unit.size === 'huge') &&
        state.phase === 'activation' &&
        state.activation?.unitId === unit.id
      )
    ) {
      log('Поворот доступен при расстановке или активной Крупной/Огромной миниатюре при движении.', 'Шаг 3');
      return;
    }

    const orientations = unit.defenseArcs ? 6 : orientationCount(unit.size);
    const rotateStep = state.setupStage === 'deployment' ? 'Шаг 3' : 'Шаг 7';
    const battleTraceRotation =
      unit.deployed &&
      state.setupStage !== 'deployment' &&
      !unit.defenseArcs &&
      (unit.size === 'largeInfantry' || unit.size === 'huge');
    if (battleTraceRotation) {
      const usage = state.activation?.usage;
      const moved = usage?.movementDistance ?? 0;
      const spent = usage?.rotationCost ?? 0;
      const range = usage?.movementRange ?? 0;
      const selectedMovement = state.activation?.selectedActionId
        ? actionById(
            unit,
            state.activation.selectedActionId,
            terrainAt(state.terrain, unit.position),
          )
        : undefined;
      if (
        moved <= 0 &&
        selectedMovement &&
        (selectedMovement.kind === 'step' ||
          selectedMovement.kind === 'run' ||
          selectedMovement.kind === 'rush' ||
          selectedMovement.kind === 'leap')
      ) {
        log(
          'Поворот доступен до заявления движения или после перемещения — сейчас маршрут уже выбран.',
          'Шаг 7',
        );
        return;
      }
      if (moved > 0 && moved + spent + 1 > range) {
        log('Для поворота не хватает дистанции движения: он стоит 1 Гекс/Гексон.', 'Шаг 7');
        return;
      }
    }
    const orientation = unit.defenseArcs
      ? nextTechniqueOrientation(unit)
      : (unit.orientation + 1) % orientations;
    const rotated: Unit = { ...unit, orientation };
    if (!unit.deployed && state.setupStage === 'deployment') {
      set({
        units: state.units.map(item => (item.id === unit.id ? rotated : item)),
      });
      log(
        `«${unit.name}»: ориентация ${orientation + 1}/${orientations}.`,
        'Шаг 3',
      );
      return;
    }
    const footprint = unitFootprint(rotated, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) {
      log('Повёрнутый след выходит за пределы поля.', rotateStep);
      return;
    }
    const overlap = deployedUnits(state.units).some(
      item => item.id !== unit.id && unitsOverlap(item, rotated, state.hexsonCenters),
    );
    if (overlap) {
      log('Повёрнутый след пересекается с другой Миниатюрой.', rotateStep);
      return;
    }
    if (state.setupStage === 'deployment' && unit.deployed) {
      const zone = state.deploymentZones.find(item => item.player === unit.player);
      if (
        !zone ||
        !fitsInDeploymentZone(
          state,
          zone,
          rotated,
          footprint.anchor,
          orientation,
        )
      ) {
        log('Повёрнутый след не помещается в Зоне Расстановки.', rotateStep);
        return;
      }
    }

    set({
      units: state.units.map(item => (item.id === unit.id ? rotated : item)),
      ...(battleTraceRotation && state.activation
        ? {
            activation: {
              ...state.activation,
              usage: {
                ...state.activation.usage,
                rotationCost:
                  (state.activation.usage.rotationCost ?? 0) + 1,
              },
            },
          }
        : {}),
    });
    log(
      `«${unit.name}» поворачивает след (ориентация ${orientation + 1}/${orientationCount(unit.size)})${battleTraceRotation ? ': −1 от дистанции движения' : ''}.`,
      rotateStep,
    );
  },

  deployToReserve: unitId => {
    const state = get();
    if (state.setupStage !== 'deployment') return;

    const unit = state.units.find(item => item.id === unitId);
    if (!unit || unit.deployed || unit.reserve || unit.isItem) return;
    if (unit.player !== state.deployingPlayer) return;

    const pendingLinked = pendingLinkedDeploymentIds(state.units, unit.player);
    if (pendingLinked.size > 0 && !pendingLinked.has(unit.id)) {
      log(
        `Сначала выставьте связанных миниатюр: ${state.units
          .filter(item => pendingLinked.has(item.id))
          .map(item => `«${item.name}»`)
          .join(', ')}.`,
        'Шаг 3',
      );
      return;
    }

    if (unit.linkRole === 'member') {
      const leader = linkedGroupLeader(state.units, unit);
      if (!leader) {
        log(
          `«${unit.name}» — связанная миниатюра без Лидера связки.`,
          'Шаг 3',
        );
        return;
      }
      // Если Лидер уже выставлен, но спутнику не хватило места, связка
      // должна иметь возможность уйти в Резерв целиком — иначе расстановка
      // зависает на требовании выставить спутника.
      const group = [leader, ...linkedGroupMembers(state.units, leader)];
      const reserveIds = new Set(group.map(item => item.id));
      const units = state.units.map(item =>
        reserveIds.has(item.id)
          ? { ...item, reserve: true, deployed: false }
          : item,
      );
      const nextPlayer = nextDeployingPlayer(units, unit.player);
      set({
        units,
        deployingPlayer: nextPlayer,
        selectionStack: state.selectionStack.filter(
          request => request.payload?.purpose !== 'deployHex',
        ),
      });
      log(
        `Связка «${leader.name}» отправлена в Резерв целиком: Лидер и ${group.length - 1} связанных миниатюр.`,
        'Шаг 3',
      );
      recordJournalEvent({
        type: 'deployment',
        step: 'Шаг 3',
        player: unit.player,
        actor: journalUnitRef(unit),
        data: {
          reserve: true,
          linkedGroup: group.length,
          linkedLeader: leader.id,
          nextPlayer,
        },
      });
      return;
    }
    const linkedMembers = pendingLinkedMembers(state.units, unit);
    const reserveIds = new Set([
      unit.id,
      ...linkedMembers.map(member => member.id),
    ]);
    const units = state.units.map(item =>
      reserveIds.has(item.id)
        ? { ...item, reserve: true, deployed: false }
        : item,
    );

    const nextPlayer = nextDeployingPlayer(units, unit.player);
    set({
      units,
      deployingPlayer: nextPlayer,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'deployHex',
      ),
    });

    log(
      linkedMembers.length > 0
        ? `Связка «${unit.name}» и связанные миниатюры (${linkedMembers.length}) отправлена в Резерв.`
        : `«${unit.name}» отправлена в Резерв: в Зоне Расстановки не нашлось подходящего гекса.`,
      'Шаг 3',
    );

    recordJournalEvent({
      type: 'deployment',
      step: 'Шаг 3',
      player: unit.player,
      actor: journalUnitRef(unit),
      data: {
        reserve: true,
        linkedMembers: linkedMembers.length,
        nextPlayer,
      },
    });
  },

  deployToFlank: unitId => {
    const state = get();
    if (state.setupStage !== 'deployment') return;
    const unit = state.units.find(item => item.id === unitId);
    if (
      !unit ||
      unit.deployed ||
      unit.reserve ||
      unit.flankReady ||
      unit.ambushReady ||
      unit.isItem
    )
      return;
    if (unit.player !== state.deployingPlayer) return;

    const pendingLinked = pendingLinkedDeploymentIds(state.units, unit.player);
    if (pendingLinked.size > 0 && !pendingLinked.has(unit.id)) {
      log(
        `Сначала выставьте связанных миниатюр: ${state.units
          .filter(item => pendingLinked.has(item.id))
          .map(item => `«${item.name}»`)
          .join(', ')}.`,
        'Шаг 3',
      );
      return;
    }

    if (unit.linkRole === 'member') {
      log(
        `«${unit.name}» — связанная миниатюра: она выставляется вместе с Лидером связки, а не отдельно.`,
        'Шаг 3',
      );
      return;
    }
    if (pendingLinkedMembers(state.units, unit).length > 0) {
      log(
        `«${unit.name}» — Лидер связки: связанная группа не может уйти на фланг по отдельности.`,
        'Шаг 3',
      );
      return;
    }
    if (!hasFlankAttack(unit)) {
      log(`«${unit.name}» не имеет «Атаки с Фланга».`, 'Шаг 3');
      return;
    }
    const units = state.units.map(item =>
      item.id === unit.id
        ? { ...item, flankReady: true, reserve: false, deployed: false }
        : item,
    );
    const nextPlayer = nextDeployingPlayer(units, unit.player);
    set({
      units,
      deployingPlayer: nextPlayer,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'deployHex',
      ),
    });
    log(
      `«${unit.name}» оставлена для «Атаки с Фланга»: выйдет в конце одного из Ходов.`,
      'Шаг 3',
    );
  },

  deployToAmbush: unitId => {
    const state = get();
    if (state.setupStage !== 'deployment') return;
    const unit = state.units.find(item => item.id === unitId);
    if (
      !unit ||
      unit.deployed ||
      unit.reserve ||
      unit.flankReady ||
      unit.ambushReady ||
      unit.isItem
    ) {
      return;
    }
    if (unit.player !== state.deployingPlayer) return;

    const pendingLinked = pendingLinkedDeploymentIds(state.units, unit.player);
    if (pendingLinked.size > 0 && !pendingLinked.has(unit.id)) {
      log(
        `Сначала выставьте связанных миниатюр: ${state.units
          .filter(item => pendingLinked.has(item.id))
          .map(item => `«${item.name}»`)
          .join(', ')}.`,
        'Шаг 3',
      );
      return;
    }

    if (!hasAmbushRule(unit)) {
      log(`«${unit.name}» не имеет «Засады».`, 'Шаг 3');
      return;
    }
    const forest = hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА');
    const units = state.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            ambushReady: true,
            forestAmbush: forest,
            reserve: false,
            deployed: false,
          }
        : item,
    );
    const nextPlayer = nextDeployingPlayer(units, unit.player);
    set({
      units,
      deployingPlayer: nextPlayer,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'deployHex',
      ),
    });
    log(
      `«${unit.name}» оставлена для «${forest ? 'Лесной Засады' : 'Засады'}»: выйдет в конце Хода рядом с укрытием.`,
      'Шаг 3',
    );
  },

  openFlankEntry: unitId => {
    const state = get();
    if (state.phase !== 'endOfTurn') {
      log('«Атака с Фланга»: выход выполняется в Фазе VI.', 'Фаза VI');
      return;
    }
    const unit = state.units.find(item => item.id === unitId);
    if (!unit || !unit.flankReady || unit.deployed || unit.dead) return;
    const options = flankEntryHexes(state, unit);
    if (options.length === 0) {
      log(`«${unit.name}»: нет подходящего Гекса на краю поля.`, 'Фаза VI');
      return;
    }
    get().openSelection({
      kind: 'hex',
      title: `«${unit.name}»: выберите Гекс для выхода с фланга`,
      required: true,
      options: options.map(hex => ({
        id: hexKey(hex),
        label: `${hex.q},${hex.r}`,
      })),
      payload: {
        purpose: 'flankEntry',
        unitId: unit.id,
        player: unit.player,
      },
    });
  },

  placeFlankUnit: hex => {
    const state = get();
    if (state.phase !== 'endOfTurn') return false;
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string }
      | undefined;
    if (!request || payload?.purpose !== 'flankEntry' || !payload.unitId) {
      return false;
    }
    if (!request.options.some(option => option.id === hexKey(hex))) return false;
    const unit = state.units.find(item => item.id === payload.unitId);
    if (!unit || !unit.flankReady || unit.dead) return false;
    const units = state.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            position: hex,
            deployed: true,
            reserve: false,
            flankReady: false,
            flankEntryTurn: state.turn,
            activated: true,
            timeMarkers: 0,
          }
        : item,
    );
    set({
      units,
      selectionStack: popSelection(state.selectionStack),
    });
    log(
      `«${unit.name}» выходит с фланга в ${hexKey(hex)}.`,
      'Фаза VI',
    );
    return true;
  },

  openAmbushEntry: unitId => {
    const state = get();
    if (state.phase !== 'endOfTurn') {
      log('«Засада»: выход выполняется в Фазе VI.', 'Фаза VI');
      return;
    }
    const unit = state.units.find(item => item.id === unitId);
    if (!unit || !unit.ambushReady || unit.deployed || unit.dead) return;
    const options = ambushEntryHexes(state, unit);
    if (options.length === 0) {
      log(`«${unit.name}»: нет свободного Гекса рядом с укрытием.`, 'Фаза VI');
      return;
    }
    get().openSelection({
      kind: 'hex',
      title: `«${unit.name}»: выберите Гекс для выхода из засады`,
      required: true,
      options: options.map(hex => ({
        id: hexKey(hex),
        label: `${hex.q},${hex.r}`,
      })),
      payload: {
        purpose: 'ambushEntry',
        unitId: unit.id,
        player: unit.player,
      },
    });
  },

  placeAmbushUnit: hex => {
    const state = get();
    if (state.phase !== 'endOfTurn') return false;
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string }
      | undefined;
    if (!request || payload?.purpose !== 'ambushEntry' || !payload.unitId) {
      return false;
    }
    if (!request.options.some(option => option.id === hexKey(hex))) return false;
    const unit = state.units.find(item => item.id === payload.unitId);
    if (!unit || !unit.ambushReady || unit.dead) return false;
    const units = state.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            position: hex,
            deployed: true,
            reserve: false,
            ambushReady: false,
            forestAmbush: false,
            activated: true,
            timeMarkers: 0,
          }
        : item,
    );
    set({
      units,
      selectionStack: popSelection(state.selectionStack),
    });
    log(
      `«${unit.name}» выходит из засады в ${hexKey(hex)}.`,
      'Фаза VI',
    );
    return true;
  },

  finishDeployment: () => {
    let state = get();
    if (state.setupStage !== 'deployment') return;

    // Миниатюры-предметы выставляются одновременно в своих Зонах Расстановки.
    const itemDeployment = autoDeployItemUnits(state);
    if (itemDeployment.logs.length > 0) {
      addLogs(itemDeployment.logs.map(text => ({ text, step: 'Шаг 3' })));
    }
    if (itemDeployment.units !== state.units) {
      set({ units: itemDeployment.units });
      state = get();
    }

    const undeployed = state.units.filter(
      item =>
        !item.isItem &&
        item.compositeRole !== 'tail' &&
        !item.deployed &&
        !item.reserve &&
        !item.flankReady &&
        !item.ambushReady,
    );
    // Если текущий выставляющийся закончил, а у соперника ещё есть
    // миниатюры — передаём ему очередь, а не блокируем весь Шаг 3.
    if (state.deployingPlayer) {
      const currentPending = undeployed.filter(
        item => item.player === state.deployingPlayer,
      );
      if (currentPending.length === 0 && undeployed.length > 0) {
        const next = otherPlayer(state.deployingPlayer);
        set({ deployingPlayer: next });
        log(
          `Игрок ${playerTitle(next)} продолжает расстановку оставшихся Миниатюр.`,
          'Шаг 3',
        );
        return;
      }
    }
    if (undeployed.length > 0) {
      log(
        `Осталось не выставлено Миниатюр: ${undeployed.length}. Выставьте их, отправьте в Резерв, оставьте для Атаки с Фланга или Засады.`,
        'Шаг 3',
      );
      return;
    }

    if (state.pendingMulLink) return;
    const mul = state.units.find(
      unit =>
        (unit.deployed || unit.reserve) &&
        !unit.dead &&
        unit.hp > 0 &&
        isMulLinkUnit(unit) &&
        !unit.linkGroupId &&
        mulLinkCandidatesFor(state, unit).length > 0,
    );
    if (mul) {
      const candidates = mulLinkCandidatesFor(state, mul);
      set({
        pendingMulLink: {
          unitId: mul.id,
          player: mul.player,
          unitName: mul.name,
          candidates: candidates.map(candidate => ({
            id: candidate.id,
            name: candidate.name,
          })),
        },
      });
      log(
        `«${mul.name}»: в конце расстановки выберите Персонажа для правила «Связанный».`,
        'Шаг 3',
      );
      return;
    }

    const attacker = state.attacker ?? 'player1';
    const deployed1 = deployedUnits(state.units).filter(item => item.player === 'player1').length;
    const deployed2 = deployedUnits(state.units).filter(item => item.player === 'player2').length;
    const reserveCount = state.units.filter(item => item.reserve).length;
    const roles = assignScenarioRoles(state.units, state.scenario);

    // «Метка Охотника»: автоматически отмечаем сильнейшую легальную цель.
    let trainedUnits = roles.units;
    for (const hunter of trainedUnits.filter(
      unit =>
        unit.player &&
        unit.deployed &&
        !unit.dead &&
        hasAbility(unit, 'МЕТКА ОХОТНИКА') &&
        !unit.hunterMarkTargetId,
    )) {
      const prey = trainedUnits
        .filter(
          enemy =>
            enemy.player !== hunter.player &&
            enemy.deployed &&
            !enemy.dead &&
            enemy.hp > 0 &&
            enemy.points >= 10,
        )
        .sort((a, b) => b.points - a.points)[0];
      if (prey) {
        trainedUnits = trainedUnits.map(item =>
          item.id === hunter.id
            ? { ...item, hunterMarkTargetId: prey.id }
            : item,
        );
      }
    }

    // «Мастер Прорыва»: выбор до двух пехотинцев после расстановки.
    const advancedUnits = trainedUnits;
    const breakthroughPlayers = new Set(
      advancedUnits
        .filter(
          unit =>
            unit.deployed &&
            !unit.dead &&
            hasAbility(unit, 'МАСТЕР ПРОРЫВА'),
        )
        .map(unit => unit.player),
    );
    const breakthroughCandidates = advancedUnits.filter(
      unit =>
        unit.deployed &&
        !unit.dead &&
        unit.size === 'infantry' &&
        breakthroughPlayers.has(unit.player),
    );

    let scenarioMarkers = state.scenarioMarkers;
    const sabotageLogs: string[] = [];
    if (state.scenario === 'sabotage') {
      const charges: ScenarioMarker[] = [];
      for (const player of ['player1', 'player2'] as PlayerId[]) {
        const eligible = roles.units
          .filter(
            unit =>
              unit.player === player &&
              unit.deployed &&
              !unit.reserve &&
              actionsFor(unit).some(tile => tile.kind === 'takeItem'),
          )
          .slice(0, 2);
        if (eligible.length < 2) {
          sabotageLogs.push(
            `${playerTitle(player)}: найдено Миниатюр с действием «Взять предмет» только ${eligible.length} из 2 — зарядов выдано столько же.`,
          );
        }
        for (const unit of eligible) {
          charges.push({
            id: `charge-${player}-${unit.id}`,
            kind: 'portable',
            position: unit.position,
            owner: player,
            carrierUnitId: unit.id,
            revealed: true,
            isCharge: true,
          });
          sabotageLogs.push(
            `${playerTitle(player)}: «${unit.name}» получает Переносимый Маркер «Эфирный Заряд».`,
          );
        }
      }
      scenarioMarkers = [...scenarioMarkers, ...charges];
    }

    set({
      units: advancedUnits,
      scenarioMarkers,
      setupStage: 'complete',
      phase: 'startOfTurn',
      turn: 1,
      currentPlayer: attacker,
      deployingPlayer: null,
      initiativeWinner: null,
      initiativeRolls: [],
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
    });

    if (breakthroughCandidates.length > 0) {
      set({
        pendingAbilityChoice: {
          id: 'breakthrough',
          unitId: breakthroughCandidates[0]!.id,
          player: breakthroughCandidates[0]!.player,
          title: 'Мастер Прорыва',
          description:
            'До двух пехотных миниатюр могут совершить Шаг до первого Хода. Выберите первую.',
          options: [
            ...breakthroughCandidates.map(unit => ({
              id: unit.id,
              label: `«${unit.name}»`,
              detail: `${playerTitle(unit.player)} · Шаг ${unit.movement}`,
            })),
            { id: 'skip', label: 'Не двигать миниатюры' },
          ],
          payload: {
            used: 0,
            candidates: breakthroughCandidates.map(unit => unit.id),
          },
        },
      });
    }

    addLogs([
      {
        text: `Расстановка завершена: Игрок 1 — ${deployed1} мин. на поле, Игрок 2 — ${deployed2} мин. В Резерве: ${reserveCount}.`,
        step: 'Шаг 3',
      },
      ...roles.logs.map(text => ({ text, step: 'Шаг 3' })),
      ...sabotageLogs.map(text => ({ text, step: 'Шаг 3' })),
      {
        text: 'Оба игрока берут по две карты Богов.',
        step: 'Шаг 3',
      },
      {
        text: `Первый Ход открывает Атакующий Игрок — ${playerTitle(attacker)}. Фаза III «Бросок инициативы» начинается со второго хода.`,
        step: 'Шаг 4',
      },
    ]);

    recordJournalEvent({
      type: 'deployment',
      step: 'Шаг 3',
      player: attacker,
      data: {
        stage: 'complete',
        player1Deployed: deployed1,
        player2Deployed: deployed2,
        reserve: reserveCount,
        attacker,
        breakthroughCandidates: breakthroughCandidates.map(unit => unit.id),
      },
    });

    set(currentState => ({
      godCards: {
        player1: currentState.godCards.player1 + 2,
        player2: currentState.godCards.player2 + 2,
      },
    }));
  },

  confirmMulLink: candidateId => {
    const state = get();
    const pending = state.pendingMulLink;
    if (!pending) return;
    const mul = state.units.find(unit => unit.id === pending.unitId);
    const candidate = state.units.find(unit => unit.id === candidateId);
    if (
      !mul ||
      !candidate ||
      !pending.candidates.some(entry => entry.id === candidateId) ||
      candidate.linkGroupId
    ) {
      log('Выбранный Персонаж больше не подходит для «М.У.Л.».', 'Шаг 3');
      return;
    }

    const groupId = `mul:${mul.id}:${Date.now()}`;
    const units = state.units.map(unit =>
      unit.id === mul.id
        ? { ...unit, linkGroupId: groupId, linkRole: 'leader' as const }
        : unit.id === candidate.id
          ? { ...unit, linkGroupId: groupId, linkRole: 'member' as const }
          : unit,
    );
    set({ units, pendingMulLink: null });
    log(
      `«${mul.name}» связан с Персонажем «${candidate.name}»: они активируются вместе.`,
      'Шаг 3',
    );
    get().finishDeployment();
  },

  activateFromReserve: (unitId, hex) => {
    const state = get();
    if (state.phase !== 'activation' || state.setupStage !== 'complete') return false;
    if (
      state.ethereal.context ||
      state.pendingWhirlwindDomain ||
      state.pendingFaithAction ||
      state.pendingSurface
    ) {
      log('Сначала разрешите текущий выбор.', 'Снаряжение');
      return false;
    }

    const unit = state.units.find(item => item.id === unitId);
    if (!unit || !unit.reserve) return false;
    if (unit.linkRole === 'member') {
      log(
        `«${unit.name}» — связанная миниатюра: её вводит из Резерва Лидер связки.`,
        'Резерв',
      );
      return false;
    }
    const highFlight = hasHighFlight(unit);

    // Резерв вводится в игру только в свою Активацию: по правилу Миниатюра
    // из Резерва сразу Активируется (Шаг 2 с −1 Маркером Времени).
    if (unit.player !== state.currentPlayer) {
      log(
        `Миниатюры из Резерва вводит ${playerTitle(state.currentPlayer)} — сейчас его Активация.`,
        'Резерв',
      );
      return false;
    }

    if (state.activeUnitId && state.activeUnitId !== unitId) {
      log('Сначала завершите текущую Активацию.', 'Резерв');
      return false;
    }

    const zone = state.deploymentZones.find(item => item.player === unit.player);
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    const options = reservePlacementAnchors(state, unit);
    if (options.length === 0) {
      set({
        units: state.units.map(item =>
          item.id === unit.id ? { ...item, activated: true } : item,
        ),
      });
      addLogs([
        {
          text: `«${unit.name}» в Резерве: в Зоне Расстановки нет ни одного свободного Гекса/Гексона — Активация заканчивается.`,
          step: 'Резерв',
        },
      ]);
      return true;
    }
    if (!footprint.hexes.every(inBounds)) {
      log('След Миниатюры выходит за пределы поля.', 'Шаг 3');
      return false;
    }
    const placementAllowed = highFlight
      ? withinHighFlightRange(state, unit, footprint.anchor)
      : Boolean(
          zone &&
          fitsInZone(
            zone,
            footprint.anchor,
            unit.size,
            footprint.orientation,
          ),
        );
    if (!placementAllowed) {
      log(
        highFlight
          ? '«Высокий Полёт»: миниатюра выставляется только в пределах 3 Гексонов от своей Зоны Расстановки.'
          : 'Миниатюра из Резерва выставляется только в своей Зоне Расстановки.',
        'Резерв',
      );
      return false;
    }
    if (!options.some(anchor => hexKey(anchor) === hexKey(footprint.anchor))) {
      log(
        'Этот Гекс/Гексон занят, находится под Объёмным Ландшафтом или вне Зоны Расстановки.',
        'Резерв',
      );
      return false;
    }

    const occupied = deployedUnits(state.units).some(item =>
      footprintsOverlap(footprint, unitFootprint(item, state.hexsonCenters)),
    );
    if (occupied) {
      log('След Миниатюры пересекается с уже выставленной Миниатюрой.', 'Резерв');
      return false;
    }

    // Правило Резерва: после выставления Активация продолжается со Шага 2,
    // но с −1 Маркером Времени на эту Активацию.
    let units = state.units.map(item =>
      item.id === unitId
        ? {
            ...item,
            position: footprint.anchor,
            orientation: footprint.orientation,
            deployed: true,
            reserve: false,
            timeMarkers: highFlight
              ? 1
              : Math.max(
                  0,
                  (unit.scenarioArtifact === 'stoneOtraaks'
                    ? 3
                    : ACTIVATION_TIME_MARKERS) - 1,
                ),
            reserveActivationPenalty: false,
            freeAttacksUsed: [],
          }
        : item,
    );
    let stats = state.stats;
    const reserveTerrain = terrainAt(state.terrain, footprint.anchor);
    const reserveHazardCovered = Boolean(
      reserveTerrain &&
        isHazardTerrain(reserveTerrain.type) &&
        whirlwindCoversHazardAt(state, footprint.anchor),
    );
    const hazardsTriggered =
      reserveTerrain &&
      isHazardTerrain(reserveTerrain.type) &&
      !reserveHazardCovered
        ? [reserveTerrain.type]
        : [];
    const reserveHazardLogs: string[] = [];

    // Шаг 2 для Резерва: выставленная миниатюра сразу попадает на ландшафт.
    if (
      reserveTerrain &&
      isHazardTerrain(reserveTerrain.type) &&
      !reserveHazardCovered
    ) {
      const entering = units.find(item => item.id === unitId);
      if (entering) {
        const effect = applyHazardEffect({ ...state, units }, entering, reserveTerrain);
        reserveHazardLogs.push(...effect.logs);
        if (effect.died) {
          const result = damageUnit(
            { ...state, units: units.map(item => (item.id === unitId ? effect.unit : item)) },
            unitId,
            effect.unit.hp,
          );
          set({
            units: result.units,
            stats: result.stats,
            activation: null,
            activeUnitId: null,
            reachable: [],
          });
          addLogs([
            {
              text: highFlight ? `«${unit.name}» выставлена из Резерва «Высоким Полётом» в пределах 3 Гексонов от Зоны.` : `«${unit.name}» выставлена из Резерва в свою Зону Расстановки.`,
              step: 'Резерв',
            },
            ...reserveHazardLogs.map(text => ({ text, step: 'Шаг 2' })),
            ...result.logs.map(text => ({ text, step: 'Шаг 2' })),
          ]);
          if (isSideWiped(result.units)) get().finishMatch();
          return true;
        }
        units = units.map(item => (item.id === unitId ? effect.unit : item));
        const hazardAttack = resolveHazardAttack(
          { ...state, units, stats },
          effect.unit,
          reserveTerrain,
        );
        if (hazardAttack) {
          units = hazardAttack.units;
          stats = hazardAttack.stats;
          reserveHazardLogs.push(...hazardAttack.logs);
          const after = units.find(item => item.id === unitId);
          if (!after || after.hp <= 0 || after.dead) {
            set({
              units,
              stats,
              activation: null,
              activeUnitId: null,
              reachable: [],
            });
            addLogs([
              {
                text: highFlight
                  ? `«${unit.name}» выставлена из Резерва «Высоким Полётом» в пределах 3 Гексонов от Зоны.`
                  : `«${unit.name}» выставлена из Резерва в свою Зону Расстановки.`,
                step: 'Резерв',
              },
              ...reserveHazardLogs.map(text => ({ text, step: 'Шаг 2' })),
            ]);
            if (isSideWiped(units)) get().finishMatch();
            return true;
          }
        }
      }
    }

    const enteringUnit = units.find(item => item.id === unitId);
    let reserveGroupLogs: string[] = [];
    if (enteringUnit && enteringUnit.hp > 0 && !enteringUnit.dead) {
      const groupPlacement = placeReserveGroupMembers({
        state,
        units,
        leader: enteringUnit,
        leaderFootprint: footprintAt(
          enteringUnit,
          enteringUnit.position,
          state.hexsonCenters,
          enteringUnit.orientation,
        ),
      });
      if (groupPlacement.error) {
        log(groupPlacement.error, 'Резерв');
        return false;
      }
      units = groupPlacement.units;
      reserveGroupLogs = groupPlacement.logs;
    }

    const activeGroupUnit = units.find(item => item.id === unitId);
    const activeGroupId = activeGroupUnit
      ? activationGroupIdOf(activeGroupUnit)
      : null;
    const groupRemaining =
      activeGroupId && activeGroupUnit
        ? activationGroupOf(units, activeGroupUnit).filter(
            item =>
              item.id !== unitId &&
              item.deployed &&
              !item.isItem &&
              item.hp > 0 &&
              !item.dead &&
              !item.activated,
          )
        : [];
    const pendingActivationGroupId =
      activeGroupId && groupRemaining.length > 0 ? activeGroupId : null;

    set({
      units,
      stats,
      activeUnitId: unitId,
      pendingActivationGroupId,
      activation: {
        unitId,
        owner: unit.player,
        controller: unit.player,
        usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        hazardsTriggered,
        startPosition: footprint.anchor,
        startOrientation: footprint.orientation,
        whirlwindHits: [],
        whirlwindStabilized: [],
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
      },
      reachable: [],
      pendingAttack: null,
      pendingAttackStage: null,
      pendingStep11: null,
      whirlwindDomainOverride: null,
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'reserveHex',
      ),
    });

    addLogs([
      {
        text: highFlight ? `«${unit.name}» выставлена из Резерва «Высоким Полётом» в пределах 3 Гексонов от Зоны.` : `«${unit.name}» выставлена из Резерва в свою Зону Расстановки.`,
        step: 'Резерв',
      },
      ...reserveHazardLogs.map(text => ({ text, step: 'Шаг 2' })),
      ...reserveGroupLogs.map(text => ({ text, step: 'Резерв' })),
      {
        text: `Активация продолжается со Шага 2 с ${ACTIVATION_TIME_MARKERS - 1} Маркером Времени (на один меньше).`,
        step: 'Резерв',
      },
    ]);

    return true;
  },

  skipReserveDeployment: unitId => {
    const state = get();
    if (state.setupStage !== 'complete' || state.phase !== 'activation') {
      return false;
    }
    const unit = state.units.find(item => item.id === unitId);
    if (!unit || !unit.reserve || unit.dead || unit.hp <= 0) return false;
    if (unit.player !== state.currentPlayer) return false;
    if (!hasHighFlight(unit)) {
      log(
        'Не выставляться при Активации может только миниатюра с «Высоким Полётом».',
        'Резерв',
      );
      return false;
    }
    if (state.activeUnitId) {
      log('Сначала завершите текущую Активацию.', 'Резерв');
      return false;
    }
    set({
      units: state.units.map(item =>
        item.id === unit.id ? { ...item, activated: true } : item,
      ),
      activeUnitId: null,
      activation: null,
      reachable: [],
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'reserveHex',
      ),
    });
    log(
      `«${unit.name}» с «Высоким Полётом» остаётся в Резерве и пропускает эту Активацию.`,
      'Резерв',
    );
    return true;
  },

  advancePhase: () => {
    const state = get();
    if (state.matchFinished) return;
    if (['godHex', 'godChoice', 'returnHex', 'madnessTarget', 'denialTarget', 'strikeShadowTarget'].includes(String(currentSelection(state.selectionStack)?.payload?.purpose ?? ''))) {
      log('Сначала разрешите выбор Карты Богов.', 'Карты Богов');
      return;
    }
    if (state.pendingActionRoll) {
      log('Сначала завершите текущий бросок действия.', 'Шаг 6');
      return;
    }
    if (state.pendingAbilityChoice) {
      log(
        `Сначала разрешите выбор «${state.pendingAbilityChoice.title}».`,
        'Фаза IV',
      );
      return;
    }
    if (state.ethereal.context && !state.ethereal.copyActivation) {
      log('Сначала разрешите Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    if (state.pendingWhirlwindDomain) {
      log('Сначала выберите домен для взаимодействия с Вихрем.', 'Эфирный Вихрь');
      return;
    }
    if (state.pendingFaithAction) {
      log('Сначала разрешите «Печать Искоренения Ереси».', 'Снаряжение');
      return;
    }
    if (state.pendingSealFaith) {
      log('Сначала выберите домен для «Печати Истовой Веры».', 'Снаряжение');
      return;
    }
    if (state.pendingPotion) {
      log('Сначала подтвердите применение «Зелья Чистоты».', 'Снаряжение');
      return;
    }
    if (state.pendingLifeConduit) {
      log('Сначала разрешите передачу Жизни Проводником.', 'Снаряжение');
      return;
    }
    if (state.pendingDeathConduit) {
      log('Сначала выберите цель «Проводника Смерти».', 'Снаряжение');
      return;
    }
    if (state.pendingSmokeCharge) {
      log('Сначала разместите «Дымовой заряд».', 'Шаг 11');
      return;
    }
    if (state.pendingForetell) {
      log('Сначала разрешите «Предсказать».', 'Карты Богов');
      return;
    }
    if (state.pendingSpoilage) {
      log('Сначала разрешите «Порчу».', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (state.pendingSurface) {
      log('Сначала выберите место Выхода на поверхность.', 'Снаряжение');
      return;
    }

    switch (state.phase) {
      case 'startOfTurn': {
        const logs: string[] = [];
        const units = state.units.map(unit => {
          if (unit.dead || unit.hp <= 0) return unit;
          let next = unit;
          // «Лютый Голод»: по правилам Фазы I сначала выдаём Голод тем,
          // кто не был в Разгуле, и только затем снимаем Разгул.
          if (
            state.turn >= 2 &&
            hasAbility(next, 'ЛЮТЫЙ ГОЛОД') &&
            !next.statuses.includes('rampage') &&
            !next.statuses.includes('hunger')
          ) {
            const gained = gainStatus(next, 'hunger');
            next = gained.unit;
            logs.push(gained.log);
          }
          const expired = expireStatusesAtStartOfTurn(next);
          next = expired.unit;
          logs.push(...expired.logs);
          return {
            ...next,
            activated: false,
            reactivations: 0,
            timeMarkers: 0,
            defenseBonus: 0,
            defenseAgilityBonus: 0,
            concentration: 0,
            slowPenalty: 0,
            noStepRunUntilActivation: false,
            noStepRunUntilTurn: false,
            freeAttacksUsed: [],
          };
        });
        set({ phase: 'drawGodCard', units });
        log(`Ход ${state.turn}. Фаза I: Начало хода.`, 'Фаза I');
        addLogs(logs);
        recordJournalEvent({
          type: 'turn_start',
          step: 'Фаза I',
          data: { turn: state.turn },
        });
        get().dispatchGameEvent({
          type: 'turnStart',
          turn: state.turn,
        });
        break;
      }

      case 'drawGodCard': {
        // Фаза II: каждый игрок берёт одну карту Богов из своей колоды.
        const draw = (player: PlayerId) => {
          const deck = state.godDeck[player];
          if (deck.length === 0) return { hand: state.godHand[player], deck };
          return {
            hand: [...state.godHand[player], deck[0]],
            deck: deck.slice(1),
          };
        };
        const drawn1 = draw('player1');
        const drawn2 = draw('player2');
        set({
          // Фаза III «Инициатива» начинается только со второго хода
          // (structure_game.txt:313). Первый ход открывает Атакующий Игрок.
          phase: state.turn === 1 ? 'activation' : 'initiative',
          currentPlayer: state.turn === 1 ? (state.attacker ?? 'player1') : state.currentPlayer,
          godHand: { player1: drawn1.hand, player2: drawn2.hand },
          godDeck: { player1: drawn1.deck, player2: drawn2.deck },
          godCards: {
            player1: drawn1.hand.length,
            player2: drawn2.hand.length,
          },
        });
        log('Фаза II: оба игрока взяли карту Богов.', 'Фаза II');
        if (state.turn === 1) {
          const opener = state.attacker ?? 'player1';
          log(
            `Фаза III пропускается: первый ход открывает Атакующий Игрок — ${playerTitle(opener)}.`,
            'Фаза III',
          );
          log(`Фаза IV: Активация. Первым активируется ${playerTitle(opener)}.`, 'Фаза IV');
        }
        recordJournalEvent({
          type: 'phase',
          step: 'Фаза II',
          data: {
            from: 'drawGodCard',
            to: get().phase,
            turn: get().turn,
            player1Hand: get().godHand.player1.length,
            player2Hand: get().godHand.player2.length,
          },
        });
        break;
      }

      case 'initiative':
        if (!state.initiativeWinner) {
          log('Фаза III: сначала бросьте инициативу.', 'Фаза III');
          return;
        }
        set({
          phase: 'activation',
          currentPlayer: state.initiativeWinner,
        });
        log(
          `Фаза IV: Активация. Первым активируется ${playerTitle(state.initiativeWinner)}.`,
          'Фаза IV',
        );
        recordJournalEvent({
          type: 'phase',
          step: 'Фаза III',
          player: state.initiativeWinner,
          data: { from: 'initiative', to: 'activation' },
        });
        break;

      case 'activation':
        if (hasPendingBeforeWhirlwindMovement(state)) {
          log(
            'Фаза IV: сначала разрешите текущий эффект или выбор.',
            'Фаза IV',
          );
          return;
        }
        set({
          phase: 'whirlwindMovement',
          activeUnitId: null,
          activation: null,
          poisonClouds: [],
          smokeCharges: [],
          reachable: [],
          whirlwindMovement: createWhirlwindMovementState({
            whirlwinds: state.whirlwinds,
            scenario: state.scenario,
            initiativeWinner: state.initiativeWinner,
            firstFinishedPlayer: state.firstFinishedPlayer,
            currentPlayer: state.currentPlayer,
          }),
        });
        log('Фаза IV завершена форсированно.', 'Фаза IV');
        recordJournalEvent({
          type: 'phase',
          step: 'Фаза IV',
          data: { from: 'activation', to: 'whirlwindMovement' },
        });
        break;

      case 'whirlwindMovement':
        if (!state.whirlwindMovement) {
          get().startWhirlwindMovement();
          return;
        }
        if (state.whirlwindMovement.remainingIds.length) {
          log(
            'Сначала выберите и переместите каждый оставшийся Вихрь.',
            'Фаза V',
          );
          return;
        }
        set({ phase: 'endOfTurn', whirlwindMovement: null });
        log('Фаза V: Движение Вихрей завершено.', 'Фаза V');
        recordJournalEvent({
          type: 'phase',
          step: 'Фаза V',
          data: { from: 'whirlwindMovement', to: 'endOfTurn' },
        });
        break;

      case 'endOfTurn': {
        if (state.pendingGhostGate?.unitIds.length) {
          get().openGhostGatePlacement();
          log(
            'Сначала выставьте миниатюры, убранные «Призрачными Вратами».',
            'Призрачные Врата',
          );
          return;
        }
        if (
          currentSelection(state.selectionStack)?.payload?.purpose ===
          'flankEntry'
        ) {
          log('Сначала завершите выход с фланга.', 'Фаза VI');
          return;
        }
        log('Фаза VI: Конец хода.', 'Фаза VI');
        get().dispatchGameEvent({
          type: 'turnEnd',
          turn: state.turn,
        });

        const scenarioResult = applyEndTurnScenarioRules(state);
        addLogs(scenarioResult.logs);

        let unitsNext = scenarioResult.units;
        let statsNext = scenarioResult.stats;
        if (state.turn === 3 || state.turn >= MAX_TURNS) {
          const flightLosses = applyHighFlightLosses(
            unitsNext,
            statsNext,
            state.turn,
          );
          unitsNext = flightLosses.units;
          statsNext = flightLosses.stats;
          addLogs(flightLosses.logs);
        }

        if (state.turn >= MAX_TURNS) {
          set({
            units: unitsNext,
            stats: statsNext,
            scenarioMarkers: scenarioResult.scenarioMarkers,
          });
          get().finishMatch();
          return;
        }

        set({
          phase: 'startOfTurn',
          turn: state.turn + 1,
          initiativeWinner: null,
          initiativeRolls: [],
          initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  pendingEtherealReactivation: null,
  pendingReactivation: null,
  cardEffects: expireCardEffects(state.cardEffects, 'turn'),
  lastMove: null,
  whirlwindMovement: null,
          currentPlayer: state.attacker ?? 'player1',
          activeUnitId: null,
          activation: null,
          reachable: [],
          pendingAttack: null,
          pendingAttackStage: null,
          pendingStep11: null,
          stats: statsNext,
          scenarioMarkers: scenarioResult.scenarioMarkers,
          units: unitsNext.map(unit => ({
            ...unit,
            activated: false,
            reactivations: 0,
            timeMarkers: 0,
            defenseBonus: 0,
            defenseAgilityBonus: 0,
            concentration: 0,
            slowPenalty: 0,
            noStepRunUntilActivation: false,
            noStepRunUntilTurn: false,
            freeAttacksUsed: [],
            meleeAttackBonus: 0,
            rangedAttackBonus: 0,
            movementBonus: 0,
            runBonus: 0,
            noShieldDiceUntilActivation: false,
            rangedDamageBonus: 0,
            defenseBonusVsType: {},
            untargetableByRangedUntilActivation: false,
            flightLevel: 0,
            ignoreArmorRules: false,
            ignoreArmorPiercing: false,
            deathConduitLevel: 0,
            deathConduitBonus: 0,
            meleeAttackBonusUntilActivation: 0,
            meleeMasteryBonusUntilActivation: 0,
            meleeAgilityBonusUntilActivation: 0,
            rangedAttackBonusUntilActivation: 0,
            rangedMasteryBonusUntilActivation: 0,
            meleeLifeDrainUntilActivation: false,
            pendingRampageAtActivationEnd: false,
            temporaryActionTiles: [],
            aetherCompassUsed: false,
          })),
        });
        recordJournalEvent({
          type: 'turn_start',
          step: 'Фаза VI',
          data: { turn: state.turn + 1 },
        });
        if (isSideWiped(unitsNext)) {
          get().finishMatch();
          return;
        }
        break;
      }
    }
  },

  rollInitiative: () => {
    const state = get();
    if (state.phase !== 'initiative') {
      log('Бросок инициативы выполняется в Фазе III.', 'Фаза III');
      return;
    }
    if (state.pendingInitiativeChoice) {
      log('Сначала выберите три кубика «Провидения».', 'Фаза III');
      return;
    }

    const providencePlayer = (['player1', 'player2'] as PlayerId[]).find(
      player => (state.initiativeBonus[player] ?? 0) > 0,
    );
    if (providencePlayer) {
      set({
        pendingInitiativeChoice: {
          player: providencePlayer,
          opponent: otherPlayer(providencePlayer),
          dice: rollPool({ attack: 6, agility: 0, mastery: 0 }),
          opponentDice: rollPool({ attack: 3, agility: 0, mastery: 0 }),
          selected: [],
        },
        initiativeBonus: { player1: 0, player2: 0 },
        initiativeWinner: null,
        initiativeRolls: [],
      });
      log(
        `«Провидение»: ${playerTitle(providencePlayer)} бросает 6 кубиков и выбирает любые 3.`,
        'Фаза III',
      );
      return;
    }

    const tricks = masterOfTricksBonus(state.units);
    const { rolls, winner, equal } = rollInitiativePair({
      player1: state.initiativeBonus.player1 + tricks.player1,
      player2: state.initiativeBonus.player2 + tricks.player2,
    });
    const pairs = rolls.length / 2;
    const p1 = rolls[rolls.length - 2];
    const p2 = rolls[rolls.length - 1];

    set({
      initiativeWinner: winner,
      initiativeRolls: rolls,
      initiativeBonus: { player1: 0, player2: 0 },
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  cardEffects: [],
  gameEventQueue: [],
  pendingGhostGate: null,
  firstFinishedPlayer: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  whirlwindMovement: null,
  selectionStack: [],
  lastMove: null,
      currentPlayer: winner,
    });

    const logs: Array<{ text: string; step?: string }> = [];
    if (pairs > 1) {
      logs.push({
        text: `Все значения кубиков обоих игроков совпали — бросок инициативы повторён (попыток: ${pairs}).`,
        step: 'Фаза III',
      });
    }
    logs.push(
      {
        text: `Игрок 1: 3 Кубика Атаки → ${describeDice(p1.dice)} (${p1.criticals} крит., ${p1.successes} усп.).`,
        step: 'Фаза III',
      },
      {
        text: `Игрок 2: 3 Кубика Атаки → ${describeDice(p2.dice)} (${p2.criticals} крит., ${p2.successes} усп.).`,
        step: 'Фаза III',
      },
    );

    if (equal) {
      logs.push({
        text: `Равенство сохранилось после ${INITIATIVE_REROLL_LIMIT} перебросов — Инициатива отдана Игроку 1.`,
        step: 'Фаза III',
      });
    } else if (p1.criticals !== p2.criticals) {
      logs.push({
        text: 'Больше Критических успехов — Инициатива выиграна по первому условию.',
        step: 'Фаза III',
      });
    } else {
      logs.push({
        text: 'Критических успехов поровну — Инициатива выиграна по числу Успехов.',
        step: 'Фаза III',
      });
    }

    logs.push({
      text: `Инициативу выигрывает ${playerTitle(winner)} и активируется первым.`,
      step: 'Фаза III',
    });

    addLogs(logs);
    recordJournalEvent({
      type: 'initiative',
      step: 'Фаза III',
      data: {
        stage: 'turn',
        rolls: rolls.map(roll => ({
          player: roll.player,
          dice: roll.dice,
          criticals: roll.criticals,
          successes: roll.successes,
        })),
        winner,
        equal,
      },
    });
  },

  chooseInitiativeDie: index => {
    const state = get();
    const pending = state.pendingInitiativeChoice;
    if (!pending || index < 0 || index >= pending.dice.length) return;
    const selected = pending.selected.includes(index)
      ? pending.selected.filter(item => item !== index)
      : pending.selected.length >= 3
        ? pending.selected
        : [...pending.selected, index];
    set({
      pendingInitiativeChoice: { ...pending, selected },
    });
  },

  confirmInitiativeChoice: () => {
    const state = get();
    const pending = state.pendingInitiativeChoice;
    if (!pending || pending.selected.length !== 3) return;
    const chosen = pending.selected.map(index => pending.dice[index]);
    const makeRoll = (player: PlayerId, dice: InitiativeRoll['dice']): InitiativeRoll => ({
      player,
      dice,
      criticals: dice.filter(die => die.face === 'critical').length,
      successes: dice.filter(die => die.face === 'success').length,
    });
    const provRoll = makeRoll(pending.player, chosen);
    const oppRoll = makeRoll(pending.opponent, pending.opponentDice);
    const winner: PlayerId =
      provRoll.criticals !== oppRoll.criticals
        ? provRoll.criticals > oppRoll.criticals
          ? pending.player
          : pending.opponent
        : provRoll.successes !== oppRoll.successes
          ? provRoll.successes > oppRoll.successes
            ? pending.player
            : pending.opponent
          : pending.player;
    set({
      pendingInitiativeChoice: null,
  pendingActionRoll: null,
      initiativeWinner: winner,
      initiativeRolls: [provRoll, oppRoll],
      currentPlayer: winner,
    });
    addLogs([
      {
        text: `«Провидение»: ${playerTitle(pending.player)} выбрал ${describeDice(chosen)}.`,
        step: 'Фаза III',
      },
      {
        text: `${playerTitle(pending.player)}: ${provRoll.criticals} крит., ${provRoll.successes} усп.; ${playerTitle(pending.opponent)}: ${oppRoll.criticals} крит., ${oppRoll.successes} усп.`,
        step: 'Фаза III',
      },
      {
        text: `Инициативу выигрывает ${playerTitle(winner)}.`,
        step: 'Фаза III',
      },
    ]);
    recordJournalEvent({
      type: 'initiative',
      step: 'Фаза III',
      player: pending.player,
      data: {
        stage: 'providence',
        chosen,
        rolls: [provRoll, oppRoll].map(roll => ({
          player: roll.player,
          dice: roll.dice,
          criticals: roll.criticals,
          successes: roll.successes,
        })),
        winner,
      },
    });
  },

  continueActionRoll: () => {
    const pending = get().pendingActionRoll;
    if (!pending) return;
    get().selectAction(pending.actionId);
  },

  beginActivation: (unitId, timeMarkersOverride, options) => {
    const state = get();
    if (state.phase !== 'activation') {
      log('Активация доступна только в Фазе IV.', 'Фаза IV');
      return;
    }
    if (state.pendingOfficerActivation) {
      if (state.pendingOfficerActivation.unitId === unitId) return;
      log(
        'Сначала выберите союзников для «Офицера» или отмените совместную Активацию.',
        'Фаза IV',
      );
      return;
    }
    if (state.pendingAbilityChoice) {
      log(
        `Сначала разрешите выбор «${state.pendingAbilityChoice.title}».`,
        'Фаза IV',
      );
      return;
    }
    const linkedRequest = state.units.find(item => item.id === unitId);
    if (
      state.pendingActivationGroupId &&
      (linkedRequest ? activationGroupIdOf(linkedRequest) : null) !==
        state.pendingActivationGroupId &&
      !(state.activation && canSwitchActivation(state))
    ) {
      log(
        'Сначала завершите Активацию общей группы: её участники активируются без передачи хода.',
        'Фаза IV',
      );
      return;
    }
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return;
    }
    if (state.ethereal.context && !state.ethereal.copyActivation) {
      log('Сначала разрешите Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    if (state.pendingWhirlwindDomain) {
      log('Сначала выберите домен для взаимодействия с Вихрем.', 'Эфирный Вихрь');
      return;
    }
    if (state.pendingFaithAction) {
      log('Сначала разрешите «Печать Искоренения Ереси».', 'Снаряжение');
      return;
    }
    if (state.pendingSealFaith) {
      log('Сначала выберите домен для «Печати Истовой Веры».', 'Снаряжение');
      return;
    }
    if (state.pendingPotion) {
      log('Сначала подтвердите применение «Зелья Чистоты».', 'Снаряжение');
      return;
    }
    if (state.pendingLifeConduit) {
      log('Сначала разрешите передачу Жизни Проводником.', 'Снаряжение');
      return;
    }
    if (state.pendingDeathConduit) {
      log('Сначала выберите цель «Проводника Смерти».', 'Снаряжение');
      return;
    }
    if (state.pendingSmokeCharge) {
      log('Сначала разместите «Дымовой заряд».', 'Шаг 11');
      return;
    }
    if (state.pendingForetell) {
      log('Сначала разрешите «Предсказать».', 'Карты Богов');
      return;
    }
    if (state.pendingSpoilage) {
      log('Сначала разрешите «Порчу».', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (state.pendingSurface) {
      log('Сначала выберите место Выхода на поверхность.', 'Снаряжение');
      return;
    }
    const requestedUnit = state.units.find(item => item.id === unitId);
    if (requestedUnit?.isItem) {
      log(
        `«${requestedUnit.name}» — Походное Снаряжение: миниатюра-предмет не активируется.`,
        'Фаза IV',
      );
      return;
    }
    if (state.activation) {
      const activation = state.activation;
      if (activation.unitId === unitId) return;
      const currentUnit = state.units.find(
        item => item.id === activation.unitId,
      );
      const snapshot = activationStartSnapshot;
      const godStateUnchanged = snapshot
        ? (['player1', 'player2'] as const).every(
            player =>
              state.godHand[player].length ===
                snapshot.godHand[player].length &&
              state.godDiscard[player].length ===
                snapshot.godDiscard[player].length &&
              state.godDeck[player].length ===
                snapshot.godDeck[player].length,
          )
        : false;
      const canSwitch =
        canSwitchActivation(state) &&
        snapshot !== null &&
        activationStartUnitId === activation.unitId &&
        godStateUnchanged;

      if (!canSwitch) {
        log(
          `«${currentUnit?.name ?? 'Миниатюра'}» уже начала Активацию. Сменить миниатюру можно только до первого Действия, пока не разыграны Карты Богов и закрыты текущие окна.`,
          'Фаза IV',
        );
        return;
      }

      const target = state.units.find(item => item.id === unitId);
      if (!target || target.hp <= 0 || target.dead) return;
      if (!target.deployed && !target.airborne) {
        if (target.reserve) {
          log(
            `«${target.name}» в Резерве: выберите гекс в своей зоне расстановки — Активация из Резерва начинается с −1 Маркера Времени.`,
            'Резерв',
          );
        } else {
          log(
            `«${target.name}» ещё не выставлена на поле (Шаг 3 «Расстановка»).`,
            'Фаза IV',
          );
        }
        return;
      }
      if (target.player !== state.currentPlayer) {
        log(`Сейчас активируется ${playerTitle(state.currentPlayer)}.`, 'Фаза IV');
        return;
      }
      if (target.activated && target.reactivations >= 1) {
        log(
          `«${target.name}» уже реактивирована в этом ходу — повторная реактивация запрещена.`,
          'Фаза IV',
        );
        return;
      }
      if (
        hasAbility(target, 'ЖИВЫЕ «ВРАТА»') &&
        sourceHasActiveSummon(state, target.id)
      ) {
        log(
          `«${target.name}» не может активироваться, пока под контролем находится призванная им миниатюра.`,
          'Фаза IV',
        );
        return;
      }
      if (target.summoned?.dependsOnSource) {
        const source = state.units.find(
          item => item.id === target.summoned?.sourceUnitId,
        );
        if (!source || source.hp <= 0 || source.dead) {
          log(
            `«${target.name}» уничтожена: её источник «${target.summoned.sourceName ?? 'неизвестен'}» больше не на поле.`,
            'Фаза IV',
          );
          return;
        }
      }

      set(snapshot);
      log(
        `Смена Активации: «${currentUnit?.name ?? 'предыдущая миниатюра'}» ещё не действовала — активируется «${target.name}».`,
        'Фаза IV',
      );
      get().beginActivation(unitId, timeMarkersOverride);
      return;
    }

    const unit = state.units.find(item => item.id === unitId);
    if (!unit || unit.hp <= 0) return;
    if (unit.linkRole === 'member' && !state.pendingActivationGroupId) {
      log(
        `«${unit.name}» — связанная миниатюра: она активируется вместе с Лидером связки.`,
        'Фаза IV',
      );
      return;
    }

    if (unit.isItem) {
      log(
        `«${unit.name}» — Походное Снаряжение: миниатюра-предмет не активируется.`,
        'Фаза IV',
      );
      return;
    }
    if (!unit.deployed && !unit.airborne) {
      // Миниатюра ещё не выставлена (Шаг 3) либо находится в Резерве.
      if (unit.reserve) {
        log(
          `«${unit.name}» в Резерве: выберите гекс в своей зоне расстановки — Активация из Резерва начинается с −1 Маркера Времени.`,
          'Резерв',
        );
      } else {
        log(`«${unit.name}» ещё не выставлена на поле (Шаг 3 «Расстановка»).`, 'Фаза IV');
      }
      return;
    }

    if (unit.player !== state.currentPlayer) {
      log(`Сейчас активируется ${playerTitle(state.currentPlayer)}.`, 'Фаза IV');
      return;
    }

    if (unit.activated) {
      if (unit.reactivations >= 1) {
        log(`«${unit.name}» уже реактивирована в этом ходу — повторная реактивация запрещена.`, 'Фаза IV');
        return;
      }
    }

    if (unit.summoned?.dependsOnSource) {
      const source = state.units.find(
        item => item.id === unit.summoned?.sourceUnitId,
      );
      if (!source || source.hp <= 0 || source.dead) {
        const units = state.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                hp: 0,
                dead: true,
                diedTurn: state.turn,
                timeMarkers: 0,
                activated: true,
              }
            : item,
        );
        set({ units, activation: null, activeUnitId: null, reachable: [] });
        log(
          `«${unit.name}» уничтожена: её источник «${unit.summoned.sourceName ?? 'неизвестен'}» больше не на поле.`,
          'Шаг 3',
        );
        if (isSideWiped(units)) get().finishMatch();
        return;
      }
    }

    if (
      hasAbility(unit, 'ЖИВЫЕ «ВРАТА»') &&
      sourceHasActiveSummon(state, unit.id)
    ) {
      log(
        `«${unit.name}» не может активироваться, пока под контролем находится призванная им миниатюра.`,
        'Фаза IV',
      );
      return;
    }

    if (state.pendingActivationGroupId && unit.activated) {
      log(
        `«${unit.name}» уже активирована в текущем окне связанной группы.`,
        'Фаза IV',
      );
      return;
    }

    const officerRuleKeywords = officerKeywords(unit.abilities);
    if (
      !unit.activated &&
      !options?.skipOfficerPrompt &&
      !state.pendingActivationGroupId &&
      officerRuleKeywords.length > 0
    ) {
      const candidates = officerCandidatesFor(state, unit);
      if (candidates.length > 0) {
        set({
          pendingOfficerActivation: {
            unitId: unit.id,
            player: unit.player,
            unitName: unit.name,
            keywords: officerRuleKeywords,
            candidates: candidates.map(candidate => ({
              id: candidate.id,
              name: candidate.name,
            })),
            selectedIds: [],
          },
        });
        log(
          `«${unit.name}»: «Офицер» может заявить совместную Активацию с одним или двумя союзниками.`,
          'Фаза IV',
        );
        return;
      }
    }

    // Карточные правила совместной Активации: «Боевой Вожак», «Тень
    // Шактана» и «За Толеро!». Группа создаётся автоматически.
    const autoCompanions = autoActivationCompanionsFor(state, unit);
    if (autoCompanions.length > 0) {
      const groupId = `ability-group:${unit.id}:${Date.now()}`;
      const companionIds = new Set(autoCompanions.map(item => item.id));
      let units = state.units.map(item =>
        item.id === unit.id || companionIds.has(item.id)
          ? { ...item, temporaryActivationGroupId: groupId }
          : item,
      );
      let faithByDomain = state.faithByDomain;
      let faithMarkers = state.faithMarkers;
      const notes: string[] = [];
      if (hasAbility(unit, 'ТЕНЬ ШАКТАНА') || /ШАКТАН/i.test(unit.name)) {
        const grokh = units.find(
          item =>
            (item.id === unit.id || companionIds.has(item.id)) &&
            hasAbility(item, 'ТЕНЬ ШАКТАНА'),
        );
        if (grokh) {
          units = units.map(item =>
            item.id === grokh.id
              ? {
                  ...item,
                  meleeAttackBonusUntilActivation:
                    (item.meleeAttackBonusUntilActivation ?? 0) + 1,
                  movementBonus: (item.movementBonus ?? 0) + 1,
                  runBonus: (item.runBonus ?? 0) + 1,
                }
              : item,
          );
          notes.push(
            `«Тень Шактана»: «${grokh.name}» получает +1 красный кубик, +1 Шаг и +1 Бег.`,
          );
        }
      }
      if (hasAbility(unit, 'ЗА ТОЛЕРО')) {
        const domain = (Object.keys(faithByDomain[unit.player]) as DomainSlug[]).find(
          key => faithByDomain[unit.player][key] >= 2,
        );
        if (domain) {
          faithByDomain = {
            ...faithByDomain,
            [unit.player]: {
              ...faithByDomain[unit.player],
              [domain]: faithByDomain[unit.player][domain] - 2,
            },
          };
          faithMarkers = {
            ...faithMarkers,
            [unit.player]: Math.max(0, faithMarkers[unit.player] - 2),
          };
          units = units.map(item =>
            item.id === unit.id || companionIds.has(item.id)
              ? {
                  ...item,
                  meleeAttackBonus: (item.meleeAttackBonus ?? 0) + 1,
                }
              : item,
          );
          notes.push(
            `«За Толеро!»: потрачено 2 Веры; участники получают +1 красный кубик до конца Хода.`,
          );
        }
      }
      const manipulator = (unit.abilities ?? []).find(candidate =>
        candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ МАНИПУЛЯТОР'),
      );
      if (manipulator) {
        const levelMatch = manipulator.name.match(
          /УР\.?(\d+)|УРОВЕНЬ\s*(\d+)/i,
        );
        const level = Number(levelMatch?.[1] ?? levelMatch?.[2] ?? 1);
        const controller = units.find(
          item =>
            companionIds.has(item.id) &&
            (item.abilities ?? []).some(candidate =>
              candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ КОНТРОЛЕР'),
            ),
        );
        if (controller) {
          units = units.map(item =>
            item.id === controller.id
              ? {
                  ...item,
                  hadirControlAttack:
                    (item.hadirControlAttack ?? 0) + (level >= 3 ? 1 : 0),
                  hadirControlMastery:
                    (item.hadirControlMastery ?? 0) +
                    (level >= 1 ? 1 : 0),
                  hadirControlAgility:
                    (item.hadirControlAgility ?? 0) +
                    (level >= 2 ? 1 : 0),
                }
              : item,
          );
          notes.push(
            `«Хадир-айн»: «${controller.name}» получает −1 Маркер Времени и бонусы Контроля.`,
          );
        }
      }
      set({ units, faithByDomain, faithMarkers });
      addLogs(notes.map(text => ({ text, step: 'Фаза IV' })));
      get().beginActivation(unit.id, timeMarkersOverride, {
        ...options,
        skipOfficerPrompt: true,
      });
      return;
    }

    // Точка отмены: пока не сделано ни одного Действия, выбранную миниатюру
    // можно заменить, вернув состояние к этому снимку.
    activationStartSnapshot = state;
    activationStartUnitId = unit.id;

    const reactionBlocked = unitInWhirlwind(state, unit);
    if (reactionBlocked) {
      log(
        `«${unit.name}» стоит в Эфирном Вихре: Реакции ей недоступны, но Активация разрешена.`,
        'Фаза IV',
      );
    }

    const logs: Array<{ text: string; step?: string }> = [
      {
        text: `Шаг 1: «${unit.name}» начинает Активацию (${playerLabel(unit.player)}).`,
        step: 'Шаг 1',
      },
    ];

    // Шаг 2: срабатывание ландшафта. Проверяем опасные клетки под всем
    // следом миниатюры, а не только под якорем.
    const startHazardContacts = footprintHazardContacts(state, unit, unit.position);
    const coveredStartHazard = startHazardContacts.find(contact =>
      whirlwindCoversHazardAt(state, contact.hex),
    );
    const startHazard = startHazardContacts.find(
      contact => !whirlwindCoversHazardAt(state, contact.hex),
    );
    let working = unit;
    // Паника может спровоцировать Свободные Атаки: сохраняем обновлённое
    // состояние, чтобы не потерять урон и изменения статистики.
    let panicUnitsAfter: Unit[] | null = null;
    let panicStatsAfter: Record<PlayerId, PlayerScenarioStats> | null = null;
    let panicFaithMarkersAfter: Record<PlayerId, number> | null = null;
    let panicFaithByDomainAfter:
      | Record<PlayerId, Record<DomainSlug, number>>
      | null = null;
    const hazardsTriggered: TerrainType[] = [];

    // «Эфирная Телепортация»: из Вихря или рядом с ним — к любому Вихрю.
    if (
      hasAbility(working, 'ЭФИРНАЯ ТЕЛЕПОРТАЦИЯ') &&
      state.whirlwinds.some(
        whirlwind =>
          isInWhirlwind(whirlwind, working.position) ||
          hexNeighbors(working.position).some(hex =>
            isInWhirlwind(whirlwind, hex),
          ),
      )
    ) {
      const occupied = occupiedHexKeys(
        deployedUnits(state.units).filter(item => item.id !== working.id),
        state.hexsonCenters,
      );
      const enemies = deployedUnits(state.units).filter(
        item => item.player !== working.player,
      );
      const nearestEnemy = (hex: HexCoord) =>
        enemies.length === 0
          ? 0
          : Math.min(...enemies.map(enemy => hexDistance(hex, enemy.position)));
      const destination = state.whirlwinds
        .flatMap(whirlwind => [
          whirlwind.position,
          ...hexNeighbors(whirlwind.position),
        ])
        .filter(
          hex =>
            inBounds(hex) &&
            !occupied.has(hexKey(hex)) &&
            !isCoverCell(state.terrain, hex),
        )
        .sort((a, b) => nearestEnemy(a) - nearestEnemy(b))[0];
      if (destination) {
        working = { ...working, position: destination };
        logs.push({
          text: `«Эфирная Телепортация»: «${working.name}» перемещается в ${hexKey(destination)}.`,
          step: 'Шаг 2',
        });
      }
    }
    if (
      startHazard &&
      flightLevel(unit) === 0 &&
      !unit.underground &&
      !unit.airborne
    ) {
      hazardsTriggered.push(startHazard.terrain.type);
      const effect = terrainActivationEffect(unit, startHazard.terrain);
      logs.push({ text: effect.logs.join(' '), step: 'Шаг 2' });
      working = effect.unit;
      if (effect.died) {
        const result = damageUnit(
          { ...state, units: state.units.map(item => (item.id === unit.id ? effect.unit : item)) },
          unit.id,
          unit.hp,
        );
        logs.push(...result.logs.map(text => ({ text, step: 'Шаг 2' })));
        set({ units: result.units, stats: result.stats, activation: null, activeUnitId: null });
        addLogs(logs);
        if (isSideWiped(result.units)) get().finishMatch();
        return;
      }
      if (effect.shiftFromDeepWater) {
        const shift = deepWaterShiftHex(
          { ...state, units: state.units.map(item => (item.id === unit.id ? working : item)) },
          working,
        );
        if (shift) {
          logs.push({
            text: `Глубокая Вода: «${working.name}» перемещается на смежный гекс ${hexKey(shift)}.`,
            step: 'Шаг 2',
          });
          working = { ...working, position: shift };
        } else {
          logs.push({
            text: `Глубокая Вода: «${working.name}» не может сместиться — все смежные гексы заняты.`,
            step: 'Шаг 2',
          });
        }
      }
      if (working.hp > 0 && !working.dead) {
        const hazardAttack = resolveHazardAttack(
          {
            ...state,
            units: state.units.map(item =>
              item.id === unit.id ? working : item,
            ),
          },
          working,
          startHazard.terrain,
          startHazard.hex,
        );
        if (hazardAttack) {
          logs.push(
            ...hazardAttack.logs.map(text => ({
              text,
              step: 'Шаг 2',
            })),
          );
          const updated = hazardAttack.units.find(
            item => item.id === unit.id,
          );
          if (!updated || updated.hp <= 0 || updated.dead) {
            set({
              units: hazardAttack.units,
              stats: hazardAttack.stats,
              activation: null,
              activeUnitId: null,
            });
            addLogs(logs);
            if (isSideWiped(hazardAttack.units)) get().finishMatch();
            return;
          }
          working = updated;
        }
      }
    } else {
      logs.push({
        text:
          coveredStartHazard
            ? 'Шаг 2: Опасный Ландшафт под Эфирным Вихрем — его свойства игнорируются.'
            : 'Шаг 2: ландшафт не оказывает эффекта.',
        step: 'Шаг 2',
      });
    }

    // «Ядовитое Облако»: начало Активации в Гексоне с облаком сразу даёт
    // Маркер «Отравление».
    const startCloud = poisonCloudUnderFootprint(state, working, working.position);
    if (startCloud) {
      const applied = addStateMarker(working, 'poisoned');
      working = applied.unit;
      logs.push({
        text: applied.applied
          ? `«Ядовитое Облако»: «${working.name}» получает Маркер «Отравление».`
          : (applied.reason ?? '«Ядовитое Облако»: Маркер не применён.'),
        step: 'Шаг 2',
      });
    }

    // «Регенерация»: в начале Активации лечит по успехам.
    const regenLevel = regenerationLevel(working);
    if (regenLevel > 0 && working.hp > 0 && !working.dead && !working.underground) {
      const regenDice = rollPool({ attack: regenLevel, agility: 0, mastery: 0 });
      const successes = countAnySuccess(regenDice);
      const healed = Math.min(successes, working.maxHp - working.hp);
      working = { ...working, hp: working.hp + healed };
      queueLifeConduitHeal(working, healed);
      logs.push({
        text:
          `«${working.name}» — Регенерация ${regenLevel}: ${describeDice(regenDice)}; ` +
          `вылечено ${healed} Жизней (${working.hp}/${working.maxHp}).`,
        step: 'Шаг 3',
      });
      if (countCriticals(regenDice) > 0 && working.stateMarkers.length > 0) {
        const marker = working.stateMarkers[0];
        working = removeStateMarker(working, marker);
        logs.push({
          text: `Критический Успех Регенерации снимает Маркер «${marker}».`,
          step: 'Шаг 3',
        });
      }
    }

    // Эффекты способностей «в начале Активации».
    const activationStart = working.underground
      ? { unit: working, logs: [] as string[] }
      : applyActivationEffectWindow(working, 'activationStart');
    working = activationStart.unit;
    logs.push(...activationStart.logs.map(text => ({ text, step: 'Шаг 3' })));

    // Свойства артефактов сценария в начале Активации.
    if (working.scenarioArtifact === 'bloodStone' && working.hp < working.maxHp) {
      const healed = Math.min(2, working.maxHp - working.hp);
      working = { ...working, hp: working.hp + healed };
      queueLifeConduitHeal(working, healed);
      logs.push({
        text: `Кровавый Камень: «${working.name}» исцеляет ${healed} Жизни (${working.hp}/${working.maxHp}).`,
        step: 'Шаг 3',
      });
    }
    if (working.scenarioArtifact === 'ringOfFour') {
      const credit = creditFaithMarkers(
        state.faithMarkers,
        state.faithByDomain,
        state.stats,
        unit.player,
        1,
        unit.domain,
        unit,
      );
      set({
        faithMarkers: credit.faithMarkers,
        faithByDomain: credit.faithByDomain,
        stats: credit.stats,
      });
      logs.push({
        text: `Кольцо Четырех: «${working.name}» в начале Активации приносит 1 Маркер Веры.`,
        step: 'Шаг 3',
      });
    }
    if (working.scenarioArtifact === 'eternalHungerDagger') {
      const result = damageUnit(
        { ...state, units: state.units.map(item => (item.id === unit.id ? working : item)) },
        unit.id,
        1,
      );
      const damaged = result.units.find(item => item.id === unit.id);
      if (damaged) working = damaged;
      logs.push({
        text: `Кинжал Вечного Голода: «${working.name}» теряет 1 Жизнь в начале Активации.`,
        step: 'Шаг 3',
      });
      if (isUnitDead(damaged)) {
        set({ units: result.units, stats: result.stats, activation: null, activeUnitId: null });
        addLogs([...logs, ...result.logs.map(text => ({ text, step: 'Шаг 3' }))]);
        if (isSideWiped(result.units)) get().finishMatch();
        return;
      }
    }

    // Шаг 3: начало Активации — выдача Маркеров Времени.
    const reservePenalty = working.reserveActivationPenalty === true;
    const timeGain =
      (timeMarkersOverride ??
        (reservePenalty
          ? Math.max(0, ACTIVATION_TIME_MARKERS - 1)
          : working.scenarioArtifact === 'stoneOtraaks'
            ? 3
            : ACTIVATION_TIME_MARKERS)) +
      (hasHadirLabas(working) ? 1 : 0);
    working = {
      ...working,
      timeMarkers:
        timeMarkersOverride !== undefined
          ? Math.min(MAX_TIME_MARKERS, timeMarkersOverride)
          : Math.min(MAX_TIME_MARKERS, working.timeMarkers + timeGain),
      activated: false,
      reactivations: unit.activated ? unit.reactivations + 1 : unit.reactivations,
      freeAttacksUsed: [],
      // Атака после «Яростного рывка» живёт только до конца Активации.
      temporaryActionTiles: (working.temporaryActionTiles ?? []).filter(
        tile => !tile.id.startsWith('rush:'),
      ),
      slowPenalty: 0,
      noStepRunUntilActivation: false,
      reserveActivationPenalty: false,
      bloodyMassacreThisActivation: false,
      forcedMeleeUntilActivation: false,
      nagraniReady: false,
      breathOfAbyssUsed: false,
      blessingOtraaksUsed: false,
      weConquerorsRedUsed: false,
      weConquerorsWhiteUsed: false,
      quickReloadUsed: false,
    };
    logs.push({
      text:
        `Шаг 3: выдано ${timeGain} Маркера Времени (всего ${working.timeMarkers}, максимум ${MAX_TIME_MARKERS})` +
        (hasHadirLabas(working) ? ' — включая +1 по «Хадир-Лабас».' : '.'),
      step: 'Шаг 3',
    });

    // «Дыхание Бездны»: решение принимает игрок после начала Активации.
    const breathAbility = (working.abilities ?? []).find(candidate =>
      candidate.name.toUpperCase().includes('ДЫХАНИЕ БЕЗДНЫ'),
    );
    const breathLevel = breathAbility
      ? Number(
          breathAbility.name.match(/УРОВЕНЬ\s*(\d+)|УР\.?\s*(\d+)/i)?.[1] ??
            breathAbility.name.match(/УРОВЕНЬ\s*(\d+)|УР\.?\s*(\d+)/i)?.[2] ??
            1,
        )
      : 0;

    if (
      hasAbility(working, 'СМЕРТЕЛЬНАЯ ИНЪЕКЦИЯ') &&
      !working.stateMarkers.includes('poisoned')
    ) {
      const poisoned = addStateMarker(working, 'poisoned');
      working = poisoned.unit;
      logs.push({
        text: `«${working.name}» получает Маркер «Отравление» в начале Активации.`,
        step: 'Шаг 3',
      });
    }

    // Шаг 4: срабатывание Маркеров Состояний.
    if (!working.underground && working.stateMarkers.length > 0) {
      const markers = triggerStateMarkers(working, {
        stickyFog: deployedUnits(state.units).some(
          ally =>
            ally.player === working.player &&
            hasAbility(ally, 'ЛИПКИЙ ТУМАН') &&
            unitDistance(ally, working, state.hexsonCenters) <= 2,
        ),
      });
      logs.push({ text: markers.logs.join(' '), step: 'Шаг 4' });
      working = markers.unit;

      if (markers.panicMove) {
        const panicPath = panicMovePath(state, working);
        if (panicPath.length === 0) {
          logs.push({
            text: `Паника: «${working.name}» уже у края своей Зоны Расстановки и остаётся на месте.`,
            step: 'Шаг 4',
          });
        } else {
          let panicUnits = state.units.map(item =>
            item.id === unit.id ? working : item,
          );
          let panicStats = state.stats;
          let panicFaith = state.faithMarkers;
          let panicFaithByDomain = state.faithByDomain;
          for (const hex of panicPath) {
            working = { ...working, position: hex };
            panicUnits = panicUnits.map(item =>
              item.id === unit.id ? working : item,
            );
            logs.push({
              text: `Паника: «${working.name}» перемещается в ${hexKey(hex)}.`,
              step: 'Шаг 4',
            });
            const outcome = performFreeAttacks(
              {
                ...state,
                units: panicUnits,
                stats: panicStats,
                faithMarkers: panicFaith,
                faithByDomain: panicFaithByDomain,
              },
              unit.id,
              unit.id,
              'Паника',
            );
            panicUnits = outcome.units;
            panicStats = outcome.stats;
            panicFaith = outcome.faithMarkers;
            panicFaithByDomain = outcome.faithByDomain ?? panicFaithByDomain;
            logs.push(
              ...outcome.logs.map(text => ({
                text,
                step: 'Свободная Атака',
              })),
            );
            if (outcome.killed) {
              panicUnitsAfter = panicUnits;
              panicStatsAfter = panicStats;
              panicFaithMarkersAfter = panicFaith;
              panicFaithByDomainAfter = panicFaithByDomain;
              set({
                units: panicUnits,
                stats: panicStats,
                faithMarkers: panicFaith,
                faithByDomain: panicFaithByDomain,
                activation: null,
                activeUnitId: null,
              });
              addLogs(logs);
              if (isSideWiped(panicUnits)) get().finishMatch();
              return;
            }
            working = panicUnits.find(item => item.id === unit.id) ?? working;
          }
          panicUnitsAfter = panicUnits;
          panicStatsAfter = panicStats;
          panicFaithMarkersAfter = panicFaith;
          panicFaithByDomainAfter = panicFaithByDomain;
        }
      }

      if (markers.died) {
        const result = damageUnit(
          { ...state, units: state.units.map(item => (item.id === unit.id ? working : item)) },
          unit.id,
          working.hp,
        );
        logs.push(...result.logs.map(text => ({ text, step: 'Шаг 4' })));
        set({ units: result.units, stats: result.stats, activation: null, activeUnitId: null });
        addLogs(logs);
        if (isSideWiped(result.units)) get().finishMatch();
        return;
      }
    } else {
      logs.push({ text: 'Шаг 4: Маркеров Состояний нет.', step: 'Шаг 4' });
    }

    const summonSourceId = working.summoned?.sourceUnitId;
    const summonSource = summonSourceId
      ? state.units.find(item => item.id === summonSourceId)
      : undefined;
    if (
      working.summoned?.dependsOnSource &&
      (!summonSource || summonSource.hp <= 0 || summonSource.dead)
    ) {
      const current = get();
      const dying = current.units.find(item => item.id === unit.id) ?? working;
      const death = onUnitDeath(
        { ...current, units: current.units },
        dying,
      );
      set({
        units: death.units,
        stats: death.stats,
        activation: null,
        activeUnitId: null,
        reachable: [],
      });
      addLogs([
        ...logs,
        {
          text: `«${working.name}» уничтожена: её источник «${working.summoned.sourceName ?? summonSourceId ?? 'неизвестен'}» больше не на поле.`,
          step: 'Шаг 3',
        },
        ...death.logs.map(text => ({ text, step: 'Шаг 3' })),
      ]);
      if (isSideWiped(death.units)) get().finishMatch();
      return;
    }

    const upkeepDomain = working.summoned?.upkeepDomain;
    const upkeepAmount = working.summoned?.upkeepAmount ?? 0;
    if (upkeepDomain && upkeepAmount > 0) {
      const current = get();
      const upkeepCost: Partial<Record<DomainSlug, number>> = {
        [upkeepDomain]: upkeepAmount,
      };
      if (
        !canPayDomainCost(unit.player, upkeepCost, current.faithByDomain)
      ) {
        const dying =
          current.units.find(item => item.id === unit.id) ?? working;
        const death = onUnitDeath(
          { ...current, units: current.units },
          dying,
        );
        set({
          units: death.units,
          stats: death.stats,
          activation: null,
          activeUnitId: null,
          reachable: [],
        });
        addLogs([
          ...logs,
          {
            text: `«${unit.name}» не оплатила ${upkeepAmount} Веру «${DOMAIN_LABEL[upkeepDomain]}» в начале Активации и погибает.`,
            step: 'Шаг 3',
          },
          ...death.logs.map(text => ({ text, step: 'Шаг 3' })),
        ]);
        if (isSideWiped(death.units)) get().finishMatch();
        return;
      }
      const paidByDomain = payDomainCost(
        unit.player,
        upkeepCost,
        current.faithByDomain,
      );
      set({
        faithByDomain: paidByDomain,
        faithMarkers: {
          ...current.faithMarkers,
          [unit.player]: Math.max(
            0,
            current.faithMarkers[unit.player] - upkeepAmount,
          ),
        },
      });
      logs.push({
        text: `«${unit.name}» оплачивает ${upkeepAmount} Веру «${DOMAIN_LABEL[upkeepDomain]}» за существование.`,
        step: 'Шаг 3',
      });
    }

    // «Опытный Рубака»: Налётчик рядом с командиром получает вторую Атаку.
    if (
      hasKeyword(working, 'НАЛЁТЧИК') &&
      hasBladeMasteryAura(working, state.units, state.hexsonCenters)
    ) {
      const sword = working.attackTiles.find(
        tile => tile.kind === 'meleeAttack' && /МЕЧ/i.test(tile.name),
      );
      if (sword) {
        working = {
          ...working,
          temporaryActionTiles: [
            ...(working.temporaryActionTiles ?? []),
            {
              ...sword,
              id: `multiattack:${sword.id}`,
              name: `${sword.name} (Мультиатака)`,
              timeCost: 1,
              fastAttack: true,
            },
          ],
        };
      }
    }

    // «Срочная доставка»: предложение снаряжения за Эфир.
    const deliverySupplier =
      hasKeyword(working, 'ПЕРСОНАЖ') &&
      (state.crystals[working.player] ?? 0) > 0
        ? deployedUnits(state.units).find(
            ally =>
              ally.player === working.player &&
              ally.id !== working.id &&
              hasAbility(ally, 'СРОЧНАЯ ДОСТАВКА') &&
              unitDistance(ally, working, state.hexsonCenters) <= 1,
          )
        : undefined;

    const grantedItemTiles = itemActionTilesFor(state, working).filter(
      tile =>
        !(working.temporaryActionTiles ?? []).some(
          existing => existing.id === tile.id,
        ),
    );
    if (grantedItemTiles.length > 0) {
      working = {
        ...working,
        temporaryActionTiles: [
          ...(working.temporaryActionTiles ?? []),
          ...grantedItemTiles,
        ],
      };
    }

    let hunterTargets: Unit[] = [];
    if (
      working.statuses.includes('hunger') &&
      hasAbility(working, 'ИНСТИНКТЫ ОХОТНИКА')
    ) {
      working = { ...working, timeMarkers: 0 };
      const enemies = deployedUnits(state.units).filter(
        enemy => enemy.player !== working.player && enemy.hp > 0 && !enemy.dead,
      );
      const melee = working.attackTiles.find(
        tile => tile.kind === 'meleeAttack',
      );
      if (melee && enemies.length > 0) {
        const nearestDistance = Math.min(
          ...enemies.map(enemy =>
            unitDistance(working, enemy, state.hexsonCenters),
          ),
        );
        if (nearestDistance > melee.range) {
          const moved = shiftUnitTowardEnemies(
            state,
            state.units.map(item =>
              item.id === working.id ? working : item,
            ),
            working,
            effectiveRunMovement(working),
          ).find(item => item.id === working.id);
          if (moved) working = moved;
        }
        const afterMove = enemies
          .map(enemy => ({
            enemy,
            distance: unitDistance(working, enemy, state.hexsonCenters),
          }))
          .filter(entry => entry.distance <= melee.range);
        if (afterMove.length > 0) {
          const closest = Math.min(...afterMove.map(entry => entry.distance));
          hunterTargets = afterMove
            .filter(entry => entry.distance === closest)
            .map(entry => entry.enemy);
        }
      }
      logs.push({
        text: `«Инстинкты Охотника»: «${working.name}» теряет Маркеры Времени и атакует ближайшего врага.`,
        step: 'Шаг 3',
      });
    }

    const activationGroupId = activationGroupIdOf(unit);
    const activationMembersLeft = activationGroupId
      ? activationGroupOf(state.units, unit).filter(
          item =>
            item.id !== unit.id &&
            item.deployed &&
            !item.isItem &&
            item.hp > 0 &&
            !item.dead &&
            !item.activated,
        )
      : [];
    const pendingActivationGroupId =
      state.pendingActivationGroupId ??
      (activationGroupId && activationMembersLeft.length > 0
        ? activationGroupId
        : null);

    let unitsForActivation = (panicUnitsAfter ?? state.units).map(item =>
      item.id === unit.id ? working : item,
    );
    // «Возвратить к Не-Жизни» — одна попытка за Активацию (любую, не только
    // Активацию Некро-Алхимика). Сбрасываем отметку при начале Активации.
    unitsForActivation = unitsForActivation.map(item =>
      item.unlifeUsedActivation
        ? { ...item, unlifeUsedActivation: undefined }
        : item,
    );
    if (
      hasAbility(working, 'КОМАНДА: ВЗЯТЬ!') ||
      hasAbility(working, 'КОМАНДА: УНИЧТОЖИТЬ!')
    ) {
      const houndIds = new Set(
        state.units
          .filter(
            item =>
              item.player === unit.player &&
              item.linkGroupId &&
              item.linkGroupId === unit.linkGroupId &&
              hasKeyword(item, 'ШТАЛЬХУНД'),
          )
          .map(item => item.id),
      );
      unitsForActivation = unitsForActivation.map(item =>
        houndIds.has(item.id)
          ? {
              ...item,
              movementBonus:
                (item.movementBonus ?? 0) +
                (hasAbility(working, 'КОМАНДА: ВЗЯТЬ!') ? 2 : 0),
              runBonus:
                (item.runBonus ?? 0) +
                (hasAbility(working, 'КОМАНДА: ВЗЯТЬ!') ? 2 : 0),
              meleeMasteryBonusUntilActivation:
                (item.meleeMasteryBonusUntilActivation ?? 0) +
                (hasAbility(working, 'КОМАНДА: УНИЧТОЖИТЬ!') ? 1 : 0),
            }
          : item,
      );
      logs.push({
        text: `«Команда»: связанные Штальхунды получают командные бонусы.`,
        step: 'Шаг 3',
      });
    }

    set({
      units: unitsForActivation,
      ...(panicStatsAfter
        ? {
            stats: panicStatsAfter,
            faithMarkers: panicFaithMarkersAfter ?? state.faithMarkers,
            faithByDomain:
              panicFaithByDomainAfter ?? state.faithByDomain,
          }
        : {}),
      activeUnitId: unit.id,
      pendingActivationGroupId,
      activation: {
        unitId: unit.id,
        owner: unit.player,
        controller: unit.player,
        usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        hazardsTriggered,
        startPosition: working.position,
        startOrientation: working.orientation,
        whirlwindHits: [],
        whirlwindStabilized: [],
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
        ...(hunterTargets.length > 0
          ? {
              forcedAction: {
                kind: 'meleeAttack' as const,
                candidateIds: hunterTargets.map(enemy => enemy.id),
              },
            }
          : {}),
      },
      reachable: [],
      pendingAttack: null,
      pendingAttackStage: null,
      pendingStep11: null,
      whirlwindDomainOverride: null,
    });

    const manipulatorAbility = (working.abilities ?? []).find(candidate =>
      candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ МАНИПУЛЯТОР'),
    );
    const opticalController = unitsForActivation.find(
      item =>
        item.id !== working.id &&
        item.player === working.player &&
        (item.abilities ?? []).some(candidate =>
          candidate.name.toUpperCase().includes('ОПТИЧЕСКИЙ КОНТРОЛЕР'),
        ),
    );
    if (manipulatorAbility && opticalController && !breathAbility) {
      set({
        pendingAbilityChoice: {
          id: 'hadir',
          unitId: working.id,
          player: working.player,
          title: 'Хадир-айн: совместная активация',
          description:
            'Выберите, какая из связанных моделей теряет 1 Маркер Времени.',
          options: [
            {
              id: working.id,
              label: `«${working.name}»`,
              detail: 'Оптический манипулятор теряет 1 Маркер Времени',
            },
            {
              id: opticalController.id,
              label: `«${opticalController.name}»`,
              detail: 'Оптический контролёр теряет 1 Маркер Времени',
            },
            {
              id: 'cancel',
              label: 'Отменить совместную активацию',
            },
          ],
          payload: {
            level: Number(
              manipulatorAbility.name.match(
                /УР\.?(\d+)|УРОВЕНЬ\s*(\d+)/i,
              )?.[1] ??
                manipulatorAbility.name.match(
                  /УР\.?(\d+)|УРОВЕНЬ\s*(\d+)/i,
                )?.[2] ??
                1,
            ),
            groupId: working.temporaryActivationGroupId,
          },
        },
      });
    }

    if (breathAbility) {
      set({
        pendingAbilityChoice: {
          id: 'breath',
          unitId: unit.id,
          player: unit.player,
          title: 'Дыхание Бездны',
          description: `«${working.name}» может заявить Дыхание Бездны до первого Действия. Уровень ${breathLevel}: +1 Шаг/Бег и +1 Мастерство${
            breathLevel >= 2 ? ', +1 Атака, но −1 Жизнь' : ''
          }.`,
          options: [
            {
              id: 'use',
              label: 'Заявить Дыхание Бездны',
              detail: breathLevel >= 2 ? 'Потерять 1 Жизнь' : undefined,
              disabled: breathLevel >= 2 && working.hp <= 1,
            },
            { id: 'skip', label: 'Не применять' },
          ],
          payload: { level: breathLevel },
        },
      });
    }

    if (
      deliverySupplier &&
      !breathAbility &&
      !(manipulatorAbility && opticalController)
    ) {
      const available = state.crystals[working.player];
      const normalizeTag = (value: string) =>
        value.toUpperCase().replace(/Ё/g, 'Е').replace(/[—–-]/g, ' ');
      const unitText = normalizeTag(
        [
          working.name,
          ...(working.keywords ?? []),
          ...(working.faction ? [working.faction] : []),
        ].join(' | '),
      );
      const availableEquipment = EQUIPMENT_CATALOG.filter(entry => {
        if (entry.points > available) return false;
        if (entry.tags.length === 0) return true;
        if (
          hasKeyword(working, 'ПЕРСОНАЖ') &&
          entry.tags.some(tag => /ПЕРСОНАЖ/i.test(tag))
        ) {
          return true;
        }
        return entry.tags.some(tag =>
          unitText.includes(normalizeTag(tag)),
        );
      });
      if (availableEquipment.length > 0) {
        set({
          pendingAbilityChoice: {
            id: 'delivery',
            unitId: working.id,
            player: working.player,
            title: 'Срочная доставка',
            description: `«${deliverySupplier.name}» может передать «${working.name}» снаряжение, потратив Кристаллы Эфира. Доступно: ${available}.`,
            options: [
              ...availableEquipment.map(entry => ({
                id: `${entry.slug}:${entry.points}`,
                label: `${entry.name} (${entry.points})`,
                detail: entry.effectText,
              })),
              { id: 'skip', label: 'Не использовать доставку' },
            ],
          },
        });
      }
    }

    addLogs(logs);
    recordJournalEvent({
      type: 'activation_start',
      step: 'Шаг 1',
      player: working.player,
      actor: journalUnitRef(working),
      from: { ...working.position },
      data: {
        timeMarkers: working.timeMarkers,
        hazardsTriggered,
        group: pendingActivationGroupId,
        forcedTargetIds: hunterTargets.map(enemy => enemy.id),
      },
    });
    if (hunterTargets.length > 0) {
      get().openSelection({
        kind: 'unit',
        title: 'Инстинкты Охотника: выберите цель вынужденной атаки',
        required: true,
        options: hunterTargets.map(enemy => ({
          id: enemy.id,
          label: `${enemy.name} (${enemy.hp}/${enemy.maxHp})`,
        })),
        payload: {
          purpose: 'madnessTarget',
          unitId: unit.id,
          player: unit.player,
        },
      });
    }
    get().dispatchGameEvent({
      type: 'activationStart',
      turn: state.turn,
      unitId: unit.id,
      player: unit.player,
    });
    // Окно Карт Богов для противника: «В начале Активации Вражеской
    // Миниатюры». Оно останавливает бота и показывает руку отвечающего.
    const startReactor = otherPlayer(unit.player);
    const startWindowCards = godCardsForWindow(
      get(),
      startReactor,
      'activationStart',
    );
    if (startWindowCards.length > 0 && !get().godReactionWindow) {
      set({
        godReactionWindow: {
          player: startReactor,
          timing: 'activationStart',
          title: `Начало Активации «${working.name}»: можно разыграть Карту Бога`,
          key: `start:${state.turn}:${unit.id}:${get().activation?.usage.actionIds.length ?? 0}`,
        },
        godPriority: startReactor,
      });
      log(
        `Окно Карт Богов: ${playerTitle(startReactor)} может разыграть карту в начале Активации «${working.name}».`,
        'Карты Богов',
      );
    }
    if (working.underground) {
      log(
        `«${working.name}» находится под землёй: первым действием должна быть «Выйти на поверхность».`,
        'Снаряжение',
      );
    }

    // Попадание в Вихрь: начало Активации внутри Вихря (Шаг 2).
    const startWhirlwind = working.underground
      ? undefined
      : get().whirlwinds.find(
          item =>
            footprintInWhirlwind(state, working, working.position, item) &&
            !ignoresWhirlwindEffects(working, item),
        );
    if (startWhirlwind) {
      const current = get();
      const domains = unitFaithDomainsForInteraction(unit);
      const chosenDomain =
        current.whirlwindDomainOverride ??
        (domains.length === 1 ? domains[0] : undefined);
      const context: EtherealContext = {
        unitId: unit.id,
        player: unit.player,
        whirlwindId: startWhirlwind.id,
        whirlwindPosition: startWhirlwind.position,
        source: 'vortexHit',
        domain: chosenDomain,
        activeUnitId: unit.id,
        startPosition: working.position,
        startOrientation: working.orientation,
      };
      const stabilizationAllowed =
        (current.activation?.whirlwindStabilized ?? []).length === 0;
      if (domains.length > 1 && !current.whirlwindDomainOverride) {
        set({
          pendingWhirlwindDomain: {
            unitId: unit.id,
            unitName: unit.name,
            domains,
            resume: { context, stabilizationAllowed },
          },
        });
        log(
          `«${unit.name}» имеет несколько Приверженностей: выберите домен до взаимодействия с Вихрем.`,
          'Эфирные Явления',
        );
      } else {
        get().resolveWhirlwindHit(context, chosenDomain, {
          stabilizationAllowed,
        });
      }
    }
  },

  toggleOfficerAlly: unitId => {
    const prompt = get().pendingOfficerActivation;
    if (!prompt) return;
    if (!prompt.candidates.some(candidate => candidate.id === unitId)) return;
    const selectedIds = prompt.selectedIds.includes(unitId)
      ? prompt.selectedIds.filter(id => id !== unitId)
      : prompt.selectedIds.length >= 2
        ? prompt.selectedIds
        : [...prompt.selectedIds, unitId];
    set({
      pendingOfficerActivation: { ...prompt, selectedIds },
    });
  },

  confirmOfficerActivation: () => {
    const state = get();
    const prompt = state.pendingOfficerActivation;
    if (!prompt) return;
    const officer = state.units.find(unit => unit.id === prompt.unitId);
    if (!officer || officer.activated) {
      set({ pendingOfficerActivation: null });
      log(
        '«Офицер»: совместная Активация отменена — миниатюра уже активирована.',
        'Фаза IV',
      );
      return;
    }
    const candidateIds = new Set(prompt.candidates.map(candidate => candidate.id));
    const selectedIds = prompt.selectedIds
      .filter(id => candidateIds.has(id))
      .slice(0, 2);
    const groupId = `officer:${officer.id}:${Date.now()}`;
    const units =
      selectedIds.length > 0
        ? state.units.map(unit =>
            unit.id === officer.id || selectedIds.includes(unit.id)
              ? { ...unit, temporaryActivationGroupId: groupId }
              : unit,
          )
        : state.units;
    // Окно Офицера принадлежит его владельцу: currentPlayer мог смениться
    // после предыдущей Активации, но группа всё равно должна стартовать.
    set({
      units,
      pendingOfficerActivation: null,
      currentPlayer: officer.player,
    });
    get().beginActivation(officer.id, undefined, { skipOfficerPrompt: true });
  },

  cancelOfficerActivation: () => {
    if (!get().pendingOfficerActivation) return;
    set({ pendingOfficerActivation: null });
    log('«Офицер»: совместная Активация не заявлена.', 'Фаза IV');
  },

  resolveAbilityChoice: optionId => {
    const state = get();
    const choice = state.pendingAbilityChoice;
    if (!choice) return;
    const unit = state.units.find(item => item.id === choice.unitId);
    if (!unit) {
      set({ pendingAbilityChoice: null });
      return;
    }
    if (choice.payload?.category === 'tailSweep') {
      let units = state.units;
      let stats = state.stats;
      const logs: string[] = [];
      if (optionId === 'perform') {
        const tail = state.units.find(
          item => item.id === String(choice.payload?.tailId ?? ''),
        );
        const sweep = tail ? tailSweep(state, tail) : null;
        if (sweep) {
          units = sweep.units;
          stats = sweep.stats;
          logs.push(...sweep.logs);
        }
      }
      set({
        units,
        stats,
        pendingAbilityChoice: null,
        tailSweepSkip: true,
      });
      if (logs.length > 0) {
        addLogs(logs.map(text => ({ text, step: 'Способность' })));
      }
      const headPart = state.units.find(
        item =>
          item.compositeRole === 'head' &&
          item.compositeGroupId === unit.compositeGroupId,
      );
      const surfaceAction = headPart?.attackTiles.find(
        item => item.kind === 'surface',
      );
      get().selectAction(surfaceAction?.id ?? 'surface');
      return;
    }
    if (optionId === 'skip') {
      set({ pendingAbilityChoice: null });
      log(`«${choice.title}»: игрок отказался от применения.`, 'Фаза IV');
      return;
    }
    if (choice.id === 'specialAction') {
      const actionId = String(choice.payload?.actionId ?? '');
      const tile = actionById(
        unit,
        actionId,
        terrainAt(state.terrain, unit.position),
      );
      const category = tile ? specialActionCategory(tile) : null;
      if (!tile || !category) {
        set({ pendingAbilityChoice: null });
        return;
      }
      if (
        (choice.payload?.stage === 'platformSecond' ||
          choice.payload?.stage === 'moveAllySecond') &&
        optionId === 'skip'
      ) {
        let units = state.units;
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        log(`«${tile.name}» завершено.`, 'Шаг 6');
        return;
      }
      if (choice.payload?.stage === 'whirlwindRotation') {
        const whirlwindId = String(choice.payload?.whirlwindId ?? '');
        const orientation = Number(optionId);
        const whirlwind = state.whirlwinds.find(item => item.id === whirlwindId);
        if (
          !whirlwind ||
          !Number.isInteger(orientation) ||
          orientation < 0 ||
          orientation > 5
        ) {
          set({ pendingAbilityChoice: null });
          return;
        }
        let units = state.units;
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          whirlwinds: state.whirlwinds.map(item =>
            item.id === whirlwind.id ? { ...item, orientation } : item,
          ),
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        log(
          `«${tile.name}»: Вихрь повёрнут (направление ${orientation + 1}).`,
          'Шаг 6',
        );
        return;
      }
      if (category === 'whirlwind') {
        const whirlwind = state.whirlwinds.find(item => item.id === optionId);
        if (!whirlwind) {
          set({ pendingAbilityChoice: null });
          return;
        }
        const step = resolveWhirlwindStep(state, whirlwind);
        set({
          units: step.units,
          stats: step.stats,
          whirlwinds: state.whirlwinds.map(item =>
            item.id === whirlwind.id ? step.whirlwind : item,
          ),
          pendingAbilityChoice: {
            ...choice,
            title: `${tile.name}: поверните Вихрь`,
            description:
              'Выберите направление Вихря после перемещения по правилам Фазы V.',
            options: Array.from({ length: 6 }, (_, index) => ({
              id: String(index),
              label: `Направление ${index + 1}${
                index === (whirlwind.orientation ?? 0)
                  ? ' (текущее)'
                  : ''
              }`,
            })),
            payload: {
              ...choice.payload,
              stage: 'whirlwindRotation',
              whirlwindId: whirlwind.id,
            },
          },
        });
        addLogs([
          {
            text: `«${tile.name}»: бросок ${describeDice(step.dice)} — Вихрь ${
              step.blockedBy ? 'остался на месте' : 'перемещён'
            }. Выберите направление.`,
            step: 'Шаг 6',
          },
          ...step.logs.map(text => ({ text, step: 'Шаг 6' })),
        ]);
        return;
      }
      if (category === 'telekinesis') {
        const separator = optionId.indexOf(':');
        const kind = separator >= 0 ? optionId.slice(0, separator) : '';
        const value = separator >= 0 ? optionId.slice(separator + 1) : '';
        if (!kind || !value) {
          set({ pendingAbilityChoice: null });
          return;
        }
        let markers = state.scenarioMarkers;
        if (kind === 'take') {
          const marker = markers.find(item => item.id === value);
          if (!marker) {
            set({ pendingAbilityChoice: null });
            return;
          }
          markers = markers.map(item =>
            item.id === marker.id
              ? { ...item, carrierUnitId: unit.id, position: { ...unit.position } }
              : item,
          );
        } else if (kind === 'place') {
          const carried = markers.find(item => item.carrierUnitId === unit.id);
          const [q, r] = value.split(',').map(Number);
          if (!carried || !Number.isFinite(q) || !Number.isFinite(r)) {
            set({ pendingAbilityChoice: null });
            return;
          }
          markers = markers.map(item =>
            item.id === carried.id
              ? {
                  ...item,
                  carrierUnitId: null,
                  position: { q, r },
                }
              : item,
          );
        } else if (kind === 'give') {
          const carried = markers.find(item => item.carrierUnitId === unit.id);
          const ally = state.units.find(item => item.id === value);
          if (!carried || !ally) {
            set({ pendingAbilityChoice: null });
            return;
          }
          markers = markers.map(item =>
            item.id === carried.id
              ? { ...item, carrierUnitId: ally.id, position: { ...ally.position } }
              : item,
          );
        } else {
          set({ pendingAbilityChoice: null });
          return;
        }
        let units = state.units;
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          scenarioMarkers: markers,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        log(`«${tile.name}»: Маркер перемещён.`, 'Шаг 6');
        return;
      }
      if (category === 'panicHex') {
        const affected = deployedUnits(state.units).filter(
          enemy =>
            enemy.player !== unit.player &&
            !enemy.dead &&
            enemy.hp > 0 &&
            hexKey(unitFootprint(enemy, state.hexsonCenters).anchor) === optionId,
        );
        let units = state.units;
        let stats = state.stats;
        const entries: string[] = [];
        for (const enemy of affected) {
          const current = units.find(item => item.id === enemy.id);
          if (!current || current.hp <= 0 || current.dead) continue;
          if (isPanicImmuneWithAura(current, units, state.hexsonCenters)) {
            entries.push(
              `«${current.name}»: Тест на Панику автоматически пройден.`,
            );
            continue;
          }
          const dice = rollPool({
            attack: 0,
            agility: 0,
            mastery: 0,
            defense: panicDefenseDice(current, units, state.hexsonCenters),
          });
          if (countAnySuccess(dice) > 0) {
            entries.push(
              `«${current.name}»: Тест на Панику → ${describeDice(dice)} — пройден.`,
            );
            continue;
          }
          const hadPanic = current.stateMarkers.includes('panic');
          const applied = addStateMarker(current, 'panic');
          units = units.map(item =>
            item.id === enemy.id ? applied.unit : item,
          );
          entries.push(
            `«${current.name}»: Тест на Панику → ${describeDice(dice)} — провален, Маркер «Паника».`,
          );
          if (hadPanic) {
            const damaged = damageUnit(
              { ...state, units, stats },
              enemy.id,
              1,
            );
            units = damaged.units;
            stats = damaged.stats;
            entries.push(...damaged.logs);
          }
        }
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          stats,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        addLogs([
          { text: `${unit.name}: «${tile.name}» — ${optionId}.`, step: 'Шаг 6' },
          ...entries.map(text => ({ text, step: 'Шаг 6' })),
        ]);
        return;
      }
      if (category === 'airdrop') {
        const [q, r] = optionId.split(',').map(Number);
        if (!Number.isFinite(q) || !Number.isFinite(r)) {
          set({ pendingAbilityChoice: null });
          return;
        }
        let units = state.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                position: { q, r },
                deployed: true,
                reserve: false,
                airborne: false,
                airborneOrigin: undefined,
                meleeAttackBonusUntilActivation:
                  (item.meleeAttackBonusUntilActivation ?? 0) + 1,
                rangedAttackBonusUntilActivation:
                  (item.rangedAttackBonusUntilActivation ?? 0) + 1,
                meleeMasteryBonusUntilActivation:
                  (item.meleeMasteryBonusUntilActivation ?? 0) + 1,
                rangedMasteryBonusUntilActivation:
                  (item.rangedMasteryBonusUntilActivation ?? 0) + 1,
                meleeAgilityBonusUntilActivation:
                  (item.meleeAgilityBonusUntilActivation ?? 0) + 1,
              }
            : item,
        );
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        log(
          `«${tile.name}»: «${unit.name}» приземляется в ${hexKey({ q, r })} и получает +1 Атаку, Мастерство и Ловкость до конца Активации.`,
          'Шаг 6',
        );
        return;
      }
      if (choice.payload?.stage === 'moveAllySecond') {
        const ally = state.units.find(item => item.id === optionId);
        if (!ally) {
          set({ pendingAbilityChoice: null });
          return;
        }
        const range = /ПЕСОЧНЫЙ ВИХРЬ/i.test(tile.name)
          ? 3
          : effectiveMovement(ally, terrainAt(state.terrain, ally.position));
        const profile = movementProfile(state, ally);
        const destinations = reachableAnchors(
          ally.position,
          range,
          profile.step,
          profile.isAnchor,
          profile.canPass,
          profile.canStop,
        ).filter(hex => hexKey(hex) !== hexKey(ally.position));
        if (destinations.length === 0) {
          set({ pendingAbilityChoice: null });
          log(
            `«${tile.name}»: у «${ally.name}» нет доступного места для движения.`,
            'Шаг 6',
          );
          return;
        }
        set({
          pendingAbilityChoice: {
            ...choice,
            title: `${tile.name}: выберите Гекс для «${ally.name}»`,
            description: 'Доступные окончания движения подсвечены в списке.',
            options: destinations.map(hex => ({
              id: hexKey(hex),
              label: `${hex.q},${hex.r}`,
            })),
            payload: {
              ...choice.payload,
              stage: 'moveAllyDestination',
              allyId: ally.id,
              second: true,
            },
          },
        });
        return;
      }
      if (choice.payload?.stage === 'moveAllyDestination') {
        const allyId = String(choice.payload?.allyId ?? '');
        const ally = state.units.find(item => item.id === allyId);
        const [q, r] = optionId.split(',').map(Number);
        if (!ally || !Number.isFinite(q) || !Number.isFinite(r)) {
          set({ pendingAbilityChoice: null });
          return;
        }
        let units = state.units.map(item =>
          item.id === ally.id ? { ...item, position: { q, r } } : item,
        );
        if (!choice.payload?.second) {
          const remaining = specialActionTargets(
            { ...state, units },
            unit,
            tile,
          ).filter(item => item.id !== ally.id);
          if (remaining.length > 0) {
            set({
              units,
              pendingAbilityChoice: {
                ...choice,
                title: `${tile.name}: второй союзник`,
                description:
                  'Можно переместить ещё одного пехотного союзника или завершить действие.',
                options: [
                  ...remaining.map(item => ({
                    id: item.id,
                    label: `«${item.name}»`,
                  })),
                  { id: 'skip', label: 'Завершить действие' },
                ],
                payload: {
                  ...choice.payload,
                  stage: 'moveAllySecond',
                  allyId: undefined,
                },
              },
            });
            log(
              `«${tile.name}»: «${ally.name}» перемещается в ${hexKey({ q, r })}.`,
              'Шаг 6',
            );
            return;
          }
        }
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          pendingAbilityChoice: null,
          reachable: [],
        });
        log(
          `«${tile.name}»: «${ally.name}» перемещается в ${hexKey({ q, r })}.`,
          'Шаг 6',
        );
        return;
      }
      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        set({ pendingAbilityChoice: null });
        return;
      }
      let units = state.units;
      let stats = state.stats;
      const entries: string[] = [];
      if (category === 'heal') {
        const pool = tile.pool ?? { attack: 1, mastery: 0, agility: 0 };
        const dice = rollPool(pool);
        const successes = countAnySuccess(dice);
        const healed = Math.min(
          successes,
          Math.max(0, target.maxHp - target.hp),
        );
        const healedUnit: Unit = {
          ...target,
          hp: target.hp + healed,
        };
        units = units.map(item =>
          item.id === target.id ? healedUnit : item,
        );
        queueLifeConduitHeal(healedUnit, healed);
        entries.push(
          `«${unit.name}» — «${tile.name}»: ${describeDice(dice)} — «${target.name}» восстанавливает ${healed} Жизн${healed === 1 ? 'ь' : 'ей'} (${target.hp} → ${healedUnit.hp}/${target.maxHp}).`,
        );
      } else if (category === 'damage') {
        const pool = tile.pool ?? { attack: 1, mastery: 0, agility: 0 };
        const dice = rollPool(pool);
        const successes = countAnySuccess(dice);
        const damaged = damageUnit(
          { ...state, units, stats },
          target.id,
          successes,
        );
        units = damaged.units;
        stats = damaged.stats;
        entries.push(
          `«${unit.name}» — «${tile.name}»: ${describeDice(dice)} — «${target.name}» теряет ${successes} Жизн${successes === 1 ? 'ь' : 'ей'}.`,
          ...damaged.logs,
        );
      } else if (category === 'swap') {
        units = units.map(item => {
          if (item.id === unit.id) {
            return { ...item, position: { ...target.position } };
          }
          if (item.id === target.id) {
            return { ...item, position: { ...unit.position } };
          }
          return item;
        });
        entries.push(
          `«${unit.name}» и «${target.name}» меняются местами.`,
        );
      } else if (category === 'reactivate' || category === 'order') {
        if (category === 'order') {
          const orderText = `${tile.description ?? ''} ${tile.name}`;
          let cost = specialOrderFaithCost(tile);
          if (
            cost === 0 &&
            /Стоимость Веры:\s*X/i.test(orderText)
          ) {
            cost = target.hp;
          }
          if (cost > 0) {
            const domain = unit.faithDomains?.[0] ?? unit.domain ?? 'torgvar';
            const available = state.faithByDomain[unit.player][domain] ?? 0;
            if (available < cost) {
              entries.push(
                `«${tile.name}»: нужно ${cost} Маркеров Веры «${DOMAIN_LABEL[domain]}», есть ${available}.`,
              );
              set({ pendingAbilityChoice: null });
              addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
              return;
            }
            set({
              faithMarkers: {
                ...state.faithMarkers,
                [unit.player]: Math.max(
                  0,
                  state.faithMarkers[unit.player] - cost,
                ),
              },
              faithByDomain: {
                ...state.faithByDomain,
                [unit.player]: {
                  ...state.faithByDomain[unit.player],
                  [domain]: available - cost,
                },
              },
            });
            entries.push(
              `Оплачено ${cost} Маркеров Веры «${DOMAIN_LABEL[domain]}».`,
            );
          }
        }
        let targetNow = target;
        if (/ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name)) {
          const damaged = damageUnit(
            { ...state, units, stats },
            target.id,
            1,
          );
          units = damaged.units;
          stats = damaged.stats;
          entries.push(...damaged.logs);
          targetNow = units.find(item => item.id === target.id) ?? target;
          if (targetNow.hp <= 0 || targetNow.dead) {
            entries.push(`«${target.name}» погибает до реактивации.`);
            set({
              units,
              stats,
              pendingAbilityChoice: null,
              activation: state.activation
                ? {
                    ...state.activation,
                    usage: {
                      actionIds: [...state.activation.usage.actionIds, tile.id],
                      attackUsed: state.activation.usage.attackUsed,
                      timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                    },
                    selectedActionId: null,
                    selectedTargetId: null,
                    targetIds: [],
                    reachable: [],
                  }
                : null,
              reachable: [],
            });
            addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
            return;
          }
        }
        const activatedNow = targetNow.activated;
        units = units.map(item =>
          item.id === targetNow.id
            ? {
                ...item,
                activated: false,
                reactivations: activatedNow
                  ? item.reactivations + 1
                  : item.reactivations,
              }
            : item,
        );
        set({
          pendingReactivation: {
            unitId: targetNow.id,
            player: targetNow.player,
          },
        });
        entries.push(
          `«${targetNow.name}» реактивируется после завершения текущей Активации.`,
        );
      } else if (category === 'sacrifice') {
        const killed = damageUnit(
          { ...state, units, stats },
          target.id,
          target.hp,
        );
        units = killed.units;
        stats = killed.stats;
        entries.push(
          `«${target.name}» принесена в жертву.`,
          ...killed.logs,
        );
        units = units.map(item => {
          if (item.player !== unit.player) return item;
          return item.stateMarkers.includes('panic')
            ? removeStateMarker(item, 'panic')
            : item;
        });
        const current = get();
        const faithDomain =
          unit.faithDomains?.[0] ?? unit.domain ?? 'torgvar';
        const credited = creditFaithMarkers(
          current.faithMarkers,
          current.faithByDomain,
          stats,
          unit.player,
          2,
          faithDomain,
        );
        set({
          faithMarkers: credited.faithMarkers,
          faithByDomain: credited.faithByDomain,
          stats: credited.stats,
        });
        entries.push(
          `Все союзники теряют Маркер «Паника». ${
            unit.player === 'player1' ? 'Игрок 1' : 'Игрок 2'
          } получает 2 Маркера Веры «${DOMAIN_LABEL[faithDomain]}».`,
        );
      } else if (category === 'platform') {
        if (target.onPlatform) {
          const occupied = new Set(
            units
              .filter(item => item.id !== target.id && item.deployed)
              .flatMap(item =>
                unitFootprint(item, state.hexsonCenters).hexes.map(hexKey),
              ),
          );
          const free = hexNeighbors(unit.position).find(hex => {
            if (!inBounds(hex) || occupied.has(hexKey(hex))) return false;
            return !state.units.some(
              item =>
                item.id !== target.id &&
                item.deployed &&
                unitFootprint(item, state.hexsonCenters).hexes.some(
                  cell => hexKey(cell) === hexKey(hex),
                ),
            );
          });
          if (!free) {
            set({ pendingAbilityChoice: null });
            log(
              `«${tile.name}»: рядом с «${unit.name}» нет свободного Гекса для высадки.`,
              'Шаг 6',
            );
            return;
          }
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  deployed: true,
                  onPlatform: false,
                  platformCarrierId: undefined,
                  position: free,
                }
              : item,
          );
          entries.push(
            `«${target.name}» сходит с платформы «${unit.name}» в ${hexKey(free)}.`,
          );
        } else {
          units = units.map(item =>
            item.id === target.id
              ? {
                  ...item,
                  deployed: false,
                  onPlatform: true,
                  platformCarrierId: unit.id,
                  position: { ...unit.position },
                }
              : item,
          );
          entries.push(
            `«${target.name}» поднимается на платформу «${unit.name}».`,
          );
        }
        if (choice.payload?.stage !== 'platformSecond') {
          const remaining = specialActionTargets(
            { ...state, units },
            unit,
            tile,
          ).filter(item => item.id !== target.id);
          if (remaining.length > 0) {
            set({
              units,
              pendingAbilityChoice: {
                ...choice,
                title: `${tile.name}: вторая цель`,
                description:
                  'Можно поднять/высадить ещё одного пехотного союзника или завершить действие.',
                options: [
                  ...remaining.map(item => ({
                    id: item.id,
                    label: `«${item.name}»${
                      item.onPlatform ? ' (на платформе)' : ''
                    }`,
                  })),
                  { id: 'skip', label: 'Завершить действие' },
                ],
                payload: {
                  ...choice.payload,
                  stage: 'platformSecond',
                },
              },
            });
            return;
          }
        }
      } else if (category === 'moveAlly') {
        const ally = target;
        const range = /ПЕСОЧНЫЙ ВИХРЬ/i.test(tile.name)
          ? 3
          : effectiveMovement(ally, terrainAt(state.terrain, ally.position));
        const profile = movementProfile(state, ally);
        const destinations = reachableAnchors(
          ally.position,
          range,
          profile.step,
          profile.isAnchor,
          profile.canPass,
          profile.canStop,
        ).filter(hex => hexKey(hex) !== hexKey(ally.position));
        if (destinations.length === 0) {
          set({ pendingAbilityChoice: null });
          log(`«${tile.name}»: у «${ally.name}» нет доступного места для движения.`, 'Шаг 6');
          return;
        }
        set({
          pendingAbilityChoice: {
            ...choice,
            title: `${tile.name}: выберите Гекс для «${ally.name}»`,
            description: 'Доступные окончания движения подсвечены в списке.',
            options: destinations.map(hex => ({
              id: hexKey(hex),
              label: `${hex.q},${hex.r}`,
            })),
            payload: {
              ...choice.payload,
              stage: 'moveAllyDestination',
              allyId: ally.id,
            },
          },
        });
        return;
      } else {
        const markers = specialCleanseMarkers(tile);
        let next = target;
        const removed: StateMarker[] = [];
        for (const marker of markers) {
          if (!next.stateMarkers.includes(marker)) continue;
          next = removeStateMarker(next, marker);
          removed.push(marker);
        }
        units = units.map(item => (item.id === target.id ? next : item));
        entries.push(
          removed.length > 0
            ? `«${unit.name}» — «${tile.name}»: с «${target.name}» сняты Маркеры ${removed
                .map(marker => `«${STATE_MARKER_LABEL[marker]}»`)
                .join(', ')}.`
            : `«${unit.name}» — «${tile.name}»: у «${target.name}» нет подходящих Маркеров.`,
        );
      }
      const actor = units.find(item => item.id === unit.id) ?? unit;
      units = units.map(item =>
        item.id === unit.id
          ? {
              ...actor,
              timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
            }
          : item,
      );
      set({
        units,
        activation: state.activation
          ? {
              ...state.activation,
              usage: {
                actionIds: [...state.activation.usage.actionIds, tile.id],
                attackUsed: state.activation.usage.attackUsed,
                timeSpent: state.activation.usage.timeSpent + tile.timeCost,
              },
              selectedActionId: null,
              selectedTargetId: null,
              targetIds: [],
              reachable: [],
            }
          : null,
        reachable: [],
        pendingAbilityChoice: null,
      });
      addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
      return;
    }
    if (choice.id === 'breath') {
      const level = Number(choice.payload?.level ?? 1);
      if (level >= 2 && unit.hp <= 1) {
        set({ pendingAbilityChoice: null });
        log('«Дыхание Бездны» Ур.2 нельзя применить при 1 Жизни.', 'Фаза IV');
        return;
      }
      set({
        units: state.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                movementBonus: (item.movementBonus ?? 0) + 1,
                runBonus: (item.runBonus ?? 0) + 1,
                meleeMasteryBonusUntilActivation:
                  (item.meleeMasteryBonusUntilActivation ?? 0) + 1,
                meleeAttackBonusUntilActivation:
                  (item.meleeAttackBonusUntilActivation ?? 0) +
                  (level >= 2 ? 1 : 0),
                forcedMeleeUntilActivation: meleeAttackAvailable(state, item),
                breathOfAbyssUsed: true,
                hp: level >= 2 ? Math.max(1, item.hp - 1) : item.hp,
              }
            : item,
        ),
        pendingAbilityChoice: null,
      });
      log(
        `«Дыхание Бездны» Ур.${level}: «${unit.name}» получает +1 Шаг/Бег, +1 Мастерство${
          level >= 2 ? ', +1 Атаку и −1 Жизнь' : ''
        }.`,
        'Фаза IV',
      );
      return;
    }
    if (choice.id === 'hadir') {
      if (optionId === 'cancel') {
        const groupId = String(choice.payload?.groupId ?? '');
        const level = Number(choice.payload?.level ?? 1);
        set({
          units: state.units.map(item => {
            if (groupId && item.temporaryActivationGroupId === groupId) {
              return {
                ...item,
                temporaryActivationGroupId: undefined,
                hadirControlAttack: Math.max(
                  0,
                  (item.hadirControlAttack ?? 0) - (level >= 3 ? 1 : 0),
                ),
                hadirControlMastery: Math.max(
                  0,
                  (item.hadirControlMastery ?? 0) - (level >= 1 ? 1 : 0),
                ),
                hadirControlAgility: Math.max(
                  0,
                  (item.hadirControlAgility ?? 0) - (level >= 2 ? 1 : 0),
                ),
              };
            }
            return item;
          }),
          pendingActivationGroupId: null,
          pendingAbilityChoice: null,
        });
        log('«Хадир-айн»: совместная активация отменена.', 'Фаза IV');
        return;
      }
      const isManipulator = optionId === unit.id;
      set({
        units: state.units.map(item => {
          if (item.id === unit.id && isManipulator) {
            return {
              ...item,
              timeMarkers: Math.max(0, item.timeMarkers - 1),
            };
          }
          if (item.id === optionId) {
            return { ...item, reserveActivationPenalty: true };
          }
          return item;
        }),
        pendingAbilityChoice: null,
      });
      log(
        `«Хадир-айн»: «${state.units.find(item => item.id === optionId)?.name ?? unit.name}» теряет 1 Маркер Времени.`,
        'Фаза IV',
      );
      return;
    }
    if (choice.id === 'delivery') {
      const [slug, pointsText] = optionId.split(':');
      const points = Number(pointsText);
      if (!slug || !Number.isFinite(points)) {
        set({ pendingAbilityChoice: null });
        return;
      }
      if ((state.crystals[choice.player] ?? 0) < points) {
        log('«Срочная доставка»: не хватает Кристаллов Эфира.', 'Фаза IV');
        return;
      }
      const entry = EQUIPMENT_CATALOG.find(item => item.slug === slug);
      const itemName = entry?.name ??
        choice.options.find(option => option.id === optionId)?.label
          .replace(/\s*\([^)]*\)\s*$/, '') ??
        slug;
      let next: Unit = {
        ...unit,
        equipment: [
          ...(unit.equipment ?? []),
          {
            slug,
            name: itemName,
            points,
            discarded: false,
          },
        ],
      };
      const action = equipmentActionForSlug(slug);
      if (action && !next.attackTiles.some(tile => tile.id === action.id)) {
        next = {
          ...next,
          attackTiles: [...next.attackTiles, { ...action }],
        };
      }
      const modifier = equipmentModifierForSlug(slug);
      if (modifier) {
        const extraHp = modifier.maxHp ?? 0;
        const maxHp = next.maxHp + extraHp;
        next = {
          ...next,
          maxHp,
          hp: Math.min(maxHp, next.hp + extraHp),
          movement: Math.max(1, next.movement + (modifier.movement ?? 0)),
          runMovement:
            next.runMovement !== undefined
              ? Math.max(
                  1,
                  next.runMovement + (modifier.movement ?? 0),
                )
              : next.runMovement,
          defensePool: {
            ...next.defensePool,
            defense: Math.max(
              0,
              next.defensePool.defense + (modifier.defense ?? 0),
            ),
          },
          keywords: [
            ...new Set([
              ...(next.keywords ?? []),
              ...(modifier.keywords ?? []),
            ]),
          ],
          equipmentBonuses: mergeEquipmentBonusesFor(
            next.equipmentBonuses ?? {},
            modifier.bonuses ?? {},
          ),
        };
      }
      set({
        crystals: {
          ...state.crystals,
          [choice.player]: state.crystals[choice.player] - points,
        },
        units: state.units.map(item =>
          item.id === unit.id ? next : item,
        ),
        pendingAbilityChoice: null,
      });
      log(
        `«Срочная доставка»: «${unit.name}» получает снаряжение «${itemName}» за ${points} Эфира.`,
        'Фаза IV',
      );
      return;
    }
    if (choice.id === 'breakthrough') {
      const stage = choice.payload?.stage;
      if (stage === 'destination') {
        const moveUnitId = String(choice.payload?.moveUnitId ?? '');
        const target = state.units.find(item => item.id === moveUnitId);
        if (!target || !choice.options.some(option => option.id === optionId)) {
          set({ pendingAbilityChoice: null });
          return;
        }
        const [q, r] = optionId.split(',').map(Number);
        const moved = state.units.map(item =>
          item.id === target.id
            ? { ...item, position: { q, r } }
            : item,
        );
        const used = Number(choice.payload?.used ?? 0) + 1;
        const candidateIds = choice.payload?.candidates;
        const candidates = Array.isArray(candidateIds)
          ? (candidateIds as string[]).filter(id => id !== target.id)
          : [];
        const remaining = moved.filter(item => candidates.includes(item.id));
        if (used < 2 && remaining.length > 0) {
          set({
            units: moved,
            pendingAbilityChoice: {
              ...choice,
              unitId: remaining[0]!.id,
              player: remaining[0]!.player,
              title: 'Мастер Прорыва',
              description:
                'Можно переместить ещё одну пехотную миниатюру на дистанцию Шага. Выберите миниатюру.',
              options: [
                ...remaining.map(unit => ({
                  id: unit.id,
                  label: `«${unit.name}»`,
                  detail: `${playerTitle(unit.player)} · Шаг ${unit.movement}`,
                })),
                { id: 'skip', label: 'Оставить остальных на месте' },
              ],
              payload: {
                stage: 'unit',
                used,
                candidates: remaining.map(unit => unit.id),
              },
            },
          });
        } else {
          set({ units: moved, pendingAbilityChoice: null });
        }
        log(
          `«Мастер Прорыва»: «${target.name}» перемещается в ${optionId}.`,
          'Шаг 3',
        );
        return;
      }

      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        set({ pendingAbilityChoice: null });
        return;
      }
      const profile = movementProfile(state, target);
      const distance = effectiveMovement(
        target,
        terrainAt(state.terrain, target.position),
      );
      const occupied = occupiedHexKeys(
        deployedUnits(state.units).filter(item => item.id !== target.id),
        state.hexsonCenters,
      );
      const destinations = reachableAnchors(
        target.position,
        distance,
        profile.step,
        profile.isAnchor,
        profile.canPass,
        profile.canStop,
      )
        .filter(anchor => hexKey(anchor) !== hexKey(target.position))
        .filter(anchor => {
          const footprint = footprintAt(
            target,
            anchor,
            state.hexsonCenters,
          );
          return (
            footprint.hexes.every(inBounds) &&
            !footprint.hexes.some(cell => isCoverCell(state.terrain, cell)) &&
            !footprint.hexes.some(cell => occupied.has(hexKey(cell)))
          );
        });
      const candidateIds = choice.payload?.candidates;
      const candidates = Array.isArray(candidateIds)
        ? (candidateIds as string[]).filter(id => id !== target.id)
        : [];
      if (destinations.length === 0) {
        log(
          `«Мастер Прорыва»: у «${target.name}» нет свободного Гекса для Шага.`,
          'Шаг 3',
        );
        const remaining = state.units.filter(item => candidates.includes(item.id));
        if (remaining.length > 0) {
          set({
            pendingAbilityChoice: {
              ...choice,
              unitId: remaining[0]!.id,
              player: remaining[0]!.player,
              description: 'Выберите следующую пехотную миниатюру.',
              options: [
                ...remaining.map(unit => ({
                  id: unit.id,
                  label: `«${unit.name}»`,
                  detail: `${playerTitle(unit.player)} · Шаг ${unit.movement}`,
                })),
                { id: 'skip', label: 'Оставить остальных на месте' },
              ],
              payload: {
                stage: 'unit',
                used: Number(choice.payload?.used ?? 0),
                candidates: remaining.map(unit => unit.id),
              },
            },
          });
        } else {
          set({ pendingAbilityChoice: null });
        }
        return;
      }
      set({
        pendingAbilityChoice: {
          ...choice,
          unitId: target.id,
          player: target.player,
          title: 'Мастер Прорыва: гекс',
          description: `Выберите, куда переместится «${target.name}» на дистанцию Шага.`,
          options: [
            ...destinations.map(hex => ({
              id: hexKey(hex),
              label: `Гекс ${hex.q},${hex.r}`,
            })),
            { id: 'skip', label: 'Оставить остальных на месте' },
          ],
          payload: {
            stage: 'destination',
            used: Number(choice.payload?.used ?? 0),
            candidates,
            moveUnitId: target.id,
          },
        },
      });
      return;
    }
    set({ pendingAbilityChoice: null });
  },

  toggleOverload: () => {
    const state = get();
    const activation = state.activation;
    if (!activation) return;
    const unit = state.units.find(item => item.id === activation.unitId);
    const profile = unit ? overloadProfile(unit) : null;
    if (!unit || !profile) {
      log('«Перегрузка» недоступна этой миниатюре.', 'Снаряжение');
      return;
    }
    if (activation.overload) {
      set({ activation: { ...activation, overload: false } });
      log('«Перегрузка» отменена.', 'Шаг 5');
      return;
    }
    const domain = unit.domain ?? 'otraaks';
    if (
      profile.faithCost > 0 &&
      (state.faithByDomain[unit.player][domain] ?? 0) < profile.faithCost
    ) {
      log(
        `«Перегрузка»: нужно ${profile.faithCost} Маркера Веры домена ${domain}.`,
        'Снаряжение',
      );
      return;
    }
    set({
      activation: { ...activation, overload: true },
      faithByDomain:
        profile.faithCost > 0
          ? {
              ...state.faithByDomain,
              [unit.player]: {
                ...state.faithByDomain[unit.player],
                [domain]:
                  state.faithByDomain[unit.player][domain] - profile.faithCost,
              },
            }
          : state.faithByDomain,
    });
    log('«Перегрузка» объявлена для следующей Атаки Ближнего Боя.', 'Шаг 5');
  },

  selectAction: actionId => {
    const state = get();
    if (state.pendingStep11) {
      log('Сначала завершите окно Шага 11.', 'Шаг 11');
      return;
    }
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return;
    }
    if (state.ethereal.context && !state.ethereal.copyActivation) {
      log('Сначала разрешите Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    if (state.pendingWhirlwindDomain) {
      log('Сначала выберите домен для взаимодействия с Вихрем.', 'Эфирный Вихрь');
      return;
    }
    if (state.pendingFaithAction) {
      log('Сначала разрешите «Печать Искоренения Ереси».', 'Снаряжение');
      return;
    }
    if (state.pendingSealFaith) {
      log('Сначала выберите домен для «Печати Истовой Веры».', 'Снаряжение');
      return;
    }
    if (state.pendingPotion) {
      log('Сначала подтвердите применение «Зелья Чистоты».', 'Снаряжение');
      return;
    }
    if (state.pendingLifeConduit) {
      log('Сначала разрешите передачу Жизни Проводником.', 'Снаряжение');
      return;
    }
    if (state.pendingDeathConduit) {
      log('Сначала выберите цель «Проводника Смерти».', 'Снаряжение');
      return;
    }
    if (state.pendingSmokeCharge) {
      log('Сначала разместите «Дымовой заряд».', 'Шаг 11');
      return;
    }
    if (state.pendingForetell) {
      log('Сначала разрешите «Предсказать».', 'Карты Богов');
      return;
    }
    if (state.pendingSpoilage) {
      log('Сначала разрешите «Порчу».', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (state.pendingAbilityChoice) {
      log(
        `Сначала разрешите выбор «${state.pendingAbilityChoice.title}».`,
        'Фаза IV',
      );
      return;
    }
    if (state.pendingSurface) {
      log('Сначала выберите место Выхода на поверхность.', 'Снаряжение');
      return;
    }
    if (
      state.pendingActionRoll &&
      state.pendingActionRoll.actionId !== actionId
    ) {
      log('Сначала завершите текущий бросок действия.', 'Шаг 6');
      return;
    }
    const activation = state.activation;
    if (!activation) {
      log('Сначала выберите миниатюру для Активации.', 'Фаза IV');
      return;
    }
    if (activation.forcedAction) {
      log('Сначала завершите вынужденную атаку «Безумия».', 'Карты Богов');
      return;
    }

    const unit = state.units.find(item => item.id === activation.unitId);
    if (!unit) return;

    const sealActionKey = `${activation.unitId}:${actionId}`;
    const resumingSeal = state.sealResumeKey === sealActionKey;
    if (resumingSeal) set({ sealResumeKey: null });

    const terrain = terrainAt(state.terrain, unit.position);
    const tile = actionById(unit, actionId, terrain);
    if (!tile) {
      log(`Действие «${actionId}» недоступно этой миниатюре.`, 'Шаг 5');
      return;
    }
    if (tile.kind === 'untangle') {
      if (unit.timeMarkers < tile.timeCost) {
        log('«Распутаться»: не хватает Маркеров Времени.', 'Шаг 5');
        return;
      }
      let targetUnit = unit;
      if (!unit.statuses.includes('entangled')) {
        const candidates = entangledAlliesInRange(state, unit, tile.range);
        if (candidates.length === 0) {
          log(
            '«Распутаться»: рядом нет союзника со статусом «Опутан».',
            'Шаг 5',
          );
          return;
        }
        targetUnit = [...candidates].sort(
          (a, b) =>
            unitDistance(unit, a, state.hexsonCenters) -
            unitDistance(unit, b, state.hexsonCenters),
        )[0]!;
      }
      const cleared = (item: Unit): Unit => ({
        ...item,
        statuses: item.statuses.filter(status => status !== 'entangled'),
      });
      const units = state.units.map(item => {
        if (item.id === unit.id) {
          return {
            ...cleared(item),
            timeMarkers: Math.max(0, item.timeMarkers - tile.timeCost),
          };
        }
        if (item.id === targetUnit.id) return cleared(item);
        return item;
      });
      set({
        units,
        activation: activation
          ? {
              ...activation,
              usage: {
                actionIds: [...activation.usage.actionIds, tile.id],
                attackUsed: activation.usage.attackUsed,
                timeSpent: activation.usage.timeSpent + tile.timeCost,
              },
              selectedActionId: null,
              reachable: [],
              targetIds: [],
              selectedTargetId: null,
            }
          : null,
      });
      log(
        targetUnit.id === unit.id
          ? `Шаг 6: «${unit.name}» распутывается: статус «Опутан» снят за ${tile.timeCost} Маркера Времени.`
          : `Шаг 6: «${unit.name}» распутывает «${targetUnit.name}»: статус «Опутан» снят за ${tile.timeCost} Маркера Времени.`,
        'Шаг 6',
      );
      return;
    }
    if (
      unit.airborne &&
      !/УДАР\s+С\s+НЕБЕС/i.test(tile.name)
    ) {
      log(
        `«${unit.name}» в небе: первым действием должен быть «Удар с Небес».`,
        'Шаг 5',
      );
      return;
    }
    if (tile.kind === 'special') {
      const category = specialActionCategory(tile);
      const targets = category ? specialActionTargets(state, unit, tile) : [];
      if (category === 'flight') {
        const units = state.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                airborne: true,
                airborneOrigin: { ...item.position },
                deployed: false,
                reserve: false,
              }
            : item,
        );
        const actor = units.find(item => item.id === unit.id) ?? unit;
        set({
          units: units.map(item =>
            item.id === unit.id
              ? {
                  ...actor,
                  timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
                }
              : item,
          ),
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          reachable: [],
        });
        log(
          `«${tile.name}»: «${unit.name}» уходит с поля; в следующую Активацию первым действием будет «Удар с Небес».`,
          'Шаг 6',
        );
        return;
      }
      if (category === 'airdrop') {
        const origin = unit.airborneOrigin ?? unit.position;
        const originCenter = hexsonOf(origin, state.hexsonCenters);
        const occupied = new Set(
          deployedUnits(state.units)
            .filter(item => item.id !== unit.id)
            .flatMap(item => unitFootprint(item, state.hexsonCenters).hexes)
            .map(hexKey),
        );
        const options = state.grid.filter(hex => {
          if (occupied.has(hexKey(hex))) return false;
          const center = hexsonOf(hex, state.hexsonCenters);
          return hexsonDistance(originCenter, center) <= 2;
        });
        if (options.length === 0) {
          log(`«${tile.name}»: нет свободного места для приземления.`, 'Шаг 6');
          return;
        }
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: unit.id,
            player: unit.player,
            title: tile.name,
            description: 'Выберите Гекс приземления в пределах 2 Гексонов от места взлёта.',
            options: options.map(hex => ({
              id: hexKey(hex),
              label: `${hex.q},${hex.r}`,
            })),
            payload: { actionId: tile.id, category },
          },
        });
        return;
      }
      if (category === 'whirlwind') {
        if (state.whirlwinds.length === 0) {
          log(`«${tile.name}»: на поле нет Эфирных Вихрей.`, 'Шаг 6');
          return;
        }
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: unit.id,
            player: unit.player,
            title: tile.name,
            description: 'Выберите Эфирный Вихрь, который совершит движение.',
            options: state.whirlwinds.map(whirlwind => ({
              id: whirlwind.id,
              label: `Вихрь ${hexKey(whirlwind.position)}`,
              detail: `Эфир: ${whirlwind.etherCrystals}`,
            })),
            payload: { actionId: tile.id, category },
          },
        });
        return;
      }
      if (category === 'telekinesis') {
        const carried = state.scenarioMarkers.find(
          marker => marker.carrierUnitId === unit.id,
        );
        if (carried) {
          const options: Array<{ id: string; label: string }> = [];
          for (const hex of state.grid) {
            if (hexDistance(unit.position, hex) > tile.range) continue;
            if (
              state.units.some(
                item =>
                  item.deployed &&
                  unitFootprint(item, state.hexsonCenters).hexes.some(
                    cell => hexKey(cell) === hexKey(hex),
                  ),
              ) ||
              state.scenarioMarkers.some(
                marker =>
                  markerOnField(marker) &&
                  hexKey(marker.position) === hexKey(hex),
              )
            ) {
              continue;
            }
            options.push({
              id: `place:${hex.q},${hex.r}`,
              label: `Положить в ${hex.q},${hex.r}`,
            });
          }
          for (const ally of deployedUnits(state.units)) {
            if (
              ally.player !== unit.player ||
              ally.id === unit.id ||
              unitDistance(unit, ally, state.hexsonCenters) > tile.range ||
              state.scenarioMarkers.some(marker =>
                markerCarrierBusy(marker, ally.id),
              ) ||
              !ally.attackTiles.some(
                item =>
                  item.kind === 'takeItem' || /ТЕЛЕКИНЕЗ/i.test(item.name),
              )
            ) {
              continue;
            }
            options.push({
              id: `give:${ally.id}`,
              label: `Передать «${ally.name}»`,
            });
          }
          if (options.length === 0) {
            log(`«${tile.name}»: некуда положить или передать Маркер.`, 'Шаг 6');
            return;
          }
          set({
            pendingAbilityChoice: {
              id: 'specialAction',
              unitId: unit.id,
              player: unit.player,
              title: tile.name,
              description: `«${unit.name}» несёт Маркер. Положите его или передайте союзнику.`,
              options,
              payload: { actionId: tile.id, category },
            },
          });
          return;
        }
        const markers = state.scenarioMarkers.filter(marker => {
          if (marker.kind === 'undead' || !markerOnField(marker)) return false;
          if (marker.carrierUnitId) {
            const carrier = state.units.find(
              item => item.id === marker.carrierUnitId,
            );
            return Boolean(
              carrier &&
                carrier.player === unit.player &&
                unitDistance(unit, carrier, state.hexsonCenters) <= tile.range,
            );
          }
          if (marker.kind === 'common') {
            return hexDistance(unit.position, marker.position) <= tile.range;
          }
          if (
            marker.kind === 'bound' &&
            marker.homeOwner &&
            marker.homeOwner !== unit.player
          ) {
            return false;
          }
          return hexDistance(unit.position, marker.position) <= tile.range;
        });
        if (markers.length === 0) {
          log(`«${tile.name}»: в пределах дистанции нет Маркеров.`, 'Шаг 6');
          return;
        }
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: unit.id,
            player: unit.player,
            title: tile.name,
            description: 'Выберите Маркер, который нужно взять.',
            options: markers.map(marker => ({
              id: `take:${marker.id}`,
              label: marker.artifactId
                ? `Маркер: ${marker.artifactId}`
                : `Маркер сценария (${hexKey(marker.position)})`,
            })),
            payload: { actionId: tile.id, category },
          },
        });
        return;
      }
      if (category === 'panicHex') {
        const hexes = new Map<string, HexCoord>();
        for (const enemy of deployedUnits(state.units)) {
          if (
            enemy.player === unit.player ||
            enemy.dead ||
            enemy.hp <= 0 ||
            unitDistance(unit, enemy, state.hexsonCenters) > tile.range
          ) {
            continue;
          }
          hexes.set(hexKey(unitFootprint(enemy, state.hexsonCenters).anchor), unitFootprint(enemy, state.hexsonCenters).anchor);
        }
        if (hexes.size === 0) {
          log(`«${tile.name}»: в пределах дистанции нет врагов.`, 'Шаг 6');
          return;
        }
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: unit.id,
            player: unit.player,
            title: tile.name,
            description: 'Выберите Гекс, в котором враги проходят Тест на Панику.',
            options: [...hexes.entries()].map(([key]) => ({
              id: key,
              label: `Гекс ${key}`,
            })),
            payload: { actionId: tile.id, category },
          },
        });
        return;
      }
      if (category === 'blind' || category === 'panic') {
        let units = state.units;
        let stats = state.stats;
        const entries: string[] = [];
        const radius =
          category === 'blind'
            ? Math.max(1, tile.range)
            : specialActionRadius(tile, 1);
        const affectedEnemies = deployedUnits(units).filter(
          enemy =>
            enemy.player !== unit.player &&
            !enemy.dead &&
            enemy.hp > 0 &&
            unitDistance(unit, enemy, state.hexsonCenters) <= radius &&
            (category !== 'blind' ||
              [...(enemy.keywords ?? []), enemy.name].some(keyword =>
                /ЖИВОЙ/i.test(keyword),
              )),
        );
        for (const enemy of affectedEnemies) {
          const current = units.find(item => item.id === enemy.id);
          if (!current || current.hp <= 0 || current.dead) continue;
          if (category === 'blind') {
            const applied = gainStatus(current, 'blinded');
            if (applied.unit.statuses.includes('blinded')) {
              units = units.map(item =>
                item.id === enemy.id ? applied.unit : item,
              );
              entries.push(`«${current.name}» получает статус «Ослеплён».`);
            }
            continue;
          }
          if (isPanicImmuneWithAura(current, units, state.hexsonCenters)) {
            entries.push(
              `«${current.name}»: Тест на Панику автоматически пройден.`,
            );
            continue;
          }
          const dice = rollPool({
            attack: 0,
            agility: 0,
            mastery: 0,
            defense: panicDefenseDice(current, units, state.hexsonCenters),
          });
          if (countAnySuccess(dice) > 0) {
            entries.push(
              `«${current.name}»: Тест на Панику → ${describeDice(dice)} — пройден.`,
            );
            continue;
          }
          const hadPanic = current.stateMarkers.includes('panic');
          const applied = addStateMarker(current, 'panic');
          units = units.map(item =>
            item.id === enemy.id ? applied.unit : item,
          );
          entries.push(
            `«${current.name}»: Тест на Панику → ${describeDice(dice)} — провален, Маркер «Паника».`,
          );
          if (hadPanic) {
            const damaged = damageUnit(
              { ...state, units, stats },
              enemy.id,
              1,
            );
            units = damaged.units;
            stats = damaged.stats;
            entries.push(...damaged.logs);
          }
        }
        const cleanseAllies =
          category === 'panic' &&
          /МЕССА РАЗРУШЕНИЯ|ОЧИЩАЮЩИЙ СВЕТ/i.test(tile.name);
        if (cleanseAllies) {
          const markersToClear = /ОЧИЩАЮЩИЙ СВЕТ/i.test(tile.name)
            ? ([
                'burning',
                'slowed',
                'poisoned',
                'stunned',
                'bleeding',
                'panic',
                'discharged',
              ] as StateMarker[])
            : (['panic', 'stunned'] as StateMarker[]);
          for (const ally of deployedUnits(units)) {
            if (
              ally.player !== unit.player ||
              unitDistance(unit, ally, state.hexsonCenters) > radius
            ) {
              continue;
            }
            let next = ally;
            const removed: StateMarker[] = [];
            for (const marker of markersToClear) {
              if (!next.stateMarkers.includes(marker)) continue;
              next = removeStateMarker(next, marker);
              removed.push(marker);
            }
            if (removed.length > 0) {
              units = units.map(item => (item.id === ally.id ? next : item));
              entries.push(
                `«${ally.name}» теряет Маркеры: ${removed
                  .map(marker => `«${STATE_MARKER_LABEL[marker]}»`)
                  .join(', ')}.`,
              );
            }
          }
        }
        const actor = units.find(item => item.id === unit.id) ?? unit;
        units = units.map(item =>
          item.id === unit.id
            ? {
                ...actor,
                timeMarkers: Math.max(0, actor.timeMarkers - tile.timeCost),
              }
            : item,
        );
        set({
          units,
          stats,
          activation: state.activation
            ? {
                ...state.activation,
                usage: {
                  actionIds: [...state.activation.usage.actionIds, tile.id],
                  attackUsed: state.activation.usage.attackUsed,
                  timeSpent: state.activation.usage.timeSpent + tile.timeCost,
                },
                selectedActionId: null,
                selectedTargetId: null,
                targetIds: [],
                reachable: [],
              }
            : null,
          reachable: [],
        });
        addLogs([
          { text: `${unit.name}: «${tile.name}».`, step: 'Шаг 6' },
          ...entries.map(text => ({ text, step: 'Шаг 6' })),
        ]);
        return;
      }
      if (category && targets.length > 0) {
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: unit.id,
            player: unit.player,
            title: tile.name,
            description:
              tile.description ??
              (category === 'heal'
                ? 'Выберите Союзника для лечения.'
                : 'Выберите Союзника, с которого снять Маркеры.'),
            options: targets.map(target => ({
              id: target.id,
              label: `«${target.name}»`,
              detail: `${target.hp}/${target.maxHp} Жизней${
                target.stateMarkers.length > 0
                  ? ` · ${target.stateMarkers
                      .map(marker => STATE_MARKER_LABEL[marker])
                      .join(', ')}`
                  : ''
              }`,
            })),
            payload: { actionId: tile.id, category },
          },
        });
        log(
          `«${tile.name}»: выберите цель${
            category === 'heal'
              ? ' лечения'
              : category === 'order'
                ? ' для реактивации'
                : ' для снятия маркеров'
          }.`,
          'Шаг 6',
        );
        return;
      }
      log(
        `«${tile.name}» — особое действие карты: выполните его по тексту способности.`,
        'Шаг 5',
      );
      return;
    }
    if (tile.ether && etherActionBlockedByAura(unit, state.units, state.hexsonCenters)) {
      log(
        `«Отрицатель Эфира»: «${unit.name}» не может совершать Эфирные действия рядом с врагом.`,
        'Шаг 5',
      );
      return;
    }
    if (!hasActionFaith(state, unit, tile)) {
      log(
        `«${tile.name}»: нужно ${tile.faithCost?.amount} Маркер(а) Веры «${
          tile.faithCost ? DOMAIN_LABEL[tile.faithCost.domain] : ''
        }».`,
        'Шаг 5',
      );
      return;
    }

    const offerSealForFaithAction = (): boolean => {
      if (resumingSeal) return false;
      const bearers = sealBearersFor(state, unit);
      if (bearers.length === 0) return false;
      const faithCost: Partial<Record<DomainSlug, number>> = tile.faithCost
        ? { [tile.faithCost.domain]: tile.faithCost.amount }
        : {};
      set({
        pendingFaithAction: {
          unitId: unit.id,
          actionId: tile.id,
          player: unit.player,
          unitName: unit.name,
          actionName: tile.name,
          timeCost: tile.timeCost,
          faithCost,
          bearerIds: bearers.map(item => item.id),
        },
      });
      addLogs([
        {
          text: `«${unit.name}» совершает действие за Веру «${tile.name}». Вражеская «Печать Искоренения Ереси» может отменить его эффект.`,
          step: 'Снаряжение',
        },
      ]);
      return true;
    };

    const legality = checkActionLegality(unit, tile, activation.usage);
    if (!legality.allowed) {
      log(legality.reason ?? 'Действие недоступно.', 'Шаг 5');
      return;
    }
    if (unit.underground && tile.kind !== 'surface') {
      log(
        `«${unit.name}» находится под землёй: первым действием должна быть «Выйти на поверхность».`,
        'Снаряжение',
      );
      return;
    }
    if (tile.kind === 'concentrate' && battleMadnessForced(state, unit)) {
      const afterConcentration: Unit = {
        ...unit,
        timeMarkers: unit.timeMarkers - tile.timeCost,
      };
      if (!meleeAttackAvailable(state, afterConcentration)) {
        log(
          `«Боевое Безумие»: после Концентрации у «${unit.name}» не останется Маркеров Времени на обязательную Атаку Ближнего Боя.`,
          'Снаряжение',
        );
        return;
      }
    }
    if (
      tile.kind !== 'concentrate' &&
      tile.kind !== 'meleeAttack' &&
      tile.kind !== 'counterAttack' &&
      !tile.reaction &&
      battleMadnessForced(state, unit)
    ) {
      log(
        `«Боевое Безумие»: «${unit.name}» обязана потратить Маркер Времени на Атаку Ближнего Боя — сначала атакуйте или объявите Концентрацию.`,
        'Снаряжение',
      );
      return;
    }
    if (!isAttackAction(tile)) {
      const remainingSelections = state.selectionStack.filter(
        request =>
          request.payload?.purpose !== 'attackTarget' &&
          request.payload?.purpose !== 'moveDestination',
      );
      if (remainingSelections.length !== state.selectionStack.length) {
        set({ selectionStack: remainingSelections });
      }
    }

    // Связан в Ближнем Бою: заявление любого действия, кроме Атаки или
    // Концентрации, провоцирует Свободные Атаки до его отыгрыша. Полёт-2
    // освобождает только от Свободных Атак при перелёте, а не от этого правила.
    const engaged =
      !unit.underground &&
      adjacentEnemies(state, unit).length > 0;
    if (
      (tile.kind === 'step' || tile.kind === 'run') &&
      adjacentEnemies(state, unit).filter(enemy =>
        hasKeyword(enemy, 'ШТАЛЬХУНД'),
      ).length >= 2
    ) {
      log(
        `«Мёртвая Хватка»: «${unit.name}» связан двумя Штальхундами и не может совершать Шаг или Бег.`,
        'Шаг 5',
      );
      return;
    }
    if (
      (tile.kind === 'step' || tile.kind === 'run') &&
      (unit.size === 'infantry' || unit.size === 'largeInfantry') &&
      adjacentEnemies(state, unit).some(enemy =>
        hasAbility(enemy, 'УДУШАЮЩИЕ ОБЪЯТЬЯ'),
      )
    ) {
      log(
        `«Удушающие Объятья»: «${unit.name}» не может совершать Шаг или Бег рядом с врагом.`,
        'Шаг 5',
      );
      return;
    }
    if (
      engaged &&
      hasAbility(unit, 'ФАНАТИК') &&
      (tile.kind === 'step' || tile.kind === 'run')
    ) {
      log(
        `«${unit.name}» — Фанатик: нельзя заявлять Движение, пока она связана в Ближнем Бою.`,
        'Шаг 5',
      );
      return;
    }
    if (
      engaged &&
      !resumingSeal &&
      !isAttackAction(tile) &&
      tile.kind !== 'concentrate'
    ) {
      const outcome = performFreeAttacks(
        state,
        unit.id,
        unit.id,
        `заявлено «${tile.name}»`,
      );
      if (outcome.logs.length > 0) {
        set({
          units: outcome.units,
          stats: outcome.stats,
          faithMarkers: outcome.faithMarkers,
          faithByDomain: outcome.faithByDomain,
        });
        addLogs(outcome.logs.map(text => ({ text, step: 'Свободная Атака' })));
        const after = get().units.find(item => item.id === unit.id);
        if (!after || isUnitDead(after)) {
          set({ activation: null, activeUnitId: null, reachable: [] });
          addLogs([
            {
              text: after?.pendingDeathSave
                ? `«${unit.name}» остаётся с 0 Жизней: открыто окно спасения от смерти.`
                : `«${unit.name}» погибает от Свободных Атак.`,
              step: 'Свободная Атака',
            },
          ]);
          if (isSideWiped(get().units)) get().finishMatch();
          return;
        }
        log(
          `Свободные Атаки отыграны. Заявите «${tile.name}» повторно, чтобы продолжить.`,
          'Шаг 6',
        );
        return;
      }
    }

    if (tile.kind === 'burrow') {
      if (unit.stateMarkers.length > 0) {
        log(
          '«Уйти под землю»: нельзя совершать с Маркерами Состояний.',
          'Снаряжение',
        );
        return;
      }
      const compositeTail = state.units.find(
        item =>
          item.compositeRole === 'tail' &&
          item.compositeGroupId === unit.compositeGroupId &&
          !item.dead,
      );
      const units = state.units.map(item => {
        if (item.id === unit.id) {
          return {
            ...item,
            underground: true,
            burrowOrigin: item.position,
            burrowOriginOrientation: item.orientation,
          };
        }
        // Хвост Составной миниатюры появляется вместо ушедшей под землю
        // Головы и занимает её Гексон.
        if (compositeTail && item.id === compositeTail.id) {
          return {
            ...item,
            deployed: true,
            reserve: false,
            position: unit.position,
            orientation: unit.orientation,
            hp: unit.hp,
            maxHp: unit.maxHp,
            dead: unit.dead,
          };
        }
        // «Походное Снаряжение» остаётся на поле, даже если носитель ушёл
        // под землю; связь с носителем снимается.
        if (item.isItem && item.boundToUnitId === unit.id) {
          return { ...item, boundToUnitId: null };
        }
        return item;
      });
      // Маркеры любого типа остаются на поле. Переносимый маркер лежит в
      // исходном Гексе, Связанный Маркер и Пленник — на своих смежных Гексах.
      const scenarioMarkers = state.scenarioMarkers.map(marker =>
        marker.carrierUnitId !== unit.id
          ? marker
          : {
              ...marker,
              carrierUnitId: null,
              owner: marker.kind === 'bound' ? marker.homeOwner ?? null : null,
              ...(marker.kind === 'portable'
                ? { position: unit.position }
                : {}),
            },
      );
      const releasedMarkers = state.scenarioMarkers.filter(
        marker => marker.carrierUnitId === unit.id,
      ).length;
      const releasedItems = state.units.filter(
        item => item.isItem && item.boundToUnitId === unit.id,
      ).length;
      const lindwurm = hasLindwurmBody(unit);
      const withTail =
        lindwurm && !compositeTail
          ? [
              ...scenarioMarkers.filter(
                marker => marker.id !== `lindwurm-tail-${unit.id}`,
              ),
              {
                id: `lindwurm-tail-${unit.id}`,
                kind: 'lindwurmTail' as const,
                position: unit.position,
                owner: unit.player,
                carrierUnitId: null,
                revealed: true,
              },
            ]
          : scenarioMarkers;
      set({
        units,
        scenarioMarkers: withTail,
      });
      log(
        `«${unit.name}» уходит под землю (${hexKey(unit.position)}). Активация завершается; первым действием следующей Активации будет «Выйти на поверхность».` +
          (compositeTail || lindwurm
            ? ' На поле остаётся Хвост Линдвурма.'
            : '') +
          (releasedMarkers > 0 || releasedItems > 0
            ? ' Маркеры и походное снаряжение остаются на поле.'
            : ''),
        'Снаряжение',
      );
      recordJournalEvent({
        type: 'action',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        action: journalActionRef(tile),
        data: {
          action: 'burrow',
          position: unit.position,
          lindwurmTail: Boolean(lindwurm),
          releasedMarkers,
          releasedItems,
        },
      });
      get().finishActivation();
      return;
    }

    if (tile.kind === 'surface') {
      if (!unit.underground || !unit.burrowOrigin) {
        log(
          '«Выйти на поверхность»: миниатюра не находится под землёй.',
          'Снаряжение',
        );
        return;
      }
      const tailOnField = state.units.find(
        item =>
          item.compositeRole === 'tail' &&
          item.compositeGroupId === unit.compositeGroupId &&
          item.deployed &&
          !item.dead,
      );
      if (tailOnField && !state.tailSweepSkip) {
        set({
          pendingAbilityChoice: {
            id: 'specialAction',
            unitId: tailOnField.id,
            player: unit.player,
            title: '«Взмах Хвоста»',
            description:
              'Хвост покидает Гексон. Провести Круговую атаку: 2 Кубика Атаки + 1 Мастерство, 3 урона, яд?',
            options: [
              { id: 'perform', label: 'Провести «Взмах Хвоста»' },
              { id: 'skip', label: 'Пропустить' },
            ],
            payload: { category: 'tailSweep', tailId: tailOnField.id },
          },
        });
        return;
      }
      if (state.tailSweepSkip) set({ tailSweepSkip: false });
      const lindwurm = hasLindwurmBody(unit);
      const tail = state.scenarioMarkers.find(
        marker =>
          marker.id === `lindwurm-tail-${unit.id}` &&
          marker.kind === 'lindwurmTail',
      );
      const compositeTail = state.units.find(
        item =>
          item.compositeRole === 'tail' &&
          item.compositeGroupId === unit.compositeGroupId &&
          item.deployed &&
          !item.dead,
      );
      const origin = tail?.position ?? compositeTail?.position ?? unit.burrowOrigin;
      const originCenter = hexsonOf(origin, state.hexsonCenters);
      const occupied = occupiedHexKeys(
        deployedUnits(state.units),
        state.hexsonCenters,
      );
      const orientation = unit.burrowOriginOrientation ?? unit.orientation;
      const options = state.grid.filter(hex => {
        if (
          hexsonDistance(hexsonOf(hex, state.hexsonCenters), originCenter) >
          tile.range
        ) {
          return false;
        }
        const footprint = footprintAt(
          unit,
          hex,
          state.hexsonCenters,
          orientation,
        );
        // Большая и Огромная занимают Гексоны: их якорь — центр Гексона,
        // поэтому клики по отдельным Гексам «цветка» не создают варианты.
        if (
          isHexsonMover(unit.size) &&
          hexKey(footprint.anchor) !== hexKey(hex)
        ) {
          return false;
        }
        if (!footprint.hexes.every(inBounds)) return false;
        if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) {
          return false;
        }
        if (lindwurm) {
          return pushOverlappingUnits(
            state,
            state.units,
            {
              ...unit,
              position: footprint.anchor,
              orientation,
              underground: false,
            },
            footprint.anchor,
          ).ok;
        }
        if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) {
          return false;
        }
        return true;
      });
      if (options.length === 0) {
        log(
          '«Выйти на поверхность»: в радиусе действия нет свободного места.',
          'Снаряжение',
        );
        return;
      }
      set({
        pendingSurface: {
          unitId: unit.id,
          actionId: tile.id,
          options,
        },
        activation: {
          ...activation,
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `«Выйти на поверхность»: выберите Гекс в радиусе ${tile.range} Гексонов от ${hexKey(origin)}${tail ? ' (Хвост Линдвурма)' : ''}.`,
        'Снаряжение',
      );
      return;
    }

    if (tile.kind === 'concentrate') {
      // Концентрация — мгновенное Действие.
      const nextUnit: Unit = {
        ...unit,
        timeMarkers: unit.timeMarkers - tile.timeCost,
        concentration: unit.concentration + 1,
      };
      set({
        units: state.units.map(item => (item.id === unit.id ? nextUnit : item)),
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `Шаг 6: «${unit.name}» концентрируется (+1 Кубик Атаки к следующему Действию). Осталось Маркеров Времени: ${nextUnit.timeMarkers}.`,
        'Шаг 6',
      );
      recordJournalEvent({
        type: 'action',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        action: journalActionRef(tile),
        data: {
          action: 'concentrate',
          timeMarkers: nextUnit.timeMarkers,
          attackBonus: 1,
        },
      });
      return;
    }

    if (tile.kind === 'dispel') {
      const clearedSmoke = state.smokeCharges.length;
      const clearedPoison = state.poisonClouds.length;
      const nextUnit: Unit = {
        ...unit,
        timeMarkers: unit.timeMarkers - tile.timeCost,
      };
      set({
        units: state.units.map(item => (item.id === unit.id ? nextUnit : item)),
        smokeCharges: [],
        poisonClouds: [],
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `«${tile.name}»: рассеяно дымовых зарядов — ${clearedSmoke}, ядовитых облаков — ${clearedPoison}.`,
        'Шаг 6',
      );
      recordJournalEvent({
        type: 'action',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        action: journalActionRef(tile),
        data: {
          action: 'dispel',
          clearedSmoke,
          clearedPoison,
        },
      });
      return;
    }

    if (tile.kind === 'healWounds') {
      if (!unit.stateMarkers.includes('bleeding')) {
        log(`«Перевязать раны» нужно только при Маркере «Кровотечение».`, 'Шаг 6');
        return;
      }
      const nextUnit: Unit = {
        ...unit,
        timeMarkers: unit.timeMarkers - tile.timeCost,
        stateMarkers: unit.stateMarkers.filter(marker => marker !== 'bleeding'),
      };
      set({
        units: state.units.map(item => (item.id === unit.id ? nextUnit : item)),
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
      });
      log(
        `Шаг 6: «${unit.name}» перевязывает раны: Маркер «Кровотечение» снят за 2 Маркера Времени.`,
        'Шаг 6',
      );
      recordJournalEvent({
        type: 'action',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        action: journalActionRef(tile),
        data: {
          action: 'healWounds',
          removedMarkers: ['bleeding'],
          timeMarkers: nextUnit.timeMarkers,
        },
      });
      return;
    }

    if (tile.id === 'equip:chaos_grenade') {
      if (unit.timeMarkers < tile.timeCost) {
        log('«Граната Хаоса»: недостаточно Маркеров Времени.', 'Снаряжение');
        return;
      }
      const enemies = deployedUnits(state.units).filter(
        item => item.player !== unit.player,
      );
      if (enemies.length === 0) {
        log('«Граната Хаоса»: нет врагов.', 'Снаряжение');
        return;
      }
      const center = enemies
        .map(enemy => hexsonOf(enemy.position, state.hexsonCenters))
        .sort(
          (a, b) =>
            hexDistance(unit.position, a) - hexDistance(unit.position, b),
        )[0];
      const centerKey = hexKey(center);
      const affected = enemies.filter(
        enemy =>
          hexKey(hexsonOf(enemy.position, state.hexsonCenters)) === centerKey,
      );
      const actionPool = {
        ...(tile.pool ?? { attack: 1, agility: 1, mastery: 0 }),
      };
      actionPool.agility += inspiringBalladBonus(
        unit,
        state.units,
        state.hexsonCenters,
      );
      const dice = rollPool(actionPool);
      let units = state.units;
      if (countAnySuccess(dice) > 0) {
        const marker =
          STATE_MARKER_ORDER[Math.floor(Math.random() * STATE_MARKER_ORDER.length)];
        for (const enemy of affected) {
          const current = units.find(item => item.id === enemy.id);
          if (!current) continue;
          const applied = addStateMarker(current, marker);
          units = units.map(item => (item.id === enemy.id ? applied.unit : item));
        }
        log(
          `«Граната Хаоса»: ${describeDice(dice)}; все цели в Гексоне получают Маркер «${STATE_MARKER_LABEL[marker]}».`,
          'Снаряжение',
        );
      } else {
        log(`«Граната Хаоса»: ${describeDice(dice)} — успеха нет.`, 'Снаряжение');
      }
      const equipment = (unit.equipment ?? []).map(item =>
        item.slug === 'chaos_grenade' ? { ...item, discarded: true } : item,
      );
      units = units.map(item =>
        item.id === unit.id
          ? {
              ...item,
              equipment,
              timeMarkers: Math.max(0, item.timeMarkers - tile.timeCost),
            }
          : item,
      );
      set({
        units,
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          targetIds: [],
          selectedTargetId: null,
        },
        reachable: [],
      });
      return;
    }

    if (tile.id === 'equip:seed_stock') {
      if (unit.timeMarkers < tile.timeCost) {
        log('«Запас Семян»: недостаточно Маркеров Времени.', 'Снаряжение');
        return;
      }
      const activeAlraune = state.units.filter(
        item =>
          item.player === unit.player &&
          item.summoned?.kind === 'alraune' &&
          item.hp > 0 &&
          !item.dead,
      ).length;
      if (activeAlraune >= 2) {
        log(
          '«Запас Семян»: лимит 2 призванных Альраунов уже достигнут.',
          'Снаряжение',
        );
        return;
      }
      if ((state.faithByDomain[unit.player].rouna ?? 0) < 1) {
        log('«Запас Семян»: нужен 1 зелёный Маркер Веры.', 'Снаряжение');
        return;
      }
      const slot = freeAdjacentHex(state, unit);
      if (!slot) {
        log('«Запас Семян»: нет свободного смежного Гекса.', 'Снаряжение');
        return;
      }
      if (offerSealForFaithAction()) return;
      const units = [
        ...state.units.map(item =>
          item.id === unit.id
            ? { ...item, timeMarkers: item.timeMarkers - tile.timeCost }
            : item,
        ),
        makeSummonedUnit(
          summonTemplates.alraune,
          unit.player,
          slot,
          summonTemplates.alraune.name,
          {
            kind: 'alraune',
            sourceUnitId: unit.id,
            sourceName: unit.name,
          },
        ),
      ];
      const faithByDomain = {
        ...state.faithByDomain,
        [unit.player]: {
          ...state.faithByDomain[unit.player],
          rouna: state.faithByDomain[unit.player].rouna - 1,
        },
      };
      const faithMarkers = {
        ...state.faithMarkers,
        [unit.player]: Math.max(0, state.faithMarkers[unit.player] - 1),
      };
      set({
        units,
        faithByDomain,
        faithMarkers,
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          targetIds: [],
          selectedTargetId: null,
        },
        reachable: [],
      });
      log(`«Запас Семян»: призван Альраун, Семя Аэнта в ${hexKey(slot)}.`, 'Снаряжение');
      return;
    }

    if (tile.id === 'equip:signal_device') {
      if (unit.timeMarkers < tile.timeCost) {
        log('«Сигнальный Прибор»: недостаточно Маркеров Времени.', 'Снаряжение');
        return;
      }
      if ((state.faithByDomain[unit.player].noktiis ?? 0) < 2) {
        log('«Сигнальный Прибор»: нужны 2 чёрных Маркера Веры.', 'Снаряжение');
        return;
      }
      const kefer = state.units.find(item => {
        if (item.player !== unit.player || item.id === unit.id || item.dead || item.hp <= 0) {
          return false;
        }
        return (
          /Кефер/i.test(item.name) ||
          item.keywords?.some(keyword => /Кефер/i.test(keyword)) ||
          item.abilities?.some(ability => /Кефер/i.test(`${ability.name} ${ability.text}`))
        );
      });
      if (!kefer) {
        log('«Сигнальный Прибор»: нет союзного Кефера.', 'Снаряжение');
        return;
      }
      if (offerSealForFaithAction()) return;
      const units = state.units.map(item => {
        if (item.id === kefer.id) {
          return {
            ...item,
            activated: false,
            timeMarkers: 1,
            reactivations: Math.max(1, item.reactivations),
          };
        }
        if (item.id === unit.id) {
          return {
            ...item,
            timeMarkers: item.timeMarkers - tile.timeCost,
          };
        }
        return item;
      });
      set({
        units,
        faithByDomain: {
          ...state.faithByDomain,
          [unit.player]: {
            ...state.faithByDomain[unit.player],
            noktiis: state.faithByDomain[unit.player].noktiis - 2,
          },
        },
        faithMarkers: {
          ...state.faithMarkers,
          [unit.player]: Math.max(0, state.faithMarkers[unit.player] - 2),
        },
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          targetIds: [],
          selectedTargetId: null,
        },
        reachable: [],
      });
      log(`«Сигнальный Прибор»: «${kefer.name}» реактивирован.`, 'Снаряжение');
      return;
    }

    if (tile.kind === 'summon') {
      const spec = tile.summon;
      const template = spec
        ? summonTemplates[spec.kind as keyof typeof summonTemplates]
        : undefined;
      if (!spec || !template) {
        log('Призыв недоступен: у действия не указан шаблон миниатюры.', 'Шаг 6');
        return;
      }
      const active = activeSummonsOf(
        state.units,
        unit.player,
        spec.kind,
        unit.id,
      );
      if (active.length >= spec.limit) {
        log(
          `«${tile.name}»: лимит призванных «${spec.name}» (${spec.limit}) уже достигнут.`,
          'Шаг 6',
        );
        return;
      }
      const slot =
        spec.placement === 'adjacent'
          ? freeAdjacentHex(state, unit)
          : freeHexWithinOneHexson(state, unit);
      if (!slot) {
        log(
          spec.placement === 'adjacent'
            ? `«${tile.name}»: рядом с «${unit.name}» нет свободного Гекса.`
            : `«${tile.name}»: в пределах одного Гексона нет свободного Гекса.`,
          'Шаг 6',
        );
        return;
      }
      const cost = tile.faithCost;
      if (
        cost &&
        (state.faithByDomain[unit.player][cost.domain] ?? 0) < cost.amount
      ) {
        log(
          `«${tile.name}»: нужно ${cost.amount} Маркер(а) Веры «${DOMAIN_LABEL[cost.domain]}».`,
          'Шаг 6',
        );
        return;
      }
      if (offerSealForFaithAction()) return;

      const faithByDomain = cost
        ? payDomainCost(
            unit.player,
            { [cost.domain]: cost.amount },
            state.faithByDomain,
          )
        : state.faithByDomain;
      const faithMarkers = cost
        ? {
            ...state.faithMarkers,
            [unit.player]: Math.max(
              0,
              state.faithMarkers[unit.player] - cost.amount,
            ),
          }
        : state.faithMarkers;
      const dependsOnSource = spec.dependsOnSource ?? true;
      const upkeepDomain =
        spec.upkeepDomain ?? cost?.domain ?? 'otraaks';
      const upkeepAmount = dependsOnSource
        ? (spec.upkeepAmount ?? 1)
        : 0;
      const summoned: Unit = {
        ...makeSummonedUnit(template, unit.player, slot, spec.name, {
          kind: spec.kind,
          sourceUnitId: unit.id,
          sourceName: unit.name,
          dependsOnSource,
          ...(dependsOnSource
            ? { upkeepDomain, upkeepAmount }
            : { upkeepAmount: 0 }),
        }),
        activated: false,
        timeMarkers: 0,
      };
      const units = [
        ...state.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                timeMarkers: Math.max(0, item.timeMarkers - tile.timeCost),
              }
            : item,
        ),
        summoned,
      ];
      set({
        units,
        faithByDomain,
        faithMarkers,
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `«${unit.name}»: в ${hexKey(slot)} призван «${spec.name}».`,
        'Шаг 6',
      );
      return;
    }

    if (
      tile.kind === 'itemAction' &&
      /ЗАПАС ЕДЫ|НАСЫТИТЬ ОРДУ/i.test(tile.name)
    ) {
      const isLevy = /НАСЫТИТЬ ОРДУ/i.test(tile.name);
      let faithByDomain = state.faithByDomain;
      let faithMarkers = state.faithMarkers;
      if (isLevy && tile.faithCost) {
        const cost = tile.faithCost;
        if (
          (faithByDomain[unit.player][cost.domain] ?? 0) < cost.amount
        ) {
          log(
            `«${tile.name}»: нужно ${cost.amount} Маркера Веры «${DOMAIN_LABEL[cost.domain]}».`,
            'Шаг 6',
          );
          return;
        }
        faithByDomain = payDomainCost(
          unit.player,
          { [cost.domain]: cost.amount },
          faithByDomain,
        );
        faithMarkers = {
          ...faithMarkers,
          [unit.player]: Math.max(
            0,
            faithMarkers[unit.player] - cost.amount,
          ),
        };
      }
      const allies = deployedUnits(state.units)
        .filter(
          entry =>
            entry.player === unit.player &&
            !entry.isItem &&
            entry.id !== unit.id &&
            entry.hp > 0 &&
            !entry.dead &&
            entry.keywords?.some(keyword => /Брумгар/i.test(keyword)) &&
            minHexDistanceBetween(
              unitFootprint(unit, state.hexsonCenters),
              unitFootprint(entry, state.hexsonCenters),
            ) <= 3,
        )
        .sort(
          (a, b) =>
            minHexDistanceBetween(
              unitFootprint(unit, state.hexsonCenters),
              unitFootprint(a, state.hexsonCenters),
            ) -
            minHexDistanceBetween(
              unitFootprint(unit, state.hexsonCenters),
              unitFootprint(b, state.hexsonCenters),
            ),
        );
      const targets = isLevy ? [unit, ...allies] : [unit, ...allies.slice(0, 1)];
      let units = state.units;
      const entries: string[] = [];
      for (const target of targets) {
        const current = units.find(entry => entry.id === target.id);
        if (!current || current.hp <= 0 || current.dead) continue;
        const gained = gainStatus(current, 'rampage');
        units = units.map(entry =>
          entry.id === current.id ? gained.unit : entry,
        );
        entries.push(gained.log);
      }
      units = units.map(entry =>
        entry.id === unit.id
          ? {
              ...entry,
              timeMarkers: entry.timeMarkers - tile.timeCost,
            }
          : entry,
      );
      set({
        units,
        faithByDomain,
        faithMarkers,
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
      return;
    }

    if (tile.kind === 'itemAction') {
      const [, , itemId] = tile.id.split(':');
      const item = state.units.find(entry => entry.id === itemId);
      const kind = item ? boilerKindOf(item) : null;
      if (
        !item ||
        !item.isItem ||
        !item.deployed ||
        item.dead ||
        item.hp <= 0 ||
        item.player !== unit.player ||
        !kind ||
        !unit.keywords?.some(keyword => /Брумгар/i.test(keyword)) ||
        minHexDistanceBetween(
          unitFootprint(unit, state.hexsonCenters),
          unitFootprint(item, state.hexsonCenters),
        ) > 3
      ) {
        log(
          '«Опустошить котёл»: предмет больше не доступен этой миниатюре.',
          'Шаг 6',
        );
        return;
      }
      const gained = gainStatus(unit, 'rampage');
      let next = gained.unit;
      const dice = rollPool({ attack: 1, agility: 0, mastery: 0 });
      const die = dice[0];
      const faceKey =
        die?.face === 'critical'
          ? 'rune'
          : die?.face === 'success'
            ? 'sword'
            : 'circle';
      const entries: string[] = [
        gained.log,
        `«${unit.name}» опустошает «${item.name}»: ${describeDice(dice)} — ${
          faceKey === 'rune'
            ? 'руна'
            : faceKey === 'sword'
              ? 'меч'
              : 'круг'
        }.`,
      ];
      if (kind === 'soup') {
        const healed = faceKey === 'circle' ? 1 : 2;
        next = {
          ...next,
          hp: Math.min(next.maxHp, next.hp + healed),
          ...(faceKey === 'rune' ? { stateMarkers: [] } : {}),
        };
        entries.push(
          faceKey === 'rune'
            ? `«${next.name}» восстанавливает ${healed} Жизни и снимает все Маркеры Состояний.`
            : `«${next.name}» восстанавливает ${healed} Жизни.`,
        );
      } else if (kind === 'fish') {
        const bonus = faceKey === 'circle' ? 2 : faceKey === 'sword' ? 3 : 4;
        next = {
          ...next,
          movement: next.movement + bonus,
          runMovement:
            next.runMovement !== undefined
              ? next.runMovement + bonus
              : undefined,
          movementBonus: (next.movementBonus ?? 0) + bonus,
          runBonus: (next.runBonus ?? 0) + bonus,
        };
        entries.push(
          `«${next.name}» получает +${bonus} Гекса к Шагу и Бегу до конца Активации.`,
        );
      } else {
        const attackBonus = faceKey === 'sword' ? 0 : 1;
        const masteryBonus = faceKey === 'circle' ? 0 : 1;
        next = {
          ...next,
          meleeAttackBonusUntilActivation:
            (next.meleeAttackBonusUntilActivation ?? 0) + attackBonus,
          rangedAttackBonusUntilActivation:
            (next.rangedAttackBonusUntilActivation ?? 0) + attackBonus,
          meleeMasteryBonusUntilActivation:
            (next.meleeMasteryBonusUntilActivation ?? 0) + masteryBonus,
          rangedMasteryBonusUntilActivation:
            (next.rangedMasteryBonusUntilActivation ?? 0) + masteryBonus,
        };
        entries.push(
          `«${next.name}» получает бонусы к Атакам до конца Активации: +${attackBonus} Кубик Атаки и +${masteryBonus} Кубик Мастерства.`,
        );
      }
      const units = state.units.map(entry => {
        if (entry.id === unit.id) {
          return {
            ...next,
            timeMarkers: next.timeMarkers - tile.timeCost,
          };
        }
        if (entry.id === item.id) {
          return {
            ...entry,
            deployed: false,
            boundToUnitId: null,
            reserve: false,
          };
        }
        return entry;
      });
      set({
        units,
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            actionIds: [...activation.usage.actionIds, tile.id],
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      entries.push(`«${item.name}» убран с игрового поля.`);
      addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
      return;
    }

    if (tile.id.startsWith('boiler:')) {
      const boilerId = tile.id.split(':')[1] ?? '';
      const boiler = state.units.find(item => item.id === boilerId);
      if (!boiler || boiler.hp <= 0 || boiler.dead) {
        log(
          '«Пища Брумгаров»: котёл уже убран с поля.',
          'Шаг 6',
        );
        return;
      }
      const mealName = (boiler.abilities ?? [])
        .find(ability => ability.name.toUpperCase().includes('ПИЩА БРУМГАРОВ'))
        ?.name.toUpperCase() ?? '';
      const roll = rollPool({ attack: 1, agility: 0, mastery: 0 });
      const face = roll[0]?.face ?? 'blank';
      const isSoup = mealName.includes('СУП');
      const isFish = mealName.includes('РЫБ');
      let next = unit;
      if (isSoup) {
        const healed = face === 'critical' ? 2 : face === 'success' ? 2 : 1;
        next = { ...next, hp: Math.min(next.maxHp, next.hp + healed) };
        if (face === 'critical') {
          next = {
            ...next,
            stateMarkers: [],
            statuses: [...next.statuses.filter(status => status !== 'rampage'), 'rampage'],
          };
        } else {
          const rampage = gainStatus(next, 'rampage');
          next = rampage.unit;
        }
      } else if (isFish) {
        const bonus = face === 'critical' ? 4 : face === 'success' ? 3 : 2;
        next = {
          ...next,
          movementBonus: (next.movementBonus ?? 0) + bonus,
          runBonus: (next.runBonus ?? 0) + bonus,
        };
      } else {
        next = {
          ...next,
          meleeAttackBonusUntilActivation:
            (next.meleeAttackBonusUntilActivation ?? 0) +
            (face === 'critical' || face === 'blank' ? 1 : 0),
          meleeMasteryBonusUntilActivation:
            (next.meleeMasteryBonusUntilActivation ?? 0) +
            (face === 'critical' || face === 'success' ? 1 : 0),
        };
      }
      if (!isSoup) {
        const rampage = gainStatus(next, 'rampage');
        next = rampage.unit;
      }
      next = { ...next, timeMarkers: next.timeMarkers - tile.timeCost };
      const units = state.units.map(item => {
        if (item.id === unit.id) return next;
        if (item.id === boiler.id) {
          return {
            ...item,
            hp: 0,
            dead: true,
            deployed: false,
            timeMarkers: 0,
          };
        }
        return item;
      });
      set({
        units,
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `«${tile.name}»: ${describeDice(roll)} — «${unit.name}» получает эффект пищи; котёл убран с поля.`,
        'Шаг 6',
      );
      return;
    }

    if (tile.kind === 'investigate' || tile.kind === 'takeItem') {
      let crystals = state.crystals;
      let whirlwinds = state.whirlwinds;
      let scenarioMarkers = state.scenarioMarkers;
      let relicDeck = state.relicDeck;
      let stats = state.stats;
      let faithMarkers = state.faithMarkers;
      let faithByDomain = state.faithByDomain;
      const entries: string[] = [];
      let aetherCompassUsed = false;
      let pendingEthereal:
        | {
            context: EtherealContext;
            allegiance: 'allied' | 'neutral' | 'hostile';
          }
        | null = null;
      let stabilizedWhirlwindId: string | null = null;
      let depletedWhirlwindId: string | null = null;

      if (tile.kind === 'investigate') {
        const candidates = state.whirlwinds.filter(item =>
          investigateReaches(state, unit, item.position, tile.range),
        );
        if (candidates.length === 0) {
          log(
            `«Исследовать»: «${unit.name}» не находится в пределах дистанции Эфирного Вихря.`,
            'Шаг 6',
          );
          return;
        }
        const whirlwind = state.investigateWhirlwindId
          ? candidates.find(item => item.id === state.investigateWhirlwindId)
          : undefined;
        if (!whirlwind) {
          get().openSelection({
            kind: 'option',
            title: 'Выберите Эфирный Вихрь для Исследования',
            required: true,
            options: candidates.map(item => ({
              id: item.id,
              label: `Вихрь ${item.position.q},${item.position.r} · Эфир ${item.etherCrystals}`,
            })),
            payload: {
              purpose: 'investigateWhirlwind',
              unitId: unit.id,
              actionId: tile.id,
            },
          });
          return;
        }
        if (
          Array.isArray(unit.faithDomains) &&
          unit.faithDomains.length > 1 &&
          !state.whirlwindDomainOverride
        ) {
          set({
            pendingWhirlwindDomain: {
              unitId: unit.id,
              unitName: unit.name,
              domains: [...unit.faithDomains],
            },
          });
          log(
            `«${unit.name}»: выберите Приверженность до взаимодействия с Вихрем — от неё зависит Вихрь и цвет Веры за криты.`,
            'Эфирный Вихрь',
          );
          return;
        }
        const domainsForInteraction = unitFaithDomainsForInteraction(unit);
        const interactionDomain =
          state.whirlwindDomainOverride ??
          (domainsForInteraction.length === 1
            ? domainsForInteraction[0]
            : undefined);
        const pool = {
          ...(tile.pool ?? { attack: 1, agility: 0, mastery: 0 }),
        };
        pool.agility += inspiringBalladBonus(
          unit,
          state.units,
          state.hexsonCenters,
        );
        if (
          hasAbility(unit, 'ПЫТЛИВЫЙ УМ') &&
          unit.statuses.includes('rampage')
        ) {
          pool.attack += 1;
        }
        const pendingRoll =
          state.pendingActionRoll?.unitId === unit.id &&
          state.pendingActionRoll.actionId === tile.id
            ? [...state.pendingActionRoll.dice]
            : null;
        let dice: InitiativeRoll['dice'];
        if (pendingRoll) {
          dice = pendingRoll;
        } else {
          dice = rollPool(pool);
          if (
            hasEquipmentSlug(unit, 'aether_compass') &&
            !unit.aetherCompassUsed
          ) {
            const blankAttack = dice.findIndex(
              die => die.type === 'attack' && die.face === 'blank',
            );
            if (blankAttack >= 0) {
              const before = dice[blankAttack];
              dice[blankAttack] = rerollDie(before);
              aetherCompassUsed = true;
              entries.push(
                `Эфирный Компас: переброшен красный кубик ${describeDice([before])} → ${describeDice([dice[blankAttack]])}.`,
              );
            }
          }
          set({
            pendingActionRoll: {
              unitId: unit.id,
              actionId: tile.id,
              dice,
            },
          });
          entries.push(`Бросок действия «${tile.name}»: ${describeDice(dice)}.`);
          addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
          return;
        }
        const interactionCriticals = dice.filter(die => die.face === 'critical').length;
        if (
          interactionCriticals > 0 &&
          interactionDomain &&
          (!Array.isArray(unit.faithDomains) || unit.faithDomains.length > 0)
        ) {
          const credit = creditFaithMarkers(
            faithMarkers,
            faithByDomain,
            stats,
            unit.player,
            interactionCriticals,
            interactionDomain,
          );
          faithMarkers = credit.faithMarkers;
          faithByDomain = credit.faithByDomain;
          stats = credit.stats;
          entries.push(
            `Критические успехи взаимодействия: +${interactionCriticals} Веры (${interactionDomain}).`,
          );
        }
        const attackSuccesses = dice.filter(
          die => die.type === 'attack' && die.face !== 'blank',
        ).length;
        const masterySuccesses = dice.filter(
          die => die.type === 'mastery' && die.face !== 'blank',
        ).length;
        const doubled = Math.min(attackSuccesses, masterySuccesses);
        const requested = attackSuccesses + doubled;
        const researchSucceeded = attackSuccesses > 0;

        // Стабилизация Вихря: не более одного раза за Активацию.
        let currentWhirlwind = whirlwind;
        if (
          !whirlwind.domain &&
          interactionDomain &&
          state.scenario !== 'whirlwindHunter' &&
          state.scenario !== 'etherealMaelstrom' &&
          (activation.whirlwindStabilized ?? []).length === 0
        ) {
          const stab = rollPool({ attack: 1, agility: 0, mastery: 0 });
          const face = stab[0]?.face ?? 'blank';
          const domain =
            face === 'critical'
              ? HOSTILE_DOMAINS[interactionDomain] ?? null
              : face === 'blank'
                ? interactionDomain
                : null;
          currentWhirlwind = { ...currentWhirlwind, domain };
          stabilizedWhirlwindId = whirlwind.id;
          entries.push(
            `Стабилизация Вихря: бросок 1 Кубика Атаки → ${describeDice(stab)}; Приверженность Вихря — ${domain ? DOMAIN_LABEL[domain] : 'без приверженности'}.`,
          );
        }
        const interactionAllegiance = allegianceFor(
          currentWhirlwind,
          interactionDomain,
        );

        if (researchSucceeded) {
          const taken = takeEtherCrystals(currentWhirlwind, requested);
          const depleted = taken.whirlwind.etherCrystals <= 0;
          // В сценарии 15 стартовые Вихри не убираются с поля: они остаются
          // с нулевым запасом и позже считаются захваченными.
          const keepEmpty =
            state.scenario === 'whirlwindHunter' && Boolean(whirlwind.initial);
          whirlwinds = state.whirlwinds
            .map(item =>
              item.id === whirlwind.id
                ? { ...taken.whirlwind, domain: currentWhirlwind.domain }
                : item,
            )
            .filter(
              item => item.etherCrystals > 0 || item.id === whirlwind.id,
            );
          if (depleted && !keepEmpty) {
            depletedWhirlwindId = whirlwind.id;
          }
          if (taken.taken > 0) {
            crystals = {
              ...state.crystals,
              [unit.player]: state.crystals[unit.player] + taken.taken,
            };
            stats = {
              ...state.stats,
              [unit.player]: {
                ...state.stats[unit.player],
                crystals: state.stats[unit.player].crystals + taken.taken,
              },
            };
            entries.push(
              `«${unit.name}» исследует Вихрь: бросок ${describeDice(dice)} → успехов ${attackSuccesses}${doubled > 0 ? ` (Мастерство удваивает ${doubled})` : ''}; забрано ${taken.taken} Кристалл(ов) Эфира.`,
            );
          } else {
            entries.push(
              `«${unit.name}» исследует Вихрь, но свободного Эфира не осталось.`,
            );
          }
          if (depleted) {
            if (hasAbility(unit, 'ЭФИРНАЯ ПОРЧА')) {
              const available = faithByDomain[unit.player]?.noktiis ?? 0;
              const spend = Math.min(3, available);
              if (spend > 0) {
                faithByDomain = {
                  ...faithByDomain,
                  [unit.player]: {
                    ...faithByDomain[unit.player],
                    noktiis: available - spend,
                  },
                };
                faithMarkers = {
                  ...faithMarkers,
                  [unit.player]: Math.max(0, faithMarkers[unit.player] - spend),
                };
                whirlwinds = whirlwinds.map(item =>
                  item.id === whirlwind.id
                    ? {
                        ...item,
                        domain: 'noktiis',
                        etherCrystals: spend,
                      }
                    : item,
                );
                depletedWhirlwindId = null;
                entries.push(
                  `«Эфирная Порча»: потрачено ${spend} Веры Смерти; Вихрь получает Приверженность Смерти и ${spend} Кристалла Эфира.`,
                );
              } else {
                entries.push(
                  '«Эфирная Порча»: нет Веры Смерти для поддержания Вихря.',
                );
              }
            } else if (keepEmpty) {
              entries.push(
                'Запас Эфира Вихря исчерпан — Вихрь остался на поле без Кристаллов.',
              );
            } else {
              entries.push(
                'Запас Эфира Вихря исчерпан — плитка Вихря будет убрана после розыгрыша Карт Эфирных Явлений.',
              );
              const removedByInvestigation = whirlwind.initial !== false;
              if (removedByInvestigation) {
                stats = {
                  ...stats,
                  [unit.player]: {
                    ...stats[unit.player],
                    whirlwindsRemoved: stats[unit.player].whirlwindsRemoved + 1,
                  },
                };
              }
              if (state.scenario === 'lostRelic' && relicDeck.length > 0) {
                const [domain, ...rest] = relicDeck;
                relicDeck = rest;
                const isRelic = domain === 'torgvar';
                const relic = isRelic
                  ? RELICS[Math.floor(Math.random() * RELICS.length)] ?? RELICS[0]
                  : undefined;
                scenarioMarkers = [
                  ...scenarioMarkers,
                  {
                    id: `relic-cache-${domain}-${state.turn}-${scenarioMarkers.length + 1}`,
                    kind: 'portable',
                    position: whirlwind.position,
                    owner: null,
                    carrierUnitId: null,
                    revealed: false,
                    artifactId: relic,
                  },
                ];
                entries.push(
                  isRelic
                    ? 'В занятом Вихре обнаружилось хранилище с Реликвией — положите Маркер в его Гексон.'
                    : 'В занятом Вихре обнаружилось пустое хранилище — положите Маркер в его Гексон.',
                );
              }
            }
          }
        } else {
          entries.push(
            `«${unit.name}» исследует Вихрь: бросок ${describeDice(dice)} → успехов нет. Кристаллы не получены.`,
          );
        }

        recordJournalEvent({
          type: 'action',
          step: 'Шаг 6',
          player: unit.player,
          actor: journalUnitRef(unit),
          action: journalActionRef(tile),
          data: {
            action: 'investigate',
            whirlwindId: whirlwind.id,
            whirlwindPosition: whirlwind.position,
            dice,
            attackSuccesses,
            masteryDoubled: doubled,
            requestedCrystals: requested,
            crystalsGained:
              crystals[unit.player] - state.crystals[unit.player],
            researchSucceeded,
            stabilizedWhirlwindId,
            depletedWhirlwindId,
            domain: currentWhirlwind.domain ?? null,
          },
        });

        if (stabilizedWhirlwindId) {
          whirlwinds = whirlwinds.map(item =>
            item.id === stabilizedWhirlwindId
              ? { ...item, domain: currentWhirlwind.domain }
              : item,
          );
        }

        // Эффекты Вихря можно получить только один раз за Активацию:
        // если он уже сработал при старте/входе, исследование даёт Эфир,
        // но не тянет Карты Эфирных Явлений повторно.
        const effectsAlreadyReceived = (
          activation.whirlwindHits ?? []
        ).includes(whirlwind.id);
        if (effectsAlreadyReceived) {
          entries.push(
            `«${unit.name}» уже получала эффекты этого Вихря в текущей Активации — Карты Эфирных Явлений не разыгрываются.`,
          );
        } else {
          // Карты Эфирных Явлений разыгрываются после получения Эфира,
          // но до удаления опустевшего Вихря (Шаг 3).
          pendingEthereal = {
            context: {
              unitId: unit.id,
              player: unit.player,
              whirlwindId: whirlwind.id,
              whirlwindPosition: whirlwind.position,
              source: researchSucceeded ? 'researchSuccess' : 'researchFailure',
              domain: interactionDomain,
              activeUnitId: activation.unitId,
              startPosition: activation.startPosition,
              startOrientation: activation.startOrientation,
              removeWhirlwindAfter: Boolean(depletedWhirlwindId),
            },
            allegiance: interactionAllegiance,
          };
        }
      } else {
        const candidates = takeItemCandidates(state, unit);
        if (candidates.length === 0) {
          log(
            state.scenarioMarkers.some(item => markerCarrierBusy(item, unit.id))
              ? `«${unit.name}» уже несёт маркер — одна миниатюра держит не более одного.`
              : `«Взять предмет»: рядом с «${unit.name}» нет объектов для взаимодействия.`,
            'Шаг 6',
          );
          return;
        }
        set({
          pendingTakeItem: {
            player: unit.player,
            unitId: unit.id,
            actionId: tile.id,
            candidates,
            selectedId: candidates.length === 1 ? candidates[0].id : null,
          },
        });
        log(
          '«Взять предмет»: выберите подсвеченный Гекс с объектом и подтвердите действие.',
          'Шаг 6',
        );
        return;
      }

      if (entries.length === 0) {
        log(`Действие «${tile.name}» не дало результата.`, 'Шаг 6');
        return;
      }

      set({
        crystals,
        whirlwinds,
        scenarioMarkers: syncScenarioMarkers(
          scenarioMarkers,
          state.units,
          state.hexsonCenters,
          state.terrain,
        ),
        relicDeck,
        stats,
        faithMarkers,
        faithByDomain,
        pendingActionRoll: null,
        investigateWhirlwindId: null,
        units: state.units.map(item => {
          if (item.id !== unit.id) return item;
          const carriedArtifact = scenarioMarkers.find(
            marker =>
              marker.kind === 'portable' &&
              marker.carrierUnitId === unit.id &&
              marker.artifactId,
          )?.artifactId;
          return {
            ...item,
            timeMarkers: item.timeMarkers - tile.timeCost,
            scenarioArtifact: carriedArtifact ?? item.scenarioArtifact,
            aetherCompassUsed:
              item.aetherCompassUsed ||
              (item.id === unit.id && aetherCompassUsed),
          };
        }),
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          whirlwindStabilized: stabilizedWhirlwindId
            ? [
                ...(activation.whirlwindStabilized ?? []),
                stabilizedWhirlwindId,
              ]
            : activation.whirlwindStabilized,
          whirlwindHits: pendingEthereal
            ? [
                ...(activation.whirlwindHits ?? []),
                pendingEthereal.context.whirlwindId,
              ]
            : activation.whirlwindHits,
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
      });
      log(`Шаг 6: ${entries.join(' ')}`, 'Шаг 6');
      if (pendingEthereal) {
        get().beginEtherealDraw(
          pendingEthereal.context,
          pendingEthereal.allegiance,
        );
      }
      return;
    }

    // Движение и Атаки: показываем доступные гексы и цели.
    if (
      tile.kind === 'step' ||
      tile.kind === 'run' ||
      tile.kind === 'rush' ||
      tile.kind === 'leap'
    ) {
      const profile = movementProfile(state, unit, tile.kind === 'leap');
      const movementRange =
        tile.kind === 'rush' || tile.kind === 'leap'
          ? Math.max(0, tile.range)
          : tile.kind === 'run'
            ? effectiveRunMovement(unit, terrain)
            : effectiveMovement(unit, terrain);
      const range = Math.max(
        0,
        movementRange - (activation.usage.rotationCost ?? 0),
      );
      const reachable = reachableAnchors(
        unit.position,
        range,
        profile.step,
        profile.isAnchor,
        profile.canPass,
        profile.canStop,
      );

      const otherSelections = get().selectionStack.filter(
        request =>
          request.payload?.purpose !== 'attackTarget' &&
          request.payload?.purpose !== 'moveDestination',
      );
      const routeLabel = isHexsonMover(unit.size) ? 'Гексонам' : 'Гексам';
      const stepLabel = isHexsonMover(unit.size) ? 'Гексоны' : 'Гексы';
      set({
        activation: {
          ...activation,
          usage: {
            ...activation.usage,
            movementRange,
            movementDistance: activation.usage.movementDistance ?? 0,
            rotationCost: activation.usage.rotationCost ?? 0,
          },
          selectedActionId: tile.id,
          reachable,
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable,
        selectionStack:
          reachable.length > 0
            ? [
                ...otherSelections,
                makeSelectionRequest({
                  kind: 'hex',
                  title: `${tile.name}: проложите маршрут по ${routeLabel}`,
                  required: true,
                  options: reachable.map(hex => ({
                    id: hexKey(hex),
                    label: `${hex.q},${hex.r}`,
                  })),
                  payload: { purpose: 'moveDestination' },
                }),
              ]
            : otherSelections,
      });
      log(
        `Шаг 5: «${unit.name}» заявляет «${tile.name}» (${range} ${isHexsonMover(unit.size) ? 'гексон.' : 'гекс.'}). Кликайте соседние ${stepLabel.toLowerCase()}, чтобы проложить маршрут, затем подтвердите.`,
        'Шаг 5',
      );
      return;
    }

    if (isAttackAction(tile)) {
      const noDamage = Boolean(tile.noDamageAttack);
      const enemies = deployedUnits(state.units).filter(
        target => target.player !== unit.player,
      );
      const attackKind =
        tile.kind === 'meleeAttack' || tile.kind === 'counterAttack' ? 'melee' : 'ranged';
      const visibleEnemies = enemies.filter(
        target =>
          inTechniqueFrontArc(unit, target, state.hexsonCenters) &&
          attackDistance(unit, target, state.hexsonCenters, attackKind) <=
            targetMaxRange(target, tile.range, attackKind) &&
          canSeeInState(state, unit, target).visible,
      );

      // Ближний бой с дистанцией больше 1: целью могут быть только ближайшие враги.
      const nearestMeleeDistance =
        tile.kind === 'meleeAttack' && visibleEnemies.length > 0
          ? Math.min(
              ...visibleEnemies.map(target => unitDistance(unit, target, state.hexsonCenters)),
            )
          : 0;

      const reflector = opticalReflectorFor(state, unit, tile);

      const allTargets = deployedUnits(state.units).filter(target => {
        const isEnemy = target.player !== unit.player;
        if (!isEnemy && (!noDamage || Boolean(tile.push))) return false;
        if (isEnemy && !inTechniqueFrontArc(unit, target, state.hexsonCenters)) {
          return false;
        }
        if (
          isEnemy &&
          tile.targetNoStepRunUntilTurn &&
          ((target.size !== 'infantry' && target.size !== 'largeInfantry') ||
            flightLevel(target) > 0)
        ) {
          return false;
        }
        if (
          isEnemy &&
          tile.kind === 'rangedAttack' &&
          target.untargetableByRangedUntilActivation
        ) {
          return false;
        }
        if (
          isEnemy &&
          tile.ether &&
          hasPrayerWallProtection(target, state.units, state.hexsonCenters)
        ) {
          return false;
        }
        if (
          isEnemy &&
          isProtectedByDefenderOfWeak(
            target,
            unit,
            state.units,
            state.hexsonCenters,
            Boolean(tile.area),
          )
        ) {
          return false;
        }

        const distance = attackDistance(
          unit,
          target,
          state.hexsonCenters,
          attackKind,
        );
        const viaReflector =
          isEnemy &&
          Boolean(reflector && reflectorCoversTarget(state, target, reflector));
        const visibility = canSeeInState(state, unit, target);
        if (!visibility.visible && !viaReflector) return false;
        if (viaReflector) return true;
        // «Сфера Морока»: носитель не может быть целью Дистанционных Атак
        // с дистанции 3 Гексонов или больше.
        if (
          attackKind === 'ranged' &&
          target.scenarioArtifact === 'obfuscationSphere' &&
          distance >= 3
        ) {
          return false;
        }
        const effectiveRange = targetMaxRange(target, tile.range, attackKind);

        if (tile.kind === 'meleeAttack' || tile.kind === 'counterAttack') {
          if (distance > effectiveRange) return false;
          // Для Атаки Ближнего Боя выбираются только ближайшие враги.
          return isEnemy ? distance === nearestMeleeDistance : true;
        }

        // Дистанционная Атака запрещена, если в смежном Гексе/Гексоне есть враг.
        const adjacentEnemy = enemies.some(
          enemy => unitsAdjacent(unit, enemy, state.hexsonCenters),
        );
        if (adjacentEnemy && !tile.assault) return false;
        return distance <= effectiveRange;
      });

      // «Берегитесь, Милорд!»: Лидера прикрывает смежный пехотный союзник
      // стоимостью 20+ очков, если этого союзника тоже можно выбрать целью.
      let targets = allTargets;
      if (attackKind === 'ranged') {
        const removed = new Set<string>();
        let changed = true;
        while (changed) {
          changed = false;
          const remaining = allTargets.filter(target => !removed.has(target.id));
          for (const target of remaining) {
            if (protectedByLordGuard(state, unit, target, remaining)) {
              removed.add(target.id);
              changed = true;
            }
          }
        }
        if (removed.size > 0) {
          log(
            `«Берегитесь, Милорд!»: ${allTargets
              .filter(target => removed.has(target.id))
              .map(target => `«${target.name}»`)
              .join(', ')} нельзя выбрать целью Дистанционной Атаки — рядом пехотный союзник стоимостью 20+ очков или со Щитом.`,
            'Шаг 5',
          );
        }
        targets = allTargets.filter(target => !removed.has(target.id));
      }

      const markerTargets = tile.push
        ? []
        : state.scenarioMarkers.filter(marker =>
            isAttackableMarker(marker, unit, tile, state),
          );
      const targetNames = [
        ...targets.map(target => `«${target.name}»`),
        ...markerTargets.map(marker =>
          marker.kind === 'undead' ? 'Эфирная Нежить' : 'Связанный Маркер-Пленник',
        ),
      ];

      if (targetNames.length === 0) {
        log(
          `Шаг 5: у действия «${tile.name}» нет легальных целей (дистанция, видимость или Связан в Ближнем Бою).`,
          'Шаг 5',
        );
      }

      const otherSelections = get().selectionStack.filter(
        request =>
          request.payload?.purpose !== 'attackTarget' &&
          request.payload?.purpose !== 'moveDestination',
      );
      set({
        activation: {
          ...activation,
          selectedActionId: tile.id,
          reachable: [],
          targetIds: [
            ...targets.map(target => target.id),
            ...markerTargets.map(marker => marker.id),
          ],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
        selectionStack:
          targetNames.length > 0
            ? [
                ...otherSelections,
                makeSelectionRequest({
                  kind: 'unit',
                  title: `${tile.name}: выберите цель`,
                  required: true,
                  options: [
                    ...targets.map(target => ({
                      id: target.id,
                      label: `${target.name} (${target.hp}/${target.maxHp})`,
                    })),
                    ...markerTargets.map(marker => ({
                      id: marker.id,
                      label:
                        marker.kind === 'undead'
                          ? 'Эфирная Нежить'
                          : 'Связанный Маркер-Пленник',
                    })),
                  ],
                  payload: { purpose: 'attackTarget' },
                }),
              ]
            : otherSelections,
      });

      if (targetNames.length > 0) {
        log(
          `Шаг 5: «${unit.name}» заявляет «${tile.name}». Цели: ${targetNames.join(', ')}.`,
          'Шаг 5',
        );
      }
      return;
    }

    log(`Действие «${tile.name}» пока не поддерживается в прототипе.`, 'Шаг 5');
  },

  moveActiveUnit: (to, requestedPath) => {
    const state = get();
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return false;
    }
    const activation = state.activation;
    if (!activation || !activation.selectedActionId) return false;

    const unit = state.units.find(item => item.id === activation.unitId);
    if (!unit) return false;

    const tile = actionById(
      unit,
      activation.selectedActionId,
      terrainAt(state.terrain, unit.position),
    );
    if (!tile) return false;

    const allowed = activation.reachable.some(hex => hex.q === to.q && hex.r === to.r);
    if (!allowed) {
      log('Гекс недоступен для этого перемещения.', 'Шаг 6');
      return false;
    }

    // Провокация Свободных Атак при проходе через Гексы/Гексоны, смежные с врагом.
    let moveUnits = state.units;
    let moveStats = state.stats;
    let moveFaith = { ...state.faithMarkers };
    let moveFaithByDomain = { ...state.faithByDomain };
    const freeLogs: string[] = [];
    const profile = movementProfile(state, unit, tile.kind === 'leap');
    let path: HexCoord[];
    if (requestedPath && requestedPath.length > 0) {
      const problem = validateMovePath(unit, tile, profile, requestedPath, to);
      if (problem) {
        log(problem, 'Шаг 6');
        return false;
      }
      path = requestedPath.map(cell => ({ q: cell.q, r: cell.r }));
    } else {
      path =
        anchorPathBetween(
          unit.position,
          to,
          profile.step,
          profile.isAnchor,
          profile.canPass,
        ) ?? [unit.position, to];
    }

    for (let stepIndex = 1; stepIndex < path.length; stepIndex++) {
      // Полёт-Уровень 2 не провоцирует Свободные Атаки при перелёте.
      if (flightLevel(unit) >= 2 || tile.kind === 'leap') break;
      const passHex = path[stepIndex];
      const previousHex = path[stepIndex - 1] ?? unit.position;
      const movingAtPass = moveUnits.find(item => item.id === unit.id);
      if (!movingAtPass) break;
      const hypothetical = { ...movingAtPass, position: passHex };
      const wasAdjacent = { ...movingAtPass, position: previousHex };
      const enemies = deployedUnits(moveUnits).filter(
        enemy =>
          enemy.player !== unit.player &&
          unitsAdjacent(enemy, wasAdjacent, state.hexsonCenters) &&
          !unitsAdjacent(enemy, hypothetical, state.hexsonCenters) &&
          !enemy.freeAttacksUsed.includes(unit.id),
      );
      for (const enemy of enemies) {
        const moving = moveUnits.find(item => item.id === unit.id);
        if (!moving || moving.hp <= 0 || moving.dead) break;
        const outcome = resolveFreeAttack(
          {
            ...state,
            units: moveUnits,
            stats: moveStats,
            faithMarkers: moveFaith,
            faithByDomain: moveFaithByDomain,
          },
          moveUnits.find(item => item.id === enemy.id) ?? enemy,
          moving,
          unit.id,
          `выход из ${hexKey(previousHex)}`,
          previousHex,
        );
        if (!outcome) continue;
        moveUnits = outcome.units;
        moveStats = outcome.stats;
        moveFaith = outcome.faithMarkers;
        moveFaithByDomain = outcome.faithByDomain ?? moveFaithByDomain;
        freeLogs.push(...outcome.logs);
        if (outcome.killed) break;
      }
      const moving = moveUnits.find(item => item.id === unit.id);
      if (!moving || moving.hp <= 0 || moving.dead) break;
    }

    const movingAfterFreeAttacks = moveUnits.find(item => item.id === unit.id);
    if (!movingAfterFreeAttacks || isUnitDead(movingAfterFreeAttacks)) {
      set({
        units: moveUnits,
        stats: moveStats,
        faithMarkers: moveFaith,
        faithByDomain: moveFaithByDomain,
        activation: null,
        activeUnitId: null,
        reachable: [],
        // Миниатюра погибла до завершения маршрута: окно выбора маршрута
        // больше не имеет активной Активации и должно быть закрыто.
        selectionStack: state.selectionStack.filter(
          request =>
            request.payload?.purpose !== 'moveDestination' &&
            request.payload?.purpose !== 'attackTarget',
        ),
      });
      addLogs([
        ...freeLogs.map(text => ({ text, step: 'Свободная Атака' })),
        {
          text: movingAfterFreeAttacks?.pendingDeathSave
            ? `«${unit.name}» остаётся с 0 Жизней: открыто окно спасения от смерти.`
            : `«${unit.name}» погибает при перемещении от Свободных Атак.`,
          step: 'Свободная Атака',
        },
      ]);
      return true;
    }

    const moved: Unit = {
      ...movingAfterFreeAttacks,
      position: to,
      timeMarkers: movingAfterFreeAttacks.timeMarkers - tile.timeCost,
      concentration: 0,
    };

    let units = moveUnits.map(item => (item.id === unit.id ? moved : item));
    let stats = moveStats;
    const entries: Array<{ text: string; step?: string }> = [
      ...freeLogs.map(text => ({ text, step: 'Свободная Атака' })),
      {
        text: `Шаг 7: «${unit.name}» перемещается на ${hexKey(to)} (${tile.name}, потрачено ${tile.timeCost} Маркер(ов) Времени).`,
        step: 'Шаг 7',
      },
    ];

    if (tile.kind === 'rush') {
      const followUps = rushFollowUpTiles(unit, tile);
      if (followUps.length > 0) {
        units = units.map(item => {
          if (item.id !== unit.id) return item;
          const existing = item.temporaryActionTiles ?? [];
          return {
            ...item,
            temporaryActionTiles: [
              ...existing.filter(
                candidate => !followUps.some(tile2 => tile2.id === candidate.id),
              ),
              ...followUps,
            ],
          };
        });
        entries.push({
          text: `«${unit.name}»: после рывка доступна Атака — ${followUps
            .map(followUp => `«${followUp.name}»`)
            .join(' или ')}.`,
          step: 'Шаг 7',
        });
      }
    }

    // Завершение движения на занятом Гексе/Гексоне: выталкивание.
    const pushed = pushOverlappingUnits(state, units, moved, to);
    if (!pushed.ok) {
      addLogs([...entries, ...pushed.logs.map(text => ({ text, step: 'Шаг 7' }))]);
      return false;
    }
    units = pushed.units;
    entries.push(...pushed.logs.map(text => ({ text, step: 'Шаг 7' })));

    const pushedMarkers = pushMarkersFromFootprint(
      state,
      units,
      footprintAt(moved, to, state.hexsonCenters),
    );
    if (!pushedMarkers.ok) {
      addLogs([...entries, ...pushedMarkers.logs.map(text => ({ text, step: 'Шаг 7' }))]);
      return false;
    }
    const scenarioMarkers = pushedMarkers.markers;
    entries.push(...pushedMarkers.logs.map(text => ({ text, step: 'Шаг 7' })));

    // Огромная Миниатюра разрушает Объёмный Ландшафт на своём пути.
    // Летающая Огромная Миниатюра перелетает ландшафт, не разрушая его.
    let terrainAfterMove = state.terrain;
    if (unit.size === 'huge' && flightLevel(unit) === 0) {
      const nextTerrain = new Map(state.terrain);
      const destroyed = new Set<string>();
      for (const anchor of path) {
        for (const hex of footprintAt(unit, anchor, state.hexsonCenters).hexes) {
          const cell = nextTerrain.get(hexKey(hex));
          if (cell && isCoverCell(nextTerrain, hex)) {
            nextTerrain.delete(hexKey(hex));
            destroyed.add(hexKey(hex));
          }
        }
      }
      if (destroyed.size > 0) {
        terrainAfterMove = nextTerrain;
        entries.push({
          text: `Огромная Миниатюра разрушила Объёмный Ландшафт (${destroyed.size} Гекс.).`,
          step: 'Шаг 7',
        });
      }
    }

    // Опасный ландшафт срабатывает при входе в гекс, завершении движения
    // и при проходе через него с выходом в этой же Активации — не более
    // одного раза для каждого вида ландшафта за Активацию.
    const hazardsTriggered = [...activation.hazardsTriggered];

    const triggerHazard = (
      terrain: TerrainData,
      label: string,
      hazardHex: HexCoord,
    ): boolean => {
      if (flightLevel(unit) > 0) return false;
      if (!isHazardTerrain(terrain.type) || hazardsTriggered.includes(terrain.type)) {
        return false;
      }
      if (whirlwindCoversHazardAt(state, hazardHex)) return false;
      hazardsTriggered.push(terrain.type);
      const current = units.find(item => item.id === unit.id);
      if (!current || current.hp <= 0 || current.dead) return false;
      const effect = applyHazardEffect(
        { ...state, units },
        current,
        terrain,
        hazardHex,
      );
      if (effect.logs.length > 0) {
        entries.push({
          text: `${label}: ${effect.logs.join(' ')}`,
          step: 'Шаг 7',
        });
      }
      units = units.map(item => (item.id === unit.id ? effect.unit : item));
      if (!effect.died) {
        const hazardAttack = resolveHazardAttack(
          { ...state, units, stats },
          effect.unit,
          terrain,
          hazardHex,
        );
        if (hazardAttack) {
          units = hazardAttack.units;
          stats = hazardAttack.stats;
          entries.push(
            ...hazardAttack.logs.map(text => ({
              text,
              step: 'Шаг 7',
            })),
          );
          const after = units.find(item => item.id === unit.id);
          if (after && after.hp > 0 && !after.dead) {
            return false;
          }
          set({
            units,
            stats,
            faithMarkers: moveFaith,
            faithByDomain: moveFaithByDomain,
            terrain: terrainAfterMove,
            scenarioMarkers,
            activation: null,
            activeUnitId: null,
            reachable: [],
            selectionStack: state.selectionStack.filter(
              request =>
                request.payload?.purpose !== 'moveDestination' &&
                request.payload?.purpose !== 'attackTarget',
            ),
          });
          addLogs(entries);
          if (isSideWiped(units)) get().finishMatch();
          return true;
        }
        return false;
      }

      const result = damageUnit({ ...state, units }, unit.id, effect.unit.hp);
      entries.push(...result.logs.map(text => ({ text, step: 'Шаг 7' })));
      set({
        units: result.units,
        stats: result.stats,
        faithMarkers: moveFaith,
        faithByDomain: moveFaithByDomain,
        terrain: terrainAfterMove,
        scenarioMarkers,
        activation: null,
        activeUnitId: null,
        reachable: [],
        selectionStack: state.selectionStack.filter(
          request =>
            request.payload?.purpose !== 'moveDestination' &&
            request.payload?.purpose !== 'attackTarget',
        ),
      });
      addLogs(entries);
      if (isSideWiped(result.units)) get().finishMatch();
      return true;
    };

    const destinationHazards =
      tile.kind === 'leap' ? [] : footprintHazardContacts(state, unit, to);
    for (const destinationHazard of destinationHazards) {
      if (
        triggerHazard(
          destinationHazard.terrain,
          'Опасный ландшафт',
          destinationHazard.hex,
        )
      ) {
        return true;
      }
    }

    // Попадание в Вихрь: вход, выход или пересечение за одну Активацию.
    // Проверяем весь след миниатюры, а не только якорь: Огромная может
    // задеть Вихрь одним из трёх занимаемых Гексонов.
    const hitEntries = tile.kind === 'leap'
      ? []
      : state.whirlwinds
      .filter(whirlwind => !(activation.whirlwindHits ?? []).includes(whirlwind.id))
      .filter(whirlwind => !ignoresWhirlwindEffects(unit, whirlwind))
      .map(whirlwind => {
        const checks = path.map(anchor =>
          footprintInWhirlwind(state, unit, anchor, whirlwind),
        );
        const startIn = checks[0] ?? false;
        const endIn = checks[checks.length - 1] ?? false;
        const crossed = checks.some(
          (inside, index) => index > 0 && inside !== checks[index - 1],
        );
        let order = path.length - 1;
        if (startIn) order = 0;
        for (let index = 1; index < checks.length; index += 1) {
          if (checks[index] !== checks[index - 1]) {
            order = index;
            break;
          }
        }
        return { whirlwind, startIn, endIn, crossed, order };
      })
      .filter(entry => entry.startIn !== entry.endIn || entry.crossed)
      .sort((a, b) => a.order - b.order);
    const hitContexts = hitEntries.map(entry => ({
      context: {
        unitId: unit.id,
        player: unit.player,
        whirlwindId: entry.whirlwind.id,
        whirlwindPosition: entry.whirlwind.position,
        source: 'vortexHit' as const,
        activeUnitId: unit.id,
        startPosition: activation.startPosition,
        startOrientation: activation.startOrientation,
      },
    }));

    // Проход через Опасный Ландшафт: проверяем весь след на каждом шаге.
    const passedHazards =
      tile.kind === 'leap'
        ? []
        : path
            .slice(1, -1)
            .flatMap(anchor => footprintHazardContacts(state, unit, anchor));
    for (const passedHazard of passedHazards) {
      if (
        triggerHazard(
          passedHazard.terrain,
          'Проход через Опасный ландшафт',
          passedHazard.hex,
        )
      ) {
        return true;
      }
    }

    // «Ядовитое Облако»: вход/выход или завершение движения в облаке.
    const touchedCloud =
      tile.kind !== 'leap' &&
      path.some(anchor => poisonCloudUnderFootprint(state, unit, anchor));
    if (touchedCloud) {
      const moving = units.find(item => item.id === unit.id);
      if (moving && moving.hp > 0 && !moving.dead) {
        const applied = addStateMarker(moving, 'poisoned');
        units = units.map(item =>
          item.id === moving.id ? applied.unit : item,
        );
        entries.push({
          text: applied.applied
            ? `«Ядовитое Облако»: «${moving.name}» получает Маркер «Отравление».`
            : (applied.reason ?? '«Ядовитое Облако»: Маркер не применён.'),
          step: 'Шаг 7',
        });
      }
    }

    for (const entry of hitEntries) {
      get().dispatchGameEvent({
        type: 'whirlwindEntered',
        turn: state.turn,
        unitId: unit.id,
        player: unit.player,
        whirlwindId: entry.whirlwind.id,
        position: to,
      });
    }

    units = syncBoundItemUnits(units, state.hexsonCenters, terrainAfterMove);
    set({
      units,
      stats,
      faithMarkers: moveFaith,
      faithByDomain: moveFaithByDomain,
      lastMove: {
        unitId: unit.id,
        player: unit.player,
        hexes: Math.max(0, path.length - 1),
      },
      terrain: terrainAfterMove,
      scenarioMarkers: syncScenarioMarkers(
        scenarioMarkers,
        units,
        state.hexsonCenters,
        state.terrain,
      ),
      selectionStack: state.selectionStack.filter(
        request => request.payload?.purpose !== 'moveDestination',
      ),
      activation: {
        ...activation,
        usage: {
          actionIds: [...activation.usage.actionIds, tile.id],
          attackUsed: activation.usage.attackUsed,
          timeSpent: activation.usage.timeSpent + tile.timeCost,
          rotationCost: activation.usage.rotationCost ?? 0,
          movementRange:
            activation.usage.movementRange ?? Math.max(0, path.length - 1),
          movementDistance:
            (activation.usage.movementDistance ?? 0) +
            Math.max(0, path.length - 1),
        },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        hazardsTriggered,
        selectedTargetId: null,
        counterOptions: [],
        pendingCounters: [],
        pendingWhirlwindHits: hitContexts,
      },
      reachable: [],
    });

    addLogs(entries);
    recordJournalEvent({
      type: 'move',
      step: 'Шаг 7',
      player: unit.player,
      actor: journalUnitRef(unit),
      action: journalActionRef(tile),
      from: { ...unit.position },
      to: { q: to.q, r: to.r },
      amount: Math.max(0, path.length - 1),
      data: {
        path: path.map(cell => ({ q: cell.q, r: cell.r })),
        timeCost: tile.timeCost,
        hazardsTriggered,
        whirlwindHits: hitContexts.map(hit => hit.context.whirlwindId),
      },
    });
    get().dispatchGameEvent({
      type: 'moveEnd',
      turn: state.turn,
      unitId: unit.id,
      player: unit.player,
      amount: Math.max(0, path.length - 1),
    });

    if (hitContexts.length > 0) {
      get().resolveNextPendingWhirlwindHit();
    }

    if (isSideWiped(units)) get().finishMatch();
    return true;
  },

  continueAttack: (skipAgility = false, agilityRerollIds) => {
    const state = get();
    const stage = state.pendingAttackStage;
    if (!stage) return;
    if (state.godReactionWindow) return;
    const window = godCombatWindowFor(state, stage);
    if (window) {
      if (state.godReactionSkipKey === window.key) {
        set({ godReactionSkipKey: null });
      } else {
        set({
          godReactionWindow: { ...window, resumeSkipAgility: skipAgility },
          godPriority: window.player,
        });
        log(
          `${playerTitle(window.player)}: окно Карт Богов — ${window.title}.`,
          'Карты Богов',
        );
        return;
      }
    }
    get().confirmAttack(stage.targetId, {
      skipReactions: true,
      skipAgility,
      agilityRerollIds,
    });
  },

  setDefenseCriticalStrategy: strategy => {
    const state = get();
    const stage = state.pendingAttackStage;
    if (!stage || stage.phase !== 'comparison') return;
    const staged: StagedAttack = {
      ...stage.staged,
      ctx: { ...stage.staged.ctx, defenseCriticalStrategy: strategy },
    };
    set({
      pendingAttackStage: {
        ...stage,
        ctx: staged.ctx,
        staged,
      },
    });
  },

  spendEtherCrystalReroll: dieIds => {
    const state = get();
    const stage = state.pendingAttackStage;
    if (!stage) return;
    const actorId =
      stage.phase === 'attackerReroll' ? stage.attackerId : stage.targetId;
    const actor = state.units.find(unit => unit.id === actorId);
    if (!actor) return;
    if (stage.phase !== 'attackerReroll' && stage.phase !== 'defenderDefenseReroll') {
      log('Кристаллы Эфира тратятся только на Шагах 4 и 8.', 'Шаг 4');
      return;
    }
    const side = stage.phase === 'attackerReroll' ? 'attack' : 'defense';
    const dice = side === 'attack' ? stage.staged.attackDice : stage.staged.defenseDice;
    const selected = dieIds?.filter(id =>
      dice.some(die => die.id === id && die.type === side),
    );
    const selectedIds = selected?.length ? selected : undefined;
    const count = selectedIds?.length ?? 1;
    if ((state.crystals[actor.player] ?? 0) < count) {
      log(
        `У «${actor.name}» не хватает Кристаллов Эфира: нужно ${count}, есть ${state.crystals[actor.player] ?? 0}.`,
        'Шаг 4',
      );
      return;
    }
    const next = spendCrystalReroll(stage.staged, side, selectedIds);
    if (next === stage.staged) {
      log('Нет подходящего кубика для переброса за Кристалл Эфира.', 'Шаг 4');
      return;
    }
    const preview = stagedAttackPreview(next);
    set({
      crystals: {
        ...state.crystals,
        [actor.player]: state.crystals[actor.player] - count,
      },
      pendingAttackStage: {
        ...stage,
        attackDice: next.attackDice,
        defenseDice: next.defenseDice,
        steps: next.steps,
        staged: next,
        ctx: next.ctx,
      },
      pendingAttack: state.pendingAttack
        ? { ...state.pendingAttack, result: preview }
        : state.pendingAttack,
    });
    log(
      `«${actor.name}» тратит ${count} Кристалл(ов) Эфира на переброс ${count} кубик(ов). Дальнейшие перебросы этого броска запрещены.`,
      stage.phase === 'attackerReroll' ? 'Шаг 4' : 'Шаг 8',
    );
  },

  selectAttackTarget: targetId => {
    const state = get();
    const activation = state.activation;
    if (!activation || !activation.targetIds.includes(targetId)) {
      log('Эта цель недоступна для выбранного Действия.', 'Шаг 6');
      return;
    }
    const attackSelection = [...state.selectionStack]
      .reverse()
      .find(request => request.payload?.purpose === 'attackTarget');
    set({
      activation: {
        ...activation,
        selectedTargetId: targetId,
        targetConfirmed: false,
        counterOptions: [],
        pendingCounters: [],
      },
      // Новый выбор цели — новый выбор защищающегося.
      defenseChoice: 'defend',
      reachable: [],
      selectionStack: attackSelection
        ? selectOption(state.selectionStack, targetId)
        : state.selectionStack,
    });
    log('Цель выбрана. Подтвердите атаку или выберите другую цель.', 'Шаг 6');
  },

  confirmAttack: (targetId, options = {}) => {
    const state = get();
    if (state.pendingStep11) {
      log('Сначала завершите окно Шага 11.', 'Шаг 11');
      return;
    }
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return;
    }
    const activation = state.activation;
    if (!activation || !activation.selectedActionId) {
      log('Сначала заявите Действие Атаки.', 'Шаг 5');
      return;
    }

    const attacker = state.units.find(item => item.id === activation.unitId);
    const markerTarget = state.scenarioMarkers.find(marker => marker.id === targetId);
    let target = state.units.find(item => item.id === targetId);
    let preAttackUnits: Unit[] | null = null;
    if (!attacker || (!target && !markerTarget)) return;

    if (!activation.targetIds.includes(targetId)) {
      log(
        `«${target?.name ?? (markerTarget?.kind === 'undead' ? 'Эфирная Нежить' : 'Связанный Маркер')}» не является легальной целью.`,
        'Шаг 1',
      );
      return;
    }

    const attackerTerrain = terrainAt(state.terrain, attacker.position);
    const baseTile = actionById(attacker, activation.selectedActionId, attackerTerrain);
    if (!baseTile) return;
    let tile = scenarioActionTile(attacker, baseTile);
    if (
      tile.kind === 'rangedAttack' &&
      !tile.effectOnCritical &&
      poisonArrowsProtects(state, attacker)
    ) {
      tile = { ...tile, effectOnCritical: 'poisoned' };
    }
    if (
      tile.kind === 'meleeAttack' &&
      hasDemonSlayerAura(attacker, state.units, state.hexsonCenters)
    ) {
      tile = { ...tile, circular: true };
    }
    const blessingDomain = (
      Object.keys(state.faithByDomain[attacker.player]) as DomainSlug[]
    ).find(
      domain =>
        state.faithByDomain[attacker.player][domain] >= 2 &&
        !attacker.blessingOtraaksUsed &&
        hasAbility(attacker, 'БЛАГОСЛОВЕНИЕ ОТРААКСА') &&
        tile.kind === 'meleeAttack',
    );
    if (blessingDomain) {
      tile = { ...tile, armorPiercing: 2 };
    }
    if (
      tile.ether &&
      etherActionBlockedByAura(attacker, state.units, state.hexsonCenters)
    ) {
      log(
        `«Отрицатель Эфира»: «${attacker.name}» не может совершать Эфирные действия рядом с врагом.`,
        'Шаг 5',
      );
      return;
    }
    if (
      target &&
      tile.ether &&
      hasPrayerWallProtection(target, state.units, state.hexsonCenters)
    ) {
      log(
        `«Писания Стены Веры»: «${target.name}» не может стать целью Эфирного действия.`,
        'Шаг 1',
      );
      return;
    }

    // «Не трогай Отпрыска!/Отца!»: союзник-защитник бьёт до вражеской атаки.
    if (target) {
      const protectedTarget = target;
      const protector = deployedUnits(state.units).find(ally => {
        if (
          ally.player !== protectedTarget.player ||
          ally.id === protectedTarget.id
        ) {
          return false;
        }
        const protectsOffspring =
          hasAbility(ally, 'НЕ ТРОГАЙ ОТПРЫСКА!') &&
          /ЧАЗЗ/i.test(protectedTarget.name);
        const protectsFather =
          hasAbility(ally, 'НЕ ТРОГАЙ ОТЦА!') &&
          /АБГОРР/i.test(protectedTarget.name);
        return (
          (protectsOffspring || protectsFather) &&
          !ally.activated &&
          unitDistance(ally, attacker, state.hexsonCenters) <=
            effectiveRunMovement(ally)
        );
      });
      if (protector) {
        const outcome = resolveFreeAttack(
          state,
          protector,
          attacker,
          attacker.id,
          'Защита союзника',
        );
        if (outcome) {
          set({
            units: outcome.units,
            stats: outcome.stats,
            faithMarkers: outcome.faithMarkers,
            faithByDomain: outcome.faithByDomain,
          });
          addLogs(outcome.logs.map(text => ({ text, step: 'Шаг 6' })));
          return;
        }
      }
    }

    // «Прикрой Меня!»: цель подменяется союзным Импом.
    if (
      target &&
      tile.kind === 'rangedAttack' &&
      hasAbility(target, 'ПРИКРОЙ МЕНЯ!')
    ) {
      const coveredTarget = target;
      const bodyguard = deployedUnits(state.units).find(
        ally =>
          ally.player === coveredTarget.player &&
          ally.id !== coveredTarget.id &&
          /(ИМП|КАТТИМП|ЭТТИМП)/i.test(ally.name) &&
          unitDistance(ally, coveredTarget, state.hexsonCenters) <= 2,
      );
      if (bodyguard) {
        const targetPosition = coveredTarget.position;
        const bodyguardPosition = bodyguard.position;
        preAttackUnits = state.units.map(item => {
          if (item.id === coveredTarget.id) {
            return { ...item, position: bodyguardPosition };
          }
          if (item.id === bodyguard.id) {
            return { ...item, position: targetPosition };
          }
          return item;
        });
        target =
          preAttackUnits.find(item => item.id === bodyguard.id) ?? bodyguard;
        set({ units: preAttackUnits });
        log(
          `«Прикрой Меня!»: «${coveredTarget.name}» меняется местами с «${bodyguard.name}»; цель атаки — «${bodyguard.name}».`,
          'Шаг 6',
        );
      }
    }

    const legality = checkActionLegality(attacker, tile, activation.usage);
    if (!legality.allowed) {
      log(legality.reason ?? 'Атака недоступна.', 'Шаг 5');
      return;
    }

    if (!options.skipReactions && !activation.targetConfirmed) {
      const counterOptions =
        !markerTarget && tile.kind === 'meleeAttack'
          ? counterOptionsFor(state, attacker)
          : [];
      set({
        activation: {
          ...activation,
          selectedTargetId: targetId,
          targetConfirmed: true,
          counterOptions,
          pendingCounters: [],
        },
        reachable: [],
      });
      log(
        `Цель подтверждена: «${target?.name ?? 'маркер сценария'}». Цель можно изменить до этого момента; теперь разрешите атаку.`,
        'Шаг 6',
      );
      return;
    }

    if (markerTarget) {
      const markerName =
        markerTarget.kind === 'undead' ? 'Эфирная Нежить' : 'Связанный Маркер-Пленник';
      const attackDice = rollPool({
        attack:
          (tile.pool?.attack ?? 1) + (attacker.concentration > 0 ? 1 : 0),
        agility: tile.pool?.agility ?? 0,
        mastery: tile.pool?.mastery ?? 0,
      });
      const defenseDice = rollPool({
        attack: 0,
        agility: 0,
        mastery: 0,
        defense: markerTarget.defense ?? 1,
      });
      const attackSuccesses = attackDice.filter(
        die => (die.type === 'attack' || die.type === 'mastery') && die.face !== 'blank',
      ).length;
      const defenseSuccesses = defenseDice.filter(
        die => die.type === 'defense' && die.face !== 'blank',
      ).length;
      const damage = Math.max(0, attackSuccesses - defenseSuccesses) * (tile.damage ?? 1);

      // «Жатва Отраакса»: союзная миниатюра в смежном с Пленником Гексе
      // может принять весь урон вместо маркера.
      const bodyguard =
        markerTarget.kind === 'bound' && markerTarget.homeOwner && damage > 0
          ? deployedUnits(state.units)
              .filter(
                unit =>
                  unit.player === markerTarget.homeOwner &&
                  unitFootprint(unit, state.hexsonCenters).hexes.some(
                    hex => hexDistance(hex, markerTarget.position) <= 1,
                  ),
              )
              .sort((a, b) => b.hp - a.hp)[0]
          : undefined;
      if (bodyguard) {
        const result = damageUnit(
          { ...state, units: state.units, stats: state.stats },
          bodyguard.id,
          damage,
        );
        set({
          units: result.units,
          stats: result.stats,
          activation: {
            ...activation,
            usage: {
              actionIds: [...activation.usage.actionIds, tile.id],
              attackUsed: true,
              timeSpent: activation.usage.timeSpent + tile.timeCost,
            },
            selectedActionId: null,
            reachable: [],
            targetIds: [],
            selectedTargetId: null,
            counterOptions: [],
            pendingCounters: [],
          },
          reachable: [],
        });
        addLogs([
          {
            text: `Шаг 2: «${attacker.name}» атакует Пленника: ${describeDice(attackDice)}; защита → ${describeDice(defenseDice)}; ${damage} урона перенесено на «${bodyguard.name}».`,
            step: 'Шаг 2',
          },
          ...result.logs.map(text => ({ text, step: 'Шаг 11' })),
        ]);
        if (isSideWiped(result.units)) get().finishMatch();
        return;
      }

      const hp = Math.max(0, (markerTarget.hp ?? 1) - damage);
      const killed = hp <= 0;
      let stats = state.stats;
      let markers = state.scenarioMarkers.map(marker =>
        marker.id === markerTarget.id
          ? {
              ...marker,
              hp,
              damageBy: {
                ...(marker.damageBy ?? {}),
                [attacker.player]:
                  (marker.damageBy?.[attacker.player] ?? 0) + damage,
              },
            }
          : marker,
      );
      if (killed) {
        if (markerTarget.kind === 'undead') {
          const damageBy = markerTarget.damageBy ?? {};
          const player1Damage = (damageBy.player1 ?? 0) + (attacker.player === 'player1' ? damage : 0);
          const player2Damage = (damageBy.player2 ?? 0) + (attacker.player === 'player2' ? damage : 0);
          const winner: PlayerId | null =
            player1Damage === player2Damage
              ? null
              : player1Damage > player2Damage
                ? 'player1'
                : 'player2';
          if (winner) {
            stats = {
              ...stats,
              [winner]: {
                ...stats[winner],
                etherUndeadKills: stats[winner].etherUndeadKills + 1,
              },
            };
          } else {
            stats = {
              ...stats,
              player1: {
                ...stats.player1,
                etherUndeadKills: stats.player1.etherUndeadKills + 1,
              },
              player2: {
                ...stats.player2,
                etherUndeadKills: stats.player2.etherUndeadKills + 1,
              },
            };
          }
        } else if (markerTarget.homeOwner) {
          stats = {
            ...stats,
            [markerTarget.homeOwner]: {
              ...stats[markerTarget.homeOwner],
              prisonersLost: stats[markerTarget.homeOwner].prisonersLost + 1,
            },
            [attacker.player]: {
              ...stats[attacker.player],
              prisonersKilled: stats[attacker.player].prisonersKilled + 1,
            },
          };
        }
        markers = markers.filter(marker => marker.id !== markerTarget.id);
      }
      set({
        units: state.units.map(unit =>
          unit.id === attacker.id
            ? {
                ...unit,
                timeMarkers: unit.timeMarkers - tile.timeCost,
                concentration: 0,
              }
            : unit,
        ),
        scenarioMarkers: markers,
        stats,
        activation: {
          ...activation,
          usage: {
            actionIds: [...activation.usage.actionIds, tile.id],
            attackUsed: true,
            timeSpent: activation.usage.timeSpent + tile.timeCost,
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        },
        reachable: [],
      });
      addLogs([
        {
          text: `Шаг 2: «${attacker.name}» атакует ${markerName}: ${describeDice(attackDice)}.`,
          step: 'Шаг 2',
        },
        {
          text: `Шаг 6: защита → ${describeDice(defenseDice)}; ${damage} урона.`,
          step: 'Шаг 6',
        },
        {
          text: killed
            ? `${markerName} уничтожен(а).`
            : `${markerName}: осталось ${hp}/${markerTarget.maxHp ?? hp} Жизней.`,
          step: 'Шаг 11',
        },
      ]);
      if (isSideWiped(get().units)) get().finishMatch();
      return;
    }

    if (!target) return;

    // Шаг 6: перед отыгрышем Ближней Атаки защищающиеся могут заявить
    // Встречную Атаку. Сначала фиксируем цель и показываем варианты Реакций.
    const isMeleeAttack = tile.kind === 'meleeAttack';
    if (isMeleeAttack && !options.skipReactions) {
      if (activation.selectedTargetId && activation.selectedTargetId !== targetId) {
        if (activation.pendingCounters.length > 0) {
          log(
            'Встречные Атаки уже заявлены — цель Ближней Атаки изменить нельзя. Разрешите атаку по выбранной цели.',
            'Шаг 6',
          );
          return;
        }
        const newOptions = counterOptionsFor(state, attacker);
        set({
          activation: {
            ...activation,
            selectedTargetId: targetId,
            counterOptions: newOptions,
            pendingCounters: [],
          },
        });
        log(`Шаг 6: цель Ближней Атаки изменена на «${target.name}».`, 'Шаг 6');
        return;
      }

      if (!activation.selectedTargetId) {
        const counterOptions = counterOptionsFor(state, attacker);
        if (counterOptions.length > 0) {
          set({
            activation: {
              ...activation,
              selectedTargetId: targetId,
              counterOptions,
              pendingCounters: [],
            },
            reachable: [],
          });
          log(
            `Шаг 6: «${attacker.name}» атакует «${target.name}». Защищающиеся могут заявить Встречную Атаку: ${counterOptions
              .map(option => `«${option.name}»`)
              .join(', ')}.`,
            'Шаг 6',
          );
          return;
        }
      }
    }

    const withoutAttackSelection = get().selectionStack.filter(
      request => request.payload?.purpose !== 'attackTarget',
    );
    if (withoutAttackSelection.length !== get().selectionStack.length) {
      set({ selectionStack: withoutAttackSelection });
    }

    const visibility = canSeeInState(state, attacker, target);
    const {
      context: attackContext,
      poorVisibility,
      fearBlocks,
      noDamage,
    } = buildAttackContextFor(state, attacker, target, tile, {
      evasion: options.evasion,
    });
    const parryCounter = (activation.pendingCounters ?? [])
      .map(counter => {
        const reactor = state.units.find(item => item.id === counter.unitId);
        const counterTile = reactor?.attackTiles.find(
          item => item.id === counter.tileId,
        );
        return { reactor, tile: counterTile };
      })
      .find(
        entry =>
          entry.reactor?.id === target.id &&
          entry.tile?.parry &&
          !tile.assault &&
          (tile.damage ?? 0) < target.maxHp,
      );
    if (parryCounter) {
      attackContext.parry = true;
    }
    const overload =
      activation.overload && tile.kind === 'meleeAttack'
        ? overloadProfile(attacker)
        : null;

    const stage = state.pendingAttackStage;
    if (!stage) {
      const staged = beginStagedAttack(attackContext, target.name);
      const preview = stagedAttackPreview(staged);
      set({
        pendingAttackStage: {
          attackerId: attacker.id,
          targetId: target.id,
          phase: staged.phase,
          attackDice: staged.attackDice,
          defenseDice: staged.defenseDice,
          steps: staged.steps,
          ctx: staged.ctx,
          staged,
        },
        pendingAttack: {
          attackerId: attacker.id,
          targetId: target.id,
          attackerName: attacker.name,
          targetName: target.name,
          result: preview,
        },
      });
      log(
        'Шаг 2: Бросок Атаки выполнен. Подтвердите Шаг 3 — Ловкость атакующего.',
        'Шаг 2',
      );
      return;
    }

    const refreshedStaged: StagedAttack = {
      ...stage.staged,
      ctx: {
        ...stage.staged.ctx,
        defenseBonus: attackContext.defenseBonus,
        attackerEffects: attackContext.attackerEffects,
        defenderEffects: attackContext.defenderEffects,
        defenderWounded: attackContext.defenderWounded,
        defenderStatuses: attackContext.defenderStatuses,
        defender: attackContext.defender,
      },
    };

    const advanced = advanceStagedAttack(refreshedStaged, {
      skipAgility: options.skipAgility,
      agilityRerollIds: options.agilityRerollIds,
    });
    const nextStage = advanced.state;

    if (!advanced.result) {
      const preview = stagedAttackPreview(nextStage);
      set({
        pendingAttackStage: {
          ...stage,
          phase: nextStage.phase,
          attackDice: nextStage.attackDice,
          defenseDice: nextStage.defenseDice,
          steps: nextStage.steps,
          ctx: nextStage.ctx,
          staged: nextStage,
        },
        pendingAttack: {
          attackerId: attacker.id,
          targetId: target.id,
          attackerName: attacker.name,
          targetName: target.name,
          result: preview,
        },
      });
      log(preview.summary, `Шаг ${nextStage.phase === 'damage' ? 9 : 2}`);
      return;
    }

    const result = advanced.result;
    set({ pendingAttackStage: null });
    get().dispatchGameEvent({
      type: 'attackRoll',
      turn: state.turn,
      unitId: attacker.id,
      player: attacker.player,
      attackerId: attacker.id,
      defenderId: target.id,
      amount: result.damageToDefender,
      damageType: result.damageType,
    });
    get().dispatchGameEvent({
      type: 'defenseRoll',
      turn: state.turn,
      unitId: target.id,
      player: target.player,
      attackerId: attacker.id,
      defenderId: target.id,
      amount: result.damageToDefender,
      damageType: result.damageType,
    });

    // Заявленные Встречные Атаки: бросаются одновременно с основной.
    const declaredCounters = (activation.pendingCounters ?? [])
      .map(counter => {
        const reactor = state.units.find(item => item.id === counter.unitId);
        const counterTile = reactor?.attackTiles.find(item => item.id === counter.tileId);
        if (
          !reactor ||
          reactor.hp <= 0 ||
          reactor.dead ||
          !counterTile ||
          (!counterTile.kind.startsWith('melee') &&
            !(counterTile.kind === 'rangedAttack' && counterTile.assault))
        ) {
          return null;
        }
        if (
          reactor.defenseArcs &&
          defenseArcFor(reactor, attacker, state.hexsonCenters) !== 'front'
        ) {
          return null;
        }
        const counterKind =
          counterTile.kind === 'rangedAttack' ? 'ranged' : 'melee';
        if (
          attackDistance(
            reactor,
            attacker,
            state.hexsonCenters,
            counterKind,
          ) > targetMaxRange(attacker, counterTile.range, counterKind)
        ) {
          return null;
        }
        if (
          tile.firstStrike &&
          !result.immune &&
          result.damageToDefender >= target.hp
        ) {
          log(
            `Первый Удар: «${target.name}» погибает до Встречных Атак.`,
            'Шаг 6',
          );
          return null;
        }
        const spearWallBonus =
          counterKind === 'melee'
            ? spearWallBonusFor(state, reactor, attacker)
            : 0;
        return {
          reactor,
          tile: counterTile,
          spearWallBonus,
          firstStrike: spearWallFirstStrikeFor(reactor, attacker),
        };
      })
      .filter(
        (
          entry,
        ): entry is {
          reactor: Unit;
          tile: ActionTile;
          spearWallBonus: number;
          firstStrike: boolean;
        } => entry !== null,
      );

    const counterResults = declaredCounters.map(
      ({ reactor, tile: counterTile, spearWallBonus, firstStrike }) => {
      const counterPoorVisibility =
        unitInPoorVisibilityZone(state, reactor) ||
        unitInPoorVisibilityZone(state, attacker);
      const effectiveCounterTile =
        counterTile.kind === 'rangedAttack' &&
        !counterTile.effectOnCritical &&
        poisonArrowsProtects(state, reactor)
          ? { ...counterTile, effectOnCritical: 'poisoned' as const }
          : counterTile;
      const counterDefenseArc = defenseArcFor(
        attacker,
        reactor,
        state.hexsonCenters,
      );
      const counterMirage = miragePenaltyFor(attacker, {
        area: Boolean(effectiveCounterTile?.area),
        multi: Boolean(
          effectiveCounterTile?.chain || effectiveCounterTile?.circular,
        ),
      });
      const counterResult = resolveAttack(
        {
          action: effectiveCounterTile,
          kind: effectiveCounterTile.kind === 'meleeAttack' ? 'melee' : 'ranged',
          // «Град Ударов» и «Генератор Миража» ограничивают кубики.
          suppressMasteryAgility:
            hasAbility(attacker, 'ГРАД УДАРОВ') || counterMirage.suppress,
          masteryPenalty: counterMirage.mastery,
          agilityPenalty: counterMirage.agility,
          cleave: Boolean(effectiveCounterTile.cleave),
          suppressAttackerFaith: faithCritSuppressed(
            reactor,
            state.units,
            state.hexsonCenters,
          ),
          suppressDefenderFaith: faithCritSuppressed(
            attacker,
            state.units,
            state.hexsonCenters,
          ),
          ignoreDefenseDice: Boolean(attacker.noShieldDiceUntilActivation),
          parry:
            Boolean(tile.parry) &&
            !counterTile.assault &&
            (counterTile.damage ?? 0) < attacker.maxHp,
          damageBonus:
            counterTile.kind === 'rangedAttack'
              ? (reactor.rangedDamageBonus ?? 0)
              : 0,
          poorVisibility: counterPoorVisibility,
          attackerEffects: reactor.effects,
          defenderEffects: attacker.effects,
          defenderKeywords: attacker.keywords,
          defenderWounded: attacker.hp < attacker.maxHp,
          defenderStatuses: attacker.statuses,
          attackerBonuses: {
            concentration: blocksConcentration(attacker, reactor)
              ? 0
              : reactor.concentration,
            hunger: reactor.statuses.includes('hunger') && counterTile.kind === 'meleeAttack',
            nearEtherCrystals: false,
            meleeAttackBonus:
              meleeAttackBonusFor(reactor) + spearWallBonus,
            meleeMasteryBonus: reactor.meleeMasteryBonusUntilActivation ?? 0,
            meleeAgilityBonus: reactor.meleeAgilityBonusUntilActivation ?? 0,
            rangedAttackBonus:
              (reactor.rangedAttackBonus ?? 0) +
              (reactor.rangedAttackBonusUntilActivation ?? 0),
            rangedMasteryBonus:
              reactor.rangedMasteryBonusUntilActivation ?? 0,
            equipmentAgility: reactor.equipmentBonuses?.attackAgility ?? 0,
          },
          defenseBonus:
            attacker.defenseBonus +
            statusDefenseBonus(attacker) +
            typedDefenseBonus(attacker, counterTile.damageType) +
            bigMiniatureDefenseBonus(
              attacker,
              reactor,
              state.terrain,
              state.hexsonCenters,
              smokeCoverHexsons(state),
            ),
          defender: {
            name: attacker.name,
            size: attacker.size,
            defensePool: scenarioDefensePool(attacker, counterDefenseArc),
            meleeAction: attacker.attackTiles.find(item => item.kind === 'meleeAttack'),
            maxHp: attacker.maxHp,
            properties: unitProperties(attacker),
        ignoreArmorRules: attacker.ignoreArmorRules,
        ignoreArmorPiercing: attacker.ignoreArmorPiercing,
        ignoreCrushing:
          hasWalkingArmor(attacker) && (counterTile.damage ?? 0) === 5,
        equipmentBonuses: attacker.equipmentBonuses,
            technique: attacker.technique,
            frontArc: counterDefenseArc === 'front',
          },
        },
        attacker.name,
      );
      return {
        reactor,
        tile: counterTile,
        result: counterResult,
        spearWallBonus,
        firstStrike,
      };
    });

    // «Стена Копий»: Первый Удар Встречной Атаки отменяет основную атаку,
    // если защищающийся убивает Крупную, Большую или Огромную миниатюру.
    const spearWallFirstStrike = counterResults.some(
      counter =>
        counter.firstStrike &&
        !counter.result.immune &&
        counter.result.damageToDefender >= attacker.hp,
    );
    if (spearWallFirstStrike) {
      result.damageToDefender = 0;
      result.stateMarker = null;
      result.effectMarkers = [];
      result.effectStatuses = [];
    }

    const counterDamageToAttacker = counterResults.reduce(
      (sum, counter) => sum + counter.result.damageToDefender,
      0,
    );

    const entries: BattleLog[] = [
      ...(spearWallFirstStrike
        ? [
            createNewLog(
              `Первый Удар «Стены Копий»: основная атака «${attacker.name}» отменена.`,
              'Шаг 6',
            ),
          ]
        : []),
      createNewLog(
        `Шаг 6: «${attacker.name}» атакует «${target.name}» действием «${tile.name}».` +
          (poorVisibility ? ' Зона Плохой Видимости: успехи Атаки перебрасываются.' : '') +
          (visibility.inBlindZone ? ' Цель в Слепой Зоне.' : ''),
        'Шаг 6',
      ),
      ...result.steps.map(stepLog =>
        createNewLog(`Шаг ${stepLog.step}: ${stepLog.title} — ${stepLog.detail}`, `Шаг ${stepLog.step}`),
      ),
      ...(fearBlocks
        ? [
            createNewLog(
              `«${target.name}» обладает Страхом: Концентрация атакующего не добавляет Кубики Атаки.`,
              'Шаг 2',
            ),
          ]
        : []),
      ...counterResults.flatMap(counter => [
        createNewLog(
          `Шаг 6: Встречная Атака «${counter.reactor.name}» действием «${counter.tile.name}» по «${attacker.name}».`,
          'Шаг 6',
        ),
        ...(counter.spearWallBonus > 0
          ? [
              createNewLog(
                `«Стена Копий»: +${counter.spearWallBonus} красных кубика к Встречной Атаке.`,
                'Шаг 6',
              ),
            ]
          : []),
        ...(hasAbility(attacker, 'ГРАД УДАРОВ')
          ? [
              createNewLog(
                `«Град Ударов»: «${counter.reactor.name}» не использует Кубики Мастерства и Ловкости.`,
                'Шаг 6',
              ),
            ]
          : []),
        ...counter.result.steps.map(stepLog =>
          createNewLog(
            `Встречная Атака, шаг ${stepLog.step}: ${stepLog.title} — ${stepLog.detail}`,
            `Шаг ${stepLog.step}`,
          ),
        ),
      ]),
    ];

    recordJournalEvent({
      type: 'attack',
      step: 'Шаг 6',
      player: attacker.player,
      actor: journalUnitRef(attacker),
      target: journalUnitRef(target),
      action: journalActionRef(tile),
      to: { ...target.position },
      amount: result.damageToDefender,
      data: {
        kind: tile.kind,
        damageType: result.damageType,
        attackDice: result.attackDice,
        defenseDice: result.defenseDice,
        defenseChoice: options.evasion ? 'evasion' : state.defenseChoice,
        attackSucceeded: result.attackSucceeded,
        immune: result.immune,
        damage: result.damageToDefender,
        damageToAttacker: result.damageToAttacker,
        targetHpBefore: target.hp,
        targetMaxHp: target.maxHp,
        poorVisibility,
        blindZone: visibility.inBlindZone,
        stateMarker: result.stateMarker,
        effectMarkers: result.effectMarkers,
        effectStatuses: result.effectStatuses,
        counters: counterResults.map(counter => ({
          unit: journalUnitRef(counter.reactor),
          action: journalActionRef(counter.tile),
          damageToAttacker: counter.result.damageToDefender,
        })),
      },
    });

    // Затраты Маркеров Времени и учёт использования Действий.
    const spentAttacker: Unit = {
      ...attacker,
      timeMarkers: attacker.timeMarkers - tile.timeCost,
      concentration: 0,
    };

    let units = (preAttackUnits ?? state.units).map(item =>
      item.id === attacker.id ? spentAttacker : item,
    );
    let stats = state.stats;
    let poisonClouds = state.poisonClouds;
    let smokeCharges = state.smokeCharges;
    let faithMarkers: Record<PlayerId, number> = { ...state.faithMarkers };
    let faithByDomain = { ...state.faithByDomain };
    if (blessingDomain) {
      faithByDomain = {
        ...faithByDomain,
        [attacker.player]: {
          ...faithByDomain[attacker.player],
          [blessingDomain]: faithByDomain[attacker.player][blessingDomain] - 2,
        },
      };
      faithMarkers = {
        ...faithMarkers,
        [attacker.player]: Math.max(0, faithMarkers[attacker.player] - 2),
      };
      units = units.map(item =>
        item.id === attacker.id
          ? { ...item, blessingOtraaksUsed: true }
          : item,
      );
    }

    if (
      tile.kind === 'rangedAttack' &&
      hasAbility(attacker, 'БЫСТРАЯ ПЕРЕЗАРЯДКА') &&
      !attacker.quickReloadUsed
    ) {
      units = units.map(item =>
        item.id === attacker.id
          ? { ...item, quickReloadUsed: true }
          : item,
      );
    }

    // «Мы-Покорители!»: по одному перебросу красного и белого кубика.
    let conquerorCrystals = { ...state.crystals };
    if (
      hasAbility(attacker, 'МЫ-ПОКОРИТЕЛИ!') &&
      !attacker.weConquerorsRedUsed &&
      conquerorCrystals[attacker.player] > 0
    ) {
      conquerorCrystals = {
        ...conquerorCrystals,
        [attacker.player]: conquerorCrystals[attacker.player] - 1,
      };
      units = units.map(item =>
        item.id === attacker.id
          ? { ...item, weConquerorsRedUsed: true }
          : item,
      );
    }
    if (
      target &&
      hasAbility(target, 'МЫ-ПОКОРИТЕЛИ!') &&
      !target.weConquerorsWhiteUsed &&
      conquerorCrystals[target.player] > 0
    ) {
      conquerorCrystals = {
        ...conquerorCrystals,
        [target.player]: conquerorCrystals[target.player] - 1,
      };
      units = units.map(item =>
        item.id === target!.id
          ? { ...item, weConquerorsWhiteUsed: true }
          : item,
      );
    }
    if (
      conquerorCrystals.player1 !== state.crystals.player1 ||
      conquerorCrystals.player2 !== state.crystals.player2
    ) {
      set({ crystals: conquerorCrystals });
    }

    // Маркеры Веры за Критические Успехи: атакующему — за бросок Атаки,
    // защищающемуся — за Бросок Защиты.
    const attackerFaith = creditFaithMarkers(
      faithMarkers,
      faithByDomain,
      stats,
      attacker.player,
      result.faithToAttacker,
      attacker.domain,
      attacker,
    );
    faithMarkers = attackerFaith.faithMarkers;
    faithByDomain = attackerFaith.faithByDomain;
    stats = attackerFaith.stats;

    const defenderFaith = creditFaithMarkers(
      faithMarkers,
      faithByDomain,
      stats,
      target.player,
      result.faithToDefender,
      target.domain,
      target,
    );
    faithMarkers = defenderFaith.faithMarkers;
    faithByDomain = defenderFaith.faithByDomain;
    stats = defenderFaith.stats;

    // Вера за броски Встречных Атак: реакционер — за Атаку, основная
    // миниатюра — за Броски Защиты от этих атак.
    for (const counter of counterResults) {
      const counterAttackerFaith = creditFaithMarkers(
        faithMarkers,
        faithByDomain,
        stats,
        counter.reactor.player,
        counter.result.faithToAttacker,
        counter.reactor.domain,
        counter.reactor,
      );
      faithMarkers = counterAttackerFaith.faithMarkers;
      faithByDomain = counterAttackerFaith.faithByDomain;
      stats = counterAttackerFaith.stats;

      const counterDefenderFaith = creditFaithMarkers(
        faithMarkers,
        faithByDomain,
        stats,
        attacker.player,
        counter.result.faithToDefender,
        attacker.domain,
        attacker,
      );
      faithMarkers = counterDefenderFaith.faithMarkers;
      faithByDomain = counterDefenderFaith.faithByDomain;
      stats = counterDefenderFaith.stats;
    }

    const circularTargets = tile.circular
      ? deployedUnits(units).filter(
          unit =>
            unit.player !== attacker.player &&
            unit.id !== target.id &&
            unitDistance(attacker, unit, state.hexsonCenters) <= tile.range,
        )
      : [];

    // Иммунитет от Карт Богов и перенаправление «Кары» проверяются до урона.
    const damageTargetNow = units.find(item => item.id === target.id);
    let damageToDefender = result.damageToDefender;
    let damageBlocked = false;
    if (
      damageToDefender > 0 &&
      damageTargetNow?.damageImmunities?.includes(result.damageType)
    ) {
      entries.push(
        createNewLog(
          `Шаг 11: у «${target.name}» Иммунитет к виду урона «${result.damageType}» — урон и эффекты не применяются.`,
          'Шаг 11',
        ),
      );
      damageToDefender = 0;
      damageBlocked = true;
      result.damageToDefender = 0;
      result.stateMarker = null;
      result.effectMarkers = [];
      result.effectStatuses = [];
    }
    if (
      damageToDefender > 0 &&
      isMeleeAttack &&
      refreshedStaged.ctx.redirectDamageToAttacker
    ) {
      const applied = damageUnit(
        { ...state, units, stats },
        attacker.id,
        damageToDefender,
        { deferDeath: true },
      );
      units = applied.units;
      stats = applied.stats;
      entries.push(
        createNewLog(
          `Шаг 11: «Кара» перенаправляет ${damageToDefender} урона с «${target.name}» на «${attacker.name}».`,
          'Шаг 11',
        ),
        ...applied.logs.map(text => createNewLog(text, 'Шаг 11')),
      );
      damageBlocked = true;
      result.damageToDefender = 0;
      result.stateMarker = null;
      result.effectMarkers = [];
      result.effectStatuses = [];
    }
    if (damageBlocked) {
      // Сообщения об иммунитете/перенаправлении уже добавлены выше.
    } else if (damageToDefender > 0) {
      const headhunterDamage =
        hasHeadhunter(attacker) && dealtCriticalDamage(result) ? 1 : 0;
      if (headhunterDamage > 0) {
        entries.push(
          createNewLog(
            `«Охотник за Головами»: критический урон увеличен на 1.`,
            'Шаг 11',
          ),
        );
      }
      const applied = damageUnit(
        { ...state, units, stats },
        target.id,
        damageToDefender + headhunterDamage,
        {
          deferDeath: true,
          killer: attacker,
          attackCritical: dealtCriticalDamage(result),
        },
      );
      units = applied.units;
      stats = applied.stats;
      entries.push(...applied.logs.map(text => createNewLog(text, 'Шаг 11')));
      get().dispatchGameEvent({
        type: 'damageDealt',
        turn: state.turn,
        unitId: target.id,
        player: target.player,
        attackerId: attacker.id,
        defenderId: target.id,
        amount: damageToDefender,
        damageType: result.damageType,
      });
    } else if (noDamage) {
      entries.push(
        createNewLog(
          `Шаг 11: Атака без Урона — Бросок Защиты не совершается; успех Атаки: ${result.attackSucceeded ? 'есть' : 'нет'}.`,
          'Шаг 11',
        ),
      );
    } else {
      entries.push(createNewLog('Шаг 11: урон не нанесён — все успехи Атаки отменены.', 'Шаг 11'));
    }

    for (const secondary of circularTargets) {
      const current = units.find(unit => unit.id === secondary.id);
      if (!current || current.hp <= 0 || current.dead) continue;
      const circular = resolveAttack(
        {
          action: tile,
          kind: 'melee',
          attackerEffects: attacker.effects,
          defenderEffects: current.effects,
          defenderKeywords: current.keywords,
          defenderWounded: current.hp < current.maxHp,
          defenderStatuses: current.statuses,
          defenseBonus:
            current.defenseBonus +
            statusDefenseBonus(current) +
            typedDefenseBonus(current, tile.damageType) +
            bigMiniatureDefenseBonus(
              current,
              attacker,
              state.terrain,
              state.hexsonCenters,
              smokeCoverHexsons(state),
            ),
          defender: {
            name: current.name,
            size: current.size,
            defensePool: scenarioDefensePool(current),
            maxHp: current.maxHp,
            properties: unitProperties(current),
            ignoreArmorRules: current.ignoreArmorRules,
            ignoreArmorPiercing: current.ignoreArmorPiercing,
            equipmentBonuses: current.equipmentBonuses,
          },
        },
        current.name,
      );
      if (circular.damageToDefender > 0) {
        const applied = damageUnit(
          { ...state, units, stats },
          current.id,
          circular.damageToDefender,
          {
            deferDeath: true,
            killer: attacker,
            attackCritical: dealtCriticalDamage(circular),
          },
        );
        units = applied.units;
        stats = applied.stats;
        entries.push(
          createNewLog(
            `Круговая Атака: «${current.name}» получает ${circular.damageToDefender} урона.`,
            'Шаг 11',
          ),
          ...applied.logs.map(text => createNewLog(text, 'Шаг 11')),
        );
      }
    }

    // «Атака по Площади/Региону/Полю»: бросок атаки общий, каждая
    // попавшая в зону миниатюра отдельно бросает Защиту.
    let areaCounterDamage = 0;
    if (tile.area) {
      const primaryHexson = hexKey(
        hexsonOf(target.position, state.hexsonCenters),
      );
      const plannedArea = options.secondaryAreaTargets
        ? new Set(options.secondaryAreaTargets)
        : null;
      const areaTargets = deployedUnits(units).filter(candidate => {
        if (
          candidate.id === target.id ||
          candidate.id === attacker.id ||
          candidate.player === attacker.player ||
          (plannedArea && !plannedArea.has(candidate.id))
        ) {
          return false;
        }
        if (tile.area === 'field') return true;
        if (tile.area === 'area') {
          return (
            hexKey(
              hexsonOf(candidate.position, state.hexsonCenters),
            ) === primaryHexson
          );
        }
        return (
          minHexsonDistanceBetween(
            unitFootprint(target, state.hexsonCenters),
            unitFootprint(candidate, state.hexsonCenters),
          ) <= 2
        );
      });
      for (const secondary of areaTargets) {
        const current = units.find(unit => unit.id === secondary.id);
        if (!current || current.hp <= 0 || current.dead) continue;
        if (current.damageImmunities?.includes(result.damageType)) {
          entries.push(
            createNewLog(
              `Шаг 11: у «${current.name}» Иммунитет к виду урона «${result.damageType}» — урон не применяется.`,
              'Шаг 11',
            ),
          );
          continue;
        }
        const areaContext = buildAttackContextFor(
          state,
          attacker,
          current,
          tile,
          {
            evasion:
              options.secondaryDefense?.[current.id] === 'evasion',
          },
        );
        const areaResult = resolveAttack(
          {
            ...areaContext.context,
            attackDiceReady: true,
            initialAttackDice: [...result.attackDice],
          },
          current.name,
        );
        areaCounterDamage += areaResult.damageToAttacker;
        if (areaResult.damageToDefender > 0) {
          const applied = damageUnit(
            { ...state, units, stats },
            current.id,
            areaResult.damageToDefender,
            {
              deferDeath: true,
              killer: attacker,
              attackCritical: dealtCriticalDamage(areaResult),
            },
          );
          units = applied.units;
          stats = applied.stats;
          entries.push(
            createNewLog(
              `${tile.area === 'field' ? 'Атака по Полю' : tile.area === 'region' ? 'Атака по Региону' : 'Атака по Площади'}: «${current.name}» получает ${areaResult.damageToDefender} урона.`,
              'Шаг 11',
            ),
            ...applied.logs.map(text => createNewLog(text, 'Шаг 11')),
          );
        } else {
          entries.push(
            createNewLog(
              `${tile.area === 'field' ? 'Атака по Полю' : tile.area === 'region' ? 'Атака по Региону' : 'Атака по Площади'}: «${current.name}» не получает урон.`,
              'Шаг 11',
            ),
          );
        }
      }
    }

    const chain = resolveChainFollowUps(
      { ...state, units, stats },
      units,
      stats,
      attacker,
      target,
      tile,
      damageToDefender > 0 && !damageBlocked,
      true,
      options.secondaryChainTargets,
      options.secondaryDefense,
    );
    units = chain.units;
    stats = chain.stats;
    entries.push(
      ...chain.logs.map(text => createNewLog(text, 'Шаг 11')),
    );
    const chainCounterDamage = chain.counterDamage;

    if (
      (tile.lifeDrain ||
        (tile.kind === 'meleeAttack' &&
          attacker.meleeLifeDrainUntilActivation)) &&
      damageToDefender > 0 &&
      target.keywords?.some(keyword => /Живой/i.test(keyword))
    ) {
      const healer = units.find(
        unit =>
          unit.player === attacker.player &&
          unit.hp > 0 &&
          !unit.dead &&
          unit.keywords?.some(keyword => /Живой/i.test(keyword)) &&
          minHexsonDistanceBetween(
            unitFootprint(unit, state.hexsonCenters),
            unitFootprint(target, state.hexsonCenters),
          ) <= 1,
      );
      if (healer) {
        const healed = Math.min(damageToDefender, healer.maxHp - healer.hp);
        if (healed > 0) {
          const healedHealer = { ...healer, hp: healer.hp + healed };
          units = units.map(unit =>
            unit.id === healer.id ? healedHealer : unit,
          );
          queueLifeConduitHeal(healedHealer, healed);
          entries.push(
            createNewLog(
              `Вытягивание Жизни: «${healer.name}» восстанавливает ${healed} Жизней.`,
              'Шаг 11',
            ),
          );
        }
      }
    }

    if (overload && overload.selfDamage > 0) {
      const criticals = countCriticals(result.attackDice);
      const selfDamage = hasEquipmentSlug(attacker, 'flame_stabilizer')
        ? 0
        : criticals > 0
          ? overload.selfDamage *
            (overload.selfDamagePerCritical ? criticals : 1)
          : 0;
      if (selfDamage > 0) {
        const applied = damageUnit(
          { ...state, units, stats },
          attacker.id,
          selfDamage,
        );
        units = applied.units;
        stats = applied.stats;
        entries.push(
          createNewLog(
            `«Перегрузка»: ${criticals} крит. — «${attacker.name}» теряет ${selfDamage} Жизней.`,
            'Шаг 11',
          ),
          ...applied.logs.map(text => createNewLog(text, 'Шаг 11')),
        );
      } else if (criticals > 0) {
        entries.push(
          createNewLog(
            '«Стабилизатор Пламени»: Перегрузка не отнимает Жизни.',
            'Шаг 11',
          ),
        );
      }
    }

    // Ответный урон от Критических Успехов Защиты и Встречных Атак.
    // Основной Крит Защиты несёт вид урона атаки защищающегося.
    if (result.damageToAttacker > 0) {
      const applied = damageUnit(
        { ...state, units, stats },
        attacker.id,
        result.damageToAttacker,
        {
          deferDeath: true,
          damageType: result.damageToAttackerType,
        },
      );
      units = applied.units;
      stats = applied.stats;
      entries.push(...applied.logs.map(text => createNewLog(text, 'Шаг 11')));
    }
    const secondaryCounterDamage =
      counterDamageToAttacker + areaCounterDamage + chainCounterDamage;
    if (secondaryCounterDamage > 0) {
      const applied = damageUnit(
        { ...state, units, stats },
        attacker.id,
        secondaryCounterDamage,
        { deferDeath: true },
      );
      units = applied.units;
      stats = applied.stats;
      entries.push(...applied.logs.map(text => createNewLog(text, 'Шаг 11')));
    }

    // Урон, который получают заявившие Встречную Атаку от своей защиты.
    for (const counter of counterResults) {
      if (counter.result.damageToAttacker <= 0) continue;
      const applied = damageUnit(
        { ...state, units, stats },
        counter.reactor.id,
        counter.result.damageToAttacker,
        {
          deferDeath: true,
          damageType: counter.result.damageToAttackerType,
        },
      );
      units = applied.units;
      stats = applied.stats;
      entries.push(
        ...applied.logs.map(text =>
          createNewLog(`Встречная Атака: ${text}`, 'Шаг 11'),
        ),
      );
    }

    // «Урон с эффектом»: Маркер Состояния при Критическом Уроне.
    if (result.stateMarker && result.damageToDefender > 0) {
      const targetNow = units.find(item => item.id === target.id);
      if (targetNow && targetNow.hp > 0) {
        const applied = addStateMarker(targetNow, result.stateMarker, attacker.size === 'huge');
        if (applied.applied) {
          units = units.map(item => (item.id === target.id ? applied.unit : item));
          entries.push(
            createNewLog(
              `Цель получает Маркер Состояния «${result.stateMarker}» (Критический Урон).`,
              'Шаг 11',
            ),
          );
        } else if (applied.reason) {
          entries.push(createNewLog(applied.reason, 'Шаг 11'));
        }
      }
    }

    if (
      !result.stateMarker &&
      !result.immune &&
      tile.kind === 'rangedAttack' &&
      tile.effectOnCritical === 'poisoned' &&
      result.attackDice.some(
        die => die.type === 'attack' && die.face === 'critical',
      )
    ) {
      const targetNow = units.find(item => item.id === target.id);
      if (targetNow && targetNow.hp > 0) {
        const applied = addStateMarker(targetNow, 'poisoned', attacker.size === 'huge');
        if (applied.applied) {
          units = units.map(item => (item.id === target.id ? applied.unit : item));
          entries.push(
            createNewLog(
              '«Ядовитые Стрелы»: цель получает Маркер «Отравление» за критический успех.',
              'Шаг 11',
            ),
          );
        }
      }
    }

    // Маркеры и Статусы из EffectDefinition основной атаки.
    if (result.effectMarkers.length > 0 || result.effectStatuses.length > 0) {
      const applied = applyCombatEffectConditions(
        units,
        target.id,
        result.effectMarkers,
        result.effectStatuses,
        tile.name,
      );
      units = applied.units;
      entries.push(...applied.logs.map(text => createNewLog(text, 'Шаг 11')));
    }

    // «Призыв Лиан»: успешная атака запрещает цели Шаг и Бег до конца Хода.
    if (tile.targetNoStepRunUntilTurn && result.attackSucceeded && !result.immune) {
      const targetNow = units.find(item => item.id === target.id);
      if (targetNow && targetNow.hp > 0 && !targetNow.dead) {
        units = units.map(item =>
          item.id === target.id
            ? { ...item, noStepRunUntilTurn: true }
            : item,
        );
        entries.push(
          createNewLog(
            `«${tile.name}»: «${target.name}» не может совершать Шаг и Бег до конца Хода.`,
            'Шаг 11',
          ),
        );
      }
    }

    // «Урон с эффектом» от Встречных Атак: Маркеры Состояний атакующему.
    for (const counter of counterResults) {
      if (!counter.result.stateMarker || counter.result.damageToDefender <= 0) continue;
      const attackerNow = units.find(item => item.id === attacker.id);
      if (!attackerNow || attackerNow.hp <= 0) continue;
      const applied = addStateMarker(
        attackerNow,
        counter.result.stateMarker,
        counter.reactor.size === 'huge',
      );
      if (applied.applied) {
        units = units.map(item => (item.id === attacker.id ? applied.unit : item));
        entries.push(
          createNewLog(
            `«${attacker.name}» получает Маркер Состояния «${counter.result.stateMarker}» от Встречной Атаки.`,
            'Шаг 11',
          ),
        );
      } else if (applied.reason) {
        entries.push(createNewLog(applied.reason, 'Шаг 11'));
      }
    }

    // Маркеры и Статусы из EffectDefinition Встречных Атак.
    for (const counter of counterResults) {
      if (counter.result.effectMarkers.length === 0 && counter.result.effectStatuses.length === 0) {
        continue;
      }
      const applied = applyCombatEffectConditions(
        units,
        attacker.id,
        counter.result.effectMarkers,
        counter.result.effectStatuses,
        counter.tile.name,
      );
      units = applied.units;
      entries.push(
        ...applied.logs.map(text =>
          createNewLog(`Встречная Атака: ${text}`, 'Шаг 11'),
        ),
      );
    }

    // Свойство «Притянуть»: цель смещается к атакующему после урона.
    const targetBeforePull = units.find(item => item.id === target.id);
    if (
      tile.pull &&
      result.attackSucceeded &&
      !result.immune &&
      targetBeforePull &&
      targetBeforePull.hp > 0 &&
      !targetBeforePull.dead
    ) {
      const puller = units.find(item => item.id === attacker.id) ?? attacker;
      const pulled = resolvePull(
        { ...state, units },
        target.id,
        puller,
        tile.name,
      );
      units = pulled.units;
      entries.push(...pulled.logs.map(text => createNewLog(text, 'Шаг 11')));
    }

    // Свойство «Толчок»: цель смещается, если Атака получила успех.
    const targetBeforePush = units.find(item => item.id === target.id);
    if (
      tile.push &&
      result.attackSucceeded &&
      !result.immune &&
      targetBeforePush &&
      targetBeforePush.hp > 0 &&
      !targetBeforePush.dead
    ) {
      const pusher = units.find(item => item.id === attacker.id) ?? attacker;
      const pushed = resolvePush(
        { ...state, units, stats, faithMarkers },
        target.id,
        pusher,
        tile.push,
        attacker.id,
        tile.name,
      );
      units = pushed.units;
      stats = pushed.stats;
      faithMarkers = pushed.faithMarkers;
      entries.push(...pushed.logs.map(text => createNewLog(text, 'Шаг 11')));
    }

    // «Атака в Группу Миниатюр» для Дистанционной Атаки.
    const group = resolveGroupAttack(
      { ...state, units, stats, faithMarkers },
      units.find(item => item.id === attacker.id) ?? attacker,
      target,
      tile,
      result,
    );
    if (group) {
      units = group.units;
      stats = group.stats;
      faithMarkers = group.faithMarkers;
      entries.push(...group.logs.map(text => createNewLog(text, 'Групповая Атака')));
    }

    const nextActivation: ActivationState = {
      ...activation,
      overload: false,
      usage: {
        actionIds: [...activation.usage.actionIds, tile.id],
        attackUsed: activation.usage.attackUsed || !tile.fastAttack,
        timeSpent: activation.usage.timeSpent + tile.timeCost,
      },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
    };

    // «Ядовитое Облако»: успешная атака с правилом оставляет облако
    // в Гексоне цели и сразу накладывает эффект на всех, кто в нём.
    if (tile.poisonCloud && result.attackSucceeded && !result.immune) {
      const cloud = applyPoisonCloud(
        state,
        units,
        stats,
        attacker,
        target,
        tile.poisonCloud,
      );
      units = cloud.units;
      stats = cloud.stats;
      poisonClouds = cloud.poisonClouds;
      entries.push(
        ...cloud.logs.map(text => createNewLog(text, 'Шаг 11')),
      );
    }

    // «Опутывание»: успешная атака опутывает Пехотную (не Крупную) цель.
    if (tile.entangle && result.attackSucceeded && !result.immune) {
      const targetNow = units.find(item => item.id === target.id);
      if (
        targetNow &&
        targetNow.size === 'infantry' &&
        !targetNow.dead &&
        targetNow.hp > 0
      ) {
        const gained = gainStatus(targetNow, 'entangled');
        if (gained.unit !== targetNow) {
          units = units.map(item =>
            item.id === target.id ? gained.unit : item,
          );
          entries.push(createNewLog(gained.log, 'Шаг 11'));
        }
      }
    }

    // «Дымовой заряд»: успешная атака позволяет выбрать любой Гекс в
    // пределах дальности; выбор открывается после Шага 11.
    if (tile.smokeCharge && result.attackSucceeded && !result.immune) {
      const candidates = smokeChargeCandidates(state, attacker, tile.range);
      if (candidates.length > 0) {
        set({
          pendingSmokeCharge: {
            player: attacker.player,
            attackerId: attacker.id,
            candidateHexes: candidates,
          },
        });
        entries.push(
          createNewLog(
            '«Дымовой заряд»: выберите Гекс в пределах дальности атаки.',
            'Шаг 11',
          ),
        );
      }
    }

    // Смерть откладывается до окна «в момент смерти»: миниатюра уже с 0 Жизней,
    // но ещё не считается убитой, поэтому карта может её спасти.
    const dyingIds = units
      .filter(unit => {
        const before = state.units.find(item => item.id === unit.id);
        return (
          unit.hp <= 0 &&
          !unit.dead &&
          Boolean(before && before.hp > 0 && !before.dead)
        );
      })
      .map(unit => unit.id);
    const deathCardPlayer = (['player1', 'player2'] as PlayerId[]).find(player =>
      state.godHand[player].some(
        card =>
          /в момент смерти|в конце Шага 11/i.test(card.conditionText ?? '') &&
          SUPPORTED_GOD_CARDS.has(card.slug),
      ),
    );

    if (dyingIds.length > 0 && deathCardPlayer) {
      set({
        units,
        stats,
        poisonClouds,
        smokeCharges,
        faithMarkers,
        faithByDomain,
        pendingAttack: {
          attackerId: attacker.id,
          targetId: target.id,
          attackerName: attacker.name,
          targetName: target.name,
          result,
        },
        pendingStep11: {
          attackerId: attacker.id,
          targetId: target.id,
          kind: isMeleeAttack ? 'melee' : 'ranged',
          damageType: result.damageType,
          attackSuccesses: countAnySuccess(
            result.attackDice.filter(die => die.type === 'attack'),
          ),
          dyingIds,
        },
        godPriority: deathCardPlayer,
        reachable: [],
        logs: [
          createNewLog(
            'Шаг 11: урон применён. Разыграйте Карты Богов «в момент смерти» или завершите Шаг 11.',
            'Шаг 11',
          ),
          ...entries,
          ...state.logs,
        ].slice(0, 300),
      });
      return;
    }

    // Если окна смерти нет, отложенные смерти обрабатываются сразу.
    for (const unitId of dyingIds) {
      const dying = units.find(item => item.id === unitId);
      if (!dying || dying.dead || dying.hp > 0) continue;
      const resolved = resolveDeathSave(
        { ...state, units, stats },
        units,
        dying.id,
        stats,
        [],
        hasAbility(attacker, 'КРЕПКИЕ ЧЕЛЮСТИ'),
      );
      units = resolved.units;
      stats = resolved.stats;
      entries.push(...resolved.logs.map(text => createNewLog(text, 'Шаг 11')));
    }

    if (
      tile.kind === 'rangedAttack' &&
      target.size === 'big' &&
      hasAbility(attacker, 'ОХОТНИК НА КРУПНУЮ ДИЧЬ')
    ) {
      const victim = units.find(item => item.id === target.id);
      if (victim && victim.hp > 0 && !victim.dead) {
        let marked = victim;
        for (const marker of ['bleeding', 'slowed'] as const) {
          const applied = addStateMarker(marked, marker);
          if (applied.applied) {
            marked = applied.unit;
            entries.push(
              createNewLog(
                `«Охотник на Крупную Дичь»: «${victim.name}» получает Маркер «${STATE_MARKER_LABEL[marker]}».`,
                'Шаг 11',
              ),
            );
          }
        }
        units = units.map(item => (item.id === victim.id ? marked : item));
      }
    }

    if (
      tile.kind === 'rangedAttack' &&
      dealtCriticalDamage(result) &&
      hasAbility(attacker, 'МОЩНАЯ ОТДАЧА')
    ) {
      const shooter = units.find(item => item.id === attacker.id);
      const targetNow = units.find(item => item.id === target.id) ?? target;
      if (shooter) {
        const shifted = shiftUnitAwayFrom(state, units, shooter, targetNow, 2);
        units = shifted.units;
        entries.push(
          createNewLog(
            `«Мощная Отдача»: «${attacker.name}» смещается от цели на ${shifted.moved} Гекса.`,
            'Шаг 11',
          ),
        );
      }
    }

    if (
      isMeleeAttack &&
      hasBloodyMassacreRule(attacker, units, state.hexsonCenters) &&
      isUnitDead(units.find(item => item.id === target.id))
    ) {
      units = units.map(item =>
        item.id === attacker.id
          ? { ...item, bloodyMassacreThisActivation: true }
          : item,
      );
      entries.push(
        createNewLog(
          `«Кровавая Бойня»: «${attacker.name}» реактивируется в конце Активации.`,
          'Шаг 11',
        ),
      );
    }

    if (tile.id === 'ability:throw_golem') {
      const thrower = units.find(
        item =>
          item.player === attacker.player &&
          /МАЛЫЙ ГОЛЕМ/i.test(item.name) &&
          item.hp > 0 &&
          !item.dead,
      );
      if (thrower) {
        const occupied = occupiedHexKeys(
          deployedUnits(units).filter(item => item.id !== thrower.id),
          state.hexsonCenters,
        );
        const landing = hexNeighbors(target.position).find(
          hex =>
            inBounds(hex) &&
            !occupied.has(hexKey(hex)) &&
            !isCoverCell(state.terrain, hex),
        );
        if (landing) {
          units = units.map(item =>
            item.id === thrower.id ? { ...item, position: landing } : item,
          );
          entries.push(
            createNewLog(
              `«Бросок Малого Голема»: «${thrower.name}» перемещается в ${hexKey(landing)}.`,
              'Шаг 11',
            ),
          );
        }
      }
    }

    if (
      hasAbility(attacker, 'БРАНДЕР') &&
      countAnySuccess(
        result.attackDice.filter(die => die.type === 'attack'),
      ) === 0
    ) {
      const blast = damageUnit(
        { ...state, units, stats },
        attacker.id,
        3,
      );
      units = blast.units;
      stats = blast.stats;
      entries.push(
        createNewLog(
          `«Брандер»: атака не дала успехов — «${attacker.name}» получает 3 урона.`,
          'Шаг 11',
        ),
        ...blast.logs.map(text => createNewLog(text, 'Шаг 11')),
      );
    }

    const damagedTarget = units.find(item => item.id === target.id);
    if (damagedTarget && damagedTarget.hp > 0 && !damagedTarget.dead && result.damageToDefender > 0) {
      // «Яд Земли»: оплата ромба превращает урон в Отравление.
      if (hasAbility(attacker, 'ЯД ЗЕМЛИ')) {
        const applied = addStateMarker(damagedTarget, 'poisoned');
        if (applied.applied) {
          units = units.map(item =>
            item.id === damagedTarget.id ? applied.unit : item,
          );
          entries.push(
            createNewLog(
              `«Яд Земли»: «${damagedTarget.name}» получает Маркер «Отравление».`,
              'Шаг 11',
            ),
          );
        }
      }
      const poisonCloudTile: ActionTile = {
        id: 'ability:poison-cloud',
        name: 'Ядовитое Облако',
        kind: 'meleeAttack',
        timeCost: 0,
        range: 1,
        damage: 1,
        damageType: 'poison',
        effectOnCritical: 'poisoned',
        pool: { attack: 3, mastery: 0, agility: 0 },
      };
      const poisonTargets =
        hasAbility(attacker, 'ЯДОВИТОЕ ОБЛАКО') &&
        isMeleeAttack &&
        dealtCriticalDamage(result)
          ? deployedUnits(units).filter(
              mini =>
                mini.id !== attacker.id &&
                unitDistance(mini, target, state.hexsonCenters) <= 1,
            )
          : hasAbility(damagedTarget, 'ОБЛАКО СПОР')
            ? deployedUnits(units).filter(
                mini =>
                  mini.id !== damagedTarget.id &&
                  mini.id !== attacker.id &&
                  unitDistance(mini, damagedTarget, state.hexsonCenters) <= 1,
              )
            : [];
      for (const mini of poisonTargets) {
        const current = units.find(item => item.id === mini.id);
        if (!current || current.hp <= 0 || current.dead) continue;
        const resultPoison = resolveAttack(
          {
            action: poisonCloudTile,
            kind: 'melee',
            attackerEffects: attacker.effects,
            defenderEffects: current.effects,
            defenderKeywords: current.keywords,
            defenderWounded: current.hp < current.maxHp,
            defenderStatuses: current.statuses,
            defender: {
              name: current.name,
              size: current.size,
              defensePool: scenarioDefensePool(current),
              maxHp: current.maxHp,
              properties: unitProperties(current),
              ignoreArmorRules: current.ignoreArmorRules,
              ignoreArmorPiercing: current.ignoreArmorPiercing,
              equipmentBonuses: current.equipmentBonuses,
            },
          },
          current.name,
        );
        if (resultPoison.damageToDefender <= 0) continue;
        const applied = damageUnit(
          { ...state, units, stats },
          current.id,
          resultPoison.damageToDefender,
          { killer: attacker, attackCritical: dealtCriticalDamage(resultPoison) },
        );
        units = applied.units;
        stats = applied.stats;
        entries.push(
          createNewLog(
            `«${hasAbility(attacker, 'ЯДОВИТОЕ ОБЛАКО') ? 'Ядовитое Облако' : 'Облако Спор'}»: «${current.name}» получает ${resultPoison.damageToDefender} урона.`,
            'Шаг 11',
          ),
        );
      }
    }

    const killedTarget = units.find(item => item.id === target.id);
    if (isMeleeAttack && isUnitDead(killedTarget)) {
      if (/ВЕРЕНА БАЛЬДАУФ/i.test(target.name)) {
        set({
          vendettaKillerIds: {
            ...get().vendettaKillerIds,
            sister: attacker.id,
          },
        });
      } else if (/ВОЛЬФ БАЛЬДАУФ/i.test(target.name)) {
        set({
          vendettaKillerIds: {
            ...get().vendettaKillerIds,
            brother: attacker.id,
          },
        });
      }
      if (hasAbility(attacker, 'МАРОДЁР')) {
        const carried = state.scenarioMarkers.find(
          marker => marker.carrierUnitId === target.id,
        );
        if (carried && canCarryMarker(carried, attacker, state.scenarioMarkers)) {
          const nextMarkers = state.scenarioMarkers.map(marker =>
            marker.id === carried.id
              ? {
                  ...marker,
                  carrierUnitId: attacker.id,
                  owner: attacker.player,
                  position: attacker.position,
                }
              : marker,
          );
          set({
            scenarioMarkers: syncScenarioMarkers(
              nextMarkers,
              units,
              state.hexsonCenters,
              state.terrain,
            ),
          });
          entries.push(
            createNewLog(
              `«Мародёр»: «${attacker.name}» забирает маркер убитой миниатюры.`,
              'Шаг 11',
            ),
          );
        }
      }
      if (
        hasAbility(attacker, 'СМЕРТЕЛЬНЫЙ ШАГ') &&
        attacker.timeMarkers === 0
      ) {
        const mover = units.find(item => item.id === attacker.id);
        if (mover && mover.hp > 0 && !mover.dead) {
          units = shiftUnitTowardEnemies(
            { ...state, units },
            units,
            mover,
            Math.max(1, mover.movement),
          );
          entries.push(
            createNewLog(
              `«Смертельный Шаг»: «${attacker.name}» перемещается после убийства.`,
              'Шаг 11',
            ),
          );
        }
      }
      if (hasAbility(attacker, 'МЕСТЬ ПОКИНУТЫХ')) {
        const revenge = creditFaithMarkers(
          faithMarkers,
          faithByDomain,
          stats,
          attacker.player,
          1,
          attacker.domain ?? 'otraaks',
          attacker,
        );
        faithMarkers = revenge.faithMarkers;
        faithByDomain = revenge.faithByDomain;
        stats = revenge.stats;
        entries.push(
          createNewLog(
            `«Месть Покинутых»: «${attacker.name}» получает красный ромб Веры.`,
            'Шаг 11',
          ),
        );
      }
      if (
        hasAbility(attacker, 'КРОВАВАЯ КАЗНЬ') &&
        dealtCriticalDamage(result) &&
        target.points >= 15 &&
        hasKeyword(target, 'ЖИВОЙ')
      ) {
        const victims = deployedUnits(units).filter(
          enemy =>
            enemy.player !== attacker.player &&
            enemy.id !== target.id &&
            unitDistance(enemy, target, state.hexsonCenters) <= 3,
        );
        for (const enemy of victims) {
          if (isPanicImmuneWithAura(enemy, units, state.hexsonCenters)) {
            entries.push(
              createNewLog(
                `«Кровавая Казнь»: «${enemy.name}» не поддаётся Панике.`,
                'Шаг 11',
              ),
            );
            continue;
          }
          const dice = rollPool({
            attack: 0,
            agility: 0,
            mastery: 0,
            defense: panicDefenseDice(enemy, units, state.hexsonCenters),
          });
          if (countAnySuccess(dice) === 0) {
            const applied = addStateMarker(enemy, 'panic');
            units = units.map(item =>
              item.id === enemy.id ? applied.unit : item,
            );
            entries.push(
              createNewLog(
                `«Кровавая Казнь»: «${enemy.name}» → ${describeDice(dice)} — Паника.`,
                'Шаг 11',
              ),
            );
          }
        }
      }
      if (
        hasAbility(attacker, 'НА ГРАНИ СЛИЯНИЯ') &&
        attacker.breathOfAbyssUsed &&
        target.points >= 15
      ) {
        units = units.map(item =>
          item.id === attacker.id ? { ...item, nagraniReady: true } : item,
        );
        entries.push(
          createNewLog(
            `«На Грани Слияния»: «${attacker.name}» трансформируется в конце Активации.`,
            'Шаг 11',
          ),
        );
      }
      if (
        hasAbility(attacker, 'БОЕВЫЕ ТРОФЕИ') &&
        target.points >= 20 &&
        /РАЗОРИТЕЛЬ/i.test(attacker.name)
      ) {
        units = units.map(item =>
          item.id === attacker.id ? { ...item, battleTrophyKill: true } : item,
        );
        entries.push(
          createNewLog(
            `«Боевые Трофеи»: «${attacker.name}» засчитывает убийство цели стоимостью ${target.points}.`,
            'Шаг 11',
          ),
        );
      }
      if (
        hasAbility(attacker, 'МЕТКА ОХОТНИКА') &&
        attacker.hunterMarkTargetId === target.id &&
        !attacker.hunterMarkClaimed
      ) {
        units = units.map(item =>
          item.id === attacker.id
            ? { ...item, hunterMarkClaimed: true }
            : item,
        );
        stats = {
          ...stats,
          [attacker.player]: {
            ...stats[attacker.player],
            crystals: stats[attacker.player].crystals + 2,
          },
        };
        set({
          crystals: {
            ...get().crystals,
            [attacker.player]: get().crystals[attacker.player] + 2,
          },
        });
        entries.push(
          createNewLog(
            `«Метка Охотника»: цель уничтожена — +2 зелёных Кристалла Эфира.`,
            'Шаг 11',
          ),
        );
      }
    }

    set({
      units,
      stats,
      poisonClouds,
      smokeCharges,
      faithMarkers,
      faithByDomain,
      pendingAttack: {
        attackerId: attacker.id,
        targetId: target.id,
        attackerName: attacker.name,
        targetName: target.name,
        result,
      },
      pendingStep11: null,
      activation: nextActivation,
      reachable: [],
      logs: [...entries, ...state.logs].slice(0, 300),
    });

    const targetAfterAttack = units.find(item => item.id === target.id);
    if (isUnitDead(targetAfterAttack)) {
      get().dispatchGameEvent({
        type: 'unitKilled',
        turn: state.turn,
        unitId: attacker.id,
        player: attacker.player,
      });
    }
    if (isSideWiped(units)) {
      get().finishMatch();
      return;
    }
    if (get().ethereal.copyActivation) {
      get().finishActivation();
    }
  },

  declareReaction: (unitId, reaction, tileId) => {
    const state = get();
    const unit = state.units.find(item => item.id === unitId);
    if (!unit || unit.hp <= 0 || unit.dead) return;

    const eligibility = reactionEligibilityFor(state, unit);
    if (!eligibility.allowed) {
      log(
        `«${unit.name}»: Реакция недоступна — ${eligibility.reason}.`,
        'Шаг 6',
      );
      return;
    }

    const active = state.units.find(item => item.id === state.activeUnitId);
    if (!active) {
      log('Реакция невозможна: нет активной миниатюры.', 'Шаг 6');
      return;
    }

    const actionTile = tileId
      ? unit.attackTiles.find(tile => tile.id === tileId)
      : undefined;
    const isDefend =
      reaction === 'defend' ||
      (reaction === 'action' && actionTile?.kind === 'defend');
    const withoutUnitCounter = (
      activation: ActivationState | null,
    ): ActivationState | null =>
      activation
        ? {
            ...activation,
            counterOptions: activation.counterOptions.filter(
              option => option.unitId !== unit.id,
            ),
          }
        : null;

    if (isDefend) {
      const defendTile =
        actionTile?.kind === 'defend'
          ? actionTile
          : actionsFor(unit).find(tile => tile.kind === 'defend');
      if (!defendTile) {
        log(`«${unit.name}» не имеет Реакции «Защита».`, 'Шаг 6');
        return;
      }
      const defendText = defendTile.description ?? '';
      const baseBonus = Number(
        defendText.match(/\+(\d+)\s*Кубик\S*\s+Защиты/i)?.[1] ?? 2,
      );
      const agilityBonus = Number(
        defendText.match(/\+(\d+)\s*Кубик\S*\s+Ловкости/i)?.[1] ?? 0,
      );
      const shieldWallBonus = defendReactionBonus(
        unit,
        state.units,
        state.hexsonCenters,
      );
      const defenseBonus = baseBonus + shieldWallBonus;
      const next: Unit = {
        ...unit,
        activated: true,
        defenseBonus: unit.defenseBonus + defenseBonus,
        defenseAgilityBonus:
          (unit.defenseAgilityBonus ?? 0) + agilityBonus,
        timeMarkers: Math.max(
          0,
          unit.timeMarkers - (defendTile.timeCost ?? 0),
        ),
      };
      set({
        units: state.units.map(item =>
          item.id === unit.id ? next : item,
        ),
        activation: withoutUnitCounter(state.activation),
      });
      log(
        `Шаг 6: «${unit.name}» объявляет Реакцию «Защита» (+${defenseBonus} Кубика Защиты${
          agilityBonus > 0
            ? ` и +${agilityBonus} Кубик Ловкости`
            : ''
        } до конца Активации).` +
          (shieldWallBonus > 0
            ? ' «Стена Щитов»: +1 за союзника со Щитом.'
            : '') +
          ' Реакция расходует её Активацию.',
        'Шаг 6',
      );
      recordJournalEvent({
        type: 'reaction',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        target: journalUnitRef(active),
        action: journalActionRef(defendTile),
        data: {
          kind: 'defend',
          defenseBonus,
          agilityBonus,
          shieldWallBonus,
        },
      });
      return;
    }

    if (reaction === 'counterAttack') {
      if (!tileId || !actionTile) {
        log('Выберите Действие для Встречной Атаки.', 'Шаг 6');
        return;
      }
      const counterTile = actionTile;
      if (
        counterTile.reaction ||
        (counterTile.kind !== 'meleeAttack' &&
          !(
            counterTile.kind === 'rangedAttack' &&
            counterTile.assault
          ))
      ) {
        log(
          'Это Действие не подходит для Встречной Атаки по активной миниатюре.',
          'Шаг 6',
        );
        return;
      }
      if (
        unit.defenseArcs &&
        defenseArcFor(unit, active, state.hexsonCenters) !== 'front'
      ) {
        log(
          'Машина: Встречную Атаку можно заявить только по цели в передней арке.',
          'Шаг 6',
        );
        return;
      }
      const counterKind =
        counterTile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      if (
        attackDistance(unit, active, state.hexsonCenters, counterKind) >
        targetMaxRange(active, counterTile.range, counterKind)
      ) {
        log(
          'Это Действие не подходит для Встречной Атаки по активной миниатюре.',
          'Шаг 6',
        );
        return;
      }

      const alreadyDeclared = state.activation?.pendingCounters.some(
        counter => counter.unitId === unit.id,
      );
      if (alreadyDeclared) {
        log(`«${unit.name}» уже заявила Встречную Атаку.`, 'Шаг 6');
        return;
      }

      const reacting: Unit = {
        ...unit,
        activated: true,
        timeMarkers: Math.max(0, unit.timeMarkers - counterTile.timeCost),
      };

      set({
        units: state.units.map(item =>
          item.id === unit.id ? reacting : item,
        ),
        activation: state.activation
          ? {
              ...state.activation,
              pendingCounters: [
                ...state.activation.pendingCounters,
                { unitId: unit.id, tileId: counterTile.id },
              ],
            }
          : null,
      });
      log(
        `Шаг 6: «${unit.name}» заявляет Встречную Атаку действием «${counterTile.name}» по «${active.name}». Удар будет одновременным с основной атакой.`,
        'Шаг 6',
      );
      return;
    }

    if (!actionTile || !actionTile.reaction) {
      log('Выберите Реакцию из плиток миниатюры.', 'Шаг 6');
      return;
    }

    if (
      actionTile.kind === 'meleeAttack' ||
      actionTile.kind === 'rangedAttack'
    ) {
      const kind = actionTile.kind === 'rangedAttack' ? 'ranged' : 'melee';
      if (
        unit.defenseArcs &&
        defenseArcFor(unit, active, state.hexsonCenters) !== 'front'
      ) {
        log(
          'Машина: Реакционную атаку можно провести только по цели в передней арке.',
          'Шаг 6',
        );
        return;
      }
      if (!canSeeInState(state, unit, active).visible) {
        log('Цель Реакционной атаки вне видимости.', 'Шаг 6');
        return;
      }
      if (
        attackDistance(unit, active, state.hexsonCenters, kind) >
        targetMaxRange(active, actionTile.range, kind)
      ) {
        log('Цель Реакционной атаки вне дистанции.', 'Шаг 6');
        return;
      }

      const { context } = buildAttackContextFor(
        state,
        unit,
        active,
        actionTile,
        {
          reaction: true,
          evasion: state.defenseChoice === 'evasion',
        },
      );
      const result = resolveAttack(context, active.name);
      let units = state.units;
      let stats = state.stats;
      let faithMarkers = { ...state.faithMarkers };
      let faithByDomain = { ...state.faithByDomain };
      const attackerFaith = creditFaithMarkers(
        faithMarkers,
        faithByDomain,
        stats,
        unit.player,
        result.faithToAttacker,
        unit.domain,
        unit,
      );
      faithMarkers = attackerFaith.faithMarkers;
      faithByDomain = attackerFaith.faithByDomain;
      stats = attackerFaith.stats;
      const defenderFaith = creditFaithMarkers(
        faithMarkers,
        faithByDomain,
        stats,
        active.player,
        result.faithToDefender,
        active.domain,
        active,
      );
      faithMarkers = defenderFaith.faithMarkers;
      faithByDomain = defenderFaith.faithByDomain;
      stats = defenderFaith.stats;

      const entries: string[] = [
        `Шаг 6: «${unit.name}» объявляет Реакцию «${actionTile.name}» по «${active.name}». ${result.summary}`,
      ];
      if (result.damageToDefender > 0) {
        const applied = damageUnit(
          { ...state, units, stats },
          active.id,
          result.damageToDefender,
          {
            killer: unit,
            attackCritical: dealtCriticalDamage(result),
          },
        );
        units = applied.units;
        stats = applied.stats;
        entries.push(...applied.logs);
      }
      if (result.stateMarker && result.damageToDefender > 0) {
        const targetNow = units.find(item => item.id === active.id);
        if (targetNow && targetNow.hp > 0) {
          const applied = addStateMarker(
            targetNow,
            result.stateMarker,
            unit.size === 'huge',
          );
          if (applied.applied) {
            units = units.map(item =>
              item.id === active.id ? applied.unit : item,
            );
            entries.push(
              `«${active.name}» получает Маркер Состояния «${result.stateMarker}».`,
            );
          }
        }
      }
      if (
        result.effectMarkers.length > 0 ||
        result.effectStatuses.length > 0
      ) {
        const applied = applyCombatEffectConditions(
          units,
          active.id,
          result.effectMarkers,
          result.effectStatuses,
          actionTile.name,
        );
        units = applied.units;
        entries.push(...applied.logs);
      }

      // «Атака по Площади/Региону/Полю»: бросок атаки выполняется один раз,
      // затем каждая попавшая в зону миниатюра отдельно бросает Защиту.
      if (actionTile.area) {
        const primaryHexson = hexKey(
          hexsonOf(active.position, state.hexsonCenters),
        );
        const secondaryTargets = deployedUnits(units).filter(candidate => {
          if (candidate.id === active.id || candidate.id === unit.id) {
            return false;
          }
          if (actionTile.area === 'field') return true;
          if (actionTile.area === 'area') {
            return (
              hexKey(
                hexsonOf(candidate.position, state.hexsonCenters),
              ) === primaryHexson
            );
          }
          return (
            minHexsonDistanceBetween(
              unitFootprint(active, state.hexsonCenters),
              unitFootprint(candidate, state.hexsonCenters),
            ) <= 2
          );
        });
        for (const secondary of secondaryTargets) {
          const secondaryContext = buildAttackContextFor(
            state,
            unit,
            secondary,
            actionTile,
            { reaction: true },
          );
          const secondaryResult = resolveAttack(
            {
              ...secondaryContext.context,
              attackDiceReady: true,
              initialAttackDice: [...result.attackDice],
            },
            secondary.name,
          );
          if (secondaryResult.damageToDefender > 0) {
            const applied = damageUnit(
              { ...state, units, stats },
              secondary.id,
              secondaryResult.damageToDefender,
              {
                killer: unit,
                attackCritical: dealtCriticalDamage(secondaryResult),
              },
            );
            units = applied.units;
            stats = applied.stats;
            entries.push(...applied.logs);
            entries.push(
              `Реакция «${actionTile.name}»: вторичная цель «${secondary.name}» — ${secondaryResult.damageToDefender} урона.`,
            );
          } else {
            entries.push(
              `Реакция «${actionTile.name}»: вторичная цель «${secondary.name}» — урон не нанесён.`,
            );
          }
        }
      }

      const chain = resolveChainFollowUps(
        { ...state, units, stats },
        units,
        stats,
        unit,
        active,
        actionTile,
        result.damageToDefender > 0,
        false,
      );
      units = chain.units;
      stats = chain.stats;
      entries.push(...chain.logs);
      if (chain.counterDamage > 0) {
        const applied = damageUnit(
          { ...state, units, stats },
          unit.id,
          chain.counterDamage,
        );
        units = applied.units;
        stats = applied.stats;
        entries.push(
          `Ответный урон по «${unit.name}» от цепи: ${chain.counterDamage}.`,
          ...applied.logs,
        );
      }

      if (actionTile.circular) {
        const circularTargets = deployedUnits(units).filter(
          candidate =>
            candidate.player !== unit.player &&
            candidate.id !== active.id &&
            unitDistance(unit, candidate, state.hexsonCenters) <=
              actionTile.range,
        );
        let circularCounterDamage = 0;
        for (const circularTarget of circularTargets) {
          const current = units.find(
            item => item.id === circularTarget.id,
          );
          if (!current || current.hp <= 0 || current.dead) continue;
          const circularContext = buildAttackContextFor(
            state,
            unit,
            current,
            actionTile,
            { reaction: true },
          );
          const circularResult = resolveAttack(
            circularContext.context,
            current.name,
          );
          circularCounterDamage += circularResult.damageToAttacker;
          if (circularResult.damageToDefender > 0) {
            const applied = damageUnit(
              { ...state, units, stats },
              current.id,
              circularResult.damageToDefender,
              {
                killer: unit,
                attackCritical: dealtCriticalDamage(circularResult),
              },
            );
            units = applied.units;
            stats = applied.stats;
            entries.push(
              `Круговая Реакция «${actionTile.name}»: «${current.name}» получает ${circularResult.damageToDefender} урона.`,
              ...applied.logs,
            );
          }
        }
        if (circularCounterDamage > 0) {
          const applied = damageUnit(
            { ...state, units, stats },
            unit.id,
            circularCounterDamage,
          );
          units = applied.units;
          stats = applied.stats;
          entries.push(
            `Ответный урон по «${unit.name}» от Круговой Реакции: ${circularCounterDamage}.`,
            ...applied.logs,
          );
        }
      }

      units = units.map(item =>
        item.id === unit.id
          ? { ...item, activated: true, timeMarkers: Math.max(0, item.timeMarkers - actionTile.timeCost) }
          : item,
      );
      set({
        units,
        stats,
        faithMarkers,
        faithByDomain,
        activation: withoutUnitCounter(state.activation),
      });
      addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
      recordJournalEvent({
        type: 'reaction',
        step: 'Шаг 6',
        player: unit.player,
        actor: journalUnitRef(unit),
        target: journalUnitRef(active),
        action: journalActionRef(actionTile),
        data: {
          kind: 'counterAttack',
          timeCost: actionTile.timeCost,
        },
      });

      const activeAfter = units.find(item => item.id === active.id);
      if (activeAfter && (activeAfter.dead || activeAfter.hp <= 0)) {
        if (activeAfter.dead) {
          get().dispatchGameEvent({
            type: 'unitKilled',
            turn: state.turn,
            unitId: unit.id,
            player: unit.player,
          });
        }
        set({
          activation: null,
          activeUnitId: null,
          reachable: [],
          selectionStack: state.selectionStack.filter(
            request => request.payload?.purpose !== 'attackTarget',
          ),
        });
        log(
          `«${active.name}» выбывает — основная атака отменяется.`,
          'Шаг 6',
        );
        if (isSideWiped(units)) get().finishMatch();
      }
      return;
    }

    // Прочие Реакции: аура лечения, снятие Паники и пока не
    // автоматизированные уникальные эффекты.
    let units = state.units;
    const entries: string[] = [
      `Шаг 6: «${unit.name}» объявляет Реакцию «${actionTile.name}».`,
    ];
    const range = actionTile.range ?? 0;
    const text = `${actionTile.name} ${actionTile.description ?? ''}`;
    const movementProfileNow = movementProfile(state, unit);
    const safeMovementAnchors = (distance: number): HexCoord[] => {
      const anchors = reachableAnchors(
        unit.position,
        distance,
        movementProfileNow.step,
        movementProfileNow.isAnchor,
        movementProfileNow.canPass,
        movementProfileNow.canStop,
      ).filter(anchor => hexKey(anchor) !== hexKey(unit.position));
      const pathIsSafe = (anchor: HexCoord): boolean => {
        const path = anchorPathBetween(
          unit.position,
          anchor,
          movementProfileNow.step,
          movementProfileNow.isAnchor,
          movementProfileNow.canPass,
        );
        if (!path) return false;
        return path.every(cell => {
          const cells =
            movementProfileNow.step === 'hexson'
              ? hexesOfHexson(cell)
              : [cell];
          return cells.every(hex => {
            const terrainCell = terrainAt(state.terrain, hex);
            return (
              !(terrainCell && isHazardTerrain(terrainCell.type)) &&
              !state.whirlwinds.some(whirlwind =>
                isInWhirlwind(whirlwind, hex),
              )
            );
          });
        });
      };
      return anchors.filter(pathIsSafe);
    };

    if (/Бегств/i.test(text)) {
      const zone = state.deploymentZones.find(
        item => item.player === unit.player,
      );
      const anchors = zone
        ? safeMovementAnchors(
            effectiveMovement(
              unit,
              terrainAt(state.terrain, unit.position),
            ),
          )
        : [];
      const destination = zone
        ? [...anchors].sort((a, b) => {
            const zoneDistance = (hex: HexCoord) =>
              Math.min(
                ...zone.hexsons.map(zoneHex =>
                  hexsonDistance(
                    hexsonOf(hex, state.hexsonCenters),
                    zoneHex,
                  ),
                ),
              );
            return zoneDistance(a) - zoneDistance(b);
          })[0]
        : undefined;
      if (!destination) {
        entries.push('«Бегство»: нет безопасного Гекса для отхода.');
      } else {
        const panic = addStateMarker(unit, 'panic');
        const moved: Unit = {
          ...panic.unit,
          position: destination,
        };
        units = units.map(item =>
          item.id === unit.id ? moved : item,
        );
        entries.push(
          `«Бегство»: «${unit.name}» отходит в ${hexKey(destination)}` +
            (panic.applied
              ? ' и получает Маркер «Паника».'
              : `; Маркер «Паника» не применён${panic.reason ? `: ${panic.reason}` : '.'}`),
        );
      }
    } else if (/Терновник/i.test(text)) {
      const candidates = deployedUnits(units)
        .filter(
          item =>
            item.player !== unit.player &&
            flightLevel(item) === 0 &&
            unitDistance(unit, item, state.hexsonCenters) <= range,
        )
        .sort(
          (a, b) =>
            unitDistance(unit, a, state.hexsonCenters) -
            unitDistance(unit, b, state.hexsonCenters),
        );
      const target = candidates[0];
      if (!target) {
        entries.push(
          '«Призыв Терновника»: в пределах 2 Гексонов нет врага без Полёта.',
        );
      } else {
        const applied = addStateMarker(
          { ...target, noStepRunUntilActivation: true },
          'poisoned',
        );
        units = units.map(item =>
          item.id === target.id ? applied.unit : item,
        );
        entries.push(
          `«Призыв Терновника»: «${target.name}» не может совершать Шаг и Бег до конца Активации` +
            (applied.applied ? ' и получает Маркер «Отравление».' : '.'),
        );
      }
    } else if (/Засад/i.test(text)) {
      const anchors = safeMovementAnchors(
        Math.min(
          3,
          effectiveMovement(
            unit,
            terrainAt(state.terrain, unit.position),
          ),
        ),
      );
      const enemies = deployedUnits(units).filter(
        item => item.player !== unit.player,
      );
      const nearestEnemyDistance = (hex: HexCoord) =>
        enemies.length > 0
          ? Math.min(
              ...enemies.map(enemy =>
                minHexDistanceBetween(
                  footprintAt(unit, hex, state.hexsonCenters),
                  unitFootprint(enemy, state.hexsonCenters),
                ),
              ),
            )
          : 0;
      const destination = [...anchors].sort(
        (a, b) => nearestEnemyDistance(a) - nearestEnemyDistance(b),
      )[0];
      if (!destination) {
        entries.push('«Засада»: нет безопасного Гекса для перемещения.');
      } else {
        units = units.map(item =>
          item.id === unit.id
            ? { ...item, position: destination }
            : item,
        );
        entries.push(
          `«Засада»: «${unit.name}» перемещается в ${hexKey(destination)}.`,
        );
      }
    } else if (/Лечен/i.test(text)) {
      const roll = rollPool(
        actionTile.pool ?? { attack: 1, agility: 0, mastery: 0 },
      );
      const successes = countAnySuccess(roll);
      let healed = 0;
      units = units.map(item => {
        if (item.player !== unit.player || item.dead || item.hp <= 0) {
          return item;
        }
        if (unitDistance(unit, item, state.hexsonCenters) > range) {
          return item;
        }
        const amount = Math.min(successes, item.maxHp - item.hp);
        if (amount <= 0) return item;
        healed += 1;
        const healedItem = { ...item, hp: item.hp + amount };
        queueLifeConduitHeal(healedItem, amount);
        return healedItem;
      });
      entries.push(
        `Бросок: ${describeDice(roll)} — союзники в ауре восстанавливают до ${successes} Жизней; затронуто миниатюр: ${healed}.`,
      );
    } else if (/Паник/i.test(text)) {
      let cleared = 0;
      units = units.map(item => {
        if (item.player !== unit.player || item.dead) return item;
        if (unitDistance(unit, item, state.hexsonCenters) > range) {
          return item;
        }
        if (!item.stateMarkers.includes('panic')) return item;
        cleared += 1;
        return {
          ...item,
          stateMarkers: item.stateMarkers.filter(marker => marker !== 'panic'),
        };
      });
      entries.push(
        `Снят Маркер «Паника» с союзников в ауре: ${cleared}.`,
      );
    } else if (/Бронебойн/i.test(text)) {
      units = units.map(item =>
        item.id === unit.id
          ? {
              ...item,
              ignoreArmorPiercing: true,
            }
          : item,
      );
      entries.push(
        `«${actionTile.name}»: «${unit.name}» игнорирует Бронебойность до конца Активации.`,
      );
    } else {
      entries.push(
        `«${actionTile.name}»: Реакция отыграна без дополнительного эффекта.`,
      );
    }
    units = units.map(item =>
      item.id === unit.id
        ? { ...item, activated: true, timeMarkers: Math.max(0, item.timeMarkers - actionTile.timeCost) }
        : item,
    );
    set({ units, activation: withoutUnitCounter(state.activation) });
    addLogs(entries.map(text => ({ text, step: 'Шаг 6' })));
    recordJournalEvent({
      type: 'reaction',
      step: 'Шаг 6',
      player: unit.player,
      actor: journalUnitRef(unit),
      target: journalUnitRef(active),
      action: journalActionRef(actionTile),
      data: {
        kind: 'action',
        timeCost: actionTile.timeCost,
      },
    });
  },

  finishStep11: () => {
    const state = get();
    const pending = state.pendingStep11;
    const activation = state.activation;
    if (!pending) return;

    let units = state.units;
    let stats = state.stats;
    let faithMarkers = { ...state.faithMarkers };
    let faithByDomain = { ...state.faithByDomain };
    const deathLogs: string[] = [];
    for (const unitId of pending.dyingIds) {
      const dying = units.find(item => item.id === unitId);
      if (!dying || dying.dead || dying.hp > 0) continue;
      const resolved = resolveDeathSave(
        { ...state, units, stats },
        units,
        dying.id,
        stats,
        [],
        Boolean(
          units.find(item => item.id === pending.attackerId) &&
            hasAbility(
              units.find(item => item.id === pending.attackerId)!,
              'КРЕПКИЕ ЧЕЛЮСТИ',
            ),
        ),
      );
      units = resolved.units;
      stats = resolved.stats;
      deathLogs.push(...resolved.logs);
    }

    const attacker = units.find(item => item.id === pending.attackerId);
    if (
      attacker &&
      pending.kind === 'melee' &&
      hasBloodyMassacreRule(attacker, units, state.hexsonCenters) &&
      pending.dyingIds.some(id => isUnitDead(units.find(item => item.id === id)))
    ) {
      units = units.map(item =>
        item.id === attacker.id
          ? { ...item, bloodyMassacreThisActivation: true }
          : item,
      );
      deathLogs.push(
        `«Кровавая Бойня»: «${attacker.name}» реактивируется в конце Активации.`,
      );
    }
    let chargedLogs: string[] = [];
    if (attacker) {
      const charged = resolveChargedWeapon(
        { ...state, units, stats },
        attacker.id,
        pending.targetId,
      );
      if (charged) {
        units = charged.units;
        stats = charged.stats;
        chargedLogs = charged.logs;
      }
    }
    const tile =
      activation && attacker
        ? actionById(
            attacker,
            activation.selectedActionId ?? '',
            terrainAt(state.terrain, attacker.position),
          )
        : undefined;
    const specialLogs: string[] = [];

    // «Контратака»: враг, промахнувшийся в Ближнем Бою, становится целью.
    const attackerNow = units.find(item => item.id === pending.attackerId);
    const defenderNow = units.find(item => item.id === pending.targetId);
    if (
      pending.kind === 'melee' &&
      pending.attackSuccesses === 0 &&
      attackerNow &&
      defenderNow &&
      attackerNow.hp > 0 &&
      !attackerNow.dead &&
      defenderNow.hp > 0 &&
      !defenderNow.dead &&
      hasAbility(defenderNow, 'КОНТРАТАКА') &&
      unitsAdjacent(defenderNow, attackerNow, state.hexsonCenters)
    ) {
      const counterTile = defenderNow.specialAttackTiles?.find(
        item => item.id === 'ability:counterattack',
      );
      if (counterTile) {
        const countered = resolveAbilityAttack(
          { ...state, units, stats, faithMarkers, faithByDomain },
          defenderNow,
          attackerNow,
          counterTile,
          'Контратака',
        );
        units = countered.units;
        stats = countered.stats;
        faithMarkers = countered.faithMarkers;
        faithByDomain = countered.faithByDomain;
        specialLogs.push(...countered.logs);
      }
    }

    // «Кулаки Молний»: после успешной Атаки — удар по той же цели.
    const attackerAfterCounter = units.find(
      item => item.id === pending.attackerId,
    );
    const targetAfterCounter = units.find(
      item => item.id === pending.targetId,
    );
    if (
      pending.attackSuccesses > 0 &&
      attackerAfterCounter &&
      targetAfterCounter &&
      attackerAfterCounter.hp > 0 &&
      !attackerAfterCounter.dead &&
      targetAfterCounter.hp > 0 &&
      !targetAfterCounter.dead
    ) {
      const fistsTile = attackerAfterCounter.specialAttackTiles?.find(
        item => item.id === 'ability:lightning_fists',
      );
      if (fistsTile) {
        const fists = resolveAbilityAttack(
          {
            ...state,
            units,
            stats,
            faithMarkers,
            faithByDomain,
          },
          attackerAfterCounter,
          targetAfterCounter,
          fistsTile,
          'Кулаки Молний',
        );
        units = fists.units;
        stats = fists.stats;
        faithMarkers = fists.faithMarkers;
        faithByDomain = fists.faithByDomain;
        specialLogs.push(...fists.logs);
      }
    }

    const nextActivation: ActivationState | null = activation
      ? {
          ...activation,
          usage: {
            actionIds: tile ? [...activation.usage.actionIds, tile.id] : activation.usage.actionIds,
            attackUsed: tile
              ? activation.usage.attackUsed || !tile.fastAttack
              : activation.usage.attackUsed,
            timeSpent: activation.usage.timeSpent + (tile?.timeCost ?? 0),
          },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
        }
      : null;

    set({
      units,
      stats,
      faithMarkers,
      faithByDomain,
      pendingStep11: null,
      godPriority: null,
      activation: nextActivation,
      reachable: [],
      logs: [
        ...chargedLogs.map(text => createNewLog(text, 'Шаг 11')),
        ...deathLogs.map(text => createNewLog(text, 'Шаг 11')),
        ...specialLogs.map(text => createNewLog(text, 'Шаг 11')),
        ...state.logs,
      ].slice(0, 300),
    });
    const killer = units.find(unit => unit.id === pending.attackerId);
    for (const unitId of pending.dyingIds) {
      const dead = units.find(unit => unit.id === unitId);
      if (!dead || !isUnitDead(dead) || dead.deathJournalRecorded) continue;
      recordJournalEvent({
        type: 'death',
        step: 'Шаг 11',
        player: dead.player,
        actor: killer ? journalUnitRef(killer) : undefined,
        target: journalUnitRef(dead),
        data: {
          kind: pending.kind,
          damageType: pending.damageType,
          attackSuccesses: pending.attackSuccesses,
        },
      });
      useGameStore.setState(current => ({
        units: current.units.map(unit =>
          unit.id === dead.id
            ? { ...unit, deathJournalRecorded: true }
            : unit,
        ),
      }));
    }
    if (isSideWiped(units) && !get().pendingDeathConduit) {
      get().finishMatch();
      return;
    }
    if (get().ethereal.copyActivation) {
      get().finishActivation();
    }
  },

  resolvePendingDeathSave: (unitId, choice) => {
    const state = get();
    const unit = state.units.find(
      item => item.id === unitId && item.pendingDeathSave && !item.dead,
    );
    if (!unit || !unit.pendingDeathSave) return;

    if (choice === 'death') {
      const dying: Unit = { ...unit, pendingDeathSave: undefined };
      const death = onUnitDeath(
        {
          ...state,
          units: state.units.map(item =>
            item.id === unitId ? dying : item,
          ),
        },
        dying,
      );
      set({
        units: death.units,
        stats: death.stats,
        logs: [
          ...death.logs.map(text => createNewLog(text, 'Смерть')),
          ...state.logs,
        ].slice(0, 300),
      });
      if (isSideWiped(death.units)) get().finishMatch();
      return;
    }

    if (choice === 'serum') {
      if (
        unit.pendingDeathSave.ability !== 'serum' ||
        !hasImprovedSerum(unit)
      ) {
        return;
      }
      const equipment = (unit.equipment ?? []).map(item =>
        item.slug === 'improved_serum'
          ? { ...item, discarded: true }
          : item,
      );
      const survived: Unit = {
        ...unit,
        hp: 1,
        dead: false,
        activated: true,
        pendingDeathSave: undefined,
        equipment,
      };
      set({
        units: state.units.map(item =>
          item.id === unitId ? survived : item,
        ),
      });
      log(
        `«Усиленная Сыворотка» сброшена: бросок «Сыворотки Не-Жизни» для «${unit.name}» считается успешным — миниатюра остаётся с 1 Жизнью и считается активированной.`,
        'Смерть',
      );
      return;
    }

    const hand = state.godHand[unit.player];
    const cardIndex = hand.findIndex(card => card.slug === 'unlife');
    if (cardIndex < 0) {
      log('«Не-Жизни» нет в руке игрока.', 'Смерть');
      return;
    }
    const card = hand[cardIndex];
    const domainCost = reduceDomainCost(
      godCardDomainCost(card),
      hasEquipmentSlug(unit, 'amulet_divine_gaze') ? 1 : 0,
    );
    if (
      !canPayDomainCost(unit.player, domainCost, state.faithByDomain)
    ) {
      log(
        '«Не-Жизнь»: не хватает цветных Маркеров Веры.',
        'Смерть',
      );
      return;
    }
    const totalFaith = Object.values(domainCost).reduce(
      (sum, amount) => sum + amount,
      0,
    );
    const faithByDomain = payDomainCost(
      unit.player,
      domainCost,
      state.faithByDomain,
    );
    const faithMarkers = {
      ...state.faithMarkers,
      [unit.player]: Math.max(
        0,
        state.faithMarkers[unit.player] - totalFaith,
      ),
    };
    const survived: Unit = {
      ...unit,
      hp: 1,
      dead: false,
      activated: true,
      pendingDeathSave: undefined,
    };
    set({
      units: state.units.map(item =>
        item.id === unitId ? survived : item,
      ),
      faithMarkers,
      faithByDomain,
      godHand: {
        ...state.godHand,
        [unit.player]: hand.filter((_, index) => index !== cardIndex),
      },
      godDiscard: {
        ...state.godDiscard,
        [unit.player]: [...state.godDiscard[unit.player], card],
      },
      stats: {
        ...state.stats,
        [unit.player]: {
          ...state.stats[unit.player],
          godCardsPlayed: state.stats[unit.player].godCardsPlayed + 1,
        },
      },
    });
    log(
      `«Не-Жизнь»: бросок «${
        unit.pendingDeathSave.ability === 'zombie'
          ? 'Зомби'
          : 'Сыворотки Не-Жизни'
      }» для «${unit.name}» считается успешным — миниатюра остаётся с 1 Жизнью и считается активированной.`,
      'Смерть',
    );
  },

  placeReturnedUnit: hex => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string; player?: PlayerId }
      | undefined;
    if (!request || payload?.purpose !== 'returnHex' || !payload.unitId) return false;
    const unit = state.units.find(item => item.id === payload.unitId);
    if (!unit) return false;
    if (unit.player !== payload.player) {
      log('«Возвращение» выставляет миниатюру в Зоне Расстановки её владельца.', 'Возвращение');
      return false;
    }
    const zone = state.deploymentZones.find(item => item.player === unit.player);
    if (!zone) return false;
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (!footprint.hexes.every(inBounds)) {
      log('След возвращённой миниатюры выходит за пределы поля.', 'Возвращение');
      return false;
    }
    if (!fitsInZone(zone, footprint.anchor, unit.size, footprint.orientation)) {
      log(
        `«${unit.name}» не помещается целиком в Зоне Расстановки.`,
        'Возвращение',
      );
      return false;
    }
    const occupied = occupiedHexKeys(deployedUnits(state.units), state.hexsonCenters);
    if (footprint.hexes.some(hexCell => occupied.has(hexKey(hexCell)))) {
      log('След возвращённой миниатюры пересекается с другой миниатюрой.', 'Возвращение');
      return false;
    }
    if (footprint.hexes.some(hexCell => isCoverCell(state.terrain, hexCell))) {
      log('Возвращённую миниатюру нельзя выставить на Объёмный Ландшафт.', 'Возвращение');
      return false;
    }
    if (
      footprint.hexes.some(hexCell =>
        state.scenarioMarkers.some(
          marker =>
            hexKey(marker.position) === hexKey(hexCell) &&
            marker.kind !== 'portable',
        ),
      )
    ) {
      log('Гекс занят Маркером Сценария.', 'Возвращение');
      return false;
    }

    const returned: Unit = {
      ...unit,
      position: footprint.anchor,
      orientation: footprint.orientation,
      hp: 1,
      dead: false,
      diedTurn: undefined,
      transformed: false,
      deployed: true,
      reserve: false,
      activated: true,
      timeMarkers: 0,
      stateMarkers: [],
      statuses: [],
      freeAttacksUsed: [],
    };
    const opponent = otherPlayer(unit.player);
    const stats: Record<PlayerId, PlayerScenarioStats> = {
      ...state.stats,
      [opponent]: {
        ...state.stats[opponent],
        lossesPoints: Math.max(0, state.stats[opponent].lossesPoints - unit.points),
        lieutenantKills: Math.max(
          0,
          state.stats[opponent].lieutenantKills -
            (unit.scenarioRole === 'lieutenant' ? 1 : 0),
        ),
        sergeantKills: Math.max(
          0,
          state.stats[opponent].sergeantKills -
            (unit.scenarioRole === 'sergeant' ? 1 : 0),
        ),
        targetKills: Math.max(
          0,
          state.stats[opponent].targetKills -
            (unit.scenarioRole === 'huntTarget' ? 1 : 0),
        ),
      },
      [unit.player]: {
        ...state.stats[unit.player],
        leaderAlive: unit.isLeader ? true : state.stats[unit.player].leaderAlive,
      },
    };
    set({
      units: state.units.map(item => (item.id === unit.id ? returned : item)),
      stats,
      selectionStack: popSelection(state.selectionStack),
    });
    log(
      `«Возвращение»: «${unit.name}» выставлена в ${hexKey(footprint.anchor)} с 1 Жизнью.`,
      'Возвращение',
    );
    return true;
  },

  chooseGodChoice: choiceId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    if (!request) return;
    const payload = request.payload as
      | {
          purpose?: string;
          choiceKind?: 'spoilage' | 'nature';
          player?: PlayerId;
          targetId?: string;
        }
      | undefined;
    if (payload?.purpose !== 'godChoice' || !payload.player) return;
    if (!request.options.some(option => option.id === choiceId)) return;
    const close = () =>
      set({ selectionStack: popSelection(state.selectionStack) });

    if (payload.choiceKind === 'spoilage') {
      const opponent = otherPlayer(payload.player);
      const index = Number(choiceId.replace('card-', ''));
      const hand = state.godHand[opponent];
      const removed = hand[index];
      if (!removed) return;
      set({
        godHand: {
          ...state.godHand,
          [opponent]: hand.filter((_, cardIndex) => cardIndex !== index),
        },
        godDiscard: {
          ...state.godDiscard,
          [opponent]: [...state.godDiscard[opponent], removed],
        },
      });
      close();
      log(
        `«Порча»: из руки противника в сброс отправлена «${removed.name}».`,
        'Карты Богов',
      );
      return;
    }

    const target = payload.targetId
      ? state.units.find(unit => unit.id === payload.targetId)
      : undefined;
    if (!target) {
      close();
      return;
    }
    if (choiceId === 'destroy-equipment') {
      const equipment = (target.equipment ?? []).find(item => !item.discarded);
      if (!equipment) {
        close();
        return;
      }
      set({
        units: state.units.map(unit =>
          unit.id === target.id
            ? {
                ...unit,
                equipment: (unit.equipment ?? []).map(item =>
                  item.slug === equipment.slug ? { ...item, discarded: true } : item,
                ),
              }
            : unit,
        ),
      });
      close();
      log(
        `«Назад к Природе»: уничтожено снаряжение «${equipment.name}» у «${target.name}».`,
        'Карты Богов',
      );
      return;
    }
    if (choiceId === 'damage-machine') {
      const applied = damageUnit({ ...state }, target.id, 2);
      set({
        units: applied.units,
        stats: applied.stats,
      });
      close();
      addLogs(applied.logs.map(text => ({ text, step: 'Карты Богов' })));
    }
  },

  openGhostGatePlacement: () => {
    const state = get();
    const pending = state.pendingGhostGate;
    if (!pending || pending.unitIds.length === 0) {
      if (pending) set({ pendingGhostGate: null });
      return;
    }
    const existing = currentSelection(state.selectionStack);
    if (existing?.payload?.purpose === 'ghostGateHex') return;

    const aliveIds = pending.unitIds.filter(id => {
      const unit = state.units.find(item => item.id === id);
      return Boolean(unit && unit.hp > 0 && !unit.dead);
    });
    if (aliveIds.length === 0) {
      set({ pendingGhostGate: null });
      return;
    }
    const hasFor = (player: PlayerId) =>
      aliveIds.some(
        id => state.units.find(item => item.id === id)?.player === player,
      );
    const firstPlayer =
      state.firstFinishedPlayer ??
      pending.firstPlayer ??
      state.initiativeWinner ??
      state.currentPlayer;
    let nextPlayer = pending.nextPlayer ?? firstPlayer;
    if (!hasFor(nextPlayer)) nextPlayer = otherPlayer(nextPlayer);
    if (!hasFor(nextPlayer)) {
      set({ pendingGhostGate: null });
      return;
    }
    const unitId = aliveIds.find(
      id => state.units.find(item => item.id === id)?.player === nextPlayer,
    );
    const unit = unitId
      ? state.units.find(item => item.id === unitId)
      : undefined;
    if (!unit) {
      set({ pendingGhostGate: null });
      return;
    }

    const zone = state.deploymentZones.find(item => item.player === unit.player);
    const occupied = occupiedHexKeys(deployedUnits(state.units), state.hexsonCenters);
    const options = zone
      ? state.grid.filter(hex => {
          const footprint = footprintAt(unit, hex, state.hexsonCenters);
          return (
            footprint.hexes.every(inBounds) &&
            fitsInZone(zone, footprint.anchor, unit.size, footprint.orientation) &&
            !footprint.hexes.some(cell => occupied.has(hexKey(cell))) &&
            !footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
          );
        })
      : [];
    if (options.length === 0) {
      const remainingIds = aliveIds.filter(id => id !== unit.id);
      set({
        pendingGhostGate:
          remainingIds.length > 0
            ? {
                ...pending,
                unitIds: remainingIds,
                firstPlayer,
                nextPlayer,
              }
            : null,
      });
      log(
        `«Призрачные Врата»: для «${unit.name}» нет свободного Гекса в Зоне Расстановки — миниатюра остаётся вне поля.`,
        'Призрачные Врата',
      );
      if (remainingIds.length > 0) get().openGhostGatePlacement();
      return;
    }

    set({
      currentPlayer: unit.player,
      pendingGhostGate: {
        ...pending,
        unitIds: aliveIds,
        firstPlayer,
        nextPlayer,
      },
    });
    get().openSelection({
      kind: 'hex',
      title: `Призрачные Врата: выставьте «${unit.name}»`,
      required: true,
      options: options.map(hex => ({
        id: hexKey(hex),
        label: `${hex.q},${hex.r}`,
      })),
      payload: {
        purpose: 'ghostGateHex',
        unitId: unit.id,
        player: unit.player,
      },
    });
  },

  placeGhostGateUnit: hex => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string; player?: PlayerId }
      | undefined;
    const pending = state.pendingGhostGate;
    if (
      !request ||
      payload?.purpose !== 'ghostGateHex' ||
      !payload.unitId ||
      !pending
    ) {
      return false;
    }
    const unit = state.units.find(item => item.id === payload.unitId);
    const zone = unit
      ? state.deploymentZones.find(item => item.player === unit.player)
      : undefined;
    if (!unit || !zone) return false;
    const footprint = footprintAt(unit, hex, state.hexsonCenters);
    if (
      !footprint.hexes.every(inBounds) ||
      !fitsInZone(zone, footprint.anchor, unit.size, footprint.orientation)
    ) {
      log('«Призрачные Врата»: миниатюра не помещается в Зоне Расстановки.', 'Призрачные Врата');
      return false;
    }
    const occupied = occupiedHexKeys(deployedUnits(state.units), state.hexsonCenters);
    if (
      footprint.hexes.some(cell => occupied.has(hexKey(cell))) ||
      footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
    ) {
      log('«Призрачные Врата»: выбранный Гекс занят.', 'Призрачные Врата');
      return false;
    }
    const remainingIds = pending.unitIds.filter(id => id !== unit.id);
    const remainingPlayer = (player: PlayerId) =>
      remainingIds.some(
        id => state.units.find(item => item.id === id)?.player === player,
      );
    const opponent = otherPlayer(unit.player);
    const nextPlayer = remainingPlayer(opponent)
      ? opponent
      : remainingPlayer(unit.player)
        ? unit.player
        : undefined;
    const units = state.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            position: footprint.anchor,
            orientation: footprint.orientation,
            deployed: true,
            reserve: false,
            ghostGateRemoved: false,
            activated: true,
            timeMarkers: 0,
          }
        : item,
    );
    set({
      units,
      pendingGhostGate:
        remainingIds.length > 0
          ? {
              ...pending,
              unitIds: remainingIds,
              firstPlayer:
                pending.firstPlayer ??
                state.firstFinishedPlayer ??
                unit.player,
              nextPlayer,
            }
          : null,
      selectionStack: popSelection(state.selectionStack),
    });
    log(
      `«Призрачные Врата»: «${unit.name}» выставлена в ${hexKey(footprint.anchor)}.`,
      'Призрачные Врата',
    );
    if (remainingIds.length > 0) get().openGhostGatePlacement();
    return true;
  },

  chooseDenialTarget: entryId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; player?: PlayerId }
      | undefined;
    if (!request || payload?.purpose !== 'denialTarget' || !payload.player) return;
    const entry = state.godStack.find(item => item.id === entryId);
    if (!entry) return;
    if (entry.card.limit === 1) {
      log('«Отказ»: карту Редкой уникальности отменить нельзя.', 'Карты Богов');
      return;
    }
    if (!canPayGodCard(payload.player, entry.card, state.faithByDomain)) {
      log(
        `«Отказ»: не хватает Веры для оплаты X = ${godCardCost(entry.card)}.`,
        'Карты Богов',
      );
      return;
    }
    const cost = godCardCost(entry.card);
    set({
      godStack: state.godStack.filter(item => item.id !== entry.id),
      faithMarkers: {
        ...state.faithMarkers,
        [payload.player]: Math.max(
          0,
          state.faithMarkers[payload.player] - cost,
        ),
      },
      faithByDomain: payGodCardDomain(
        payload.player,
        entry.card,
        state.faithByDomain,
      ),
      godDiscard: {
        ...state.godDiscard,
        [entry.player]: [...state.godDiscard[entry.player], entry.card],
      },
      selectionStack: popSelection(state.selectionStack),
      godPriority:
        state.godStack.length > 1 ? state.godPriority : null,
    });
    log(
      `«Отказ»: «${entry.card.name}» отменена за X = ${cost} Веры и отправлена в сброс.`,
      'Карты Богов',
    );
  },

  chooseForcedActionTarget: targetId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string }
      | undefined;
    const activation = state.activation;
    if (
      !request ||
      payload?.purpose !== 'madnessTarget' ||
      !payload.unitId ||
      !activation?.forcedAction?.candidateIds.includes(targetId)
    ) {
      return;
    }
    const actor = state.units.find(unit => unit.id === payload.unitId);
    const victim = state.units.find(unit => unit.id === targetId);
    const melee = actor?.attackTiles.find(tile => tile.kind === 'meleeAttack');
    if (!actor || !victim || !melee) return;
    if (unitDistance(actor, victim, state.hexsonCenters) > melee.range) {
      log('«Безумие»: выбранная цель вне дистанции Атаки Ближнего Боя.', 'Карты Богов');
      return;
    }
    const madnessDefenseArc = defenseArcFor(
      victim,
      actor,
      state.hexsonCenters,
    );
    const result = resolveAttack(
      {
        action: melee,
        kind: 'melee',
        attackerEffects: actor.effects,
        defenderEffects: victim.effects,
        defenderKeywords: victim.keywords,
        defenderWounded: victim.hp < victim.maxHp,
        defenderStatuses: victim.statuses,
        defenseBonus:
          victim.defenseBonus +
          statusDefenseBonus(victim) +
          typedDefenseBonus(victim, melee.damageType) +
          bigMiniatureDefenseBonus(
            victim,
            actor,
            state.terrain,
            state.hexsonCenters,
            smokeCoverHexsons(state),
          ),
        defender: {
          name: victim.name,
          size: victim.size,
          defensePool: scenarioDefensePool(victim, madnessDefenseArc),
          maxHp: victim.maxHp,
          properties: unitProperties(victim),
          ignoreArmorRules: victim.ignoreArmorRules,
          ignoreArmorPiercing: victim.ignoreArmorPiercing,
          equipmentBonuses: victim.equipmentBonuses,
          technique: victim.technique,
          frontArc: madnessDefenseArc === 'front',
        },
      },
      victim.name,
    );
    let units = state.units.map(unit =>
      unit.id === actor.id
        ? { ...unit, timeMarkers: Math.max(0, unit.timeMarkers - 1) }
        : unit,
    );
    let stats = state.stats;
    if (result.damageToDefender > 0) {
      const applied = damageUnit({ ...state, units, stats }, victim.id, result.damageToDefender);
      units = applied.units;
      stats = applied.stats;
    }
    set({
      units,
      stats,
      activation: {
        ...activation,
        usage: { ...activation.usage, attackUsed: true },
        forcedAction: undefined,
      },
      selectionStack: popSelection(state.selectionStack),
    });
    addLogs([
      {
        text: `«Безумие»: «${actor.name}» атакует «${victim.name}». ${result.summary}`,
        step: 'Карты Богов',
      },
    ]);
    if (isSideWiped(units)) get().finishMatch();
  },

  chooseGodHex: (hex, whirlwindId) => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | {
          purpose?: string;
          player?: PlayerId;
          hexKind?: string;
          targetId?: string;
        }
      | undefined;
    if (!request || payload?.purpose !== 'godHex' || !payload.player) return;
    const targetOptionId = whirlwindId ? `whirlwind:${whirlwindId}` : hexKey(hex);
    if (!request.options.some(option => option.id === targetOptionId)) return;
    const targetWhirlwind = whirlwindId
      ? state.whirlwinds.find(
          whirlwind =>
            whirlwind.id === whirlwindId &&
            hexKey(whirlwind.position) === hexKey(hex),
        )
      : undefined;
    if (whirlwindId && !targetWhirlwind) return;
    const pending = {
      player: payload.player,
      kind: payload.hexKind ?? '',
      targetId: payload.targetId,
    };
    const center = hexsonOf(hex, state.hexsonCenters);
    const centerKey = hexKey(center);
    let units = state.units;
    let stats = state.stats;
    let terrain = state.terrain;
    let whirlwinds = state.whirlwinds;
    const logs: string[] = [];
    const removedByGate: string[] = [];
    let strikeShadowUnitId: string | null = null;
    const strikeShadowTargets: Unit[] = [];

    if (targetWhirlwind && (pending.kind === 'rift' || pending.kind === 'decay')) {
      whirlwinds = state.whirlwinds.filter(
        item => item.id !== targetWhirlwind.id,
      );
      logs.push(
        `Эфирный Вихрь в ${hexKey(targetWhirlwind.position)} уничтожен.`,
      );
      if (pending.kind === 'rift') {
        const whirlwindHexson = hexsonOf(
          targetWhirlwind.position,
          state.hexsonCenters,
        );
        const targets = units.filter(
          unit =>
            unit.hp > 0 &&
            !unit.dead &&
            hexsonDistance(
              hexsonOf(unit.position, state.hexsonCenters),
              whirlwindHexson,
            ) <= 1,
        );
        for (const target of targets) {
          const applied = damageUnit({ ...state, units, stats }, target.id, 1);
          units = applied.units;
          stats = applied.stats;
          logs.push(...applied.logs);
        }
      }
    } else if (pending.kind === 'quicksand') {
      units = units.map(unit => {
        if (
          unit.player === pending.player ||
          (unit.size !== 'infantry' && unit.size !== 'largeInfantry') ||
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) !== centerKey
        ) {
          return unit;
        }
        const applied = addStateMarker(unit, 'slowed');
        if (applied.applied) {
          logs.push(`«${unit.name}» получает Маркер «Замедлен».`);
        }
        return applied.unit;
      });
    } else if (pending.kind === 'lightMirage') {
      units = units.map(unit =>
        hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey
          ? { ...unit, untargetableByRangedUntilActivation: true }
          : unit,
      );
      logs.push('Миниатюры в выбранном Гексоне не могут быть целями Дистанционных Атак.');
    } else if (pending.kind === 'dustFist') {
      const targets = units.filter(
        unit =>
          unit.player !== pending.player &&
          unit.hp > 0 &&
          !unit.dead &&
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey,
      );
      for (const target of targets) {
        const applied = damageUnit({ ...state, units, stats }, target.id, 3);
        units = applied.units;
        stats = applied.stats;
        logs.push(...applied.logs);
      }
      logs.push('Пылевой Кулак: враги в Гексоне получают 3 урона.');
    } else if (pending.kind === 'tornado') {
      const occupied = new Set(
        occupiedHexKeys(deployedUnits(units), state.hexsonCenters),
      );
      for (const target of units.filter(
        unit =>
          unit.size === 'infantry' &&
          unit.hp > 0 &&
          !unit.dead &&
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey,
      )) {
        const destination = hexNeighbors(target.position).find(
          hex =>
            inBounds(hex) &&
            !occupied.has(hexKey(hex)) &&
            hexKey(hexsonOf(hex, state.hexsonCenters)) !== centerKey,
        );
        if (!destination) continue;
        occupied.delete(hexKey(target.position));
        occupied.add(hexKey(destination));
        units = units.map(unit =>
          unit.id === target.id ? { ...unit, position: destination } : unit,
        );
        logs.push(`«${target.name}» вытолкнута в ${hexKey(destination)}.`);
      }
    } else if (pending.kind === 'teleport') {
      const target = pending.targetId
        ? units.find(unit => unit.id === pending.targetId)
        : undefined;
      if (target) {
        units = units.map(unit =>
          unit.id === target.id ? { ...unit, position: hex } : unit,
        );
        logs.push(`«${target.name}» телепортирована в ${hexKey(hex)}.`);
      }
    } else if (pending.kind === 'bellyEmptying') {
      units = units.map(unit => {
        if (
          unit.isItem ||
          unit.player !== pending.player ||
          !unit.keywords?.some(keyword => /Брумгар/i.test(keyword)) ||
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) !== centerKey ||
          unit.hp <= 0 ||
          unit.dead
        ) {
          return unit;
        }
        const gained = gainStatus(unit, 'hunger');
        if (gained.unit !== unit) logs.push(gained.log);
        return gained.unit;
      });
      logs.push('Опустошение Брюха: союзники Брумгар получают статус Голод.');
      const affected = units.filter(
        unit =>
          !unit.isItem &&
          unit.player === pending.player &&
          unit.hp > 0 &&
          !unit.dead &&
          (unit.size === 'infantry' || unit.size === 'largeInfantry') &&
          unit.keywords?.some(keyword => /Брумгар/i.test(keyword)) &&
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey,
      );
      const [first, ...rest] = affected;
      if (first) {
        set({
          pendingBellyEmptying: {
            player: pending.player,
            unitId: first.id,
            unitName: first.name,
            options: bellyEmptyingDestinations(state, first, units),
            remainingIds: rest.map(unit => unit.id),
          },
        });
        logs.push(
          '«Опустошение Брюха»: выберите, какие миниатюры совершат движение на 1 Гекс.',
        );
      }
    } else if (pending.kind === 'ghostGate') {
      const affected = units.filter(
        unit =>
          unit.hp > 0 &&
          !unit.dead &&
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey,
      );
      for (const unit of affected) {
        const evasion = rollPool({
          attack: 0,
          agility: unit.defensePool.agility,
          mastery: 0,
        });
        logs.push(
          `«${unit.name}» — Проверка Уклонения (${unit.defensePool.agility}🌀): ${describeDice(evasion)} — ${
            countAnySuccess(evasion) > 0 ? 'успех' : 'провал'
          }.`,
        );
        if (countAnySuccess(evasion) === 0) {
          units = units.map(item =>
            item.id === unit.id
              ? {
                  ...item,
                  deployed: false,
                  reserve: false,
                  ghostGateRemoved: true,
                  activated: true,
                  timeMarkers: 0,
                }
              : item,
          );
          removedByGate.push(unit.id);
          logs.push(`«${unit.name}» не прошла Проверку Уклонения и убрана с поля.`);
        }
      }
    } else if (pending.kind === 'strikeShadow') {
      const ambusher = pending.targetId
        ? units.find(item => item.id === pending.targetId)
        : undefined;
      if (!ambusher || !ambusher.reserve) {
        logs.push('«Удар из Тени»: союзник больше не находится в Резерве.');
      } else {
        const footprint = footprintAt(ambusher, hex, state.hexsonCenters);
        const occupied = occupiedHexKeys(
          deployedUnits(units),
          state.hexsonCenters,
        );
        const legal =
          footprint.hexes.every(inBounds) &&
          !footprint.hexes.some(cell => occupied.has(hexKey(cell))) &&
          !footprint.hexes.some(cell => isCoverCell(state.terrain, cell)) &&
          footprint.hexes.some(cell =>
            hexNeighbors(cell).some(neighbor =>
              isCoverCell(state.terrain, neighbor),
            ),
          );
        if (!legal) {
          logs.push(
            '«Удар из Тени»: выбранный Гекс не подходит для Лесной Засады.',
          );
        } else {
          units = units.map(item =>
            item.id === ambusher.id
              ? {
                  ...item,
                  position: footprint.anchor,
                  orientation: footprint.orientation,
                  deployed: true,
                  reserve: false,
                  ghostGateRemoved: false,
                  activated: true,
                  timeMarkers: 0,
                }
              : item,
          );
          const placed = units.find(item => item.id === ambusher.id) ?? ambusher;
          const melee = placed.attackTiles.find(
            tile => tile.kind === 'meleeAttack',
          );
          if (!melee) {
            logs.push(`«${placed.name}» не имеет Атаки Ближнего Боя.`);
          } else {
            const visible = deployedUnits(units).filter(enemy => {
              if (enemy.player === placed.player) return false;
              const distance = attackDistance(
                placed,
                enemy,
                state.hexsonCenters,
                'melee',
              );
              return (
                distance <= targetMaxRange(enemy, melee.range, 'melee') &&
                inTechniqueFrontArc(placed, enemy, state.hexsonCenters) &&
                canSeeInState(state, placed, enemy)
                  .visible &&
                !isProtectedByDefenderOfWeak(
                  enemy,
                  placed,
                  units,
                  state.hexsonCenters,
                  Boolean(melee.area),
                )
              );
            });
            const nearest =
              visible.length > 0
                ? Math.min(
                    ...visible.map(enemy =>
                      attackDistance(
                        placed,
                        enemy,
                        state.hexsonCenters,
                        'melee',
                      ),
                    ),
                  )
                : 0;
            const targets = visible.filter(
              enemy =>
                attackDistance(
                  placed,
                  enemy,
                  state.hexsonCenters,
                  'melee',
                ) === nearest,
            );
            if (targets.length === 0) {
              logs.push(
                `«${placed.name}» выходит из Засады, но не имеет целей для Атаки Ближнего Боя.`,
              );
            } else {
              strikeShadowUnitId = placed.id;
              strikeShadowTargets.push(...targets);
              logs.push(
                `«${placed.name}» выходит из Лесной Засады в ${hexKey(placed.position)} и готовит Атаку Ближнего Боя.`,
              );
            }
          }
        }
      }
    } else if (pending.kind === 'ritualPain') {
      const targets = units.filter(
        unit =>
          unit.player === pending.player &&
          unit.hp > 0 &&
          !unit.dead &&
          unit.keywords?.some(keyword => /Дриадинт/i.test(keyword)) &&
          hexKey(hexsonOf(unit.position, state.hexsonCenters)) === centerKey,
      );
      for (const target of targets) {
        const applied = damageUnit({ ...state, units, stats }, target.id, 1);
        units = applied.units;
        stats = applied.stats;
        logs.push(...applied.logs);
      }
      logs.push('Ритуал Боли: союзники Дриадинта получают 1 урон.');
    } else if (pending.kind === 'rift') {
      const selectedTerrain = state.terrain.get(hexKey(hex));
      if (!selectedTerrain || !isDestructibleLandscape(selectedTerrain.type)) {
        logs.push(
          '«Разлом»: Опасный Ландшафт является частью поверхности поля и не может быть уничтожен.',
        );
      } else {
        const elementHexes = landscapeElementHexes(
          state.terrain,
          hex,
          state.hexsonCenters,
        );
        const nextTerrain = new Map(state.terrain);
        for (const elementHex of elementHexes) {
          nextTerrain.delete(hexKey(elementHex));
        }
        terrain = nextTerrain;
        if (elementHexes.length > 0) {
          logs.push(
            `Элемент ландшафта уничтожен (${elementHexes.length} гекс${elementHexes.length === 1 ? '' : 'ов'}).`,
          );
        }
        const destroyedHexsons = elementHexes.map(elementHex =>
          hexsonOf(elementHex, state.hexsonCenters),
        );
        const targets = units.filter(
          unit =>
            unit.hp > 0 &&
            !unit.dead &&
            destroyedHexsons.some(
              elementHexson =>
                hexsonDistance(
                  hexsonOf(unit.position, state.hexsonCenters),
                  elementHexson,
                ) <= 1,
            ),
        );
        for (const target of targets) {
          const applied = damageUnit({ ...state, units, stats }, target.id, 1);
          units = applied.units;
          stats = applied.stats;
          logs.push(...applied.logs);
        }
      }
    } else if (pending.kind === 'decay') {
      const selectedTerrain = state.terrain.get(hexKey(hex));
      if (!selectedTerrain || !isDestructibleLandscape(selectedTerrain.type)) {
        logs.push(
          '«Тлен»: Опасный Ландшафт является частью поверхности поля и не может быть уничтожен.',
        );
      } else {
        const elementHexes = landscapeElementHexes(
          state.terrain,
          hex,
          state.hexsonCenters,
        );
        const nextTerrain = new Map(state.terrain);
        for (const elementHex of elementHexes) {
          nextTerrain.delete(hexKey(elementHex));
        }
        terrain = nextTerrain;
        if (elementHexes.length > 0) {
          logs.push(
            `Элемент ландшафта уничтожен (${elementHexes.length} гекс${elementHexes.length === 1 ? '' : 'ов'}).`,
          );
        }
      }
    } else if (pending.kind === 'callAether') {
      whirlwinds = [
        ...state.whirlwinds,
        createWhirlwind(center, { etherCrystals: 3 }),
      ];
      logs.push(`В Гексоне ${centerKey} создан Эфирный Вихрь с 3 Кристаллами Эфира.`);
    }

    set({
      units,
      stats,
      terrain,
      whirlwinds,
      selectionStack: popSelection(state.selectionStack),
      pendingGhostGate:
        removedByGate.length > 0
          ? {
              unitIds: [
                ...new Set([
                  ...(state.pendingGhostGate?.unitIds ?? []),
                  ...removedByGate,
                ]),
              ],
              firstPlayer:
                state.pendingGhostGate?.firstPlayer ??
                state.firstFinishedPlayer ??
                null,
              nextPlayer: state.pendingGhostGate?.nextPlayer,
            }
          : state.pendingGhostGate,
    });
    addLogs(logs.map(text => ({ text, step: 'Карты Богов' })));
    if (strikeShadowUnitId && strikeShadowTargets.length > 0) {
      get().openSelection({
        kind: 'unit',
        title: '«Удар из Тени»: выберите цель Атаки Ближнего Боя',
        required: true,
        options: strikeShadowTargets.map(unit => ({
          id: unit.id,
          label: `${unit.name} (${unit.hp}/${unit.maxHp})`,
        })),
        payload: {
          purpose: 'strikeShadowTarget',
          unitId: strikeShadowUnitId,
          player: pending.player,
        },
      });
    }
    if (isSideWiped(units)) get().finishMatch();
  },

  resolveStrikeShadowTarget: targetId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; unitId?: string; player?: PlayerId }
      | undefined;
    if (
      !request ||
      payload?.purpose !== 'strikeShadowTarget' ||
      !payload.unitId ||
      !request.options.some(option => option.id === targetId)
    ) {
      return;
    }
    const attacker = state.units.find(unit => unit.id === payload.unitId);
    const target = state.units.find(unit => unit.id === targetId);
    if (!attacker || !target) {
      set({ selectionStack: popSelection(state.selectionStack) });
      return;
    }
    const melee = attacker.attackTiles.find(
      tile => tile.kind === 'meleeAttack',
    );
    if (!melee) {
      set({ selectionStack: popSelection(state.selectionStack) });
      log('«Удар из Тени»: у засадника нет Атаки Ближнего Боя.', 'Карты Богов');
      return;
    }
    const outcome = resolveEtherealMelee(
      state,
      attacker,
      target.id,
      'Удар из Тени',
      true,
    );
    if (!outcome) {
      set({ selectionStack: popSelection(state.selectionStack) });
      log(
        `«Удар из Тени»: «${attacker.name}» не может атаковать «${target.name}».`,
        'Карты Богов',
      );
      return;
    }
    set({
      units: outcome.units,
      stats: outcome.stats,
      faithMarkers: outcome.faithMarkers,
      faithByDomain: outcome.faithByDomain,
      selectionStack: popSelection(state.selectionStack),
    });
    addLogs(outcome.logs.map(text => ({ text, step: 'Карты Богов' })));
    log(
      `«Удар из Тени»: «${attacker.name}» считается активированным в этом ходу.`,
      'Карты Богов',
    );
    if (isSideWiped(outcome.units)) get().finishMatch();
  },

  dispatchGameEvent: event => {
    const state = get();
    const queue = sortGameEvents([
      ...state.gameEventQueue,
      event,
    ]);
    set({ gameEventQueue: queue });
    while (get().gameEventQueue.length > 0) {
      const next = get().gameEventQueue[0]!;
      set({ gameEventQueue: get().gameEventQueue.slice(1) });
      get().emitCardEffect(next);
    }
  },

  emitCardEffect: event => {
    const state = get();
    const matching = state.cardEffects.filter(effect =>
      cardEffectMatches(effect, event),
    );
    if (matching.length === 0) return;
    let units = state.units;
    const logs: string[] = [];
    for (const effect of matching) {
      if (
        (effect.data?.action === 'rampageOnKill' ||
          effect.cardSlug === 'vargat_gift') &&
        effect.targetUnitId === event.unitId
      ) {
        units = units.map(unit =>
          unit.id === effect.targetUnitId && unit.hp > 0 && !unit.dead
            ? { ...unit, pendingRampageAtActivationEnd: true }
            : unit,
        );
        logs.push(
          '«Дар Варгата»: за убийство миниатюра получит статус «Разгул» в конце Активации.',
        );
      } else if (
        (effect.data?.action === 'summonAlraunAtActivationEnd' ||
          effect.cardSlug === 'seeds_of_death') &&
        event.type === 'activationEnd'
      ) {
        const targetId = String(
          effect.targetUnitId ?? effect.data?.targetUnitId ?? '',
        );
        const target = units.find(unit => unit.id === targetId);
        if (!target || target.hp > 0) continue;
        if (activeSummonsOf(units, effect.player, 'alraune').length >= 2) {
          logs.push('Семена Смерти: лимит 2 призванных Альраунов уже достигнут.');
          continue;
        }
        const slot = freeAdjacentHex({ ...state, units }, target);
        if (slot) {
          units = [
            ...units,
            makeSummonedUnit(
              summonTemplates.alraune,
              effect.player,
              slot,
              'Альраун, Семя Терновника',
              {
                kind: 'alraune',
              },
            ),
          ];
          logs.push('Семена Смерти: призван Альраун, Семя Терновника.');
        }
      }
    }
    if (units !== state.units) set({ units });
    if (logs.length > 0) addLogs(logs.map(text => ({ text, step: 'Карты Богов' })));
  },

  beginEtherealDraw: (context, allegiance) => {
    const state = get();
    if (state.ethereal.context && !state.ethereal.copyActivation) {
      log('Сначала разрешите текущие Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    const sides = etherealTable(allegiance, context.source);
    const deck = [...state.ethereal.deck];
    const unreturned = [...state.ethereal.unreturned];
    const draws: EtherealState['draws'] = [];
    // Сначала снимаем с колоды всю пачку. Карты остаются в `unreturned`
    // до конца очереди, поэтому одна и та же карта не может быть вытянута
    // повторно в рамках одного взаимодействия.
    for (const side of sides) {
      if (deck.length === 0) {
        deck.push(...shuffleEtherealDeck(unreturned));
        unreturned.length = 0;
      }
      const card = deck.shift();
      if (!card) break;
      draws.push(makeEtherealDraw(card, side));
      unreturned.push(card);
    }
    if (draws.length === 0) {
      log('Колода Эфирных Явлений пуста — эффекты не разыграны.', 'Эфирные Явления');
      return;
    }
    set({
      ethereal: {
        ...state.ethereal,
        deck,
        unreturned,
        draws,
        context,
        resolving: true,
      },
      selectionStack: state.selectionStack,
    });
    const unit = state.units.find(item => item.id === context.unitId);
    addLogs([
      {
        text:
          `Карты Эфирных Явлений: ${draws
            .map(draw => {
              const card = etherealCardFor(draw);
              return `«${card.name}» (${draw.side === 'positive' ? 'положительный' : 'отрицательный'} эффект)`;
            })
            .join(', ')}.`,
        step: 'Эфирные Явления',
      },
      {
        text:
          `Взаимодействие: ${unit?.name ?? 'миниатюра'}; Приверженность Вихря — ${allegiance === 'allied' ? 'союзная' : allegiance === 'hostile' ? 'враждебная' : 'нейтральная'}. Карты разыгрываются в порядке взятия.`,
        step: 'Эфирные Явления',
      },
    ]);
    for (const draw of draws) {
      const card = etherealCardFor(draw);
      recordJournalEvent({
        type: 'ethereal',
        step: 'Эфирные Явления',
        player: context.player,
        actor: unit ? journalUnitRef(unit) : undefined,
        data: {
          slug: card.slug,
          name: card.name,
          side: draw.side,
          allegiance,
          whirlwindId: context.whirlwindId,
          source: context.source,
        },
      });
    }
    get().resolveNextEthereal();
  },

  confirmEtherealCopySpawn: optionId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | { purpose?: string; stage?: string; unitId?: string; cardName?: string }
      | undefined;
    if (
      (payload?.purpose !== 'etherealCopySpawn' &&
        payload?.stage !== 'etherealCopySpawn') ||
      !payload.unitId
    ) {
      return;
    }
    const source = state.units.find(unit => unit.id === payload.unitId);
    const abortSpawn = (message: string): void => {
      const current = get();
      set({
        selectionStack: popSelection(current.selectionStack),
        ethereal: {
          ...current.ethereal,
          draws: current.ethereal.draws.slice(1),
        },
      });
      log(message, 'Эфирные Явления');
      get().resolveNextEthereal();
    };
    if (!source) {
      abortSpawn(
        '«Кристальный Двойник»: Исследователь больше не на поле — эффект завершён.',
      );
      return;
    }
    const whirlwindPosition =
      state.ethereal.context?.whirlwindPosition ?? source.position;
    const spawnOptions = etherealCopySpawnOptions(
      state,
      source,
      whirlwindPosition,
    );
    const anchorKey = (() => {
      const [qPart, rPart] = optionId.split(',');
      const q = Number(qPart);
      const r = Number(rPart);
      return Number.isFinite(q) && Number.isFinite(r)
        ? hexKey({ q, r })
        : null;
    })();
    const option =
      spawnOptions.find(item => item.id === optionId) ??
      (anchorKey
        ? (() => {
            const sameAnchor = spawnOptions.filter(
              item => hexKey(item.anchor) === anchorKey,
            );
            return (
              sameAnchor.find(
                item => item.orientation === (source.orientation ?? 0),
              ) ?? sameAnchor[0]
            );
          })()
        : undefined);
    if (!option) {
      abortSpawn(
        '«Кристальный Двойник»: место появления копии больше недоступно — эффект завершён.',
      );
      return;
    }
    const copy: Unit = {
      ...source,
      id: `${source.id}-doppelganger`,
      name: `Копия «${source.name}»`,
      points: 0,
      isLeader: false,
      attackTiles: source.attackTiles.filter(
        tile =>
          tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack',
      ),
      specialAttackTiles: [],
      abilities: [],
      keywords: [],
      equipment: [],
      equipmentBonuses: undefined,
      stateMarkers: [],
      statuses: [],
      timeMarkers: Math.max(2, source.timeMarkers),
      freeAttacksUsed: [],
      position: option.anchor,
      orientation: option.orientation,
      deployed: true,
      reserve: false,
      activated: false,
      reactivations: 0,
    };
    if (copy.attackTiles.length === 0) {
      log('У копии нет атак — эффект завершён.', 'Эфирные Явления');
      set({
        selectionStack: popSelection(state.selectionStack),
        ethereal: {
          ...state.ethereal,
          draws: state.ethereal.draws.slice(1),
          copyActivation: null,
        },
      });
      get().resolveNextEthereal();
      return;
    }
    etherealCopyReturn = {
      copyId: copy.id,
      activation: state.activation,
      activeUnitId: state.activeUnitId,
      currentPlayer: state.currentPlayer,
      pendingActivationGroupId: state.pendingActivationGroupId,
    };
    set({
      units: [...state.units, copy],
      activeUnitId: copy.id,
      currentPlayer: copy.player,
      activation: {
        unitId: copy.id,
        owner: copy.player,
        controller: copy.player,
        usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
        selectedActionId: null,
        reachable: [],
        targetIds: [],
        hazardsTriggered: [],
        startPosition: copy.position,
        startOrientation: copy.orientation,
        whirlwindHits: [],
        whirlwindStabilized: [],
        selectedTargetId: null,
        targetConfirmed: false,
        counterOptions: [],
        pendingCounters: [],
      },
      pendingActivationGroupId: null,
      selectionStack: popSelection(state.selectionStack),
      reachable: [],
      ethereal: {
        ...state.ethereal,
        copyActivation: { copyId: copy.id },
      },
    });
    addLogs([
      {
        text: `«${payload.cardName ?? 'Кристальный Двойник'}»: копия появляется в ${option.label} и получает Активацию.`,
        step: 'Эфирные Явления',
      },
    ]);
  },

  resolveEtherealCopyAttack: defense => {
    const state = get();
    const pending = state.ethereal.pendingAttack;
    if (!pending) return;
    const target = state.units.find(item => item.id === pending.targetId);
    const nextEthereal = {
      ...state.ethereal,
      draws: state.ethereal.draws.slice(1),
      pendingAttack: null,
    };
    if (!target || target.hp <= 0 || target.dead) {
      set({ ethereal: nextEthereal });
      log('Цель Кристального Двойника уже недоступна.', 'Эфирные Явления');
      get().resolveNextEthereal();
      return;
    }
    const outcome = resolveEtherealMelee(
      state,
      pending.copy,
      target.id,
      pending.cardName,
      true,
      {
        evasion: defense === 'evasion',
        meleeOnly: Boolean(pending.selfAttack),
      },
    );
    if (!outcome) {
      set({ ethereal: nextEthereal });
      log('Копия не смогла совершить Атаку по выбранному врагу.', 'Эфирные Явления');
      get().resolveNextEthereal();
      return;
    }
    set({
      units: outcome.units,
      stats: outcome.stats,
      faithMarkers: outcome.faithMarkers,
      faithByDomain: outcome.faithByDomain,
      ethereal: nextEthereal,
    });
    addLogs(outcome.logs.map(text => ({ text, step: 'Эфирные Явления' })));
    if (isSideWiped(outcome.units)) {
      get().finishMatch();
      return;
    }
    get().resolveNextEthereal();
  },

  resolveNextEthereal: () => {
    const state = get();
    const ethereal = state.ethereal;
    if (!ethereal.context) return;
    const draw = ethereal.draws[0];
    if (!draw) {
      // Возвращаем только после разрешения всех карт пачки — не после каждой.
      const finishedContext = ethereal.context;
      const deck = shuffleEtherealDeck([...ethereal.deck, ...ethereal.unreturned]);
      set({
        ethereal: {
          deck,
          unreturned: [],
          draws: [],
          context: null,
          resolving: false,
        },
      });
      log('Разыгранные Карты Эфирных Явлений возвращены в колоду и перемешаны.', 'Эфирные Явления');
      if (finishedContext?.removeWhirlwindAfter) {
        const removed = get().whirlwinds.find(
          item => item.id === finishedContext.whirlwindId,
        );
        set({
          whirlwinds: get().whirlwinds.filter(
            item => item.id !== finishedContext.whirlwindId,
          ),
        });
        if (removed) {
          log(
            'Запас Эфира Вихря исчерпан — плитка Вихря убрана с поля после розыгрыша Карт Эфирных Явлений.',
            'Эфирные Явления',
          );
        }
      }
      const afterCards = get();
      if (afterCards.activation && afterCards.activation.unitId) {
        const active = afterCards.units.find(
          item => item.id === afterCards.activation!.unitId,
        );
        if (!active || active.hp <= 0 || active.dead) {
          set({
            activation: null,
            activeUnitId: null,
            reachable: [],
            selectionStack: afterCards.selectionStack.filter(
              request => request.payload?.purpose !== 'ethereal',
            ),
          });
          log('Активная миниатюра погибла от Эфирного Явления — Активация завершена.', 'Эфирные Явления');
          if (isSideWiped(afterCards.units)) {
            get().finishMatch();
            return;
          }
        }
      }
      if (isSideWiped(afterCards.units)) {
        get().finishMatch();
        return;
      }
      const pendingReactivation = state.pendingEtherealReactivation;
      if (pendingReactivation && !state.activation) {
        const unit = state.units.find(item => item.id === pendingReactivation);
        if (unit && unit.hp > 0 && !unit.dead) {
          set({
            pendingEtherealReactivation: null,
  pendingReactivation: null,
            currentPlayer: unit.player,
            phase: 'activation',
          });
          get().beginActivation(unit.id, 1);
        } else {
          set({ pendingEtherealReactivation: null });
        }
      }
      get().resolveNextPendingWhirlwindHit();
      return;
    }

    if (ethereal.pendingAttack) return;

    const request = currentSelection(state.selectionStack);
    if (request?.payload?.purpose === 'ethereal') return;

    const context = ethereal.context;
    const card = etherealCardFor(draw);
    const unit = state.units.find(item => item.id === context.unitId);
    if (!unit || unit.hp <= 0 || unit.dead) {
      const current = get();
      set({
        ethereal: {
          ...current.ethereal,
          draws: current.ethereal.draws.slice(1),
        },
      });
      log(`«${card.name}»: исследователь вне игры, эффект пропущен.`, 'Эфирные Явления');
      get().resolveNextEthereal();
      return;
    }
    const whirlwind =
      state.whirlwinds.find(item => item.id === context.whirlwindId) ?? null;
    const whirlwindPosition = context.whirlwindPosition ?? whirlwind?.position;
    const sideLabel = draw.side === 'positive' ? 'Положительный' : 'Отрицательный';
    const intro = `«${card.name}», ${sideLabel.toLowerCase()} эффект`;
    const effectText = card[draw.side].replace(/\s*\.\s*$/, '');

    // «Видения Эфира»: раз в Ход можно заменить вытянутую карту.
    if (
      hasVisionsOfEther(unit) &&
      unit.visionsEtherTurn !== state.turn &&
      state.ethereal.deck.length > 0
    ) {
      set({
        units: state.units.map(item =>
          item.id === unit.id
            ? { ...item, visionsEtherTurn: state.turn }
            : item,
        ),
      });
      get().openSelection({
        kind: 'option',
        title: `«${card.name}»: использовать «Видения Эфира»?`,
        required: true,
        options: [
          { id: 'replace', label: 'Сбросить карту и взять другую' },
          { id: 'keep', label: 'Оставить карту' },
        ],
        payload: {
          purpose: 'ethereal',
          stage: 'visions',
          drawId: draw.id,
          unitId: unit.id,
          player: context.player,
          whirlwindId: context.whirlwindId,
        },
      });
      return;
    }

    // «Око Вихря»: раз в Ход можно потерять 1 Жизнь и заменить негативную карту.
    if (
      draw.side === 'negative' &&
      hasAbility(unit, 'ОКО ВИХРЯ') &&
      unit.okoWhirlTurn !== state.turn &&
      unit.hp > 1 &&
      state.ethereal.deck.length > 0
    ) {
      const deck = [...state.ethereal.deck];
      const nextCard = deck.shift()!;
      const replacement = makeEtherealDraw(nextCard, draw.side);
      const current = get();
      set({
        units: current.units.map(item =>
          item.id === unit.id
            ? {
                ...item,
                hp: item.hp - 1,
                okoWhirlTurn: state.turn,
              }
            : item,
        ),
        ethereal: {
          ...current.ethereal,
          deck,
          draws: [replacement, ...current.ethereal.draws.slice(1)],
          unreturned: [...current.ethereal.unreturned, nextCard],
        },
      });
      addLogs([
        {
          text: `«Око Вихря»: «${unit.name}» теряет 1 Жизнь; «${card.name}» заменена на «${etherealCardFor(replacement).name}».`,
          step: 'Эфирные Явления',
        },
      ]);
      get().resolveNextEthereal();
      return;
    }

    // «Сопротивление Вихрям»: успешный белый кубик отменяет негативный эффект.
    const resistance = whirlwindResistanceLevel(unit);
    if (draw.side === 'negative' && resistance > 0) {
      const resistanceDice = rollPool({
        attack: 0,
        agility: 0,
        mastery: 0,
        defense: resistance,
      });
      if (countAnySuccess(resistanceDice) > 0) {
        const current = get();
        set({
          ethereal: {
            ...current.ethereal,
            draws: current.ethereal.draws.slice(1),
          },
        });
        addLogs([
          {
            text: `${intro}: «${unit.name}» проходит «Сопротивление Вихрям» (${describeDice(resistanceDice)}) — эффект игнорируется.`,
            step: 'Эфирные Явления',
          },
        ]);
        get().resolveNextEthereal();
        return;
      }
      addLogs([
        {
          text: `${intro}: «Сопротивление Вихрям» — ${describeDice(resistanceDice)}, успеха нет.`,
          step: 'Эфирные Явления',
        },
      ]);
    }

    // «Сфера Поглощения»: можно сбросить до применения негативного эффекта.
    if (draw.side === 'negative' && !draw.cancellationChecked) {
      const sourcePosition =
        state.whirlwinds.find(item => item.id === context.whirlwindId)?.position ??
        whirlwindPosition;
      const bearers = sourcePosition
        ? deployedUnits(state.units).filter(
            item =>
              hasEquipmentSlug(item, 'absorption_sphere') &&
              etherealFootprintWithin(state, item, sourcePosition, 2),
          )
        : [];
      if (bearers.length > 0) {
        const checkedDraw = { ...draw, cancellationChecked: true };
        const current = get();
        set({
          ethereal: {
            ...current.ethereal,
            draws: [checkedDraw, ...current.ethereal.draws.slice(1)],
          },
        });
        addLogs([
          {
            text: `${intro}: ${effectText}. Есть «Сфера Поглощения» в пределах 2 Гексонов — можно отменить эффект.`,
            step: 'Эфирные Явления',
          },
        ]);
        get().openSelection({
          kind: 'option',
          title: `«${card.name}»: применить «Сферу Поглощения»?`,
          required: true,
          options: [
            ...bearers.map(item => ({
              id: item.id,
              label: `«${item.name}» — сбросить «Сферу Поглощения»`,
            })),
            { id: 'decline', label: 'Не отменять эффект' },
          ],
          payload: {
            purpose: 'ethereal',
            stage: 'absorption',
            drawId: draw.id,
            unitId: unit.id,
            player: context.player,
            whirlwindId: context.whirlwindId,
          },
        });
        return;
      }
    }

    let units = state.units;
    let stats = state.stats;
    let faithMarkers = { ...state.faithMarkers };
    let faithByDomain = { ...state.faithByDomain };
    let whirlwinds = state.whirlwinds;
    const logs: string[] = [];

    const applyDamage = (unitId: string, amount: number): void => {
      const applied = damageUnit({ ...state, units, stats }, unitId, amount);
      units = applied.units;
      stats = applied.stats;
      logs.push(...applied.logs);
    };

    const applyMarker = (unitId: string, marker: StateMarker): void => {
      const current = units.find(item => item.id === unitId);
      if (!current || current.hp <= 0 || current.dead) return;
      if (etherealMarkerBlocked(current, marker)) {
        logs.push(
          `«${current.name}» имеет Защиту от источника — Маркер «${STATE_MARKER_LABEL[marker]}» не накладывается.`,
        );
        return;
      }
      const applied = addStateMarker(current, marker);
      if (applied.applied) {
        units = units.map(item => (item.id === unitId ? applied.unit : item));
        logs.push(`«${current.name}» получает Маркер «${STATE_MARKER_LABEL[marker]}».`);
      } else if (applied.reason) {
        logs.push(applied.reason);
      }
    };

    const finish = (patch: Partial<GameState> = {}): void => {
      const current = get();
      set({
        units,
        stats,
        faithMarkers,
        faithByDomain,
        whirlwinds,
        ...patch,
        ethereal: {
          ...current.ethereal,
          draws: current.ethereal.draws.slice(1),
        },
      });
      addLogs([
        { text: `${intro}: ${effectText}.`, step: 'Эфирные Явления' },
        ...logs.map(text => ({ text, step: 'Эфирные Явления' })),
      ]);
      get().resolveNextEthereal();
    };

    const openChoice = (
      stage: string,
      title: string,
      options: Array<{
        id: string;
        label: string;
        detail?: string;
        imageUrl?: string | null;
      }>,
      payload: Record<string, unknown> = {},
    ): void => {
      if (options.length === 0) {
        logs.push('Подходящих целей нет — эффект не применяется.');
        finish();
        return;
      }
      addLogs([
        { text: `${intro}: ${effectText}.`, step: 'Эфирные Явления' },
        ...logs.map(text => ({ text, step: 'Эфирные Явления' })),
      ]);
      get().openSelection({
        kind: 'option',
        title,
        required: true,
        options,
        payload: {
          purpose: 'ethereal',
          drawId: draw.id,
          stage,
          unitId: unit.id,
          player: context.player,
          whirlwindId: context.whirlwindId,
          ...payload,
        },
      });
    };

    /** Выбор Гекса на поле с подсветкой вместо списка координат. */
    const openHexChoice = (
      stage: string,
      title: string,
      hexes: HexCoord[],
      payload: Record<string, unknown> = {},
    ): void => {
      if (hexes.length === 0) {
        logs.push('Подходящих Гексов нет — эффект не применяется.');
        finish();
        return;
      }
      addLogs([
        { text: `${intro}: ${effectText}.`, step: 'Эфирные Явления' },
        ...logs.map(text => ({ text, step: 'Эфирные Явления' })),
      ]);
      get().openSelection({
        kind: 'hex',
        title,
        required: true,
        options: hexes.map(hex => ({
          id: hexKey(hex),
          label: `${hex.q},${hex.r}`,
        })),
        payload: {
          purpose: 'ethereal',
          drawId: draw.id,
          stage,
          unitId: unit.id,
          player: context.player,
          whirlwindId: context.whirlwindId,
          ...payload,
        },
      });
    };

    /** Свободные окончания движения с проверкой следа и занятости. */
    const destinations = (
      predicate: (hex: HexCoord) => boolean,
      includeCurrent = false,
    ): HexCoord[] => {
      const occupied = occupiedHexKeys(
        deployedUnits(units).filter(item => item.id !== unit.id),
        state.hexsonCenters,
      );
      const result: HexCoord[] = [];
      for (const hex of state.grid) {
        const key = hexKey(hex);
        if (!includeCurrent && key === hexKey(unit.position)) continue;
        const footprint = footprintAt(unit, hex, state.hexsonCenters);
        if (!footprint.hexes.every(inBounds)) continue;
        if (footprint.hexes.some(cell => occupied.has(hexKey(cell)))) continue;
        if (footprint.hexes.some(cell => isCoverCell(state.terrain, cell))) continue;
        if (!predicate(hex)) continue;
        result.push(hex);
      }
      return result;
    };

    switch (draw.card) {
      case 'wandering_fire': {
        if (draw.side === 'positive') {
          const profile = movementProfile(state, unit);
          const range = effectiveMovement(
            unit,
            terrainAt(state.terrain, unit.position),
          );
          const anchors = reachableAnchors(
            unit.position,
            range,
            profile.step,
            profile.isAnchor,
            profile.canPass,
            profile.canStop,
          ).filter(hex => hexKey(hex) !== hexKey(unit.position));
          openHexChoice(
            'move',
            `${card.name}: выберите окончание движения`,
            anchors,
            { provokeFreeAttacks: true },
          );
          break;
        }
        const targets = whirlwindPosition
          ? deployedUnits(units).filter(item =>
              etherealFootprintWithin(state, item, whirlwindPosition, 1),
            )
          : [];
        if (targets.length === 0) {
          logs.push('В пределах 1 Гексона от Вихря нет миниатюр.');
        }
        for (const target of targets) applyDamage(target.id, 1);
        finish();
        break;
      }

      case 'air_circulation': {
        if (draw.side === 'positive') {
          if (!whirlwindPosition) {
            logs.push('Вихрь больше не на поле — перемещение невозможно.');
            finish();
            break;
          }
          openHexChoice(
            'move',
            `${card.name}: выберите Гекс в пределах 1 Гексона от Вихря`,
            destinations(
              hex =>
                unitFootprint(
                  { ...unit, position: hex },
                  state.hexsonCenters,
                ).hexsons.some(
                  center => hexsonDistance(center, whirlwindPosition) <= 1,
                ),
              true,
            ),
            { provokeFreeAttacks: true },
          );
          break;
        }
        applyDamage(unit.id, 2);
        finish();
        break;
      }

      case 'destructive_fog': {
        if (draw.side === 'positive') {
          const allies = deployedUnits(units).filter(
            item =>
              item.player === unit.player &&
              (item.size === 'infantry' || item.size === 'largeInfantry') &&
              whirlwindPosition &&
              etherealFootprintWithin(state, item, whirlwindPosition, 2),
          );
          if (allies.length === 0) {
            logs.push('В пределах 2 Гексонов от Вихря нет Пехотных Союзников.');
            finish();
            break;
          }
          openChoice(
            'fogMove',
            `${card.name}: переместить Пехотных Союзников на 1 Гекс?`,
            [
              { id: 'all', label: `Переместить всех (${allies.length})` },
              { id: 'skip', label: 'Не перемещать' },
            ],
            { whirlwindPosition },
          );
          break;
        }
        applyMarker(unit.id, 'poisoned');
        finish();
        break;
      }

      case 'brazier': {
        if (draw.side === 'positive') {
          const healed = units.filter(
            item =>
              item.player === unit.player &&
              item.hp > 0 &&
              !item.dead &&
              item.keywords?.some(keyword => /Живой/i.test(keyword)) &&
              etherealFootprintWithin(state, item, unit.position, 1),
          );
          units = units.map(item => {
            if (!healed.some(target => target.id === item.id)) return item;
            const amount = Math.min(1, item.maxHp - item.hp);
            const healedItem = {
              ...item,
              hp: Math.min(item.maxHp, item.hp + amount),
            };
            if (amount > 0) {
              queueLifeConduitHeal(healedItem, amount);
              logs.push(
                `«${item.name}» восстанавливает ${amount} Жизнь (${item.hp} → ${healedItem.hp}/${item.maxHp}).`,
              );
            }
            return healedItem;
          });
          if (healed.length === 0) {
            logs.push('В пределах 1 Гексона нет Союзников [Живой].');
          }
          finish();
          break;
        }
        applyMarker(unit.id, 'burning');
        finish();
        break;
      }

      case 'crystal_doppelganger': {
        if (draw.side === 'negative') {
          const tile = etherealAttackTileFor(state, unit, unit, true);
          if (!tile) {
            logs.push(
              '«Кристальный Двойник»: у Исследователя нет подходящей Атаки по себе.',
            );
            finish();
            break;
          }
          const current = get();
          set({
            ethereal: {
              ...current.ethereal,
              pendingAttack: {
                copy: unit,
                targetId: unit.id,
                cardName: `${card.name}, отрицательный эффект`,
                selfAttack: true,
              },
            },
          });
          addLogs([
            { text: `${intro}: ${effectText}.`, step: 'Эфирные Явления' },
            ...logs.map(text => ({ text, step: 'Эфирные Явления' })),
            {
              text: `«${unit.name}» атакует себя действием «${tile.name}» — выберите Защиту или Уклонение.`,
              step: 'Эфирные Явления',
            },
          ]);
          return;
        }
        const spawnOptions = etherealCopySpawnOptions(
          state,
          unit,
          whirlwindPosition,
        );
        if (spawnOptions.length === 0) {
          logs.push(
            '«Кристальный Двойник»: рядом с Вихрем нет свободного места для копии.',
          );
          finish();
          break;
        }
        const anchors = [
          ...new Map(
            spawnOptions.map(option => [hexKey(option.anchor), option.anchor]),
          ).values(),
        ];
        openHexChoice(
          'etherealCopySpawn',
          `${card.name}: выберите место появления копии`,
          anchors,
          {
            cardName: `${card.name}, положительный эффект`,
          },
        );
        break;
      }

      case 'maze': {
        if (draw.side === 'positive') {
          openChoice(
            'faithDomain',
            `${card.name}: выберите Домен Маркера-Кристалла Веры`,
            (Object.keys(state.faithByDomain[unit.player]) as DomainSlug[]).map(
              domain => ({ id: domain, label: DOMAIN_LABEL[domain] }),
            ),
          );
          break;
        }
        applyMarker(unit.id, 'panic');
        applyDamage(unit.id, 1);
        finish();
        break;
      }

      case 'pool_of_time': {
        if (draw.side === 'positive') {
          if (state.activation && state.activation.unitId !== unit.id) {
            logs.push(
              `«Омут Времен»: «${unit.name}» не является активной миниатюрой — реактивация не срабатывает.`,
            );
            finish();
            break;
          }
          logs.push(
            `«${unit.name}» реактивируется после завершения Активации с 1 Маркером Времени.`,
          );
          finish({ pendingEtherealReactivation: unit.id });
          break;
        }
        const start = context.startPosition ?? state.activation?.startPosition;
        const startOrientation =
          context.startOrientation ?? state.activation?.startOrientation;
        if (!start) {
          logs.push('Стартовый Гекс Активации неизвестен — возврат невозможен.');
        } else {
          const enemies = adjacentEnemies({ ...state, units }, unit);
          if (enemies.length > 0) {
            const outcome = performFreeAttacks(
              { ...state, units, stats, faithMarkers, faithByDomain },
              unit.id,
              unit.id,
              'Омут Времен',
            );
            units = outcome.units;
            stats = outcome.stats;
            faithMarkers = outcome.faithMarkers;
            faithByDomain = outcome.faithByDomain ?? faithByDomain;
            logs.push(...outcome.logs);
            if (outcome.killed) {
              logs.push(`«${unit.name}» погибает от Свободных Атак.`);
              finish();
              break;
            }
          }
          const returned = teleportEtherealUnit(
            { ...state, units },
            unit.id,
            start,
            startOrientation,
          );
          if (returned) {
            units = returned;
            logs.push(`«${unit.name}» возвращается в ${hexKey(start)}.`);
          } else {
            logs.push('Стартовый Гекс занят — возврат не выполнен.');
          }
        }
        applyDamage(unit.id, 1);
        finish();
        break;
      }

      case 'portal': {
        const wwPositions = whirlwinds.map(item => item.position);
        const portalDestinations = destinations(
          hex => {
            const footprint = footprintAt(unit, hex, state.hexsonCenters);
            return footprint.hexes.some(cell =>
              wwPositions.some(pos => hexDistance(cell, pos) === 1),
            );
          },
          true,
        );
        if (draw.side === 'positive') {
          openHexChoice(
            'portalMove',
            `${card.name}: выберите Гекс, смежный с любым Вихрем`,
            portalDestinations,
            { provokeFreeAttacks: true },
          );
          break;
        }
        openHexChoice(
          'portalMove',
          `${card.name}: противник выбирает Гекс, смежный с любым Вихрем`,
          portalDestinations,
          { provokeFreeAttacks: false, chosenByOpponent: true },
        );
        break;
      }

      case 'dance_of_thorns': {
        if (draw.side === 'positive') {
          const targets = deployedUnits(units).filter(
            item =>
              item.player === unit.player &&
              item.hp > 0 &&
              !item.dead &&
              item.stateMarkers.length > 0 &&
              whirlwindPosition &&
              etherealFootprintWithin(state, item, whirlwindPosition, 3),
          );
          openChoice(
            'removeMarkerUnit',
            `${card.name}: выберите Союзника, с которого снять Маркер`,
            targets.map(item => ({
              id: item.id,
              label: `${item.name} (${item.stateMarkers
                .map(marker => STATE_MARKER_LABEL[marker])
                .join(', ')})`,
            })),
          );
          break;
        }
        applyMarker(unit.id, 'bleeding');
        finish();
        break;
      }

      case 'flow_of_chaos': {
        if (draw.side === 'positive') {
          openChoice(
            'vortexTarget',
            `${card.name}: выберите Эфирный Вихрь для движения`,
            whirlwinds.map(item => ({
              id: item.id,
              label: `${item.position.q},${item.position.r} — Эфир ${item.etherCrystals}`,
            })),
          );
          break;
        }
        for (let index = 0; index < 2; index++) {
          const marker = rollStateMarker();
          logs.push(
            `Бросок Кубика Состояний ${index + 1}: «${STATE_MARKER_LABEL[marker]}».`,
          );
          applyMarker(unit.id, marker);
        }
        finish();
        break;
      }

      case 'ethereal_tornado': {
        if (draw.side === 'positive') {
          if (!whirlwindPosition) {
            logs.push('Вихрь больше не на поле — эффект не применяется.');
            finish();
            break;
          }
          const targets = deployedUnits(units).filter(
            item =>
              item.player !== unit.player &&
              item.hp > 0 &&
              !item.dead &&
              etherealFootprintWithin(state, item, whirlwindPosition, 2),
          );
          openChoice(
            'tornadoEnemy',
            `${card.name}: выберите врага в пределах 2 Гексонов от Вихря`,
            targets.map(item => ({
              id: item.id,
              label: `${item.name} (${item.hp}/${item.maxHp})`,
            })),
          );
          break;
        }
        const current = units.find(item => item.id === unit.id);
        if (current && current.timeMarkers > 0) {
          units = units.map(item =>
            item.id === unit.id
              ? { ...item, timeMarkers: item.timeMarkers - 1 }
              : item,
          );
          logs.push(
            `«${unit.name}» теряет 1 Маркер Времени (осталось ${current.timeMarkers - 1}).`,
          );
        } else {
          logs.push(
            `У «${unit.name}» нет Маркеров Времени — он получает 3 урона.`,
          );
          applyDamage(unit.id, 3);
        }
        finish();
        break;
      }

      case 'hands_of_protection': {
        if (!whirlwindPosition) {
          logs.push('Вихрь больше не на поле — Лечение невозможно.');
          finish();
          break;
        }
        const living = deployedUnits(units).filter(
          item =>
            item.hp > 0 &&
            !item.dead &&
            hasKeyword(item, 'Живой') &&
            etherealFootprintWithin(state, item, whirlwindPosition, 3) &&
            (draw.side === 'positive' ? item.player === unit.player : true),
        );
        if (living.length === 0) {
          logs.push('В Вихре и в пределах 3 Гексонов нет подходящих миниатюр [Живой].');
          finish();
          break;
        }
        openChoice(
          'handsHealing',
          `${card.name}: ${draw.side === 'positive' ? 'выберите Союзника' : 'противник выбирает миниатюру'} для Лечения`,
          [
            ...living.map(item => ({
              id: item.id,
              label: `${item.name} (${item.hp}/${item.maxHp})`,
            })),
            { id: 'skip', label: 'Не лечить' },
          ],
          {
            whirlwindPosition,
            chosenByOpponent: draw.side === 'negative',
          },
        );
        break;
      }

      case 'source': {
        if (draw.side === 'positive') {
          const researcher = units.find(item => item.id === unit.id);
          if (!researcher) {
            finish();
            break;
          }
          const gained = Math.min(
            MAX_TIME_MARKERS,
            researcher.timeMarkers + 1,
          );
          units = units.map(item =>
            item.id === unit.id ? { ...item, timeMarkers: gained } : item,
          );
          logs.push(
            gained > researcher.timeMarkers
              ? `«${unit.name}» получает +1 Маркер Времени (всего ${gained}).`
              : `«${unit.name}» уже имеет максимум Маркеров Времени (${gained}).`,
          );
          finish();
          break;
        }

        const playerFaith = faithMarkers[unit.player];
        const domains = (
          Object.entries(faithByDomain[unit.player]) as Array<[DomainSlug, number]>
        ).filter(([, amount]) => amount > 0);
        if (playerFaith <= 0 || domains.length === 0) {
          logs.push('У Исследователя нет Маркеров Веры — он получает 2 Урона Холодом.');
          applyDamage(unit.id, 2);
          finish();
          break;
        }
        openChoice(
          'sourceFaith',
          `${card.name}: выберите Домен, из которого потерять Маркер Веры`,
          domains.map(([domain]) => ({
            id: domain,
            label: DOMAIN_LABEL[domain],
          })),
        );
        break;
      }

      case 'web_of_lightning': {
        if (draw.side === 'negative') {
          applyDamage(unit.id, 1);
          applyMarker(unit.id, 'stunned');
          finish();
          break;
        }
        if (!whirlwindPosition) {
          logs.push('Вихрь больше не на поле — цель не выбрана.');
          finish();
          break;
        }
        const enemies = deployedUnits(units).filter(
          item =>
            item.player !== unit.player &&
            item.hp > 0 &&
            !item.dead &&
            etherealFootprintWithin(state, item, whirlwindPosition, 3),
        );
        if (enemies.length === 0) {
          logs.push('В Вихре и в пределах 3 Гексонов нет Врагов.');
          finish();
          break;
        }
        openChoice(
          'lightningTarget',
          `${card.name}: выберите Врага`,
          [
            ...enemies.map(item => ({
              id: item.id,
              label: `${item.name} (${item.hp}/${item.maxHp})`,
            })),
            { id: 'skip', label: 'Не выбирать цель' },
          ],
        );
        break;
      }

      case 'mirror_of_fates': {
        if (draw.side === 'positive') {
          const ownDeck = state.godDeck[unit.player];
          const opponentDeck = state.godDeck[otherPlayer(unit.player)];
          if (ownDeck.length === 0 && opponentDeck.length === 0) {
            logs.push('Обе колоды Карт Богов пусты — смотреть нечего.');
            finish();
            break;
          }
          const options: Array<{
            id: string;
            label: string;
            detail?: string;
            imageUrl?: string | null;
          }> = [
            { id: 'keep', label: 'Оставить верхние карты на месте' },
          ];
          if (ownDeck[0]) {
            options.push({
              id: 'own',
              label: `«${ownDeck[0].name}» — в низ своей колоды`,
              detail:
                ownDeck[0].effectText ??
                ownDeck[0].conditionText ??
                'Карта Бога',
              imageUrl: ownDeck[0].imageUrl ?? null,
            });
          }
          if (opponentDeck[0]) {
            options.push({
              id: 'opponent',
              label: `«${opponentDeck[0].name}» — в низ колоды оппонента`,
              detail:
                opponentDeck[0].effectText ??
                opponentDeck[0].conditionText ??
                'Карта Бога',
              imageUrl: opponentDeck[0].imageUrl ?? null,
            });
          }
          openChoice(
            'mirrorFates',
            `${card.name}: можно отправить одну верхнюю карту в низ колоды`,
            options,
          );
          break;
        }
        const hand = state.godHand[unit.player];
        if (hand.length === 0) {
          logs.push('В руке нет Карт Богов — Исследователь получает 2 Ядовитого Урона.');
          applyDamage(unit.id, 2);
          finish();
          break;
        }
        openChoice(
          'mirrorDiscard',
          `${card.name}: сбросьте 1 Карту Бога с руки`,
          hand.map((entry, index) => ({
            id: String(index),
            label: entry.name,
          })),
        );
        break;
      }

      case 'earth_bonds': {
        if (draw.side === 'negative') {
          applyMarker(unit.id, 'slowed');
          applyDamage(unit.id, 1);
          finish();
          break;
        }
        const researcherDomain =
          context.domain ?? unitFaithDomainsForInteraction(unit)[0];
        const targetWhirlwind =
          whirlwind ??
          state.whirlwinds.find(item => item.id === context.whirlwindId);
        const options = [
          { id: 'skip', label: 'Не использовать эффект' },
          { id: 'heal', label: 'Только восстановить 1 Жизнь' },
        ];
        if (targetWhirlwind && researcherDomain) {
          options.unshift(
            {
              id: 'both',
              label: `Сменить Приверженность на ${DOMAIN_LABEL[researcherDomain]} и восстановить 1 Жизнь`,
            },
            {
              id: 'domain',
              label: `Только сменить Приверженность на ${DOMAIN_LABEL[researcherDomain]}`,
            },
          );
        }
        openChoice(
          'earthBonds',
          `${card.name}: выберите эффект`,
          options,
          { earthDomain: researcherDomain ?? null },
        );
        break;
      }
    }
  },

  chooseEtherealOption: optionId => {
    const state = get();
    const request = currentSelection(state.selectionStack);
    const payload = request?.payload as
      | {
          purpose?: string;
          stage?: string;
          drawId?: string;
          unitId?: string;
          player?: PlayerId;
          whirlwindId?: string;
          provokeFreeAttacks?: boolean;
          whirlwindPosition?: HexCoord;
          targetId?: string;
          marker?: StateMarker;
          earthDomain?: DomainSlug | null;
        }
      | undefined;
    if (!request || payload?.purpose !== 'ethereal' || !payload.unitId) return;
    if (!request.options.some(option => option.id === optionId)) return;
    const unit = state.units.find(item => item.id === payload.unitId);
    if (!unit) return;

    if (payload.stage === 'etherealCopySpawn') {
      get().confirmEtherealCopySpawn(optionId);
      return;
    }

    if (payload.stage === 'visions') {
      if (optionId === 'keep') {
        const current = get();
        set({ selectionStack: popSelection(current.selectionStack) });
        log(
          '«Видения Эфира»: карта Эфирного Явления оставлена без замены.',
          'Эфирные Явления',
        );
        get().resolveNextEthereal();
        return;
      }
      const drawIndex = state.ethereal.draws.findIndex(
        draw => draw.id === payload.drawId,
      );
      const deck = [...state.ethereal.deck];
      const nextCard = deck.shift();
      const draw = state.ethereal.draws[drawIndex];
      if (!draw || !nextCard) {
        const current = get();
        set({ selectionStack: popSelection(current.selectionStack) });
        get().resolveNextEthereal();
        return;
      }
      const replacement = makeEtherealDraw(nextCard, draw.side);
      set({
        ethereal: {
          ...state.ethereal,
          deck,
          draws: state.ethereal.draws.map((item, index) =>
            index === drawIndex ? replacement : item,
          ),
          unreturned: [...state.ethereal.unreturned, nextCard],
        },
        selectionStack: popSelection(state.selectionStack),
      });
      log(
        `«Видения Эфира»: «${etherealCardFor(draw).name}» заменена на «${etherealCardFor(replacement).name}».`,
        'Эфирные Явления',
      );
      get().resolveNextEthereal();
      return;
    }

    if (payload.stage === 'absorption') {
      const bearer =
        optionId === 'decline'
          ? undefined
          : state.units.find(item => item.id === optionId);
      const current = get();
      if (bearer) {
        const units = current.units.map(item =>
          item.id === bearer.id
            ? {
                ...item,
                equipment: (item.equipment ?? []).map(equipment =>
                  equipment.slug === 'absorption_sphere'
                    ? { ...equipment, discarded: true }
                    : equipment,
                ),
              }
            : item,
        );
        set({
          units,
          selectionStack: popSelection(current.selectionStack),
          ethereal: {
            ...current.ethereal,
            draws: current.ethereal.draws.slice(1),
          },
        });
        log(
          `«Сфера Поглощения»: «${bearer.name}» сбрасывает снаряжение и отменяет негативный эффект Вихря.`,
          'Эфирные Явления',
        );
      } else {
        set({
          selectionStack: popSelection(current.selectionStack),
        });
        log(
          '«Сфера Поглощения» не использована — эффект применяется.',
          'Эфирные Явления',
        );
      }
      get().resolveNextEthereal();
      return;
    }

    const finishChoice = (patch: Partial<GameState> = {}): void => {
      const current = get();
      set({
        ...patch,
        selectionStack: popSelection(current.selectionStack),
        ethereal: {
          ...current.ethereal,
          draws: current.ethereal.draws.slice(1),
        },
      });
      get().resolveNextEthereal();
    };

    const nextChoice = (
      stage: string,
      title: string,
      options: Array<{ id: string; label: string }>,
      extra: Record<string, unknown> = {},
      patch: Partial<GameState> = {},
      kind: 'option' | 'hex' = 'option',
    ): void => {
      const current = get();
      set({
        ...patch,
        selectionStack: popSelection(current.selectionStack),
      });
      if (options.length === 0) {
        const afterPop = get();
        set({
          ethereal: {
            ...afterPop.ethereal,
            draws: afterPop.ethereal.draws.slice(1),
          },
        });
        log('Подходящих вариантов нет — эффект завершён.', 'Эфирные Явления');
        get().resolveNextEthereal();
        return;
      }
      get().openSelection({
        kind,
        title,
        required: true,
        options,
        payload: {
          ...payload,
          stage,
          ...extra,
        },
      });
    };

    const moveUnit = (
      destination: HexCoord,
      provoke: boolean,
      label: string,
      patch: Partial<GameState> = {},
    ): void => {
      let current = get();
      let units = current.units;
      let stats = current.stats;
      let faithMarkers = current.faithMarkers;
      let faithByDomain = current.faithByDomain;
      const actor = units.find(item => item.id === unit.id);
      if (!actor || actor.hp <= 0 || actor.dead) {
        finishChoice(patch);
        return;
      }
      if (hexKey(destination) === hexKey(actor.position)) {
        log(`${label}: «${actor.name}» остаётся на месте.`, 'Эфирные Явления');
        finishChoice(patch);
        return;
      }
      if (provoke && adjacentEnemies(current, actor).length > 0) {
        const outcome = performFreeAttacks(
          current,
          actor.id,
          actor.id,
          'перемещение Эфирного Явления',
        );
        units = outcome.units;
        stats = outcome.stats;
        faithMarkers = outcome.faithMarkers;
        faithByDomain = outcome.faithByDomain ?? faithByDomain;
        addLogs(outcome.logs.map(text => ({ text, step: 'Свободная Атака' })));
        if (outcome.killed) {
          set({
            units,
            stats,
            faithMarkers,
            faithByDomain,
            selectionStack: popSelection(current.selectionStack),
            ethereal: {
              ...current.ethereal,
              draws: current.ethereal.draws.slice(1),
            },
          });
          addLogs([
            {
              text: `${label}: «${actor.name}» погибает от Свободных Атак до перемещения.`,
              step: 'Эфирные Явления',
            },
          ]);
          get().resolveNextEthereal();
          return;
        }
      }
      current = get();
      const movedUnits = teleportEtherealUnit(
        { ...current, units, stats },
        actor.id,
        destination,
      );
      if (!movedUnits) {
        addLogs([
          {
            text: `${label}: «${actor.name}» не может переместиться в ${hexKey(destination)}.`,
            step: 'Эфирные Явления',
          },
        ]);
        finishChoice({
          units,
          stats,
          faithMarkers,
          faithByDomain,
          ...patch,
        });
        return;
      }
      set({
        units: movedUnits,
        stats,
        faithMarkers,
        faithByDomain,
        ...patch,
        selectionStack: popSelection(current.selectionStack),
        ethereal: {
          ...current.ethereal,
          draws: current.ethereal.draws.slice(1),
        },
      });
      addLogs([
        {
          text: `${label}: «${actor.name}» перемещается в ${hexKey(destination)}.`,
          step: 'Эфирные Явления',
        },
      ]);
      get().resolveNextEthereal();
    };

    const parseHex = (): HexCoord => {
      const [q, r] = optionId.split(',').map(Number);
      return { q, r };
    };

    if (payload.stage === 'move' || payload.stage === 'portalMove') {
      moveUnit(
        parseHex(),
        Boolean(payload.provokeFreeAttacks),
        payload.stage === 'portalMove' ? '«Портал»' : 'Эфирное перемещение',
      );
      return;
    }

    const fogDirections = (
      unitId: string,
      unitsSnapshot: Unit[],
    ): Array<{ id: string; label: string }> => {
      const actor = unitsSnapshot.find(item => item.id === unitId);
      if (!actor) return [{ id: 'skip', label: 'Оставить на месте' }];
      const occupied = occupiedHexKeys(
        deployedUnits(unitsSnapshot).filter(item => item.id !== unitId),
        state.hexsonCenters,
      );
      return [
        { id: 'skip', label: 'Оставить на месте' },
        ...hexNeighbors(actor.position)
          .filter(hex => {
            const footprint = footprintAt(actor, hex, state.hexsonCenters);
            return (
              footprint.hexes.every(inBounds) &&
              !footprint.hexes.some(cell => occupied.has(hexKey(cell))) &&
              !footprint.hexes.some(cell => isCoverCell(state.terrain, cell))
            );
          })
          .map(hex => ({ id: hexKey(hex), label: `${hex.q},${hex.r}` })),
      ];
    };

    if (payload.stage === 'fogMove') {
      if (optionId === 'skip') {
        finishChoice();
        return;
      }
      const center =
        payload.whirlwindPosition ??
        state.whirlwinds.find(item => item.id === payload.whirlwindId)?.position;
      if (!center) {
        finishChoice();
        return;
      }
      const allies = deployedUnits(state.units).filter(
        item =>
          item.player === unit.player &&
          (item.size === 'infantry' || item.size === 'largeInfantry') &&
          etherealFootprintWithin(state, item, center, 2),
      );
      if (allies.length === 0) {
        finishChoice();
        return;
      }
      const [first, ...rest] = allies;
      nextChoice(
        'fogDirection',
        `«Губительный Туман»: направление для «${first.name}»`,
        fogDirections(first.id, state.units),
        {
          fogUnitId: first.id,
          fogQueue: rest.map(item => item.id),
          whirlwindPosition: center,
        },
        {},
        'hex',
      );
      return;
    }

    if (payload.stage === 'fogDirection') {
      const currentId = String(request.payload?.fogUnitId ?? '');
      const queue = Array.isArray(request.payload?.fogQueue)
        ? (request.payload?.fogQueue as string[])
        : [];
      const center =
        payload.whirlwindPosition ??
        state.whirlwinds.find(item => item.id === payload.whirlwindId)?.position;
      let units = state.units;
      const actor = units.find(item => item.id === currentId);
      if (actor && optionId !== 'skip' && center) {
        const destination = parseHex();
        const moved = teleportEtherealUnit(
          { ...state, units },
          actor.id,
          destination,
        );
        if (moved) {
          units = moved;
          addLogs([
            {
              text: `«Губительный Туман»: «${actor.name}» перемещается на 1 Гекс в ${hexKey(destination)}.`,
              step: 'Эфирные Явления',
            },
          ]);
        }
      }
      const [nextId, ...remaining] = queue;
      if (nextId) {
        const nextUnit = units.find(item => item.id === nextId);
        nextChoice(
          'fogDirection',
          `«Губительный Туман»: направление для «${nextUnit?.name ?? 'Союзника'}»`,
          fogDirections(nextId, units),
          {
            fogUnitId: nextId,
            fogQueue: remaining,
            whirlwindPosition: center,
          },
          { units },
          'hex',
        );
      } else {
        finishChoice({ units });
      }
      return;
    }

    if (payload.stage === 'doppelgangerTarget') {
      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        finishChoice();
        return;
      }
      const copy: Unit = {
        ...unit,
        id: `${unit.id}-doppelganger`,
        name: `Копия «${unit.name}»`,
        equipment: [],
        equipmentBonuses: undefined,
        stateMarkers: [],
        statuses: [],
        timeMarkers: 0,
        freeAttacksUsed: [],
        position: etherealCopyPosition(
          state,
          unit,
          target,
          state.ethereal.context?.whirlwindPosition,
        ),
      };
      set({
        ethereal: {
          ...state.ethereal,
          pendingAttack: {
            copy,
            targetId: target.id,
            cardName: 'Кристальный Двойник, положительный эффект',
          },
        },
        selectionStack: popSelection(state.selectionStack),
      });
      addLogs([
        {
          text: `«Кристальный Двойник»: у Вихря появляется копия «${unit.name}»; выберите способ Защиты цели.`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'faithDomain') {
      const domain = optionId as DomainSlug;
      if (!(domain in state.faithByDomain[unit.player])) {
        finishChoice();
        return;
      }
      const credit = creditFaithMarkers(
        state.faithMarkers,
        state.faithByDomain,
        state.stats,
        unit.player,
        1,
        domain,
      );
      finishChoice({
        faithMarkers: credit.faithMarkers,
        faithByDomain: credit.faithByDomain,
        stats: credit.stats,
      });
      addLogs([
        {
          text: `«Лабиринт»: «${unit.name}» приносит 1 Маркер-Кристалл Веры домена ${DOMAIN_LABEL[domain]}.`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'removeMarkerUnit') {
      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        finishChoice();
        return;
      }
      if (target.stateMarkers.length === 1) {
        const marker = target.stateMarkers[0];
        finishChoice({
          units: state.units.map(item =>
            item.id === target.id ? removeStateMarker(item, marker) : item,
          ),
        });
        addLogs([
          {
            text: `«Танец Шипов»: с «${target.name}» снят Маркер «${STATE_MARKER_LABEL[marker]}».`,
            step: 'Эфирные Явления',
          },
        ]);
        return;
      }
      nextChoice(
        'removeMarker',
        `«Танец Шипов»: выберите Маркер «${target.name}»`,
        target.stateMarkers.map(marker => ({
          id: marker,
          label: STATE_MARKER_LABEL[marker],
        })),
        { targetId: target.id },
      );
      return;
    }

    if (payload.stage === 'removeMarker') {
      const target = state.units.find(item => item.id === payload.targetId);
      const marker = optionId as StateMarker;
      if (!target || !target.stateMarkers.includes(marker)) {
        finishChoice();
        return;
      }
      finishChoice({
        units: state.units.map(item =>
          item.id === target.id ? removeStateMarker(item, marker) : item,
        ),
      });
      addLogs([
        {
          text: `«Танец Шипов»: с «${target.name}» снят Маркер «${STATE_MARKER_LABEL[marker]}».`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'vortexTarget') {
      const vortex = state.whirlwinds.find(item => item.id === optionId);
      if (!vortex) {
        finishChoice();
        return;
      }
      const step = resolveWhirlwindStep(state, vortex);
      const orientation =
        (((vortex.orientation ?? 2) % HEXSON_DIRS.length) +
          HEXSON_DIRS.length) %
        HEXSON_DIRS.length;
      nextChoice(
        'vortexRotation',
        `«Течение Хаоса»: ${describeDice(step.dice)} → ${step.pair.label}; ${whirlwindStepText(vortex, step)}. Поверните Вихрь`,
        new Array(6).fill(null).map((_, index) => {
          const arrow = ['↗', '→', '↘', '↙', '←', '↖'][index];
          return {
            id: String(index),
            label:
              index === orientation
                ? `${arrow} Оставить текущее направление (${index + 1})`
                : `${arrow} Повернуть: направление ${index + 1}`,
          };
        }),
        { vortexId: vortex.id },
        {
          whirlwinds: state.whirlwinds.map(item =>
            item.id === vortex.id ? step.whirlwind : item,
          ),
          units: step.units,
          stats: step.stats,
        },
      );
      addLogs([
        {
          text: `«Течение Хаоса»: бросок ${describeDice(step.dice)} → ${step.pair.label}; ${whirlwindStepText(vortex, step)}.`,
          step: 'Эфирные Явления',
        },
        ...step.logs.map(text => ({ text, step: 'Эфирные Явления' })),
      ]);
      return;
    }

    if (payload.stage === 'vortexRotation') {
      const vortexId = String(request.payload?.vortexId ?? '');
      const vortex = state.whirlwinds.find(item => item.id === vortexId);
      const orientation = Number(optionId);
      if (
        !vortex ||
        !Number.isInteger(orientation) ||
        orientation < 0 ||
        orientation > 5
      ) {
        finishChoice();
        return;
      }
      finishChoice({
        whirlwinds: state.whirlwinds.map(item =>
          item.id === vortex.id ? { ...item, orientation } : item,
        ),
      });
      addLogs([
        {
          text: `«Течение Хаоса»: Вихрь повёрнут (направление ${orientation + 1}).`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'tornadoEnemy') {
      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        finishChoice();
        return;
      }
      const marker = rollStateMarker();
      if (etherealMarkerBlocked(target, marker)) {
        finishChoice();
        addLogs([
          {
            text: `«Эфирный Смерч»: «${target.name}» имеет Защиту — Маркер «${STATE_MARKER_LABEL[marker]}» не накладывается.`,
            step: 'Эфирные Явления',
          },
        ]);
        return;
      }
      const applied = addStateMarker(target, marker, unit.size === 'huge');
      const units = applied.applied
        ? state.units.map(item => (item.id === target.id ? applied.unit : item))
        : state.units;
      finishChoice({ units });
      addLogs([
        {
          text: applied.applied
            ? `«Эфирный Смерч»: «${target.name}» получает Маркер «${STATE_MARKER_LABEL[marker]}».`
            : applied.reason ?? 'Маркер не применён.',
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'handsHealing') {
      if (optionId === 'skip') {
        finishChoice();
        return;
      }
      const target = state.units.find(item => item.id === optionId);
      if (!target || target.hp <= 0 || target.dead) {
        finishChoice();
        return;
      }
      const dice = rollPool({ attack: 3, agility: 0, mastery: 0 });
      const successes = countAnySuccess(dice);
      const healed = Math.min(successes, target.maxHp - target.hp);
      const healedUnit = { ...target, hp: target.hp + healed };
      if (healed > 0) queueLifeConduitHeal(healedUnit, healed);
      finishChoice({
        units: state.units.map(item =>
          item.id === target.id ? healedUnit : item,
        ),
      });
      addLogs([
        {
          text: `«Длани Защиты»: ${describeDice(dice)} → ${successes} усп.; «${target.name}» восстанавливает ${healed} Жизней (${healedUnit.hp}/${healedUnit.maxHp}).`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'sourceFaith') {
      const domain = optionId as DomainSlug;
      const amount = state.faithByDomain[unit.player][domain] ?? 0;
      if (amount <= 0 || state.faithMarkers[unit.player] <= 0) {
        finishChoice();
        return;
      }
      finishChoice({
        faithMarkers: {
          ...state.faithMarkers,
          [unit.player]: Math.max(0, state.faithMarkers[unit.player] - 1),
        },
        faithByDomain: {
          ...state.faithByDomain,
          [unit.player]: {
            ...state.faithByDomain[unit.player],
            [domain]: amount - 1,
          },
        },
      });
      addLogs([
        {
          text: `«Источник»: потерян 1 Маркер Веры домена ${DOMAIN_LABEL[domain]}.`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'lightningTarget') {
      if (optionId === 'skip') {
        finishChoice();
        return;
      }
      const target = state.units.find(item => item.id === optionId);
      if (!target) {
        finishChoice();
        return;
      }
      const damaged = damageUnit(
        { ...state, stats: state.stats },
        target.id,
        1,
      );
      let units = damaged.units;
      const afterDamage = units.find(item => item.id === target.id);
      const logs: string[] = [...damaged.logs];
      if (afterDamage && afterDamage.hp > 0 && !afterDamage.dead) {
        if (etherealMarkerBlocked(afterDamage, 'stunned')) {
          logs.push(
            `«Паутина Молний»: «${afterDamage.name}» имеет Защиту от Маркера «Оглушение».`,
          );
        } else {
          const applied = addStateMarker(afterDamage, 'stunned');
          if (applied.applied) {
            units = units.map(item =>
              item.id === afterDamage.id ? applied.unit : item,
            );
            logs.push(
              `«Паутина Молний»: «${afterDamage.name}» получает Маркер «Оглушение».`,
            );
          } else if (applied.reason) {
            logs.push(applied.reason);
          }
        }
      }
      finishChoice({ units, stats: damaged.stats });
      addLogs(logs.map(text => ({ text, step: 'Эфирные Явления' })));
      return;
    }

    if (payload.stage === 'mirrorFates') {
      if (optionId === 'keep') {
        finishChoice();
        return;
      }
      const deckOwner = optionId === 'own' ? unit.player : otherPlayer(unit.player);
      const deck = state.godDeck[deckOwner];
      if (deck.length === 0) {
        finishChoice();
        return;
      }
      const [top, ...rest] = deck;
      finishChoice({
        godDeck: { ...state.godDeck, [deckOwner]: [...rest, top] },
      });
      addLogs([
        {
          text: `«Зеркало Судеб»: карта «${top.name}» отправлена в низ колоды ${playerTitle(deckOwner)}.`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'mirrorDiscard') {
      const index = Number(optionId);
      const hand = state.godHand[unit.player];
      const card = hand[index];
      if (!card) {
        finishChoice();
        return;
      }
      finishChoice({
        godHand: {
          ...state.godHand,
          [unit.player]: hand.filter((_, itemIndex) => itemIndex !== index),
        },
        godDiscard: {
          ...state.godDiscard,
          [unit.player]: [...state.godDiscard[unit.player], card],
        },
      });
      addLogs([
        {
          text: `«Зеркало Судеб»: «${card.name}» сброшена из руки ${playerTitle(unit.player)}.`,
          step: 'Эфирные Явления',
        },
      ]);
      return;
    }

    if (payload.stage === 'earthBonds') {
      if (optionId === 'skip') {
        finishChoice();
        return;
      }
      const applyDomain = optionId === 'both' || optionId === 'domain';
      const applyHeal = optionId === 'both' || optionId === 'heal';
      const earthDomain = payload.earthDomain ?? null;
      let units = state.units;
      let whirlwinds = state.whirlwinds;

      if (applyDomain && earthDomain) {
        const targetWhirlwind = whirlwinds.find(
          item => item.id === payload.whirlwindId,
        );
        if (targetWhirlwind) {
          whirlwinds = whirlwinds.map(item =>
            item.id === targetWhirlwind.id
              ? { ...item, domain: earthDomain }
              : item,
          );
          addLogs([
            {
              text: `«Оковы Земли»: Приверженность Вихря изменена на ${DOMAIN_LABEL[earthDomain]}.`,
              step: 'Эфирные Явления',
            },
          ]);
        }
      }

      if (applyHeal) {
        const researcher = units.find(item => item.id === unit.id);
        if (researcher && researcher.hp > 0 && !researcher.dead) {
          const healed = Math.min(1, researcher.maxHp - researcher.hp);
          const healedUnit = { ...researcher, hp: researcher.hp + healed };
          if (healed > 0) queueLifeConduitHeal(healedUnit, healed);
          units = units.map(item =>
            item.id === researcher.id ? healedUnit : item,
          );
          addLogs([
            {
              text: `«Оковы Земли»: «${researcher.name}» восстанавливает ${healed} Жизнь.`,
              step: 'Эфирные Явления',
            },
          ]);
        }
      }

      finishChoice({ units, whirlwinds });
      return;
    }

    finishChoice();
  },

  openSelection: request => {
    const state = get();
    set({
      selectionStack: pushSelection(
        state.selectionStack,
        makeSelectionRequest({ ...request, id: request.id }),
      ),
    });
  },

  selectSelectionOption: optionId => {
    const state = get();
    if (!currentSelection(state.selectionStack)) return;
    set({ selectionStack: selectOption(state.selectionStack, optionId) });
  },

  closeSelection: () => {
    const state = get();
    set({ selectionStack: popSelection(state.selectionStack) });
  },

  finishActivation: () => {
    const state = get();
    if (state.pendingStep11) {
      log('Сначала завершите окно Шага 11.', 'Шаг 11');
      return;
    }
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return;
    }
    if (etherealCopyReturn && state.ethereal.copyActivation) {
      const saved = etherealCopyReturn;
      etherealCopyReturn = null;
      const nextEthereal = {
        ...state.ethereal,
        draws: state.ethereal.draws.slice(1),
        copyActivation: null,
      };
      set({
        units: state.units.filter(unit => unit.id !== saved.copyId),
        activation: saved.activation,
        activeUnitId: saved.activeUnitId,
        currentPlayer: saved.currentPlayer,
        pendingActivationGroupId: saved.pendingActivationGroupId,
        reachable: [],
        selectionStack: [],
        ethereal: nextEthereal,
      });
      log(
        'Кристальный Двойник исчезает; Активация возвращается прежней миниатюре.',
        'Эфирные Явления',
      );
      get().resolveNextEthereal();
      return;
    }
    if (state.ethereal.context && !state.ethereal.copyActivation) {
      log('Сначала разрешите Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    if (state.pendingWhirlwindDomain) {
      log('Сначала выберите домен для взаимодействия с Вихрем.', 'Эфирный Вихрь');
      return;
    }
    if (state.pendingFaithAction) {
      log('Сначала разрешите «Печать Искоренения Ереси».', 'Снаряжение');
      return;
    }
    if (state.pendingSealFaith) {
      log('Сначала выберите домен для «Печати Истовой Веры».', 'Снаряжение');
      return;
    }
    if (state.pendingPotion) {
      log('Сначала подтвердите применение «Зелья Чистоты».', 'Снаряжение');
      return;
    }
    if (state.pendingLifeConduit) {
      log('Сначала разрешите передачу Жизни Проводником.', 'Снаряжение');
      return;
    }
    if (state.pendingDeathConduit) {
      log('Сначала выберите цель «Проводника Смерти».', 'Снаряжение');
      return;
    }
    if (state.pendingSmokeCharge) {
      log('Сначала разместите «Дымовой заряд».', 'Шаг 11');
      return;
    }
    if (state.pendingForetell) {
      log('Сначала разрешите «Предсказать».', 'Карты Богов');
      return;
    }
    if (state.pendingSpoilage) {
      log('Сначала разрешите «Порчу».', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (state.pendingAbilityChoice) {
      log(
        `Сначала разрешите выбор «${state.pendingAbilityChoice.title}».`,
        'Фаза IV',
      );
      return;
    }
    if (state.pendingSurface) {
      log('Сначала выберите место Выхода на поверхность.', 'Снаряжение');
      return;
    }
    const activation = state.activation;
    if (!activation) return;

    // Окно Карт Богов для противника перед завершением Активации:
    // «В конце Активации Вражеской Миниатюры».
    const endKey = `end:${state.turn}:${activation.unitId}:${activation.usage.actionIds.length}`;
    if (state.godReactionSkipKey === endKey) {
      set({ godReactionSkipKey: null });
    } else {
      const endReactor = otherPlayer(activation.owner ?? state.currentPlayer);
      const endCards = godCardsForWindow(
        state,
        endReactor,
        'activationEnd',
      );
      if (endCards.length > 0 && !state.godReactionWindow) {
        const activeUnit = state.units.find(
          item => item.id === activation.unitId,
        );
        set({
          godReactionWindow: {
            player: endReactor,
            timing: 'activationEnd',
            title: `Конец Активации «${activeUnit?.name ?? 'миниатюры'}»: можно разыграть Карту Бога`,
            key: endKey,
          },
          godPriority: endReactor,
        });
        log(
          `Окно Карт Богов: ${playerTitle(endReactor)} может разыграть карту в конце Активации.`,
          'Карты Богов',
        );
        return;
      }
    }

    const unit = state.units.find(item => item.id === activation.unitId);
    if (unit?.airborne) {
      const usedFlight = activation.usage.actionIds.some(actionId =>
        /ВЗЛЕТЕТЬ\s+В\s+НЕБО/i.test(
          actionById(unit, actionId, terrainAt(state.terrain, unit.position))?.name ??
            '',
        ),
      );
      const usedAirdrop = activation.usage.actionIds.some(actionId =>
        /УДАР\s+С\s+НЕБЕС/i.test(
          actionById(unit, actionId, terrainAt(state.terrain, unit.position))?.name ??
            '',
        ),
      );
      if (!usedFlight && !usedAirdrop) {
        log(
          `«${unit.name}» в небе: первым действием должен быть «Удар с Небес».`,
          'Фаза IV',
        );
        return;
      }
    }
    if (unit && battleMadnessForced(state, unit)) {
      log(
        `«Боевое Безумие»: «${unit.name}» обязана совершить Атаку Ближнего Боя до завершения Активации.`,
        'Снаряжение',
      );
      return;
    }

    // Шаг 8: если миниатюра завершает Активацию на Опасном Ландшафте,
    // его эффект срабатывает, если ещё не срабатывал в этой Активации.
    let units = state.units;
    let stats = state.stats;
    const hazardLogs: string[] = [];
    if (
      unit &&
      unit.hp > 0 &&
      !unit.dead &&
      !unit.underground &&
      !unit.airborne &&
      flightLevel(unit) === 0
    ) {
      const endHazard = footprintHazardContacts(
        state,
        unit,
        unit.position,
      ).find(
        contact =>
          !whirlwindCoversHazardAt(state, contact.hex) &&
          !activation.hazardsTriggered.includes(contact.terrain.type),
      );
      if (endHazard) {
        const effect = applyHazardEffect(
          { ...state, units },
          unit,
          endHazard.terrain,
          endHazard.hex,
        );
        hazardLogs.push(...effect.logs);
        units = units.map(item =>
          item.id === unit.id ? effect.unit : item,
        );
        if (effect.died) {
          const result = damageUnit(
            { ...state, units },
            unit.id,
            effect.unit.hp,
          );
          units = result.units;
          stats = result.stats;
          hazardLogs.push(...result.logs);
        } else {
          const hazardAttack = resolveHazardAttack(
            { ...state, units, stats },
            effect.unit,
            endHazard.terrain,
            endHazard.hex,
          );
          if (hazardAttack) {
            units = hazardAttack.units;
            stats = hazardAttack.stats;
            hazardLogs.push(...hazardAttack.logs);
          }
        }
      }
    }

    // «Ядовитое Облако»: завершение Активации в Гексоне с облаком.
    const cloudAtEnd = units.find(
      item => item.id === activation.unitId,
    );
    if (
      cloudAtEnd &&
      cloudAtEnd.hp > 0 &&
      !cloudAtEnd.dead &&
      !cloudAtEnd.underground
    ) {
      const cloud = poisonCloudUnderFootprint(
        state,
        cloudAtEnd,
        cloudAtEnd.position,
      );
      if (cloud) {
        const applied = addStateMarker(cloudAtEnd, 'poisoned');
        units = units.map(item =>
          item.id === cloudAtEnd.id ? applied.unit : item,
        );
        hazardLogs.push(
          applied.applied
            ? `«Ядовитое Облако»: «${cloudAtEnd.name}» получает Маркер «Отравление».`
            : (applied.reason ?? '«Ядовитое Облако»: Маркер не применён.'),
        );
      }
    }

    const endEffectLogs: string[] = [];
    const unitAtEnd = units.find(item => item.id === activation.unitId);
    if (unitAtEnd && unitAtEnd.hp > 0 && !unitAtEnd.dead && !unitAtEnd.underground) {
      const endEffects = applyActivationEffectWindow(unitAtEnd, 'activationEnd');
      units = units.map(item =>
        item.id === activation.unitId ? endEffects.unit : item,
      );
      endEffectLogs.push(...endEffects.logs);
    }

    // «Мастер Выживания» и «Медпакет»: лечение Маркеров в конце Активации.
    const endAbilityUnit = units.find(item => item.id === activation.unitId);
    if (endAbilityUnit && endAbilityUnit.hp > 0 && !endAbilityUnit.dead) {
      if (hasAbility(endAbilityUnit, 'МАСТЕР ВЫЖИВАНИЯ')) {
        const marker = endAbilityUnit.stateMarkers.find(
          item => item === 'poisoned' || item === 'bleeding',
        );
        if (marker) {
          units = units.map(item =>
            item.id === endAbilityUnit.id
              ? removeStateMarker(item, marker)
              : item,
          );
          endEffectLogs.push(
            `«Мастер Выживания»: «${endAbilityUnit.name}» снимает Маркер «${STATE_MARKER_LABEL[marker]}».`,
          );
        }
      }
      if (hasAbility(endAbilityUnit, 'МЕДПАКЕТ')) {
        const patient = deployedUnits(units)
          .filter(
            item =>
              item.player === endAbilityUnit.player &&
              item.id !== endAbilityUnit.id &&
              item.stateMarkers.includes('bleeding') &&
              unitDistance(item, endAbilityUnit, state.hexsonCenters) <= 3,
          )
          .sort((a, b) => a.hp - b.hp)[0];
        if (patient) {
          units = units.map(item =>
            item.id === patient.id
              ? removeStateMarker(item, 'bleeding')
              : item,
          );
          endEffectLogs.push(
            `«Медпакет»: «${patient.name}» теряет Маркер «Кровотечение».`,
          );
        }
      }
      if (
        (endAbilityUnit.size === 'infantry' ||
          endAbilityUnit.size === 'largeInfantry') &&
        adjacentEnemies(state, endAbilityUnit).some(enemy =>
          hasAbility(enemy, 'УДУШАЮЩИЕ ОБЪЯТЬЯ'),
        )
      ) {
        const crushed = damageUnit(
          { ...state, units, stats },
          endAbilityUnit.id,
          1,
        );
        units = crushed.units;
        stats = crushed.stats;
        endEffectLogs.push(
          `«Удушающие Объятья»: «${endAbilityUnit.name}» теряет 1 Жизнь в конце Активации.`,
          ...crushed.logs,
        );
      }
      if (hasAbility(endAbilityUnit, 'ТРУСЛИВЫЙ')) {
        const hasAllyNearby = deployedUnits(units).some(
          item =>
            item.id !== endAbilityUnit.id &&
            item.player === endAbilityUnit.player &&
            item.hp > 0 &&
            !item.dead &&
            unitsAdjacent(item, endAbilityUnit, state.hexsonCenters),
        );
        if (!hasAllyNearby) {
          const dice = rollPool({
            attack: 0,
            agility: 0,
            mastery: 0,
            defense: panicDefenseDice(
              endAbilityUnit,
              units,
              state.hexsonCenters,
            ),
          });
          if (countAnySuccess(dice) === 0) {
            const applied = addStateMarker(endAbilityUnit, 'panic');
            units = units.map(item =>
              item.id === endAbilityUnit.id ? applied.unit : item,
            );
            endEffectLogs.push(
              `«Трусливый»: ${describeDice(dice)} — «${endAbilityUnit.name}» получает Маркер «Паника».`,
            );
          } else {
            endEffectLogs.push(
              `«Трусливый»: ${describeDice(dice)} — Тест на Панику пройден.`,
            );
          }
        }
      }
    }

    const nagraniUnit = units.find(
      item =>
        item.id === activation.unitId &&
        item.nagraniReady &&
        hasAbility(item, 'НА ГРАНИ СЛИЯНИЯ'),
    );
    if (nagraniUnit) {
      const valafar = makeTransformedUnit(
        summonTemplates.valafar,
        nagraniUnit,
        nagraniUnit.position,
      );
      units = units.map(item =>
        item.id === nagraniUnit.id ? valafar : item,
      );
      endEffectLogs.push(
        `«На Грани Слияния»: «${nagraniUnit.name}» становится Валафаром, Кровавым Истязателем.`,
      );
    }

    units = units.map(item => {
      if (!item.pendingRampageAtActivationEnd) return item;
      const cleared = { ...item, pendingRampageAtActivationEnd: false };
      if (cleared.hp <= 0 || cleared.dead) return cleared;
      if (cleared.statuses.includes('rampage')) return cleared;
      const gained = gainStatus(cleared, 'rampage');
      endEffectLogs.push(
        `«Дар Варгата»: ${gained.log}`,
      );
      return gained.unit;
    });

    const activeAtEnd = units.find(item => item.id === activation.unitId);
    const reactivates =
      Boolean(
        activeAtEnd &&
          activeAtEnd.hp > 0 &&
          !activeAtEnd.dead &&
          !activeAtEnd.underground &&
          (state.pendingEtherealReactivation === activation.unitId ||
            (hasBloodyMassacreRule(activeAtEnd, units, state.hexsonCenters) &&
              activeAtEnd.bloodyMassacreThisActivation)),
      );
    const endWhirlwind =
      activeAtEnd &&
      activeAtEnd.hp > 0 &&
      !activeAtEnd.dead &&
      !activeAtEnd.underground
        ? state.whirlwinds.find(
            whirlwind =>
              footprintInWhirlwind(
                state,
                activeAtEnd,
                activeAtEnd.position,
                whirlwind,
              ) &&
              !(activation.whirlwindHits ?? []).includes(whirlwind.id) &&
              !ignoresWhirlwindEffects(activeAtEnd, whirlwind),
          )
        : undefined;

    // Отложенные эффекты разрешает шина событий в конце Активации.
    let cardEffects = state.cardEffects;

    const activeUnit = units.find(item => item.id === activation.unitId);
    const expire = activeUnit ? expireStatusesAtEndOfActivation(activeUnit) : null;
    units = units.map(item => {
      const isActive = item.id === activation.unitId;
      const rawBase = isActive && expire ? expire.unit : item;
      const base: Unit =
        isActive && rawBase.originalPlayer
          ? {
              ...rawBase,
              player: rawBase.originalPlayer,
              originalPlayer: undefined,
            }
          : rawBase;
      const withoutTemporaryMovement: Unit = {
        ...base,
        movement: Math.max(1, base.movement - (base.movementBonus ?? 0)),
        runMovement:
          base.runMovement !== undefined
            ? Math.max(1, base.runMovement - (base.runBonus ?? 0))
            : undefined,
        movementBonus: 0,
        runBonus: 0,
        noShieldDiceUntilActivation: false,
        rangedDamageBonus: 0,
        defenseBonusVsType: {},
        untargetableByRangedUntilActivation: false,
        flightLevel: 0,
        ignoreArmorRules: false,
        ignoreArmorPiercing: false,
        deathConduitLevel: 0,
        deathConduitBonus: 0,
        meleeAttackBonusUntilActivation: 0,
        meleeMasteryBonusUntilActivation: 0,
        meleeAgilityBonusUntilActivation: 0,
        rangedAttackBonusUntilActivation: 0,
        rangedMasteryBonusUntilActivation: 0,
        meleeLifeDrainUntilActivation: false,
        pendingRampageAtActivationEnd: false,
        bloodyMassacreThisActivation: false,
        forcedMeleeUntilActivation: false,
        nagraniReady: false,
        breathOfAbyssUsed: false,
        blessingOtraaksUsed: false,
        weConquerorsRedUsed: false,
        weConquerorsWhiteUsed: false,
        quickReloadUsed: false,
        hadirControlAttack: 0,
        hadirControlMastery: 0,
        hadirControlAgility: 0,
        temporaryActionTiles: [],
            aetherCompassUsed: false,
      };
      // Реакция «Защита» и «Замедление» действуют до конца Активации,
      // поэтому снимаем их со всех миниатюр, а не только с активной.
      if (!isActive) {
        return {
          ...withoutTemporaryMovement,
          defenseBonus: 0,
          defenseAgilityBonus: 0,
          slowPenalty: 0,
          noStepRunUntilActivation: false,
          damageImmunities: [],
        };
      }
      // Шаг 8: после завершения Активации Миниатюра теряет все Маркеры Времени.
      if (reactivates) {
        return {
          ...withoutTemporaryMovement,
          activated: false,
          timeMarkers: 0,
          reactivations: Math.max(1, withoutTemporaryMovement.reactivations),
          defenseBonus: 0,
          defenseAgilityBonus: 0,
          concentration: 0,
          slowPenalty: 0,
          noStepRunUntilActivation: false,
          damageImmunities: [],
        };
      }
      return {
        ...withoutTemporaryMovement,
        activated: true,
        timeMarkers: 0,
        defenseBonus: 0,
        defenseAgilityBonus: 0,
        concentration: 0,
        slowPenalty: 0,
        noStepRunUntilActivation: false,
        damageImmunities: [],
      };
    });

    // В Фазе IV активируются и миниатюры на поле, и миниатюры в Резерве.
    // Связанная миниатюра без живого Лидера больше не может активироваться:
    // иначе очередь зацикливается на «введите её Лидером», которого нет.
    const linkedMemberHasLivingLeader = (item: Unit): boolean => {
      if (item.linkRole !== 'member' || !item.linkGroupId) return true;
      const leader = linkedGroupLeader(units, item);
      return Boolean(leader && leader.hp > 0 && !leader.dead);
    };
    const remaining = (player: PlayerId) =>
      units.filter(
        item =>
          item.player === player &&
          !item.isItem &&
          (item.deployed || item.reserve) &&
          item.hp > 0 &&
          !item.dead &&
          !item.activated &&
          linkedMemberHasLivingLeader(item),
      );

    const current = activation.owner ?? state.currentPlayer;
    const opponent = otherPlayer(current);
    const groupRemaining = state.pendingActivationGroupId
      ? units.filter(
          item =>
            item.player === current &&
            activationGroupIdOf(item) === state.pendingActivationGroupId &&
            item.id !== activation.unitId &&
            item.deployed &&
            !item.isItem &&
            item.hp > 0 &&
            !item.dead &&
            !item.activated &&
            linkedMemberHasLivingLeader(item),
        )
      : [];
    const groupPending = groupRemaining.length > 0;
    const groupLabel = activationGroupLabel(
      state.units.find(item => item.id === activation.unitId),
    );
    if (
      !groupPending &&
      (state.pendingActivationGroupId?.startsWith('officer:') ||
        state.pendingActivationGroupId?.startsWith('ability-group:'))
    ) {
      units = units.map(unit => ({
        ...unit,
        temporaryActivationGroupId: undefined,
      }));
    }

    const reconnaissance = state.cardEffects.some(
      effect =>
        effect.cardSlug === 'reconnaissance' &&
        effect.trigger === 'activationEnd' &&
        effect.player === opponent,
    );

    let nextPlayer = current;
    if (groupPending) nextPlayer = current;
    else if (remaining(opponent).length > 0) nextPlayer = opponent;
    else if (remaining(current).length === 0) nextPlayer = opponent;
    // «Разведка» возвращает очередь Активации действующему игроку.
    if (reconnaissance && remaining(current).length > 0) nextPlayer = current;

    const bothDone =
      !groupPending &&
      remaining('player1').length === 0 &&
      remaining('player2').length === 0;
    let firstFinishedPlayer = state.firstFinishedPlayer;
    if (!firstFinishedPlayer) {
      if (remaining(current).length === 0) firstFinishedPlayer = current;
      else if (remaining(opponent).length === 0) firstFinishedPlayer = opponent;
    }
    const activationDomain = state.whirlwindDomainOverride;

    set({
      units,
      stats,
      firstFinishedPlayer,
      pendingActivationGroupId: groupPending ? state.pendingActivationGroupId : null,
      scenarioMarkers: syncScenarioMarkers(
        state.scenarioMarkers,
        units,
        state.hexsonCenters,
        state.terrain,
      ),
      activeUnitId: null,
      activation: null,
      reachable: [],
      pendingActionRoll: null,
      pendingEtherealReactivation:
        activeAtEnd?.underground &&
        state.pendingEtherealReactivation === activation.unitId
          ? null
          : state.pendingEtherealReactivation,
      whirlwindDomainOverride: null,
      selectionStack: state.selectionStack.filter(
        request =>
          request.payload?.purpose !== 'attackTarget' &&
          request.payload?.purpose !== 'moveDestination',
      ),
      cardEffects,
      currentPlayer: bothDone ? current : nextPlayer,
      phase: bothDone ? 'whirlwindMovement' : 'activation',
      poisonClouds: bothDone ? [] : state.poisonClouds,
      smokeCharges: bothDone ? [] : state.smokeCharges,
      whirlwindMovement: bothDone
        ? createWhirlwindMovementState({
            whirlwinds: state.whirlwinds,
            scenario: state.scenario,
            initiativeWinner: state.initiativeWinner,
            firstFinishedPlayer,
            currentPlayer: current,
          })
        : null,
    });

    get().dispatchGameEvent({
      type: 'activationEnd',
      turn: state.turn,
      unitId: activation.unitId,
      player: activation.owner ?? state.currentPlayer,
    });
    set({
      cardEffects: expireCardEffects(get().cardEffects, 'activation'),
    });

    addLogs([
      ...hazardLogs.map(text => ({ text, step: 'Шаг 8' })),
      ...endEffectLogs.map(text => ({ text, step: 'Шаг 8' })),
      ...(expire?.logs ?? []),
      { text: `Активация завершена.`, step: 'Шаг 8' },
      ...(groupPending
        ? [
            {
              text: `${groupLabel}: без передачи хода активируется «${groupRemaining[0].name}».`,
              step: 'Фаза IV',
            },
          ]
        : bothDone
          ? [{ text: 'Все миниатюры активированы — переход к Фазе V.', step: 'Фаза IV' }]
          : [{ text: `Следующая активация: ${playerTitle(nextPlayer)}.`, step: 'Фаза IV' }]),
    ]);

    recordJournalEvent({
      type: 'activation_end',
      step: 'Шаг 8',
      player: activation.owner ?? state.currentPlayer,
      actor: activeAtEnd ? journalUnitRef(activeAtEnd) : undefined,
      data: {
        actions: [...activation.usage.actionIds],
        timeSpent: activation.usage.timeSpent,
        attackUsed: activation.usage.attackUsed,
        timeMarkers: activeAtEnd?.timeMarkers ?? 0,
        activated: activeAtEnd?.activated ?? false,
        groupPending,
        bothDone,
        nextPlayer: groupPending ? null : nextPlayer,
      },
    });

    if (isSideWiped(get().units)) {
      get().finishMatch();
      return;
    }

    if (endWhirlwind && activeAtEnd) {
      const domains = unitFaithDomainsForInteraction(activeAtEnd);
      const chosenDomain =
        activationDomain ??
        (domains.length === 1 ? domains[0] : undefined);
      const context: EtherealContext = {
        unitId: activeAtEnd.id,
        player: activeAtEnd.player,
        whirlwindId: endWhirlwind.id,
        whirlwindPosition: endWhirlwind.position,
        source: 'vortexHit',
        domain: chosenDomain,
        activeUnitId: activeAtEnd.id,
        startPosition: activation.startPosition,
        startOrientation: activation.startOrientation,
      };
      const stabilizationAllowed =
        (activation.whirlwindStabilized ?? []).length === 0;
      log(
        `«${activeAtEnd.name}» завершает Активацию в Эфирном Вихре — Попадание в Вихрь.`,
        'Эфирные Явления',
      );
      if (domains.length > 1 && !activationDomain) {
        set({
          pendingWhirlwindDomain: {
            unitId: activeAtEnd.id,
            unitName: activeAtEnd.name,
            domains,
            resume: { context, stabilizationAllowed },
          },
        });
        log(
          `«${activeAtEnd.name}» имеет несколько Приверженностей: выберите домен до взаимодействия с Вихрем.`,
          'Эфирные Явления',
        );
      } else {
        get().resolveWhirlwindHit(context, chosenDomain, {
          stabilizationAllowed,
        });
      }
      return;
    }

    const queuedReactivation = get().pendingReactivation;
    if (queuedReactivation) {
      const queuedUnit = get().units.find(
        item => item.id === queuedReactivation.unitId,
      );
      set({ pendingReactivation: null });
      if (queuedUnit && queuedUnit.hp > 0 && !queuedUnit.dead) {
        set({ pendingEtherealReactivation: null });
        log(
          `«${queuedUnit.name}» начинает реактивацию сразу после завершения основной Активации.`,
          'Фаза IV',
        );
        set({
          currentPlayer: queuedReactivation.player,
          phase: 'activation',
        });
        get().beginActivation(queuedUnit.id);
        return;
      }
    }

    const pendingReactivationId = reactivates
      ? activation.unitId
      : state.pendingEtherealReactivation;
    if (pendingReactivationId) {
      const pendingUnit = get().units.find(
        item => item.id === pendingReactivationId,
      );
      if (pendingUnit && pendingUnit.hp > 0 && !pendingUnit.dead) {
        set({
          pendingEtherealReactivation: null,
          pendingReactivation: null,
          currentPlayer: pendingUnit.player,
          phase: 'activation',
        });
        get().beginActivation(pendingUnit.id, 1);
      } else {
        set({ pendingEtherealReactivation: null });
      }
    }
  },

  startWhirlwindMovement: () => {
    const state = get();
    if (state.phase !== 'whirlwindMovement') {
      log('Движение Вихрей начинается только в Фазе V.', 'Фаза V');
      return;
    }
    if (state.whirlwindMovement) return;
    const movement = createWhirlwindMovementState({
      whirlwinds: state.whirlwinds,
      scenario: state.scenario,
      initiativeWinner: state.initiativeWinner,
      firstFinishedPlayer: state.firstFinishedPlayer,
      currentPlayer: state.currentPlayer,
    });
    if (!movement) {
      set({ phase: 'endOfTurn', whirlwindMovement: null, poisonClouds: [], smokeCharges: [] });
      log('Фаза V: на поле нет Вихрей, которые могут двигаться.', 'Фаза V');
      return;
    }
    set({ whirlwindMovement: movement, poisonClouds: [], smokeCharges: [] });
    log(
      `Фаза V: первым двигает Вихри ${playerTitle(movement.activePlayer)}.`,
      'Фаза V',
    );
    recordJournalEvent({
      type: 'whirlwind',
      step: 'Фаза V',
      player: movement.activePlayer,
      data: {
        stage: 'movement_start',
        remainingIds: [...movement.remainingIds],
        activePlayer: movement.activePlayer,
      },
    });
  },

  selectWhirlwindForMovement: whirlwindId => {
    const state = get();
    const movement = state.whirlwindMovement;
    if (state.phase !== 'whirlwindMovement' || !movement) {
      log('Сначала начните Фазу V.', 'Фаза V');
      return;
    }
    if (hasPendingBeforeWhirlwindMovement(state)) {
      log('Сначала разрешите текущий эффект.', 'Фаза V');
      return;
    }
    if (movement.pending) {
      log('Сначала завершите движение текущего Вихря.', 'Фаза V');
      return;
    }
    if (!movement.remainingIds.includes(whirlwindId)) {
      log('Этот Вихрь уже двигался в этой Фазе.', 'Фаза V');
      return;
    }
    set({
      whirlwindMovement: { ...movement, selectedId: whirlwindId },
    });
  },

  rollWhirlwindMovement: () => {
    const state = get();
    const movement = state.whirlwindMovement;
    if (state.phase !== 'whirlwindMovement' || !movement) {
      log('Сначала начните Фазу V.', 'Фаза V');
      return;
    }
    if (hasPendingBeforeWhirlwindMovement(state)) {
      log('Сначала разрешите текущий эффект.', 'Фаза V');
      return;
    }
    if (movement.pending) {
      log('Сначала поверните текущий Вихрь.', 'Фаза V');
      return;
    }
    const whirlwindId = movement.selectedId;
    if (!whirlwindId || !movement.remainingIds.includes(whirlwindId)) {
      log('Сначала выберите Вихрь для движения.', 'Фаза V');
      return;
    }
    const whirlwind = state.whirlwinds.find(item => item.id === whirlwindId);
    if (!whirlwind) {
      log('Выбранный Вихрь не найден.', 'Фаза V');
      return;
    }

    const step = resolveWhirlwindStep(state, whirlwind);
    set({
      whirlwinds: state.whirlwinds.map(item =>
        item.id === whirlwind.id ? step.whirlwind : item,
      ),
      units: step.units,
      stats: step.stats,
      whirlwindMovement: {
        ...movement,
        pending: {
          whirlwindId: whirlwind.id,
          dice: step.dice,
          pair: step.pair,
          directionIndex: step.directionIndex,
          from: whirlwind.position,
          to: step.whirlwind.position,
          blockedBy: step.blockedBy,
        },
      },
    });
    addLogs([
      {
        text: `${playerTitle(movement.activePlayer)}: бросок ${describeDice(step.dice)} → ${step.pair.label}; ${whirlwindStepText(whirlwind, step)}.`,
        step: 'Фаза V',
      },
      ...step.logs.map(text => ({ text, step: 'Фаза V' })),
    ]);
    recordJournalEvent({
      type: 'whirlwind',
      step: 'Фаза V',
      player: movement.activePlayer,
      data: {
        stage: 'move',
        whirlwindId: whirlwind.id,
        from: whirlwind.position,
        to: step.whirlwind.position,
        dice: step.dice,
        pair: step.pair.label,
        directionIndex: step.directionIndex,
        blockedBy: step.blockedBy ?? null,
      },
    });
  },

  rotateWhirlwindAfterMove: orientation => {
    const state = get();
    const movement = state.whirlwindMovement;
    const pending = movement?.pending;
    if (state.phase !== 'whirlwindMovement' || !movement || !pending) {
      log('Сначала переместите Вихрь.', 'Фаза V');
      return;
    }
    if (
      !Number.isInteger(orientation) ||
      orientation < 0 ||
      orientation >= HEXSON_DIRS.length
    ) {
      log('Недопустимое направление поворота Вихря.', 'Фаза V');
      return;
    }
    const whirlwinds = state.whirlwinds.map(item =>
      item.id === pending.whirlwindId ? { ...item, orientation } : item,
    );
    const remainingIds = [...movement.remainingIds];
    const removeIndex = remainingIds.indexOf(pending.whirlwindId);
    if (removeIndex >= 0) remainingIds.splice(removeIndex, 1);
    const finished = remainingIds.length === 0;
    set({
      whirlwinds,
      phase: finished ? 'endOfTurn' : 'whirlwindMovement',
      whirlwindMovement: finished
        ? null
        : {
            activePlayer: otherPlayer(movement.activePlayer),
            remainingIds,
            selectedId: null,
            pending: null,
          },
    });
    addLogs([
      {
        text: finished
          ? 'Фаза V: все Вихри перемещены.'
          : `Ход переходит к ${playerTitle(otherPlayer(movement.activePlayer))}.`,
        step: 'Фаза V',
      },
    ]);
  },

  moveWhirlwinds: () => {
    const state = get();
    if (state.phase !== 'whirlwindMovement') {
      log('Эфирные Вихри двигаются только в Фазе V.', 'Фаза V');
      return;
    }
    get().startWhirlwindMovement();
    let guard = 0;
    while (guard < 100) {
      guard += 1;
      const movement = get().whirlwindMovement;
      if (!movement) break;
      if (movement.remainingIds.length === 0) {
        set({ phase: 'endOfTurn', whirlwindMovement: null });
        break;
      }
      const whirlwindId = movement.selectedId ?? movement.remainingIds[0];
      if (!movement.selectedId) {
        get().selectWhirlwindForMovement(whirlwindId);
      }
      get().rollWhirlwindMovement();
      const pending = get().whirlwindMovement?.pending;
      if (!pending) break;
      const whirlwind = get().whirlwinds.find(
        item => item.id === pending.whirlwindId,
      );
      get().rotateWhirlwindAfterMove(whirlwind?.orientation ?? 2);
    }
  },

  endTurn: () => {
    const state = get();
    if (hasPendingDeathSaves(state)) {
      log('Сначала разрешите окно спасения от смерти.', 'Смерть');
      return;
    }
    if (state.ethereal.context || state.ethereal.copyActivation) {
      log('Сначала разрешите Карты Эфирных Явлений.', 'Эфирные Явления');
      return;
    }
    if (state.pendingWhirlwindDomain) {
      log('Сначала выберите домен для взаимодействия с Вихрем.', 'Эфирный Вихрь');
      return;
    }
    if (state.pendingFaithAction) {
      log('Сначала разрешите «Печать Искоренения Ереси».', 'Снаряжение');
      return;
    }
    if (state.pendingSealFaith) {
      log('Сначала выберите домен для «Печати Истовой Веры».', 'Снаряжение');
      return;
    }
    if (state.pendingPotion) {
      log('Сначала подтвердите применение «Зелья Чистоты».', 'Снаряжение');
      return;
    }
    if (state.pendingLifeConduit) {
      log('Сначала разрешите передачу Жизни Проводником.', 'Снаряжение');
      return;
    }
    if (state.pendingDeathConduit) {
      log('Сначала выберите цель «Проводника Смерти».', 'Снаряжение');
      return;
    }
    if (state.pendingSmokeCharge) {
      log('Сначала разместите «Дымовой заряд».', 'Шаг 11');
      return;
    }
    if (state.pendingForetell) {
      log('Сначала разрешите «Предсказать».', 'Карты Богов');
      return;
    }
    if (state.pendingSpoilage) {
      log('Сначала разрешите «Порчу».', 'Карты Богов');
      return;
    }
    if (state.pendingFeast) {
      log('Сначала разрешите перенос Маркера по «Пиру».', 'Карты Богов');
      return;
    }
    if (state.pendingTakeItem) {
      log('Сначала подтвердите или отмените «Взять предмет».', 'Шаг 6');
      return;
    }
    if (state.pendingRampageCancel?.length) {
      log(
        'Сначала решите, отменяет ли «Разгул» полученный Маркер Состояния.',
        'Статусы',
      );
      return;
    }
    if (state.pendingBellyEmptying) {
      log(
        'Сначала решите, перемещается ли миниатюра по «Опустошению Брюха».',
        'Карты Богов',
      );
      return;
    }
    if (state.pendingAbilityChoice) {
      log(
        `Сначала разрешите выбор «${state.pendingAbilityChoice.title}».`,
        'Фаза IV',
      );
      return;
    }
    if (state.pendingSurface) {
      log('Сначала выберите место Выхода на поверхность.', 'Снаряжение');
      return;
    }
    if (state.phase === 'activation') {
      set({
        phase: 'whirlwindMovement',
        units: state.units.map(unit => {
          const restored = unit.originalPlayer
            ? {
                ...unit,
                player: unit.originalPlayer,
                originalPlayer: undefined,
              }
            : unit;
          // Прерванная Активация тоже завершает её временные эффекты.
          return {
            ...restored,
            defenseBonus: 0,
            defenseAgilityBonus: 0,
            noStepRunUntilActivation: false,
            ignoreArmorRules: false,
            ignoreArmorPiercing: false,
            temporaryActivationGroupId: undefined,
            reserveActivationPenalty: false,
          };
        }),
        activeUnitId: null,
        activation: null,
        reachable: [],
        pendingEtherealReactivation: null,
  pendingReactivation: null,
        pendingActivationGroupId: null,
        pendingOfficerActivation: null,
  pendingMulLink: null,
        whirlwindDomainOverride: null,
        whirlwindMovement: createWhirlwindMovementState({
          whirlwinds: state.whirlwinds,
          scenario: state.scenario,
          initiativeWinner: state.initiativeWinner,
          firstFinishedPlayer: state.firstFinishedPlayer,
          currentPlayer: state.currentPlayer,
        }),
      });
      log('Активация прервана, переход к Фазе V.', 'Фаза IV');
      return;
    }
    get().advancePhase();
  },

  finishMatch: () => {
    const state = get();
    if (state.matchFinished) return;
    const markers = refreshMarkerOwnership(
      syncScenarioMarkers(
        state.scenarioMarkers,
        state.units,
        state.hexsonCenters,
        state.terrain,
      ),
      state.units,
      state.hexsonCenters,
      state.scenario,
    );
    const markerStats = (player: PlayerId) => ({
      controlledMarkers: markers.filter(marker => marker.owner === player).length,
      capturedPrisoners: markers.filter(
        marker => marker.kind === 'prisoner' && marker.owner === player,
      ).length,
    });
    const onFieldOf = (player: PlayerId) =>
      state.units.filter(
        unit =>
          unit.player === player &&
          unit.deployed &&
          !unit.reserve &&
          !unit.underground &&
          unit.hp > 0 &&
          !unit.dead,
      );
    const offFieldOf = (player: PlayerId) =>
      state.units.filter(
        unit =>
          unit.player === player &&
          (unit.reserve || !unit.deployed || unit.underground) &&
          unit.hp > 0 &&
          !unit.dead,
      );
    const halfDamagePoints = (player: PlayerId): number =>
      onFieldOf(player).reduce(
        (sum, unit) =>
          unit.hp * 2 < unit.maxHp ? sum + Math.floor(unit.points / 2) : sum,
        0,
      );
    const capturedWhirlwinds = (player: PlayerId): number => {
      const ownUnits = onFieldOf(player);
      const opponent = otherPlayer(player);
      const opponentUnits = onFieldOf(opponent);
      return state.whirlwinds.filter(whirlwind => {
        if (!whirlwind.initial || whirlwind.etherCrystals > 0) return false;
        const centerKey = hexKey(whirlwind.position);
        const at = (units: Unit[]) =>
          units.filter(unit =>
            unitFootprint(unit, state.hexsonCenters).hexsons.some(
              center => hexKey(center) === centerKey,
            ),
          );
        const ownAt = at(ownUnits);
        const enemyAt = at(opponentUnits);
        if (ownAt.length === 0) return false;
        const ownPoints = ownAt.reduce((sum, unit) => sum + unit.points, 0);
        const enemyPoints = enemyAt.reduce((sum, unit) => sum + unit.points, 0);
        return ownPoints > enemyPoints;
      }).length;
    };
    const finalStats = (player: PlayerId) => {
      const opponent = otherPlayer(player);
      const onField = onFieldOf(player);
      const leaderOnField = onField.some(unit => unit.isLeader);
      const ownMarkers = markers.filter(marker => marker.owner === player);
      const ownZone = state.deploymentZones.find(zone => zone.player === player);
      const enemyZone = state.deploymentZones.find(zone => zone.player !== player);
      const inZone = (marker: ScenarioMarker, zone: typeof ownZone) =>
        Boolean(
          zone &&
            zone.hexsons.some(
              center =>
                hexKey(center) ===
                hexKey(hexsonOf(marker.position, state.hexsonCenters)),
            ),
        );
      const artifactPlacement = ownMarkers
        .filter(marker => marker.kind === 'portable' && marker.artifactId && enemyZone)
        .reduce<0 | 1 | 2 | 3>((best, marker) => {
          const markerCenter = hexsonOf(marker.position, state.hexsonCenters);
          const distance = Math.min(
            ...enemyZone!.hexsons.map(center => hexDistance(center, markerCenter) / 3),
          );
          const level: 0 | 1 | 2 | 3 =
            distance <= 0 ? 3 : distance <= 1 ? 2 : distance <= 2 ? 1 : 0;
          return level > best ? level : best;
        }, 0);
      return {
        ...state.stats[player],
        ...markerStats(player),
        // «Больше потерь»: ПО получает игрок, чей противник потерял больше.
        // Раненые меньше половины Жизней и не выставленные миниатюры
        // добавляют половину/полную стоимость в потери их владельца.
        lossesPoints:
          state.stats[player].lossesPoints +
          offFieldOf(opponent).reduce((sum, unit) => sum + unit.points, 0) +
          halfDamagePoints(opponent),
        leaderAlive: state.stats[player].leaderAlive && leaderOnField,
        hasSurvivors: onField.length > 0,
        huntTargetAssigned: state.units.some(
          unit => unit.player === player && unit.scenarioRole === 'huntTarget',
        ),
        faithEtherMarkers:
          state.faithMarkers[player] + state.etherMarkers[player],
        etherNodesCaptured: ownMarkers.filter(marker => marker.kind === 'common').length,
        artifacts: ownMarkers.filter(
          marker =>
            marker.kind === 'portable' &&
            Boolean(marker.artifactId && marker.artifactId.startsWith('stone')),
        ).length,
        prisonersInDeployment: markers.filter(
          marker => marker.kind === 'prisoner' && inZone(marker, ownZone),
        ).length,
        prisonersInEnemyZone: ownMarkers.filter(
          marker => marker.kind === 'prisoner' && inZone(marker, enemyZone),
        ).length,
        alliedPrisonersAlive: markers.filter(
          marker => marker.kind === 'bound' && marker.homeOwner === player,
        ).length,
        whirlwindsCaptured: capturedWhirlwinds(player),
        artifactPlacement,
      };
    };
    const stats = {
      ...state.stats,
      player1: finalStats('player1'),
      player2: finalStats('player2'),
    };
    const score = scoreMatch(state.scenario, stats);
    const chroniclerBonus: Record<PlayerId, number> = {
      player1: onFieldOf('player1').some(hasChronicler) ? 1 : 0,
      player2: onFieldOf('player2').some(hasChronicler) ? 1 : 0,
    };
    const trophyBonus: Record<PlayerId, number> = {
      player1: onFieldOf('player1').some(unit => unit.battleTrophyKill) ? 1 : 0,
      player2: onFieldOf('player2').some(unit => unit.battleTrophyKill) ? 1 : 0,
    };
    const finalScore = {
      ...score,
      player1: Math.min(
        MAX_VP,
        clampVp(score.player1 + chroniclerBonus.player1 + trophyBonus.player1),
      ),
      player2: Math.min(
        MAX_VP,
        clampVp(score.player2 + chroniclerBonus.player2 + trophyBonus.player2),
      ),
    };
    finalScore.winner =
      finalScore.player1 === finalScore.player2
        ? 'draw'
        : finalScore.player1 > finalScore.player2
          ? 'player1'
          : 'player2';

    set({
      score: finalScore,
      stats,
      scenarioMarkers: markers,
      matchFinished: true,
      phase: 'endOfTurn',
      activeUnitId: null,
      activation: null,
      reachable: [],
      battleJournal: {
        ...(state.battleJournal ?? emptyBattleJournal()),
        score: finalScore,
        stats,
        finishedAt: Date.now(),
      },
    });

    addLogs([
      {
        text: `Партия завершена. Победные Очки: Игрок 1 — ${Math.min(MAX_VP, clampVp(finalScore.player1))}, Игрок 2 — ${Math.min(MAX_VP, clampVp(finalScore.player2))}.`,
        step: 'Подсчёт VP',
      },
      ...(['player1', 'player2'] as PlayerId[])
        .filter(player => chroniclerBonus[player] > 0)
        .map(player => ({
          text: `«Летописец»: ${playerTitle(player)} получает +1 Победное Очко за выжившую миниатюру Алдвина.`,
          step: 'Подсчёт VP',
        })),
      {
        text:
          score.winner === 'draw'
            ? 'Ничья!'
            : `Побеждает ${playerTitle(score.winner)}!`,
        step: 'Подсчёт VP',
      },
    ]);
    recordJournalEvent({
      type: 'match_end',
      step: 'Подсчёт VP',
      data: {
        scenario: state.scenario,
        score: finalScore,
        chroniclerBonus,
        trophyBonus,
      },
    });
    archiveBattleJournal(get().battleJournal);
  },
}));

/** Текущий набор действий активной миниатюры — удобно для интерфейса. */
export const activeActions = (state: GameState): ActionTile[] => {
  const unit = state.units.find(item => item.id === state.activeUnitId);
  if (!unit) return [];
  const usage = state.activation?.usage;
  const special = (unit.specialAttackTiles ?? []).filter(
    tile =>
      tile.requiresRunAction && Boolean(usage?.actionIds.includes('run')),
  );
  // Действия предметов пересчитываются по текущему полю: использованный
  // или унесённый предмет не должен оставаться в списке до конца Хода.
  const availableItemActions = new Set(
    itemActionTilesFor(state, unit).map(tile => tile.id),
  );
  const all = [
    ...actionsFor(unit, terrainAt(state.terrain, unit.position)),
    ...special,
  ].filter(
    tile =>
      (tile.kind !== 'itemAction' || availableItemActions.has(tile.id)) &&
      !(
        unit.noStepRunUntilActivation &&
        (tile.kind === 'step' || tile.kind === 'run')
      ),
  );
  if (unit.statuses.includes('entangled')) {
    return all.filter(tile => tile.kind === 'untangle' && tile.id === 'untangle');
  }
  return all.filter(
    tile =>
      tile.id !== 'untangle-ally' ||
      entangledAlliesInRange(state, unit, tile.range).length > 0,
  );
};

/** Союзники со статусом «Опутан» в пределах дальности «Взять предмет». */
const entangledAlliesInRange = (
  state: GameState,
  unit: Unit,
  range: number,
): Unit[] =>
  deployedUnits(state.units).filter(
    ally =>
      ally.player === unit.player &&
      ally.id !== unit.id &&
      ally.hp > 0 &&
      !ally.dead &&
      ally.statuses.includes('entangled') &&
      unitDistance(unit, ally, state.hexsonCenters) <= range,
  );

export type ReactionChoice = {
  unitId: string;
  name: string;
  player: PlayerId;
  tiles: ActionTile[];
};

/**
 * Реакции на Шаге 6: Защита, Встречный выстрел и другие Reaction-плитки.
 * Реакционные атаки доступны защищающейся стороне; обе стороны могут
 * использовать неатакующие Реакции (Защита, лечения, ауры и т. п.).
 * Встречные Атаки считаются отдельно.
 */
export const reactionChoicesFor = (state: GameState): ReactionChoice[] => {
  const active = state.units.find(unit => unit.id === state.activation?.unitId);
  if (!active) return [];
  return deployedUnits(state.units)
    .filter(
      unit =>
        unit.id !== active.id &&
        reactionEligibilityFor(state, unit).allowed,
    )
    .map(unit => ({
      unitId: unit.id,
      name: unit.name,
      player: unit.player,
      tiles: unit.attackTiles.filter(tile => {
        if (!tile.reaction) return false;
        if (tile.kind === 'defend') return true;
        if (tile.kind === 'reaction') {
          return /Лечен|Паник|Бегств|Терновник|Засад/i.test(
            `${tile.name} ${tile.description ?? ''}`,
          );
        }
        // Атакующие Реакции доступны только защищающейся стороне.
        if (unit.player === active.player) return false;
        if (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack') {
          return false;
        }
        if (
          unit.defenseArcs &&
          defenseArcFor(unit, active, state.hexsonCenters) !== 'front'
        ) {
          return false;
        }
        if (!canSeeInState(state, unit, active).visible) {
          return false;
        }
        const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
        return (
          targetMaxRange(active, tile.range, kind) >=
          attackDistance(unit, active, state.hexsonCenters, kind)
        );
      }),
    }))
    .filter(choice => choice.tiles.length > 0);
};

export type AttackForecast = {
  attackerName: string;
  targetName: string;
  actionName: string;
  attack: DicePool;
  /** Пул действия до модификаторов цели. */
  attackBase: DicePool;
  /** Пояснения к изменению пула атакующего. */
  attackNotes: string[];
  defense: number;
  agility: number;
  /** Базовая Защита цели без реакции и эффектов. */
  defenseBase: { defense: number; agility: number };
  /** Пояснения к изменению пула Защиты. */
  defenseNotes: string[];
  evasionAgility: number;
  evasion: boolean;
  mustEvade: boolean;
  appliedPiercing: number;
  damage: number;
  damageType: DamageType;
  kind: 'melee' | 'ranged';
  armorPiercing: number;
  breaching: boolean;
};

/**
 * Предпросмотр атаки для защищающегося: сколько кубиков бросит атакующий,
 * сколько кубиков будет у Защиты и Уклонения. Не бросает кубики.
 */
export const attackForecastFor = (state: GameState): AttackForecast | null => {
  const targetId = state.activation?.selectedTargetId;
  return targetId ? attackForecastForTarget(state, targetId) : null;
};

/**
 * Предпросмотр выбранного Действия по конкретной цели. Нужен для подсказки
 * при наведении на цель ещё до подтверждения выбора.
 */
export const attackForecastForTarget = (
  state: GameState,
  targetId: string,
): AttackForecast | null => {
  const activation = state.activation;
  if (!activation?.selectedActionId || !targetId) return null;
  if (state.pendingAttackStage || state.pendingStep11) return null;
  const attacker = state.units.find(item => item.id === activation.unitId);
  const target = state.units.find(item => item.id === targetId);
  if (!attacker || !target || target.dead || target.hp <= 0) return null;
  const baseTile = actionById(
    attacker,
    activation.selectedActionId,
    terrainAt(state.terrain, attacker.position),
  );
  if (!baseTile || !isAttackAction(baseTile)) return null;
  let tile = scenarioActionTile(attacker, baseTile);
  if (
    tile.kind === 'rangedAttack' &&
    !tile.effectOnCritical &&
    poisonArrowsProtects(state, attacker)
  ) {
    tile = { ...tile, effectOnCritical: 'poisoned' };
  }
  const defenseContext = buildAttackContextFor(state, attacker, target, tile, {
    evasion: false,
  }).context;
  const evasionContext = buildAttackContextFor(state, attacker, target, tile, {
    evasion: true,
  }).context;
  const attack = previewAttackPool(defenseContext);
  const defense = previewDefensePool(defenseContext);
  const evasion = previewDefensePool(evasionContext);
  const attackBase: DicePool = tile.pool
    ? { ...tile.pool }
    : { attack: 0, mastery: 0, agility: 0 };
  const defenseBase = {
    defense: target.defensePool.defense,
    agility: target.defensePool.agility,
  };
  const attackNotes: string[] = [];
  const mirage = miragePenaltyFor(target, {
    area: Boolean(tile.area),
    multi: Boolean(tile.chain || tile.circular),
  });
  if (mirage.suppress) {
    attackNotes.push('Генератор Миража: без Мастерства и Ловкости');
  } else if (mirage.mastery || mirage.agility) {
    const parts = [
      mirage.mastery ? `−${mirage.mastery}✴` : '',
      mirage.agility ? `−${mirage.agility}🌀` : '',
    ].filter(Boolean);
    attackNotes.push(`Генератор Миража: ${parts.join(' ')}`);
  }
  const attackerBallad = inspiringBalladBonus(
    attacker,
    state.units,
    state.hexsonCenters,
  );
  if (attackerBallad > 0) {
    attackNotes.push(`Вдохновляющая Баллада: +${attackerBallad}🌀`);
  }
  if (attacker.scenarioArtifact === 'weaknessRing') {
    attackNotes.push('Кольцо Слабости: без Мастерства и Ловкости');
  }
  if (
    (attack.attack !== attackBase.attack ||
      attack.mastery !== attackBase.mastery ||
      attack.agility !== attackBase.agility) &&
    attackNotes.length === 0
  ) {
    attackNotes.push('С учётом способностей, снаряжения и эффектов');
  }
  const defenseNotes: string[] = [];
  const cardDefense = defenseBonusFromProperties(
    unitProperties(target),
    attackSources(tile, defenseContext.kind),
  );
  if (cardDefense > 0) {
    defenseNotes.push(`Защита по карте: +${cardDefense}🛡`);
  }
  if (target.defenseBonus > 0) {
    defenseNotes.push(`Реакция и эффекты: +${target.defenseBonus}🛡`);
  }
  const defenderBallad = inspiringBalladBonus(
    target,
    state.units,
    state.hexsonCenters,
  );
  if (defenderBallad > 0) {
    defenseNotes.push(`Вдохновляющая Баллада: +${defenderBallad}🌀`);
  }
  if ((target.defenseAgilityBonus ?? 0) > 0) {
    defenseNotes.push(
      `Реакция: +${target.defenseAgilityBonus}🌀`,
    );
  }
  if (target.scenarioArtifact === 'livingMetalShield') {
    defenseNotes.push('Щит Живого Металла: +1🛡 +1🌀');
  }
  if (target.scenarioArtifact === 'stoneTorgvar') {
    defenseNotes.push('Камень Торгвара: +1🛡');
  }
  if (target.scenarioArtifact === 'blackStone') {
    defenseNotes.push('Чёрный Камень: Защита 0');
  }
  if (
    (defense.defense !== defenseBase.defense ||
      defense.agility !== defenseBase.agility) &&
    defenseNotes.length === 0
  ) {
    defenseNotes.push('С учётом укрытия и эффектов');
  }
  return {
    attackerName: attacker.name,
    targetName: target.name,
    actionName: tile.name,
    attack,
    attackBase,
    attackNotes,
    defense: defense.defense,
    agility: defense.agility,
    defenseBase,
    defenseNotes,
    evasionAgility: evasion.agility,
    evasion: state.defenseChoice === 'evasion' || defense.mustEvade,
    mustEvade: defense.mustEvade,
    appliedPiercing: defense.appliedPiercing,
    damage:
      (tile.damage ?? 0) +
      (defenseContext.damageBonus ?? 0) +
      previewDamageBonus(defenseContext),
    damageType: tile.damageType ?? 'physical',
    kind: defenseContext.kind,
    armorPiercing: tile.armorPiercing ?? 0,
    breaching: Boolean(
      tile.breaching || defenseContext.overloadBreaching,
    ),
  };
};

/** Погибшие миниатюры игрока — для сценариев и панели потерь. */
export const deadUnitsOf = (units: Unit[], player: PlayerId): Unit[] =>
  units.filter(unit => unit.player === player && (unit.dead || unit.hp <= 0));

/** Сумма очков потерь игрока (правило «больше потерь»). */
export const playerLosses = (units: Unit[], player: PlayerId): number =>
  lossesPoints(deadUnitsOf(units, player));

export type { AttackResult, StateMarker };

/**
 * «Атака в Группу Миниатюр»: после Шага 3 неуспешные Кубики Атаки бросаются
 * вновь по ближайшей к атакующему миниатюре, смежной с изначальной целью.
 * Дополнительная цель проходит все шаги Броска Защиты.
 */
const resolveGroupAttack = (
  state: GameState,
  attacker: Unit,
  primaryTarget: Unit,
  tile: ActionTile,
  primaryResult: AttackResult,
): CombatOutcome | null => {
  if (tile.kind !== 'rangedAttack' || tile.area || tile.noDamageAttack) return null;
  const blanks = groupAttackDice(primaryResult);
  if (blanks.length === 0) return null;

  const candidates = deployedUnits(state.units).filter(
    target =>
      target.id !== primaryTarget.id &&
      target.id !== attacker.id &&
      unitsAdjacent(target, primaryTarget, state.hexsonCenters) &&
      inTechniqueFrontArc(attacker, target, state.hexsonCenters) &&
      attackDistance(attacker, target, state.hexsonCenters, 'ranged') <=
        targetMaxRange(target, tile.range, 'ranged') &&
      canSeeInState(state, attacker, target).visible,
  );
  if (candidates.length === 0) return null;

  const second = candidates.sort(
    (a, b) =>
      attackDistance(attacker, a, state.hexsonCenters, 'ranged') -
      attackDistance(attacker, b, state.hexsonCenters, 'ranged'),
  )[0];

  const defenseBonus =
    second.defenseBonus +
    statusDefenseBonus(second) +
    typedDefenseBonus(second, tile.damageType) +
    bigMiniatureDefenseBonus(
      second,
      attacker,
      state.terrain,
      state.hexsonCenters,
      smokeCoverHexsons(state),
    );
  const groupDefenseArc = defenseArcFor(second, attacker, state.hexsonCenters);
  const meleeTile = second.attackTiles.find(item => item.kind === 'meleeAttack');
  const groupDice = blanks.map(rerollDie);
  const result = resolveAttack(
    {
      action: tile,
      kind: 'ranged',
      initialAttackDice: groupDice,
      ignoreDefenseDice: Boolean(second.noShieldDiceUntilActivation),
      damageBonus: attacker.rangedDamageBonus ?? 0,
      defenseBonus,
      attackerEffects: attacker.effects,
      defenderEffects: second.effects,
      defenderKeywords: second.keywords,
      defenderWounded: second.hp < second.maxHp,
      defenderStatuses: second.statuses,
      attackerBonuses: {
        concentration: blocksConcentration(second, attacker) ? 0 : attacker.concentration,
        hunger: false,
        nearEtherCrystals: false,
        meleeAttackBonus: meleeAttackBonusFor(attacker),
        meleeMasteryBonus: attacker.meleeMasteryBonusUntilActivation ?? 0,
        meleeAgilityBonus: attacker.meleeAgilityBonusUntilActivation ?? 0,
        rangedAttackBonus:
          (attacker.rangedAttackBonus ?? 0) +
          (attacker.rangedAttackBonusUntilActivation ?? 0),
        rangedMasteryBonus:
          attacker.rangedMasteryBonusUntilActivation ?? 0,
        equipmentAgility: attacker.equipmentBonuses?.attackAgility ?? 0,
      },
      defender: {
        name: second.name,
        size: second.size,
        defensePool: scenarioDefensePool(second, groupDefenseArc),
        meleeAction: meleeTile,
        maxHp: second.maxHp,
        properties: unitProperties(second),
        ignoreArmorRules: second.ignoreArmorRules,
        ignoreArmorPiercing: second.ignoreArmorPiercing,
        equipmentBonuses: second.equipmentBonuses,
        technique: second.technique,
        frontArc: groupDefenseArc === 'front',
      },
    },
    second.name,
  );

  let units = state.units;
  let stats = state.stats;
  let faithMarkers = { ...state.faithMarkers };
  let faithByDomain = { ...state.faithByDomain };
  const logs: string[] = [
    `Групповая Дистанционная Атака: неуспешные Кубики Атаки после Шага 3 (${blanks.length}) переброшены по ближайшей миниатюре «${second.name}» (смежна с изначальной целью).`,
  ];

  const attackerFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    attacker.player,
    result.faithToAttacker,
    attacker.domain,
    attacker,
  );
  faithMarkers = attackerFaith.faithMarkers;
  faithByDomain = attackerFaith.faithByDomain;
  stats = attackerFaith.stats;

  const defenderFaith = creditFaithMarkers(
    faithMarkers,
    faithByDomain,
    stats,
    second.player,
    result.faithToDefender,
    second.domain,
    second,
  );
  faithMarkers = defenderFaith.faithMarkers;
  faithByDomain = defenderFaith.faithByDomain;
  stats = defenderFaith.stats;

  if (result.damageToDefender > 0) {
    const applied = damageUnit(
      { ...state, units, stats },
      second.id,
      result.damageToDefender,
      {
        killer: attacker,
        attackCritical: dealtCriticalDamage(result),
      },
    );
    units = applied.units;
    stats = applied.stats;
    logs.push(...applied.logs);
  }

  if (result.stateMarker && result.damageToDefender > 0) {
    const targetNow = units.find(item => item.id === second.id);
    if (targetNow && targetNow.hp > 0) {
      const applied = addStateMarker(targetNow, result.stateMarker, attacker.size === 'huge');
      if (applied.applied) {
        units = units.map(item => (item.id === second.id ? applied.unit : item));
        logs.push(`Цель получает Маркер Состояния «${result.stateMarker}».`);
      }
    }
  }

  if (result.effectMarkers.length > 0 || result.effectStatuses.length > 0) {
    const applied = applyCombatEffectConditions(
      units,
      second.id,
      result.effectMarkers,
      result.effectStatuses,
      'Групповая Атака',
    );
    units = applied.units;
    logs.push(...applied.logs);
  }

  logs.push(`Итог групповой атаки: ${result.summary}.`);
  const secondAfter = units.find(item => item.id === second.id);
  return {
    units,
    stats,
    faithMarkers,
    faithByDomain,
    logs,
    killed: isUnitDead(secondAfter),
  };
};

type GameStoreSnapshot = ReturnType<typeof useGameStore.getState>;

/** Текущая Плитка Действия, если это Шаг или Бег. */
const normalizeActionName = (value: string): string =>
  value
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[^А-ЯA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const rushAttackMatches = (attack: ActionTile, wantedName: string): boolean => {
  const attackName = normalizeActionName(attack.name);
  const wanted = normalizeActionName(wantedName);
  if (/АТАКА БЛИЖНЕГО БОЯ|БЛИЖНИЙ БОЙ/.test(wanted)) {
    return attack.kind === 'meleeAttack';
  }
  if (attackName.includes(wanted) || wanted.includes(attackName)) {
    return true;
  }
  const words = wanted
    .split(' ')
    .filter(
      word =>
        word.length >= 4 &&
        !['АТАКА', 'ДЕЙСТВИЕ', 'УДАР', 'ПОСЛЕ'].includes(word),
    );
  return (
    words.length > 0 &&
    words.every(word => attackName.includes(word.slice(0, 4)))
  );
};

/** Атаки, которые «Яростный рывок» разрешает сразу после движения. */
const rushFollowUpTiles = (
  unit: Unit,
  rushTile: ActionTile,
): ActionTile[] => {
  const attacks = unit.attackTiles.filter(
    tile => tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack',
  );
  const wanted = rushTile.rushAttackNames ?? [];
  let allowed =
    wanted.length > 0
      ? attacks.filter(attack =>
          wanted.some(name => rushAttackMatches(attack, name)),
        )
      : attacks;
  if (allowed.length === 0) {
    allowed = attacks.filter(attack => attack.kind === 'meleeAttack');
  }
  return allowed.map(attack => ({
    ...attack,
    id: `rush:${rushTile.id}:${attack.id}`,
    timeCost: 0,
    requiresRunAction: false,
    description: `После «${rushTile.name}»: ${
      attack.description ?? attack.name
    }`,
  }));
};

const specialActionRadius = (tile: ActionTile, fallback = 1): number => {
  const match = (tile.description ?? '').match(
    /пределах\s+(\d+)\s+Гексон|пределах\s+(\d+)\s+Гекс/i,
  );
  return Number(match?.[1] ?? match?.[2] ?? fallback);
};

const selectedMovementTile = (
  state: GameStoreSnapshot,
  unit: Unit,
): ActionTile | undefined => {
  const actionId = state.activation?.selectedActionId;
  if (!actionId) return undefined;
  const tile = actionById(
    unit,
    actionId,
    terrainAt(state.terrain, unit.position),
  );
  return tile &&
    (tile.kind === 'step' ||
      tile.kind === 'run' ||
      tile.kind === 'rush' ||
      tile.kind === 'leap')
    ? tile
    : undefined;
};

/**
 * Допустимые следующие якоря ручного маршрута движения.
 *
 * Возвращает соседей конца маршрута, которые можно пройти или которыми можно
 * завершить движение, не превышая дальность выбранного Шага/Бега.
 */
export const movePathOptionsFor = (
  state: GameStoreSnapshot,
  path: HexCoord[],
): HexCoord[] => {
  const activation = state.activation;
  if (!activation?.selectedActionId) return [];
  const unit = state.units.find(item => item.id === activation.unitId);
  if (!unit || unit.hp <= 0 || unit.dead) return [];
  const tile = selectedMovementTile(state, unit);
  if (!tile) return [];
  if (path.length > 0 && hexKey(path[0]!) !== hexKey(unit.position)) return [];
  const profile = movementProfile(state, unit, tile.kind === 'leap');
  const current = path.length > 0 ? path[path.length - 1]! : unit.position;
  const usedSteps = path.length > 0 ? path.length - 1 : 0;
  if (usedSteps >= Math.max(0, tile.range)) return [];
  // Пройти сквозь занятый Гексон/Гекс можно только если он проходим;
  // завершающий Гекс проверяется через canStop при подтверждении.
  if (path.length > 1 && !profile.canPass(current)) return [];
  const seen = new Set(path.map(hexKey));
  const neighbors =
    profile.step === 'hexson'
      ? hexsonNeighbors(current)
      : hexNeighbors(current);
  return neighbors.filter(next => {
    const key = hexKey(next);
    if (seen.has(key) || !profile.isAnchor(next)) return false;
    return profile.canPass(next) || profile.canStop(next);
  });
};

/** Кратчайший маршрут до выбранного Гекса/Гексона для автоподстановки. */
export const autoMovePathFor = (
  state: GameStoreSnapshot,
  to: HexCoord,
): HexCoord[] | null => {
  const activation = state.activation;
  if (!activation?.selectedActionId) return null;
  const unit = state.units.find(item => item.id === activation.unitId);
  if (!unit || unit.hp <= 0 || unit.dead) return null;
  const tile = selectedMovementTile(state, unit);
  if (!tile) return null;
  if (!activation.reachable.some(hex => hexKey(hex) === hexKey(to))) {
    return null;
  }
  const profile = movementProfile(state, unit, tile.kind === 'leap');
  const path = anchorPathBetween(
    unit.position,
    to,
    profile.step,
    profile.isAnchor,
    profile.canPass,
    hex => state.whirlwinds.some(item => hexKey(item.position) === hexKey(hex)),
  );
  if (!path || path.length < 2) return null;
  if (path.length - 1 > Math.max(0, tile.range)) return null;
  return path;
};

// «Разгул» может отменить только что полученный Маркер Состояния. Уведомление
// приходит из чистого addStateMarker, чтобы покрыть и атаки, и ландшафт, и карты.
setStateMarkerAppliedListener((unit, marker) => {
  if (unit.isItem || !unit.statuses.includes('rampage')) return;
  useGameStore.setState(state => {
    if (state.matchFinished) return {};
    const entries = state.pendingRampageCancel ?? [];
    if (
      entries.some(
        entry => entry.unitId === unit.id && entry.marker === marker,
      )
    ) {
      return {};
    }
    return {
      pendingRampageCancel: [
        ...entries,
        {
          id: `rampage-${unit.id}-${marker}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          unitId: unit.id,
          unitName: unit.name,
          marker,
        },
      ],
    };
  });
});

// --- Составная миниатюра: общий запас Жизней ---
// Голова и Хвост — две карточки одной миниатюры. Урон или лечение, полученные
// любой частью, меняют общий запас Жизней; Маркеры и эффекты при этом
// остаются только на той части, в которую они пришли.
let syncingCompositeHealth = false;

const syncCompositeHealth = (
  state: GameState,
  prev: GameState,
): Unit[] | null => {
  const hasComposite = state.units.some(unit => unit.compositeGroupId);
  if (!hasComposite) return null;
  let changed = false;
  const units = state.units.map(unit => {
    if (!unit.compositeGroupId) return unit;
    const head = state.units.find(
      item =>
        item.compositeGroupId === unit.compositeGroupId &&
        item.compositeRole === 'head',
    );
    const tail = state.units.find(
      item =>
        item.compositeGroupId === unit.compositeGroupId &&
        item.compositeRole === 'tail',
    );
    if (!head || !tail) return unit;
    const prevHead = prev.units.find(item => item.id === head.id);
    const prevTail = prev.units.find(item => item.id === tail.id);
    let canonical: number | null = null;
    if (prevHead && head.hp !== prevHead.hp) canonical = head.hp;
    else if (prevTail && tail.hp !== prevTail.hp) canonical = tail.hp;
    let canonicalTime: number | null = null;
    if (prevHead && head.timeMarkers !== prevHead.timeMarkers) {
      canonicalTime = head.timeMarkers;
    } else if (prevTail && tail.timeMarkers !== prevTail.timeMarkers) {
      canonicalTime = tail.timeMarkers;
    }
    if (canonical === null && canonicalTime === null) return unit;
    const maxHp = Math.max(head.maxHp, tail.maxHp);
    const nextHp = canonical === null ? unit.hp : canonical;
    const clampedHp = Math.max(0, Math.min(nextHp, maxHp));
    const dead = clampedHp <= 0 || head.dead || tail.dead;
    const nextTime = canonicalTime ?? unit.timeMarkers;
    if (
      unit.hp === clampedHp &&
      unit.maxHp === maxHp &&
      unit.dead === dead &&
      unit.timeMarkers === nextTime
    ) {
      return unit;
    }
    changed = true;
    return {
      ...unit,
      hp: clampedHp,
      maxHp,
      dead,
      timeMarkers: nextTime,
    };
  });
  return changed ? units : null;
};

useGameStore.subscribe((state, prev) => {
  if (syncingCompositeHealth) return;
  const synced = syncCompositeHealth(state, prev);
  if (!synced) return;
  syncingCompositeHealth = true;
  try {
    useGameStore.setState({ units: synced });
  } finally {
    syncingCompositeHealth = false;
  }
});

// --- Структурированный журнал: урон и гибели ---
// Урон и смерть применяются в разных местах движка. Центральный наблюдатель
// сравнивает состояние до и после и пишет события в battleJournal, поэтому
// пост-игровой разбор видит результаты атак, ландшафта и эффектов.
let recordingJournalChanges = false;

useGameStore.subscribe((state, prev) => {
  if (recordingJournalChanges) return;
  if (!prev || !Array.isArray(prev.units)) return;
  const previous = new Map(prev.units.map(unit => [unit.id, unit]));
  const damageEvents: Array<{ unit: Unit; amount: number }> = [];
  const deathEvents: Unit[] = [];
  for (const unit of state.units) {
    if (unit.isItem || unit.compositeRole === 'tail') continue;
    const before = previous.get(unit.id);
    if (before && before.hp > 0 && unit.hp < before.hp) {
      damageEvents.push({ unit, amount: before.hp - unit.hp });
    }
    if (unit.dead && !unit.deathJournalRecorded) {
      deathEvents.push(unit);
    }
  }
  if (damageEvents.length === 0 && deathEvents.length === 0) return;
  recordingJournalChanges = true;
  try {
    for (const { unit, amount } of damageEvents) {
      recordJournalEvent({
        type: 'damage',
        step: 'Урон',
        player: unit.player,
        target: journalUnitRef(unit),
        amount,
        data: { hp: unit.hp, maxHp: unit.maxHp },
      });
    }
    for (const unit of deathEvents) {
      recordJournalEvent({
        type: 'death',
        step: 'Смерть',
        player: unit.player,
        target: journalUnitRef(unit),
        data: { hp: unit.hp, maxHp: unit.maxHp },
      });
    }
    if (deathEvents.length > 0) {
      useGameStore.setState(current => ({
        units: current.units.map(unit =>
          unit.dead && !unit.deathJournalRecorded
            ? { ...unit, deathJournalRecorded: true }
            : unit,
        ),
      }));
    }
  } finally {
    recordingJournalChanges = false;
  }
});
