/**
 * Бот должен сам разыгрывать свои Карты Богов в начале Хода и в начале
 * Активации союзной миниатюры, а не ждать, пока человек разыграет карту.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { supportCardValue, supportTargetValue } from '../src/agent/tactics';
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

const wordOfWar: GodCardInput = {
  slug: 'word_of_war',
  name: 'Слово Войны',
  faithCost: 2,
  domains: ['torgvar'],
  tags: [],
  rarity: 'common',
  limit: 2,
  conditionText: 'В начале Хода до совершения Бросков Инициативы.',
  effectText: '',
};

const healing: GodCardInput = {
  slug: 'healing',
  name: 'Исцеление',
  faithCost: 3,
  domains: ['rouna'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации Союзной Миниатюры.',
  effectText: 'Восстановить все потерянные Жизни цели.',
};

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;

useGameStore.setState(state => ({
  ...state,
  units: state.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, deployed: true, reserve: false, hp: 5, maxHp: 10 }
      : unit.id === p2.id
        ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
        : unit,
  ),
  setupStage: 'complete',
  phase: 'startOfTurn',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [wordOfWar], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 4, otraaks: 0, rouna: 4, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 8, player2: 0 },
  pendingFaithChoices: [],
  selectionStack: [],
  godStack: [],
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  logs: [],
  matchFinished: false,
}));

const runner = new AgentRunner({
  controllers: {
    player1: {
      kind: 'bot',
      difficulty: 'normal',
      profile: 'balanced',
      seed: 5,
    },
    player2: { kind: 'human' },
  },
  maxSteps: 50,
});
const startTurn = runner.step();
if (
  !startTurn ||
  useGameStore.getState().pendingGodCard?.slug !== 'word_of_war'
) {
  throw new Error('Бот не разыграл карту в начале Хода');
}
useGameStore.getState().cancelGodCard();

// Та же логика для «В начале Активации Союзной Миниатюры».
useGameStore.setState(current => ({
  ...current,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [healing], player2: [] },
  godReactionWindow: null,
  godPriority: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  logs: [],
}));
useGameStore.getState().beginActivation(p1.id);
const ready = useGameStore.getState();
const activationStart = runner.step();
if (
  !activationStart ||
  useGameStore.getState().pendingGodCard?.slug !== 'healing'
) {
  throw new Error('Бот не разыграл карту в начале Активации союзника');
}
const recovery = { ...healing, slug: 'recovery', name: 'Восстановление' };
const wave = { ...healing, slug: 'wave_of_life', name: 'Волна жизни' };
const actor = ready.units.find(u => u.id === p1.id)!;
const full = { ...actor, id: 'full', hp: actor.maxHp };
if (supportTargetValue(ready, 'healing', full) !== 0 ||
    supportTargetValue(ready, 'healing', actor) <= 0 ||
    supportTargetValue(ready, 'accuracy', { ...actor, attackTiles: [] }) !== 0) {
  throw new Error('Переоценено бесполезное лечение или усиление стрельбы');
}
const group = { ...ready, units: [...ready.units, ...[1, 2, 3].map(i =>
  ({ ...actor, id: 'ally-' + i, hp: actor.maxHp - 1, isLeader: false }))] };
if (supportCardValue(group, 'player1', wave)! <= supportCardValue(group, 'player1', recovery)!) {
  throw new Error('Не учтено суммарное лечение нескольким союзникам');
}
// Доступная карта должна разыгрываться до обмена эфира на другую.
useGameStore.setState({ ...ready, crystals: { player1: 2, player2: 0 },
  godHand: { player1: [{ ...recovery, faithCost: 5 }, healing], player2: [] } });
const fresh = new AgentRunner({ controllers: {
  player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 5 },
  player2: { kind: 'human' },
} });
const play = fresh.step();
if (play?.command.type !== 'prepareGodCard' || play.command.slug !== 'healing' ||
    useGameStore.getState().crystals.player1 !== 2) {
  throw new Error('Бот обменял Эфир, хотя лечение уже доступно');
}
console.log('agent-proactive-god-card-smoke: ok');
