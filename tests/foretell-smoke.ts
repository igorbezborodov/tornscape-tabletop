import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0`,
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const foretell = { slug: 'foretell', name: 'Предсказать', faithCost: 0, domains: [], tags: [], conditionText: 'В начале Активации Союзной Миниатюры.' };
const godA = { slug: 'healing', name: 'Исцеление', faithCost: 0, domains: [], tags: [] };
const godB = { slug: 'despair', name: 'Отчаяние', faithCost: 0, domains: [], tags: [] };
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: unit.id,
  activation: {
    unitId: unit.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: { q: 0, r: 0 },
  },
  ethereal: { ...emptyEtherealState(), deck: ['brazier', 'maze'] },
  godHand: { player1: [foretell], player2: [] },
  godDeck: { player1: [godA, godB], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
    player2: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
  },
  faithMarkers: { player1: 4, player2: 4 },
  pendingGodCard: null, selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('foretell');
if (!store.getState().pendingGodCard) throw new Error('Предсказать не подготовлена');
store.getState().playGodCard();
store.getState().passGodPriority();
store.getState().passGodPriority();
let state = store.getState();
console.log('foretell pending', state.pendingForetell);
if (!state.pendingForetell) throw new Error('Предсказать не показала верх колод');
store.getState().resolveForetell('both');
state = store.getState();
console.log(
  'foretell decks',
  state.godDeck.player1.map(card => card.name),
  state.ethereal.deck,
);
if (state.godDeck.player1[1]?.name !== godA.name) {
  throw new Error('Карта Богов не отправлена в низ колоды');
}
if (state.ethereal.deck[1] !== 'brazier') {
  throw new Error('Карта Эфирных Явлений не отправлена в низ колоды');
}
console.log('OK foretell');
