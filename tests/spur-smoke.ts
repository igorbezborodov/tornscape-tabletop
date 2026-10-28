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
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const plainHex = base.grid.find(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const otherHex = [...base.grid].reverse().find(
  hex =>
    hexKey(hex) !== (plainHex ? hexKey(plainHex) : '') &&
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (!plainHex || !otherHex) throw new Error('Не найдены равнинные гексы');
const spur = {
  slug: 'spur',
  name: 'Подстегнуть',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В конце Активации Союзной Миниатюры, не являющейся Персонажем.',
  effectText:
    'Совершите бросок 4. Миниатюра, в конце активации которой сыграна карта, получает 1 Урон за каждый успех на брошенных кубиках, после чего Реактивируется.',
};
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: unit.id,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: item.id === unit.id ? 10 : item.hp,
    maxHp: item.id === unit.id ? 10 : item.maxHp,
    position:
      item.id === unit.id ? plainHex : item.id === enemy.id ? otherHex : item.position,
  })),
  activation: {
    unitId: unit.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: plainHex,
  },
  godHand: { player1: [spur], player2: [] },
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
store.getState().prepareGodCard('spur');
if (!store.getState().pendingGodCard) throw new Error('Подстегнуть не подготовлена');
const random = Math.random;
Math.random = () => 0.1;
try {
  store.getState().playGodCard(unit.id);
} finally {
  Math.random = random;
}
let state = store.getState();
console.log('after spur', state.pendingEtherealReactivation, state.units.find(item => item.id === unit.id)?.hp);
if (state.pendingEtherealReactivation !== unit.id) {
  throw new Error('Подстегнуть не отложила реактивацию до конца Активации');
}
const damaged = state.units.find(item => item.id === unit.id)!;
if (damaged.hp !== 6) {
  throw new Error(`Подстегнуть нанесла неверный урон: ${damaged.hp} вместо 6`);
}
if (!state.logs.some(entry => entry.text.includes('успехов 4'))) {
  throw new Error('Подстегнуть не записала результат броска');
}
store.getState().finishActivation();
state = store.getState();
const reactivatedUnit = state.units.find(item => item.id === unit.id)!;
console.log(
  'reactivated',
  state.activation?.unitId,
  reactivatedUnit.timeMarkers,
  state.phase,
  state.currentPlayer,
);
if (!state.activation || state.activation.unitId !== unit.id) {
  throw new Error('Реактивация после Подстегнуть не началась');
}
if (reactivatedUnit.timeMarkers !== 1) {
  throw new Error(
    `Реактивация началась не с 1 Маркером Времени: ${reactivatedUnit.timeMarkers}`,
  );
}
if (state.currentPlayer !== 'player1' || state.phase !== 'activation') {
  throw new Error('После Подстегнуть очередь Активации неверна');
}
console.log('OK spur');
