/** Сценарии используют те же начисления, что и разбор итогов партии. */

import { scenarioVpBreakdown } from './vpBreakdown';
import type { PlayerId } from '../types/game';

export const MAX_VP = 10;

/**
 * Статистика игрока к концу партии. Все поля считаются по полю и журналу:
 * сценарии используют только те, что им нужны.
 */
export type PlayerScenarioStats = {
  /** Сумма очков уничтоженных миниатюр противника (для «больше потерь»). */
  lossesPoints: number;
  /** Сколько Победных Очков принесла потеря миниатюр противнику. */
  leaderAlive: boolean;
  /** Маркеры Веры + Эфирные Маркеры, накопленные за партию. */
  faithEtherMarkers: number;
  /** Кристаллы Эфира, собранные за партию. */
  crystals: number;
  /** Маркеры Сценария под контролем игрока. */
  controlledMarkers: number;
  /** Пленники, взятые под контроль. */
  capturedPrisoners: number;
  /** Пленники, потерянные игроком. */
  prisonersLost: number;
  /** Пленники, убитые этим игроком (штраф сценариев «Спасение»/«Исход»). */
  prisonersKilled: number;
  /** Союзные пленники, дожившие до конца партии. */
  alliedPrisonersAlive: number;
  /** Пленники в своей зоне развёртывания (сценарий «Исход»). */
  prisonersInDeployment: number;
  /** Разыгранные карты Богов. */
  godCardsPlayed: number;
  /** Захваченные Эфирные Вихри. */
  whirlwindsCaptured: number;
  /** Уничтоженные (снятые) Эфирные Вихри. */
  whirlwindsRemoved: number;
  /** Снятые Эфирные Смерчи (сценарий «Эфирный Смерч»). */
  maelstromsRemoved?: number;
  /** Захваченные Эфирные Узлы (сценарий «Источник»). */
  etherNodesCaptured: number;
  /** Собранные артефакты (сценарий «Камни Древних»). */
  artifacts: number;
  /** Пленники в зоне развёртывания противника (сценарий «Спасение»). */
  prisonersInEnemyZone: number;
  /** 3 — артефакт в зоне развёртывания противника, 2 — в 1 Гексоне, 1 — в 2 Гексонах, 0 — дальше. */
  artifactPlacement: 0 | 1 | 2 | 3;
  /** Уничтоженные миниатюры, приносящие очки по «Кровь и Пламя». */
  lieutenantKills: number;
  sergeantKills: number;
  /** Уничтоженные Эфирные Нежити (сценарий «В Объятия Смерти»). */
  etherUndeadKills: number;
  /** Уничтоженные Цели Охоты (сценарий «Дикая Охота»). */
  targetKills: number;
  /** Уничтоженные Первые Цели противника («Эфирная Одержимость»). */
  firstTargetKills: number;
  /** Уничтоженные Вторые Цели противника («Эфирная Одержимость»). */
  secondTargetKills: number;
  /** Первая Цель уже назначена в этом сценарии. */
  firstTargetAssigned: boolean;
  /** Вторая Цель уже назначена в этом сценарии. */
  secondTargetAssigned: boolean;
  /** Уничтоженная Эфирная Нежить, возникшая из Второй Цели. */
  possessionUndeadKills: number;
  /** Лучший достигнутый уровень прорыва в зону противника (сценарий 18). */
  breakthroughLevel: 0 | 1 | 2 | 3;
  /** Кристаллы, сданные в Эфирные Колодцы. */
  wellCrystalsDeposited: number;
  /** Потерянные Маркеры противника («Порталы»). */
  portalMarkersLost: number;
  /** Союзники, занимающие Гексы с Порталами. */
  portalOccupants: number;
  /** Текущие Маркеры Веры без Кристаллов Эфира. */
  faithMarkers: number;
  /** У игрока была назначена Цель Охоты (иначе условие выживания не даёт ПО). */
  huntTargetAssigned: boolean;
  /** Уничтоженные маркеры противника (сценарий «Саботаж»). */
  enemyMarkersDestroyed: number;
  /** Точки контроля в конце ходов 2, 4, 6 (сценарий «Доминация»). */
  dominationPoints: number;
  /** Остались ли войска у игрока хоть чем-то на поле. */
  hasSurvivors: boolean;
};

export const emptyStats = (): PlayerScenarioStats => ({
  lossesPoints: 0,
  leaderAlive: true,
  faithEtherMarkers: 0,
  crystals: 0,
  controlledMarkers: 0,
  capturedPrisoners: 0,
  prisonersLost: 0,
  prisonersKilled: 0,
  alliedPrisonersAlive: 0,
  prisonersInDeployment: 0,
  godCardsPlayed: 0,
  whirlwindsCaptured: 0,
  whirlwindsRemoved: 0,
  maelstromsRemoved: 0,
  etherNodesCaptured: 0,
  artifacts: 0,
  prisonersInEnemyZone: 0,
  artifactPlacement: 0,
  lieutenantKills: 0,
  sergeantKills: 0,
  etherUndeadKills: 0,
  targetKills: 0,
  firstTargetKills: 0,
  secondTargetKills: 0,
  firstTargetAssigned: false,
  secondTargetAssigned: false,
  possessionUndeadKills: 0,
  breakthroughLevel: 0,
  wellCrystalsDeposited: 0,
  portalMarkersLost: 0,
  portalOccupants: 0,
  faithMarkers: 0,
  huntTargetAssigned: false,
  enemyMarkersDestroyed: 0,
  dominationPoints: 0,
  hasSurvivors: true,
});

export type ScenarioId =
  | 'meetingEngagement'
  | 'lostRelic'
  | 'rescue'
  | 'bloodAndFlame'
  | 'cursedArtifact'
  | 'otraaksHarvest'
  | 'wildHunt'
  | 'ancientStones'
  | 'exodus'
  | 'godsHearUs'
  | 'embraceOfDeath'
  | 'source'
  | 'domination'
  | 'sabotage'
  | 'whirlwindHunter'
  | 'etherealMaelstrom'
  | 'etherPossession'
  | 'breakthrough'
  | 'etherWells'
  | 'portals';

export type Scenario = {
  id: ScenarioId;
  number: number;
  name: string;
  /** Краткое описание задачи сценария. */
  summary: string;
  /** Условия начисления Победных Очков для читаемого списка в интерфейсе. */
  conditions: string[];
  /** Чистая функция подсчёта Победных Очков. */
  vp: (own: PlayerScenarioStats, opp: PlayerScenarioStats) => number;
};

const scoreFor = (id: ScenarioId): Scenario['vp'] => (own, opp) =>
  scenarioVpBreakdown(id, own, opp).reduce((sum, part) => sum + part.points, 0);

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  meetingEngagement: {
    id: 'meetingEngagement',
    number: 1,
    name: 'Встречный Бой',
    summary: 'Классическое столкновение: победитель тот, кто нанёс больше потерь и сохранил Лидера.',
    conditions: [
      '+3 за большее количество потерь в очках',
      '+2 за уничтожение Лидера противника',
      '+2 если ваш Лидер выжил',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('meetingEngagement'),
  },

  lostRelic: {
    id: 'lostRelic',
    number: 2,
    name: 'Утерянная Реликвия',
    summary: 'Реликвия в центре поля: контроль над ней приносит основные очки.',
    conditions: [
      '+4 если Реликвия под вашим контролем',
      '+2 за большее количество Кристаллов Эфира (при равенстве — по 1 обоим)',
      '+1 если Лидер противника уничтожен',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('lostRelic'),
  },

  rescue: {
    id: 'rescue',
    number: 3,
    name: 'Спасение',
    summary: 'Пленники: их контроль и доставка в свою зону развёртывания.',
    conditions: [
      '+2 за каждого пленника под вашим контролем',
      '+2 за большее число пленников',
      '-2 за каждого убитого вами Пленника',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('rescue'),
  },

  bloodAndFlame: {
    id: 'bloodAndFlame',
    number: 4,
    name: 'Кровь и Пламя',
    summary: 'Охота на командование: Лидер, Лейтенант и Сержант противника.',
    conditions: [
      '+1 за большее количество потерь',
      '+3 за уничтожение Лидера противника',
      '+2 за уничтожение Лейтенанта противника',
      '+1 за уничтожение Сержанта противника',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('bloodAndFlame'),
  },

  cursedArtifact: {
    id: 'cursedArtifact',
    number: 5,
    name: 'Проклятый Артефакт',
    summary: 'Донести артефакт в зону развёртывания противника.',
    conditions: [
      '+4 если маркер находится в зоне развёртывания противника',
      '+3 если маркер в пределах 1 Гексона от неё',
      '+2 если маркер в пределах 2 Гексонов',
      '+2 если ваш Лидер выжил',
      '+1 за каждые 2 Кристалла Эфира (максимум 4)',
    ],
    vp: scoreFor('cursedArtifact'),
  },

  otraaksHarvest: {
    id: 'otraaksHarvest',
    number: 6,
    name: 'Жатва Отраакса',
    summary: 'Пленение и жертвоприношение: очки за каждого потерянного противником пленника.',
    conditions: [
      '+2 за каждого пленника, потерянного противником',
      '+2 за большее число потерянных противником пленников',
      '+1 за каждого выжившего союзного пленника',
      '+2 если у противника не осталось миниатюр',
    ],
    vp: scoreFor('otraaksHarvest'),
  },

  wildHunt: {
    id: 'wildHunt',
    number: 7,
    name: 'Дикая Охота',
    summary: 'Уничтожить Цель Охоты противника и сохранить свою.',
    conditions: [
      '+3 если Цель Охоты противника уничтожена',
      '+2 если ваша Цель Охоты выжила',
      '+2 за большее количество потерь',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('wildHunt'),
  },

  ancientStones: {
    id: 'ancientStones',
    number: 8,
    name: 'Камни Древних',
    summary: 'Собрать четыре артефакта — главная задача сценария.',
    conditions: [
      '+8 если собраны четыре артефакта',
      '+6 если собраны три',
      '+4 если собраны два',
      '+2 если собран один',
      '+1 за большее количество потерь',
      '+1 за каждые 3 Кристалла Эфира (максимум 4)',
    ],
    vp: scoreFor('ancientStones'),
  },

  exodus: {
    id: 'exodus',
    number: 9,
    name: 'Исход',
    summary: 'Вывести пленников в свою зону развёртывания.',
    conditions: [
      '+3 за каждого пленника в вашей зоне развёртывания',
      '+2 если Лидер противника уничтожен',
      '-2 за каждого убитого вами Пленника',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('exodus'),
  },

  godsHearUs: {
    id: 'godsHearUs',
    number: 10,
    name: 'Боги слышат нас!',
    summary: 'Накопление Маркеров Веры и Эфира, снятие вихрей и потери.',
    conditions: [
      '+3 за большее число Маркеров Веры и Эфирных Маркеров',
      '+1 за каждый снятый Эфирный Вихрь (максимум 3)',
      '+1 за большее число снятых Вихрей',
      '+3 за большее количество потерь',
    ],
    vp: scoreFor('godsHearUs'),
  },

  embraceOfDeath: {
    id: 'embraceOfDeath',
    number: 11,
    name: 'В Объятия Смерти',
    summary: 'Уничтожение Эфирной Нежити и охота на Лидера.',
    conditions: [
      '+3 за большее количество потерь',
      '+2 за уничтожение Эфирной Нежити (при равенстве — по 1)',
      '+2 если Лидер противника уничтожен',
      '+1 за каждые 2 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('embraceOfDeath'),
  },

  source: {
    id: 'source',
    number: 12,
    name: 'Источник',
    summary: 'Захват Эфирных Узлов и удержание преимущества по потерям.',
    conditions: [
      '+1 за каждый захваченный Эфирный Узел',
      '+2 за большее число захваченных Узлов',
      '+3 за большее количество потерь',
      '+1 за каждые 2 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('source'),
  },

  domination: {
    id: 'domination',
    number: 13,
    name: 'Доминация',
    summary: 'Контроль маркеров: очки начисляются в конце ходов 2, 4 и 6.',
    conditions: [
      '+1 за каждый союзный маркер в конце ходов 2, 4 и 6',
      '+1 за большее число Маркеров Веры и Эфирных Маркеров',
    ],
    vp: scoreFor('domination'),
  },

  sabotage: {
    id: 'sabotage',
    number: 14,
    name: 'Саботаж',
    summary: 'Уничтожение маркеров противника и розыгрыш карт Богов.',
    conditions: [
      '+3 за каждый уничтоженный маркер противника',
      '+1 за большее число разыгранных карт Богов',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('sabotage'),
  },

  whirlwindHunter: {
    id: 'whirlwindHunter',
    number: 15,
    name: 'Ловец Вихрей',
    summary: 'Захват Эфирных Вихрей — основной источник очков.',
    conditions: [
      '+2 за каждый захваченный Вихрь без Кристаллов Эфира',
      '+2 если противник не захватил ни одного Вихря',
      '+1 за большее количество Кристаллов Эфира',
      '+1 за большее количество потерь',
    ],
    vp: scoreFor('whirlwindHunter'),
  },

  etherealMaelstrom: {
    id: 'etherealMaelstrom',
    number: 16,
    name: 'Эфирный Смерч',
    summary: 'Уничтожение Смерча, сбор Кристаллов и охота на Лидера.',
    conditions: [
      '+3 за снятый Эфирный Смерч',
      '+2 за большее количество Кристаллов Эфира',
      '+3 если Лидер противника уничтожен',
      '+2 за большее количество потерь',
    ],
    vp: scoreFor('etherealMaelstrom'),
  },

  etherPossession: {
    id: 'etherPossession',
    number: 17,
    name: 'Эфирная Одержимость',
    summary: 'Первая и Вторая Цели; павшая Вторая Цель становится Эфирной Нежитью.',
    conditions: [
      '+1 если противник потерял свою Первую Цель',
      '+2 если противник потерял свою Вторую Цель',
      '+2 за убийство Эфирной Нежити, возникшей из Второй Цели',
      '+2 за большее число снятых Эфирных Вихрей (при равенстве — по 1)',
      '+1 за большее количество Маркеров Эфира',
      '+1 за каждые 2 Кристалла Эфира (максимум 2)',
    ],
    vp: scoreFor('etherPossession'),
  },

  breakthrough: {
    id: 'breakthrough',
    number: 18,
    name: 'Прорыв',
    summary: 'Прорыв в Зону Расстановки противника до окончания четвёртого Хода.',
    conditions: [
      '+3 если союзник находится в Зоне Расстановки противника',
      '+2 если союзник в Гексоне, смежном с этой Зоной',
      '+1 если союзник в Гексоне на расстоянии 1 от этой Зоны',
      '+1 если противник потерял больше миниатюр по стоимости',
      '+1 за каждые 3 Кристалла Эфира (максимум 3)',
    ],
    vp: scoreFor('breakthrough'),
  },

  etherWells: {
    id: 'etherWells',
    number: 19,
    name: 'Эфирные колодцы',
    summary: 'Перенос Кристаллов Эфира и сдача их в Эфирные Колодцы.',
    conditions: [
      '+4 если сдано больше Кристаллов Эфира (при равенстве — по 2)',
      '+2 если снято больше Эфирных Вихрей (при равенстве — по 1)',
      '+2 если ваш Лидер выжил',
      '+2 если у вас больше Маркеров Веры',
    ],
    vp: scoreFor('etherWells'),
  },

  portals: {
    id: 'portals',
    number: 20,
    name: 'Порталы',
    summary: 'Порталы Торгвара, Эфирные Заряды и контроль над маркерами.',
    conditions: [
      '+4 за каждый потерянный Маркер Сценария противника',
      '+2 если на Порталах больше союзников (при равенстве — по 1)',
      '+2 за каждые 3 Кристалла Эфира (максимум 2)',
    ],
    vp: scoreFor('portals'),
  },
};

export const SCENARIO_LIST: Scenario[] = Object.values(SCENARIOS).sort(
  (a, b) => a.number - b.number,
);

export const scenarioById = (id: ScenarioId): Scenario => SCENARIOS[id];

/** Ограничение Победных Очков: от 0 до 10. */
export const clampVp = (value: number): number => Math.max(0, Math.min(MAX_VP, Math.round(value)));

export type MatchScore = {
  scenario: ScenarioId;
  player1: number;
  player2: number;
  winner: PlayerId | 'draw';
};

/** Итоговый счёт партии по сценарию. */
export const scoreMatch = (
  scenario: ScenarioId,
  stats: Record<PlayerId, PlayerScenarioStats>,
): MatchScore => {
  const definition = SCENARIOS[scenario];
  const player1 = clampVp(definition.vp(stats.player1, stats.player2));
  const player2 = clampVp(definition.vp(stats.player2, stats.player1));

  return {
    scenario,
    player1,
    player2,
    winner: player1 === player2 ? 'draw' : player1 > player2 ? 'player1' : 'player2',
  };
};

/** Порог «Сокрушительного Урона»: урон не меньше максимального числа Жизней. */
export const isCrushingDamage = (damage: number, targetMaxHp: number): boolean =>
  damage >= targetMaxHp;

/**
 * Стоимость потерь для сценариев: сумма очков уничтоженных миниатюр.
 * Принимает минимальный набор данных, чтобы не зависеть от стора.
 */
export const lossesPoints = (deadUnits: Array<{ points: number }>): number =>
  deadUnits.reduce((total, unit) => total + unit.points, 0);
