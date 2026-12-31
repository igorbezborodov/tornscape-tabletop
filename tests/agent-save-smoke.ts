import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';
import {
  GAME_SAVE_KEY,
  loadGameSave,
  restoreGameSave,
  saveGameNow,
} from '../src/lib/persistence';

const memory = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, String(value));
  },
  removeItem: key => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
  key: index => [...memory.keys()][index] ?? null,
  get length() {
    return memory.size;
  },
} as Storage;

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);
useGameStore.getState().hydrateGame(saved);

useAgentConfigStore.getState().resetControllers();
useAgentConfigStore.getState().setBot('player2', true, 42);
useAgentConfigStore.getState().setDifficulty('player2', 'hard');
useAgentConfigStore.getState().setProfile('player2', 'objective');

if (saveGameNow() === null || !memory.has(GAME_SAVE_KEY)) {
  throw new Error('Партия не сохранилась');
}

const raw = JSON.parse(memory.get(GAME_SAVE_KEY)!);
if (raw.agent?.controllers?.player2?.kind !== 'bot') {
  throw new Error('Сохранение не содержит контроллер бота');
}

useAgentConfigStore.getState().resetControllers();
const loaded = loadGameSave();
if (!loaded) throw new Error('Сохранение не загрузилось');
if (!restoreGameSave(loaded)) throw new Error('Сохранение не восстановилось');

const restored = useAgentConfigStore.getState().controllers.player2;
if (restored.kind !== 'bot') {
  throw new Error('После загрузки игрок 2 снова стал человеком');
}
if (restored.seed !== 42 || restored.difficulty !== 'hard' || restored.profile !== 'objective') {
  throw new Error(`Настройки бота не восстановились: ${JSON.stringify(restored)}`);
}
if ('rosterModes' in raw.agent) throw new Error('Сохранён устаревший режим автосборки');
raw.agent.rosterModes = { player1: 'fill', player2: 'auto' };
memory.set(GAME_SAVE_KEY, JSON.stringify(raw));
const legacy = loadGameSave();
if (legacy?.agent?.controllers.player2.kind !== 'bot' || 'rosterModes' in legacy.agent) {
  throw new Error('Старое сохранение должно восстановить только настройки игроков');
}

// Старое сохранение без блока agent: бот определяется по журналу решений.
const legacyState = {
  ...loaded.state,
  battleJournal: {
    ...(loaded.state.battleJournal as Record<string, unknown>),
    events: [{ type: 'agent_decision', data: { player: 'player2' } }],
  },
};
useAgentConfigStore.getState().resetControllers();
if (!restoreGameSave({ ...loaded, agent: undefined, state: legacyState })) {
  throw new Error('Старое сохранение не восстановилось');
}
if (useAgentConfigStore.getState().controllers.player2.kind !== 'bot') {
  throw new Error('Старое сохранение с ботом восстановило двух людей');
}

memory.clear();
console.log('OK: сохранение и загрузка восстанавливают контроллеры ботов');
