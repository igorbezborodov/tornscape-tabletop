import type { ScenarioId } from './scenarios';

/** Ориентация двух Зон Расстановки на схеме сценария. */
export type ScenarioZoneAxis = 'topBottom' | 'leftRight' | 'diagonal';

export type ScenarioLayoutPoint = { x: number; y: number };

export type ScenarioWhirlwindPoint = ScenarioLayoutPoint & {
  /** Запас Эфира, указанный на схеме. */
  ether: number;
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
      { x: 0.43, y: 0.372, ether: 3 },
      { x: 0.225, y: 0.501, ether: 3 },
      { x: 0.771, y: 0.496, ether: 3 },
      { x: 0.709, y: 0.621, ether: 3 },
    ],
  },

  lostRelic: {
    zones: 'topBottom',
    covers: [
      { x: 0.704, y: 0.363 },
      { x: 0.299, y: 0.628 },
      { x: 0.533, y: 0.497 },
    ],
    whirlwinds: [
      { x: 0.102, y: 0.503, ether: 3 },
      { x: 0.235, y: 0.496, ether: 3 },
      { x: 0.368, y: 0.503, ether: 6 },
      { x: 0.634, y: 0.497, ether: 6 },
      { x: 0.769, y: 0.501, ether: 3 },
      { x: 0.903, y: 0.496, ether: 3 },
    ],
  },

  rescue: {
    zones: 'leftRight',
    covers: [
      { x: 0.375, y: 0.245 },
      { x: 0.635, y: 0.747 },
    ],
    whirlwinds: [
      { x: 0.571, y: 0.123, ether: 1 },
      { x: 0.567, y: 0.377, ether: 3 },
      { x: 0.634, y: 0.495, ether: 3 },
      { x: 0.373, y: 0.501, ether: 3 },
      { x: 0.44, y: 0.621, ether: 3 },
      { x: 0.436, y: 0.875, ether: 1 },
    ],
  },

  bloodAndFlame: {
    zones: 'topBottom',
    covers: [
      { x: 0.22, y: 0.245 },
      { x: 0.227, y: 0.744 },
      { x: 0.85, y: 0.622 },
    ],
    whirlwinds: [
      { x: 0.293, y: 0.373, ether: 3 },
      { x: 0.701, y: 0.379, ether: 3 },
      { x: 0.5, y: 0.499, ether: 3 },
      { x: 0.703, y: 0.626, ether: 3 },
    ],
  },

  cursedArtifact: {
    zones: 'leftRight',
    covers: [
      { x: 0.25, y: 0.49 },
      { x: 0.76, y: 0.49 },
    ],
    whirlwinds: [
      { x: 0.37, y: 0.25, ether: 3 },
      { x: 0.57, y: 0.38, ether: 3 },
      { x: 0.44, y: 0.62, ether: 3 },
      { x: 0.63, y: 0.75, ether: 3 },
    ],
  },

  otraaksHarvest: {
    zones: 'topBottom',
    covers: [
      { x: 0.72, y: 0.38 },
      { x: 0.3, y: 0.64 },
    ],
    whirlwinds: [
      { x: 0.43, y: 0.38, ether: 3 },
      { x: 0.23, y: 0.5, ether: 6 },
      { x: 0.62, y: 0.5, ether: 6 },
      { x: 0.9, y: 0.5, ether: 6 },
      { x: 0.56, y: 0.62, ether: 3 },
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
      { x: 0.57, y: 0.38, ether: 3 },
      { x: 0.71, y: 0.37, ether: 1 },
      { x: 0.77, y: 0.5, ether: 3 },
      { x: 0.22, y: 0.5, ether: 3 },
      { x: 0.29, y: 0.61, ether: 3 },
      { x: 0.43, y: 0.61, ether: 1 },
    ],
  },

  ancientStones: {
    zones: 'topBottom',
    covers: [
      { x: 0.77, y: 0.25 },
      { x: 0.3, y: 0.38 },
      { x: 0.5, y: 0.75 },
    ],
    whirlwinds: [
      { x: 0.57, y: 0.37, ether: 3 },
      { x: 0.22, y: 0.5, ether: 6 },
      { x: 0.84, y: 0.62, ether: 3 },
    ],
  },

  exodus: {
    zones: 'leftRight',
    covers: [
      { x: 0.575, y: 0.365 },
      { x: 0.44, y: 0.64 },
    ],
    whirlwinds: [
      { x: 0.376, y: 0.252, ether: 3 },
      { x: 0.63, y: 0.25, ether: 3 },
      { x: 0.437, y: 0.877, ether: 3 },
      { x: 0.566, y: 0.874, ether: 3 },
    ],
  },

  godsHearUs: {
    zones: 'topBottom',
    covers: [
      { x: 0.125, y: 0.235 },
      { x: 0.835, y: 0.36 },
      { x: 0.238, y: 0.77 },
    ],
    whirlwinds: [
      { x: 0.313, y: 0.375, ether: 3 },
      { x: 0.125, y: 0.502, ether: 2 },
      { x: 0.245, y: 0.5, ether: 6 },
      { x: 0.503, y: 0.498, ether: 2 },
      { x: 0.63, y: 0.5, ether: 6 },
      { x: 0.886, y: 0.502, ether: 2 },
      { x: 0.699, y: 0.623, ether: 3 },
    ],
  },

  embraceOfDeath: {
    zones: 'topBottom',
    covers: [
      { x: 0.3, y: 0.385 },
      { x: 0.1, y: 0.5 },
      { x: 0.83, y: 0.62 },
    ],
    whirlwinds: [
      { x: 0.825, y: 0.372, ether: 4 },
      { x: 0.565, y: 0.621, ether: 4 },
    ],
  },

  source: {
    zones: 'leftRight',
    covers: [
      { x: 0.26, y: 0.245 },
      { x: 0.77, y: 0.73 },
    ],
    whirlwinds: [
      { x: 0.438, y: 0.132, ether: 2 },
      { x: 0.568, y: 0.128, ether: 3 },
      { x: 0.377, y: 0.506, ether: 3 },
      { x: 0.501, y: 0.506, ether: 2 },
      { x: 0.501, y: 0.755, ether: 3 },
      { x: 0.566, y: 0.881, ether: 2 },
    ],
  },

  domination: {
    zones: 'topBottom',
    covers: [
      { x: 0.372, y: 0.497 },
      { x: 0.636, y: 0.512 },
      { x: 0.888, y: 0.494 },
    ],
    whirlwinds: [
      { x: 0.112, y: 0.496, ether: 3 },
      { x: 0.563, y: 0.375, ether: 3 },
      { x: 0.435, y: 0.624, ether: 3 },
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
      { x: 0.835, y: 0.137, ether: 6 },
      { x: 0.167, y: 0.87, ether: 6 },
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
      { x: 0.118, y: 0.499, ether: 3 },
      { x: 0.5, y: 0.496, ether: 6 },
      { x: 0.884, y: 0.496, ether: 3 },
    ],
  },

  etherealMaelstrom: {
    zones: 'topBottom',
    covers: [
      { x: 0.306, y: 0.368 },
      { x: 0.682, y: 0.363 },
      { x: 0.505, y: 0.731 },
    ],
    whirlwinds: [{ x: 0.5, y: 0.495, ether: 20 }],
  },
};
