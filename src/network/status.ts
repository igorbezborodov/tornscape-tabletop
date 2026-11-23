import { create } from 'zustand';
import type { PlayerId } from '../types/game';

export type NetworkUiStatus = 'idle' | 'connecting' | 'joined' | 'error';

type NetworkUiState = {
  status: NetworkUiStatus;
  seat: PlayerId | null;
  phase: 'lobby' | 'game' | null;
};

/**
 * Крошечный стор для панелей, которым нужен только факт сетевой партии и
 * сторона зрителя. Тяжёлый транспортный клиент остаётся в ленивом чанке.
 */
export const useNetworkUi = create<NetworkUiState>(() => ({
  status: 'idle',
  seat: null,
  phase: null,
}));

export const setNetworkUi = (patch: Partial<NetworkUiState>): void => {
  useNetworkUi.setState(patch);
};
