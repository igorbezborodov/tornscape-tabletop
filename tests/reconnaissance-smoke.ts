import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`, slug: `${tag}-${index}`, name: `Боец ${tag}-${index}`, points: 100,
      limit: 2, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
      cardBackImageUrl: null, requires: [], quantity: 2, optionId: `o-${tag}-${index}`,
    });
  }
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
const enemyUnits = base.units.filter(item => item.player === 'player2');
if (enemyUnits.length < 2) throw new Error('Нужны две миниатюры игрока 2');
const enemy = enemyUnits[0];
const enemyNext = enemyUnits[1];
const reconnaissance = { slug: 'reconnaissance', name: 'Разведка', faithCost: 0, domains: [], tags: [] };
const reaction = { slug: 'healing', name: 'Исцеление', faithCost: 0, domains: [], tags: [] };
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player2',
  activeUnitId: enemy.id,
  activation: {
    unitId: enemy.id, owner: 'player2', controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: enemy.position,
  },
  godHand: { player1: [reconnaissance], player2: [reaction] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
    player2: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
  },
  faithMarkers: { player1: 4, player2: 4 },
  units: base.units.map(unit => ({ ...unit, deployed: true, reserve: false })),
  terrain: new Map(),
  whirlwinds: [],
  pendingGodCard: null, resolvingGodCardPlayer: null, godPriority: 'player1',
  selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('reconnaissance');
if (!store.getState().pendingGodCard) throw new Error('Разведка не подготовлена');
store.getState().playGodCard();
store.getState().passGodPriority();
store.getState().passGodPriority();
let state = store.getState();
if (!state.logs.some(entry => entry.text.includes('рука оппонента') && entry.text.includes('Исцеление'))) {
  throw new Error('Разведка не показала руку оппонента');
}
store.getState().finishActivation();
state = store.getState();
console.log('after reconnaissance', state.currentPlayer, state.phase, state.activation);
if (state.phase !== 'activation') throw new Error('Активация завершилась неправильно');
if (state.currentPlayer !== 'player2') {
  throw new Error('Разведка не вернула очередь оппоненту');
}
if (state.activation) throw new Error('Новая активация не должна начинаться автоматически');
store.setState({
  activeUnitId: enemyNext.id,
  activation: {
    unitId: enemyNext.id, owner: 'player2', controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: enemyNext.position,
  },
});
store.getState().finishActivation();
state = store.getState();
console.log('after next activation', state.currentPlayer, state.phase);
if (state.currentPlayer !== 'player1') {
  throw new Error('После Разведки обычная очередь не восстановилась');
}
console.log('OK reconnaissance');
