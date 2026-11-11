/**
 * Сохранение партии в localStorage.
 *
 * В снимок попадают все данные стора, кроме методов. Служебные контейнеры
 * (`terrain` — Map, `hexsonCenters` — Set) сериализуются с явными тегами:
 * обычный JSON превратил бы их в пустые объекты.
 */
import { useGameStore } from '../store/gameStore';
import {
  useAgentConfigStore,
  type AgentControllers,
  type RosterMode,
} from '../agent/configStore';
import { SCENARIOS, type ScenarioId } from './scenarios';
import {
  SETUP_STAGE_LABEL,
  TURN_PHASE_LABEL,
  type PlayerId,
  type SetupStage,
  type TurnPhase,
} from '../types/game';

export const GAME_SAVE_KEY = 'tornscape:save';
export const GAME_SAVE_VERSION = 1;

const MAP_TAG = '__tornscapeMap';
const SET_TAG = '__tornscapeSet';
const AUTO_SAVE_DELAY = 600;

type SerializedState = Record<string, unknown>;

export type SavedAgentConfig = {
  controllers: AgentControllers;
  rosterModes: Record<PlayerId, RosterMode>;
};

export type SavedGame = {
  version: number;
  savedAt: number;
  state: SerializedState;
  /** Настройки «человек/бот» на момент сохранения. */
  agent?: SavedAgentConfig;
};

export type SavedGameSummary = {
  scenario: ScenarioId;
  turn: number;
  phase: TurnPhase;
  setupStage: SetupStage;
  savedAt: number;
};

const serializeReplacer = (_key: string, value: unknown): unknown => {
  if (value instanceof Map) {
    return { [MAP_TAG]: [...value.entries()] };
  }
  if (value instanceof Set) {
    return { [SET_TAG]: [...value] };
  }
  return value;
};

const serializeReviver = (_key: string, value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record[MAP_TAG])) {
    return new Map(record[MAP_TAG] as Array<[unknown, unknown]>);
  }
  if (Array.isArray(record[SET_TAG])) {
    return new Set(record[SET_TAG] as unknown[]);
  }
  return value;
};

/** Только данные: методы стора не должны попадать в снимок и localStorage. */
const stateWithoutActions = (): SerializedState => {
  const state = useGameStore.getState() as unknown as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(state).filter(([, value]) => typeof value !== 'function'),
  );
};

const storageAvailable = (): boolean => {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
};

export const clearGameSave = (): void => {
  if (!storageAvailable()) return;
  try {
    localStorage.removeItem(GAME_SAVE_KEY);
  } catch {
    // Приватный режим/запрет storage не должен ломать партию.
  }
};

export const saveGameNow = (): number | null => {
  if (!storageAvailable()) return null;
  try {
    const state = stateWithoutActions();
    if (!Array.isArray(state.units) || state.units.length === 0) return null;

    const savedAt = Date.now();
    const agentConfig = useAgentConfigStore.getState();
    const snapshot: SavedGame = {
      version: GAME_SAVE_VERSION,
      savedAt,
      state,
      agent: {
        controllers: agentConfig.controllers,
        rosterModes: agentConfig.rosterModes,
      },
    };
    localStorage.setItem(GAME_SAVE_KEY, JSON.stringify(snapshot, serializeReplacer));
    return savedAt;
  } catch (error) {
    console.warn('Не удалось сохранить партию:', error);
    return null;
  }
};

export const loadGameSave = (): SavedGame | null => {
  if (!storageAvailable()) return null;
  try {
    const raw = localStorage.getItem(GAME_SAVE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw, serializeReviver) as Partial<SavedGame>;
    const state = parsed.state;
    const valid =
      parsed.version === GAME_SAVE_VERSION &&
      Boolean(state) &&
      typeof state?.scenario === 'string' &&
      state.scenario in SCENARIOS &&
      typeof state.setupStage === 'string' &&
      state.setupStage in SETUP_STAGE_LABEL &&
      typeof state.phase === 'string' &&
      state.phase in TURN_PHASE_LABEL &&
      typeof state.turn === 'number' &&
      Array.isArray(state.units) &&
      state.units.length > 0;

    if (!valid) {
      clearGameSave();
      return null;
    }

    return {
      version: GAME_SAVE_VERSION,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      state: state as SerializedState,
      agent:
        parsed.agent &&
        parsed.agent.controllers?.player1 &&
        parsed.agent.controllers?.player2 &&
        parsed.agent.rosterModes
          ? parsed.agent
          : undefined,
    };
  } catch (error) {
    console.warn('Не удалось прочитать сохранённую партию:', error);
    clearGameSave();
    return null;
  }
};

const inferAgentControllers = (state: SerializedState): PlayerId[] => {
  const journal = (state as { battleJournal?: { events?: unknown[] } })
    .battleJournal;
  const events = Array.isArray(journal?.events) ? journal.events : [];
  const players = new Set<PlayerId>();
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const record = event as {
      type?: unknown;
      data?: { player?: unknown };
    };
    const player = record.data?.player;
    if (
      record.type === 'agent_decision' &&
      (player === 'player1' || player === 'player2')
    ) {
      players.add(player);
    }
  }
  return [...players];
};

export const restoreGameSave = (saved: SavedGame): boolean => {
  try {
    // Контроллеры нужны уже при hydrateGame: от них зависит, сохранять ли
    // выбранную цель Карты Бога за человеком или отдать её боту.
    if (saved.agent) {
      useAgentConfigStore.setState({
        controllers: saved.agent.controllers,
        rosterModes: saved.agent.rosterModes,
      });
    } else {
      // Старые сохранения не содержали настройки контроллеров. Если в
      // журнале есть решения агента, восстанавливаем бота для этого игрока.
      const bots = inferAgentControllers(saved.state);
      if (bots.length > 0) {
        const controllers = {
          ...useAgentConfigStore.getState().controllers,
        };
        for (const player of bots) {
          controllers[player] = {
            kind: 'bot',
            profile: 'balanced',
            difficulty: 'normal',
            seed: 1,
          };
        }
        useAgentConfigStore.setState({ controllers });
      }
    }
    useGameStore.getState().hydrateGame(saved.state);
    return true;
  } catch (error) {
    console.warn('Не удалось восстановить сохранённую партию:', error);
    return false;
  }
};

export const savedGameSummary = (saved: SavedGame): SavedGameSummary => ({
  scenario: saved.state.scenario as ScenarioId,
  turn: typeof saved.state.turn === 'number' ? saved.state.turn : 1,
  phase: saved.state.phase as TurnPhase,
  setupStage: saved.state.setupStage as SetupStage,
  savedAt: saved.savedAt,
});

/**
 * Автосохранение: изменения стора пишутся с небольшой задержкой, а `pagehide`
 * сбрасывает отложенную запись перед закрытием/перезагрузкой вкладки.
 */
export const startAutoSave = (
  onSaved: (savedAt: number) => void,
): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const persist = () => {
    const savedAt = saveGameNow();
    if (savedAt !== null) onSaved(savedAt);
  };

  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      persist();
    }, AUTO_SAVE_DELAY);
  };

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    persist();
  };

  const unsubscribe = useGameStore.subscribe(schedule);
  window.addEventListener('pagehide', flush);

  // Партия могла быть создана до подписки (сразу после «Начать игру»).
  persist();

  return () => {
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
    window.removeEventListener('pagehide', flush);
  };
};
