import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'flame' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const flameKey = [...base.terrain.entries()].find(
  ([, terrain]) => terrain.type === 'flame',
)?.[0];
if (!flameKey) throw new Error('Пламенная Земля не расставлена');
const [q, r] = flameKey.split(',').map(Number);
const rift = {
  slug: 'rift', name: 'Разлом', faithCost: 0, domains: [], tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText: 'Уничтожить Элемент Ландшафта.',
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: active.id,
  units: base.units.map(unit => ({ ...unit, deployed: true })),
  activation: {
    unitId: active.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: active.position,
  },
  godHand: { player1: [rift], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
  },
  faithMarkers: { player1: 5, player2: 5 },
  pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
  selectionStack: [], logs: [], matchFinished: false,
});
store.getState().prepareGodCard('rift');
store.getState().playGodCard();
const request = store.getState().selectionStack[store.getState().selectionStack.length - 1];
if (!request || request.payload?.purpose !== 'godHex') {
  throw new Error('Разлом не открыл выбор');
}
if (request.options.some(option => option.id === flameKey)) {
  throw new Error('Опасный Ландшафт предложен целью Разлома');
}
store.getState().chooseGodHex({ q, r });
if (!store.getState().terrain.has(flameKey)) {
  throw new Error('Опасный Ландшафт был уничтожен');
}
console.log('OK hazard is indestructible');
