/**
 * Кристаллы Эфира можно в любой момент обменять 1:1 на Маркеры Веры любого
 * домена. Бот делает это только под конкретную доступную Карту Бога.
 */
import { readFileSync } from 'node:fs';
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';
import { AgentRunner } from '../src/agent/runner';
import type { GodCardInput } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['otraaks'],
  tags: ['Отраакс'],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушен. Провести Атаку: 1 1',
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;

store.setState(state => ({
  ...state,
  units: state.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: {
    player1: [{ ...lightning, conditionText: '' }],
    player2: [],
  },
  godStack: [],
  godReactionWindow: null,
  godPriority: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 0 },
  crystals: { player1: 3, player2: 0 },
  logs: [],
  matchFinished: false,
}));

const before = store.getState().godCardStatus('lightning');
if (
  before.allowed ||
  !before.reason?.includes('Можно обменять 2 Эфира')
) {
  throw new Error(`Нет подсказки об обмене Эфира: ${before.reason}`);
}
if (!store.getState().convertEtherToFaith('player1', 'otraaks', 2)) {
  throw new Error('Обмен Эфира на Веру не выполнился');
}
let state = store.getState();
if (
  state.crystals.player1 !== 1 ||
  state.faithByDomain.player1.otraaks !== 2 ||
  state.faithMarkers.player1 !== 2
) {
  throw new Error(
    `Неверный результат обмена: ${JSON.stringify({
      crystals: state.crystals.player1,
      faith: state.faithByDomain.player1,
      total: state.faithMarkers.player1,
    })}`,
  );
}
if (!store.getState().godCardStatus('lightning').allowed) {
  throw new Error('После обмена Карта Бога всё ещё недоступна');
}
if (store.getState().convertEtherToFaith('player1', 'rouna', 2)) {
  throw new Error('Обмен прошёл без достаточного количества Эфира');
}
if (!store.getState().convertEtherToFaith('player1', 'rouna', 1)) {
  throw new Error('Не удалось обменять последний Эфир в другой домен');
}
if (
  store.getState().faithByDomain.player1.rouna !== 1 ||
  store.getState().crystals.player1 !== 0
) {
  throw new Error('Обмен в другой домен выполнен неверно');
}

// Бот сам обменивает Эфир, чтобы сыграть доступную Карту Бога в окне.
store.getState().resetGame();
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('b1')),
  expandUnitsForBattle(build('b2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const botBase = store.getState();
const botP1 = botBase.units.find(unit => unit.player === 'player1')!;
const botP2 = botBase.units.find(unit => unit.player === 'player2')!;
useAgentConfigStore.getState().resetControllers();
store.setState(current => ({
  ...current,
  units: current.units.map(unit =>
    unit.id === botP1.id
      ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
      : unit.id === botP2.id
        ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
        : unit,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [lightning] },
  godStack: [],
  godReactionWindow: null,
  godPriority: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 0 },
  crystals: { player1: 0, player2: 3 },
  logs: [],
  matchFinished: false,
}));
store.getState().beginActivation(botP1.id);
state = store.getState();
if (state.godReactionWindow?.player !== 'player2') {
  throw new Error('Окно для бота не открылось: карта недоступна без Эфира');
}
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'human' },
    player2: {
      kind: 'bot',
      difficulty: 'normal',
      profile: 'balanced',
      seed: 4,
    },
  },
  maxSteps: 30,
  reactions: false,
});
const conversion = runner.step();
if (!conversion) throw new Error('Бот не принял решение об обмене Эфира');
state = store.getState();
if (
  state.crystals.player2 !== 1 ||
  state.faithByDomain.player2.otraaks !== 2
) {
  throw new Error(
    `Бот не обменял Эфир: ${JSON.stringify({
      crystals: state.crystals.player2,
      faith: state.faithByDomain.player2,
    })}`,
  );
}
const play = runner.step();
if (!play || store.getState().pendingGodCard?.slug !== 'lightning') {
  throw new Error('Бот не подготовил Карту Бога после обмена Эфира');
}

// Старые сохранения с ошибочным отдельным ресурсом «чёрные кристаллы»
// переносят его в Веру Ноктииса, а не теряют при загрузке.
const legacySnapshot = JSON.parse(
  readFileSync('tests/fixtures/lightning-faith-2.json', 'utf8'),
).state as Record<string, unknown>;
legacySnapshot.blackCrystals = { player1: 1, player2: 0 };
store.getState().hydrateGame(legacySnapshot);
const migrated = store.getState();
if (
  migrated.faithByDomain.player1.noktiis !== 1 ||
  migrated.faithMarkers.player1 !== 3 ||
  'blackCrystals' in migrated
) {
  throw new Error(
    `Старые чёрные кристаллы не перенесены в Веру Ноктииса: ${JSON.stringify({
      noktiis: migrated.faithByDomain.player1.noktiis,
      markers: migrated.faithMarkers.player1,
      black: 'blackCrystals' in migrated,
    })}`,
  );
}

console.log('ether-to-faith-smoke: ok');
