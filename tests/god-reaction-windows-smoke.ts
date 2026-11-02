import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { useAgentConfigStore } from '../src/agent/configStore';
import type { GodCardInput } from '../src/types/game';

const store = useGameStore;
// Окна Карт Богов должны открываться и для бота: он сам решает, играть
// карту в начале/конце Активации противника или пропустить окно.
useAgentConfigStore.getState().setBot('player2', true, 1);
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
    health: 10, defenseDice: 0, moveStep: 3, size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const card = (slug: string, conditionText: string): GodCardInput => ({
  slug, name: slug, faithCost: 0, domains: [], tags: [], rarity: 'common',
  limit: 3, conditionText, effectText: '',
});

const reset = (hand: GodCardInput[]) => {
  store.setState(current => ({
    ...current,
    units: current.units.map(unit => ({
      ...unit, deployed: true, reserve: false, activated: false, hp: 10,
      stateMarkers: [], statuses: [], timeMarkers: 2,
    })),
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    godHand: { player1: [], player2: hand },
    godDiscard: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 3, otraaks: 3, rouna: 3, noktiis: 3 },
    },
    faithMarkers: { player1: 0, player2: 12 },
    godReactionWindow: null,
    godReactionSkipKey: null,
    pendingGodCard: null,
    godPriority: null,
    godStack: [],
    logs: [],
    matchFinished: false,
    ethereal: { ...current.ethereal, context: null, draws: [], copyActivation: null },
    pendingStep11: null,
    pendingAttack: null,
    pendingAttackStage: null,
    selectionStack: [],
  }));
};

// Начало Активации: у противника есть карта «в начале Активации врага».
reset([card('lightning', 'В начале Активации Вражеской Миниатюры.')]);
store.getState().beginActivation(p1.id);
let state = store.getState();
console.log('start window', state.godReactionWindow, state.godPriority);
if (state.godReactionWindow?.player !== 'player2' || state.godPriority !== 'player2') {
  throw new Error('Не открылось окно начала Активации для противника');
}
const startPrompt = promptFor(state);
if (
  startPrompt?.kind !== 'godCard' ||
  startPrompt.player !== 'player2' ||
  !startPrompt.options.some(option => option.id === 'pass')
) {
  throw new Error('Окно начала Активации не стало окном Карт Богов для противника');
}
if (
  !startPrompt.options.some(option => option.id === 'card:lightning')
) {
  throw new Error('Бот не получил свою карту в окне начала Активации');
}
store.getState().passGodReactionWindow();
if (store.getState().godReactionWindow) throw new Error('Окно начала не закрылось');

// Конец Активации: карта «в конце Активации врага».
reset([card('reconnaissance', 'В конце Активации Вражеской Миниатюры.')]);
store.getState().beginActivation(p1.id);
state = store.getState();
if (!state.activation) throw new Error('Активация не началась');
const activationUnit = state.units.find(unit => unit.id === p1.id)!;
store.setState({
  units: state.units.map(unit =>
    unit.id === activationUnit.id ? { ...unit, timeMarkers: 0 } : unit,
  ),
  godReactionWindow: null,
  godPriority: null,
});
store.getState().finishActivation();
state = store.getState();
console.log('end window', state.godReactionWindow, 'activation?', Boolean(state.activation));
if (state.godReactionWindow?.player !== 'player2' || !state.activation) {
  throw new Error('Не открылось окно конца Активации для противника');
}
const endPrompt = promptFor(state);
if (endPrompt?.kind !== 'godCard' || endPrompt.player !== 'player2') {
  throw new Error('Окно конца Активации не стало окном Карт Богов для противника');
}
store.getState().passGodReactionWindow();
state = store.getState();
console.log('after pass activation?', Boolean(state.activation), 'player', state.currentPlayer);
if (state.activation || state.godReactionWindow) {
  throw new Error('После пропуска окна Активация не завершилась');
}
console.log('OK god reaction windows');
