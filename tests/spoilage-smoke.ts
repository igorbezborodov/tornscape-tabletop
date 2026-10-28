import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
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
const spoilage = { slug: 'spoilage', name: 'Порча', faithCost: 0, domains: [], tags: [] };
const enemyA = { slug: 'healing', name: 'Исцеление', faithCost: 0, domains: [], tags: [] };
const enemyB = { slug: 'despair', name: 'Отчаяние', faithCost: 0, domains: [], tags: [] };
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
  godHand: { player1: [spoilage], player2: [enemyA, enemyB] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
    player2: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
  },
  faithMarkers: { player1: 4, player2: 4 },
  pendingGodCard: null, selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('spoilage');
if (!store.getState().pendingGodCard) throw new Error('Порча не подготовлена');
store.getState().playGodCard();
store.getState().passGodPriority();
store.getState().passGodPriority();
let state = store.getState();
console.log('spoilage pending', state.pendingSpoilage);
if (!state.pendingSpoilage) throw new Error('Порча не показала руку противника');
if (state.pendingSpoilage.cards.length !== 2) {
  throw new Error('Порча показала не все карты');
}
store.getState().resolveSpoilage(1);
state = store.getState();
console.log(
  'spoilage result',
  state.godHand.player2.map(card => card.name),
  state.godDiscard.player2.map(card => card.name),
);
if (state.pendingSpoilage) throw new Error('Порча не завершилась');
if (state.godHand.player2.length !== 1 || state.godHand.player2[0].name !== enemyA.name) {
  throw new Error('Из руки сброшена не та карта');
}
if (state.godDiscard.player2.length !== 1 || state.godDiscard.player2[0].name !== enemyB.name) {
  throw new Error('Сброшенная карта не попала в сброс');
}
if (!state.logs.some(entry => entry.text.includes('Порча') && entry.text.includes(enemyB.name))) {
  throw new Error('Порча не записала результат в лог');
}
console.log('OK spoilage');
