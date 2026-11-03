import type { MiniStatus, StateMarker } from '../types/game';

/**
 * Изображения для Маркеров Состояний и статусов Разгул/Голод.
 * Для «Разряжен» отдельной картинки нет — компоненты используют значок.
 */
export const STATE_MARKER_IMAGE: Partial<Record<StateMarker, string>> = {
  burning: '/status/burning.png',
  slowed: '/status/slowed.png',
  poisoned: '/status/poisoned.png',
  stunned: '/status/stunned.png',
  bleeding: '/status/bleeding.png',
  panic: '/status/panic.png',
};

export const MINI_STATUS_IMAGE: Partial<Record<MiniStatus, string>> = {
  rampage: '/status/rampage.png',
  hunger: '/status/hunger.png',
};
