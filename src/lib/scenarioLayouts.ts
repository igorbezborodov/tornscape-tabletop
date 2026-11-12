import type { PlayerId, ScenarioMarkerKind } from '../types/game';
import type { ScenarioId } from './scenarios';

/** Ориентация двух Зон Расстановки на схеме сценария. */
export type ScenarioZoneAxis = 'topBottom' | 'leftRight' | 'diagonal';

export type ScenarioLayoutPoint = { x: number; y: number };

export type ScenarioWhirlwindPoint = ScenarioLayoutPoint & {
  /** Запас Эфира, указанный на схеме. */
  ether: number;
  /** Ориентация стрелки «Успех + Успех» с плитки схемы. */
  orientation?: number;
};

export type ScenarioMarkerPoint = ScenarioLayoutPoint & {
  kind: ScenarioMarkerKind;
  owner?: PlayerId | null;
  isWell?: boolean;
  isPortal?: boolean;
  portalPairId?: string;
};

/**
 * Стартовая схема сценария в нормализованных координатах изображения
 * (0..1, начало — левый верхний угол). При подготовке поля точки
 * привязываются к ближайшим Гексонам игрового поля.
 */
export type ScenarioLayout = {
  zones: ScenarioZoneAxis;
  covers: ScenarioLayoutPoint[];
  whirlwinds: ScenarioWhirlwindPoint[];
};

export const SCENARIO_LAYOUTS: Record<ScenarioId, ScenarioLayout> = {
  meetingEngagement: {
    zones: 'topBottom',
    covers: [
      { x: 0.161, y: 0.368 },
      { x: 0.295, y: 0.628 },
      { x: 0.641, y: 0.5 },
    ],
    whirlwinds: [
      { x: 0.43, y: 0.372, ether: 3, orientation: 2 },
      { x: 0.225, y: 0.501, ether: 3, orientation: 1 },
      { x: 0.771, y: 0.496, ether: 3, orientation: 1 },
      { x: 0.709, y: 0.621, ether: 3, orientation: 4 },
    ],
  },

  lostRelic: {
    zones: 'topBottom',
    covers: [
      { x: 0.704, y: 0.363 },
      { x: 0.299, y: 0.628 },
      { x: 0.533, y: 0.497 },
    ],
    // Официальная схема: все шесть Вихрей стоят в среднем ряду
    // 3/3/6 · Укрытие · 6/3/3. Координаты — центры Гексонов этого ряда;
    // иначе крайние точки схемы «съезжают» на соседний ряд.
    whirlwinds: [
      { x: 0.004, y: 0.491, ether: 3, orientation: 0 },
      { x: 0.17, y: 0.494, ether: 3, orientation: 3 },
      { x: 0.335, y: 0.497, ether: 6, orientation: 0 },
      { x: 0.665, y: 0.503, ether: 6, orientation: 2 },
      { x: 0.83, y: 0.506, ether: 3, orientation: 0 },
      { x: 0.996, y: 0.509, ether: 3, orientation: 3 },
    ],
  },

  rescue: {
    zones: 'leftRight',
    covers: [
      { x: 0.375, y: 0.245 },
      { x: 0.635, y: 0.747 },
    ],
    whirlwinds: [
      { x: 0.571, y: 0.123, ether: 1, orientation: 4 },
      { x: 0.567, y: 0.377, ether: 3, orientation: 0 },
      { x: 0.634, y: 0.495, ether: 3, orientation: 3 },
      { x: 0.373, y: 0.501, ether: 3, orientation: 0 },
      { x: 0.44, y: 0.621, ether: 3, orientation: 3 },
      { x: 0.436, y: 0.875, ether: 1, orientation: 1 },
    ],
  },

  bloodAndFlame: {
    zones: 'topBottom',
    covers: [
      // Верхнее Укрытие стоит на ряд выше пары верхних Вихрей. Иначе
      // ближайший свободный Гексон забирал Вихрь и пара распадалась по рядам.
      { x: 0.19, y: 0.23 },
      { x: 0.17, y: 0.82 },
      { x: 0.85, y: 0.622 },
    ],
    whirlwinds: [
      { x: 0.293, y: 0.373, ether: 3, orientation: 3 },
      { x: 0.701, y: 0.379, ether: 3, orientation: 1 },
      { x: 0.5, y: 0.499, ether: 3, orientation: 4 },
      { x: 0.703, y: 0.626, ether: 3, orientation: 0 },
    ],
  },

  cursedArtifact: {
    zones: 'leftRight',
    covers: [
      { x: 0.25, y: 0.49 },
      { x: 0.76, y: 0.49 },
    ],
    whirlwinds: [
      { x: 0.37, y: 0.25, ether: 3, orientation: 0 },
      { x: 0.57, y: 0.38, ether: 3, orientation: 0 },
      { x: 0.44, y: 0.62, ether: 3, orientation: 3 },
      { x: 0.63, y: 0.75, ether: 3, orientation: 3 },
    ],
  },

  otraaksHarvest: {
    zones: 'topBottom',
    covers: [
      { x: 0.72, y: 0.38 },
      { x: 0.3, y: 0.64 },
    ],
    whirlwinds: [
      { x: 0.43, y: 0.38, ether: 3, orientation: 4 },
      { x: 0.23, y: 0.5, ether: 6, orientation: 1 },
      { x: 0.62, y: 0.5, ether: 6, orientation: 4 },
      { x: 0.9, y: 0.5, ether: 6, orientation: 4 },
      { x: 0.56, y: 0.62, ether: 3, orientation: 1 },
    ],
  },

  wildHunt: {
    zones: 'topBottom',
    covers: [
      { x: 0.23, y: 0.25 },
      { x: 0.51, y: 0.51 },
      { x: 0.77, y: 0.75 },
    ],
    whirlwinds: [
      { x: 0.57, y: 0.38, ether: 3, orientation: 4 },
      { x: 0.71, y: 0.37, ether: 1, orientation: 0 },
      { x: 0.77, y: 0.5, ether: 3, orientation: 3 },
      { x: 0.22, y: 0.5, ether: 3, orientation: 4 },
      { x: 0.29, y: 0.61, ether: 3, orientation: 0 },
      { x: 0.43, y: 0.61, ether: 1, orientation: 2 },
    ],
  },

  ancientStones: {
    zones: 'topBottom',
    // По официальной схеме верхнее правое Укрытие стоит на Гексоне 17,-1;
    // прежняя точка 0.77/0.25 привязывалась к 14,0.
    covers: [
      { x: 0.835, y: 0.178 },
      { x: 0.3, y: 0.38 },
      { x: 0.5, y: 0.75 },
    ],
    whirlwinds: [
      { x: 0.57, y: 0.37, ether: 3, orientation: 3 },
      { x: 0.22, y: 0.5, ether: 6, orientation: 1 },
      { x: 0.84, y: 0.62, ether: 3, orientation: 5 },
    ],
  },

  exodus: {
    zones: 'leftRight',
    covers: [
      { x: 0.575, y: 0.365 },
      { x: 0.44, y: 0.64 },
    ],
    whirlwinds: [
      { x: 0.376, y: 0.252, ether: 3, orientation: 2 },
      { x: 0.63, y: 0.25, ether: 3, orientation: 5 },
      { x: 0.437, y: 0.877, ether: 3, orientation: 5 },
      { x: 0.566, y: 0.874, ether: 3, orientation: 0 },
    ],
  },

  godsHearUs: {
    zones: 'topBottom',
    covers: [
      // Верхнее левое Укрытие по схеме стоит на один Гексон левее.
      { x: 0.009, y: 0.163 },
      { x: 0.835, y: 0.36 },
      { x: 0.238, y: 0.77 },
    ],
    whirlwinds: [
      { x: 0.313, y: 0.375, ether: 3, orientation: 3 },
      // Левую пару Вихрей сдвигаем на Гексон влево, а крайний правый —
      // на Гексон вправо: по схеме между ними остаются разрывы.
      { x: 0.004, y: 0.491, ether: 2, orientation: 2 },
      { x: 0.17, y: 0.494, ether: 6, orientation: 1 },
      { x: 0.503, y: 0.498, ether: 2, orientation: 3 },
      { x: 0.63, y: 0.5, ether: 6, orientation: 1 },
      { x: 0.996, y: 0.509, ether: 2, orientation: 3 },
      { x: 0.699, y: 0.623, ether: 3, orientation: 0 },
    ],
  },

  embraceOfDeath: {
    zones: 'topBottom',
    // По официальной схеме: два Укрытия слева (верхнее и нижнее),
    // одно справа снизу; два Вихря по 4 Эфира — справа сверху и в центре.
    covers: [
      { x: 0.315, y: 0.35 },
      { x: 0.02, y: 0.51 },
      { x: 0.9, y: 0.66 },
    ],
    whirlwinds: [
      { x: 0.9, y: 0.35, ether: 4, orientation: 3 },
      { x: 0.56, y: 0.635, ether: 4, orientation: 0 },
    ],
  },

  source: {
    zones: 'leftRight',
    // По схеме со стрелками: верхнее Укрытие уходит в 14,-9,
    // нижнее — в 7,7.
    covers: [
      { x: 0.174, y: 0.166 },
      { x: 0.826, y: 0.834 },
    ],
    whirlwinds: [
      // Верхняя пара Вихрей стоит в верхнем ряду: 17,-8 и 18,-6.
      { x: 0.424, y: 0.006, ether: 2, orientation: 2 },
      { x: 0.589, y: 0.009, ether: 3, orientation: 1 },
      { x: 0.377, y: 0.506, ether: 3, orientation: 4 },
      { x: 0.501, y: 0.506, ether: 2, orientation: 0 },
      { x: 0.501, y: 0.755, ether: 3, orientation: 0 },
      { x: 0.566, y: 0.881, ether: 2, orientation: 4 },
    ],
  },

  domination: {
    zones: 'topBottom',
    // Официальная схема: на среднем ряду чередуются Вихрь, Маркер, Укрытие,
    // Маркер, Укрытие, Маркер, Укрытие — все семь Гексонов ряда заняты.
    covers: [
      { x: 0.3348, y: 0.497 },
      { x: 0.6652, y: 0.503 },
      { x: 0.9955, y: 0.5089 },
    ],
    whirlwinds: [
      { x: 0.0045, y: 0.4911, ether: 3, orientation: 4 },
      { x: 0.5848, y: 0.3373, ether: 3, orientation: 0 },
      { x: 0.4152, y: 0.6627, ether: 3, orientation: 2 },
    ],
  },

  sabotage: {
    zones: 'diagonal',
    covers: [
      { x: 0.494, y: 0.248 },
      { x: 0.818, y: 0.37 },
      { x: 0.563, y: 0.627 },
    ],
    whirlwinds: [
      { x: 0.835, y: 0.137, ether: 6, orientation: 3 },
      { x: 0.167, y: 0.87, ether: 6, orientation: 0 },
    ],
  },

  whirlwindHunter: {
    zones: 'topBottom',
    covers: [
      { x: 0.56, y: 0.362 },
      { x: 0.302, y: 0.605 },
      { x: 0.692, y: 0.614 },
    ],
    whirlwinds: [
      { x: 0.02, y: 0.499, ether: 3, orientation: 0 },
      { x: 0.5, y: 0.496, ether: 6, orientation: 1 },
      { x: 0.98, y: 0.496, ether: 3, orientation: 4 },
    ],
  },

  etherealMaelstrom: {
    zones: 'topBottom',
    covers: [
      { x: 0.306, y: 0.368 },
      { x: 0.682, y: 0.363 },
      { x: 0.505, y: 0.731 },
    ],
    whirlwinds: [{ x: 0.5, y: 0.495, ether: 20, orientation: 1 }],
  },

  etherPossession: {
    zones: 'topBottom',
    covers: [
      { x: 0.19, y: 0.37 },
      { x: 0.81, y: 0.37 },
      { x: 0.5, y: 0.72 },
    ],
    whirlwinds: [
      { x: 0.34, y: 0.3, ether: 3, orientation: 2 },
      { x: 0.66, y: 0.3, ether: 3, orientation: 4 },
      { x: 0.5, y: 0.62, ether: 3, orientation: 0 },
    ],
  },

  breakthrough: {
    zones: 'topBottom',
    covers: [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.5, y: 0.75 },
    ],
    whirlwinds: [
      { x: 0.18, y: 0.5, ether: 3, orientation: 0 },
      { x: 0.82, y: 0.5, ether: 3, orientation: 3 },
      { x: 0.5, y: 0.5, ether: 3, orientation: 1 },
    ],
  },

  etherWells: {
    zones: 'leftRight',
    covers: [
      { x: 0.35, y: 0.25 },
      { x: 0.65, y: 0.75 },
    ],
    whirlwinds: [
      { x: 0.2, y: 0.25, ether: 3, orientation: 0 },
      { x: 0.8, y: 0.25, ether: 3, orientation: 3 },
      { x: 0.5, y: 0.5, ether: 3, orientation: 1 },
    ],
  },

  portals: {
    zones: 'topBottom',
    covers: [
      { x: 0.2, y: 0.35 },
      { x: 0.8, y: 0.65 },
      { x: 0.5, y: 0.2 },
    ],
    whirlwinds: [
      { x: 0.32, y: 0.72, ether: 3, orientation: 2 },
      { x: 0.68, y: 0.28, ether: 3, orientation: 5 },
      { x: 0.5, y: 0.5, ether: 3, orientation: 1 },
    ],
  },
};

/**
 * Стартовые Маркеры Сценария. Позиции считаны с картинок схем; маркеры,
 * которые появляются по ходу сценария (например, Реликвия после Вихря),
 * здесь не указываются.
 */
export const SCENARIO_MARKERS: Partial<Record<ScenarioId, ScenarioMarkerPoint[]>> = {
  rescue: [
    { x: 0.504, y: 0.249, kind: 'prisoner', owner: null },
    { x: 0.504, y: 0.498, kind: 'prisoner', owner: null },
    { x: 0.504, y: 0.748, kind: 'prisoner', owner: null },
  ],
  cursedArtifact: [
    { x: 0.501, y: 0.501, kind: 'portable', owner: null },
  ],
  otraaksHarvest: [
    { x: 0.412, y: 0.269, kind: 'bound', owner: 'player1' },
    { x: 0.729, y: 0.285, kind: 'bound', owner: 'player1' },
    { x: 0.268, y: 0.711, kind: 'bound', owner: 'player2' },
    { x: 0.584, y: 0.729, kind: 'bound', owner: 'player2' },
  ],
  ancientStones: [
    { x: 0.088, y: 0.502, kind: 'portable', owner: null },
    { x: 0.361, y: 0.502, kind: 'portable', owner: null },
    { x: 0.637, y: 0.498, kind: 'portable', owner: null },
    // Четвёртый маркер стоит в правом краю среднего ряда (13,5), а не в 12,3.
    { x: 0.994, y: 0.508, kind: 'portable', owner: null },
  ],
  exodus: [
    { x: 0.373, y: 0.504, kind: 'prisoner', owner: null },
    { x: 0.501, y: 0.504, kind: 'prisoner', owner: null },
    { x: 0.626, y: 0.504, kind: 'prisoner', owner: null },
  ],
  embraceOfDeath: [{ x: 0.492, y: 0.505, kind: 'undead', owner: null }],
  source: [
    { x: 0.339, y: 0.169, kind: 'common', owner: null },
    { x: 0.670, y: 0.175, kind: 'common', owner: null },
    { x: 0.373, y: 0.757, kind: 'common', owner: null },
    { x: 0.628, y: 0.755, kind: 'common', owner: null },
  ],
  domination: [
    { x: 0.1696, y: 0.4941, kind: 'common', owner: null },
    { x: 0.5, y: 0.5, kind: 'common', owner: null },
    { x: 0.8304, y: 0.5059, kind: 'common', owner: null },
  ],
  sabotage: [
    { x: 0.298, y: 0.379, kind: 'common', owner: 'player1' },
    { x: 0.764, y: 0.26, kind: 'common', owner: 'player1' },
    { x: 0.233, y: 0.743, kind: 'common', owner: 'player2' },
    { x: 0.701, y: 0.622, kind: 'common', owner: 'player2' },
  ],
  etherWells: [
    { x: 0.25, y: 0.5, kind: 'common', owner: null, isWell: true },
    { x: 0.75, y: 0.5, kind: 'common', owner: null, isWell: true },
  ],
  portals: [
    { x: 0.2, y: 0.72, kind: 'common', owner: 'player1' },
    { x: 0.8, y: 0.28, kind: 'common', owner: 'player2' },
    {
      x: 0.38,
      y: 0.5,
      kind: 'common',
      owner: null,
      isPortal: true,
      portalPairId: 'torgvar',
    },
    {
      x: 0.62,
      y: 0.5,
      kind: 'common',
      owner: null,
      isPortal: true,
      portalPairId: 'torgvar',
    },
  ],
};
