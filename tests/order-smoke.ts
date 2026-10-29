import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import type { ActionTile } from '../src/types/game';

const store = useGameStore;
const selection = (tag: string) => {
  const s = createEmptySelection(300);
  s.units.push({ unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 100, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`, health: 10, defenseDice: 0, moveStep: 3, size: 'infantry' });
  s.units.push({ unitId: `${tag}-1`, slug: `${tag}-1`, name: `Воин ${tag}`, points: 60, limit: 1, weight: 1, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o2-${tag}`, health: 10, defenseDice: 0, moveStep: 3, size: 'infantry' });
  s.heroName = `Лидер ${tag}`;
  return s;
};
store.getState().startGameWithRosters(expandUnitsForBattle(selection('p1')), expandUnitsForBattle(selection('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const commander = base.units.find(u => u.player === 'player1')!;
const ally = base.units.filter(u => u.player === 'player1')[1]!;
const tile: ActionTile = {
  id: 'order-test', name: 'ПРИКАЗ', kind: 'special', timeCost: 1, range: 2,
  description: 'Реактивация Пехотного Союзника Стоимость Веры: 5',
};
store.setState(current => ({
  ...current,
  units: current.units.map(u => u.id === commander.id ? { ...u, position: { q: 9, r: 0 }, attackTiles: [tile], deployed: true, reserve: false, activated: false, timeMarkers: 2, abilities: [], keywords: ['Живой'], faithDomains: ['noktiis'] } : u.id === ally.id ? { ...u, position: { q: 9, r: 2 }, deployed: true, reserve: false, activated: true, hp: 6, maxHp: 10, timeMarkers: 0 } : { ...u, deployed: false, reserve: false }),
  terrain: new Map(), whirlwinds: [], poisonClouds: [], smokeCharges: [], scenarioMarkers: [],
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1', activeUnitId: commander.id,
  activation: { unitId: commander.id, owner: 'player1', controller: 'player1', usage: { actionIds: [], attackUsed: false, timeSpent: 0 }, selectedActionId: null, reachable: [], targetIds: [], selectedTargetId: null, hazardsTriggered: [], counterOptions: [], pendingCounters: [] },
  faithByDomain: { player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 5 }, player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 } },
  faithMarkers: { player1: 5, player2: 0 },
  pendingAbilityChoice: null, pendingReactivation: null, selectionStack: [],
  ethereal: emptyEtherealState(), logs: [], matchFinished: false,
}));
store.getState().selectAction(tile.id);
const choice = store.getState().pendingAbilityChoice;
console.log('choice', choice?.options.map(o => o.label));
if (!choice || !choice.options.some(o => o.id === ally.id)) {
  throw new Error('ПРИКАЗ не открыл выбор пехотного союзника');
}
store.getState().resolveAbilityChoice(ally.id);
const state = store.getState();
console.log('pending reactivation', state.pendingReactivation, 'faith', state.faithByDomain.player1.noktiis);
if (state.pendingReactivation?.unitId !== ally.id) {
  throw new Error('ПРИКАЗ не поставил союзника в очередь реактивации');
}
if (state.faithByDomain.player1.noktiis !== 0) {
  throw new Error('ПРИКАЗ не списал 5 Веры Ноктииса');
}
console.log('OK order reactivates infantry ally');
