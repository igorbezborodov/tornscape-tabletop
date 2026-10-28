import { create } from 'zustand';
import type { RosterBuildMode } from '../lib/rosterRules';
import type { PlayerId } from '../types/game';
import type {
  AgentDifficulty,
  AgentProfile,
  ControllerConfig,
} from './types';

export type AgentControllers = Record<PlayerId, ControllerConfig>;
export type RosterMode = RosterBuildMode;

const human: ControllerConfig = { kind: 'human' };
const initialControllers: AgentControllers = {
  player1: human,
  player2: human,
};

type AgentConfigState = {
  controllers: AgentControllers;
  rosterModes: Record<PlayerId, RosterMode>;
  setController: (player: PlayerId, controller: ControllerConfig) => void;
  /** Включить или выключить бота, сохранив выбранный сид. */
  setBot: (player: PlayerId, enabled: boolean, seed?: number) => void;
  setSeed: (player: PlayerId, seed: number) => void;
  setDifficulty: (player: PlayerId, difficulty: AgentDifficulty) => void;
  setProfile: (player: PlayerId, profile: AgentProfile) => void;
  setRosterMode: (player: PlayerId, mode: RosterMode) => void;
  resetControllers: () => void;
};

/**
 * Контроллеры игроков живут отдельно от состояния партии: это настройка
 * интерфейса и агента, а не правило игры. Экран сборки и наблюдатель читают
 * один и тот же стор.
 */
export const useAgentConfigStore = create<AgentConfigState>(set => ({
  controllers: initialControllers,
  rosterModes: { player1: 'manual', player2: 'manual' },
  setController: (player, controller) =>
    set(state => ({
      controllers: { ...state.controllers, [player]: controller },
    })),
  setBot: (player, enabled, seed = 1) =>
    set(state => ({
      controllers: {
        ...state.controllers,
        [player]: enabled
          ? {
              kind: 'bot',
              profile: 'balanced',
              difficulty: 'normal',
              seed,
            }
          : { kind: 'human' },
      },
    })),
  setSeed: (player, seed) =>
    set(state => {
      const controller = state.controllers[player];
      return {
        controllers: {
          ...state.controllers,
          [player]:
            controller.kind === 'bot'
              ? { ...controller, seed: Number.isFinite(seed) ? seed : 1 }
              : controller,
        },
      };
    }),
  setDifficulty: (player, difficulty) =>
    set(state => {
      const controller = state.controllers[player];
      return {
        controllers: {
          ...state.controllers,
          [player]:
            controller.kind === 'bot'
              ? { ...controller, difficulty }
              : controller,
        },
      };
    }),
  setProfile: (player, profile) =>
    set(state => {
      const controller = state.controllers[player];
      return {
        controllers: {
          ...state.controllers,
          [player]:
            controller.kind === 'bot'
              ? { ...controller, profile }
              : controller,
        },
      };
    }),
  setRosterMode: (player, mode) =>
    set(state => ({
      rosterModes: { ...state.rosterModes, [player]: mode },
    })),
  resetControllers: () =>
    set({
      controllers: initialControllers,
      rosterModes: { player1: 'manual', player2: 'manual' },
    }),
}));
