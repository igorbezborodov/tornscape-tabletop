import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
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
const unitBase = base.units.find(unit => unit.player === 'player1')!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const unit: Unit = {
  ...unitBase,
  position: center,
  size: 'infantry',
  deployed: false,
  reserve: false,
  flankReady: false,
  hp: 15,
  maxHp: 15,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [{ name: 'АТАКА С ФЛАНГА', text: '' }],
  attackTiles: [],
  equipment: [],
};
const enemy: Unit = {
  ...enemyBase,
  position: center,
  size: 'infantry',
  deployed: false,
  reserve: false,
  flankReady: false,
  hp: 15,
  maxHp: 15,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  attackTiles: [],
  equipment: [],
};
store.setState({
  units: base.units.map(item => {
    if (item.id === unit.id) return unit;
    if (item.id === enemy.id) return enemy;
    return { ...item, deployed: false, reserve: false, flankReady: false, hp: 1 };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  phase: 'startOfTurn',
  activeUnitId: null,
  activation: null,
  ethereal: emptyEtherealState(),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
store.getState().deployToFlank(unit.id);
let state = store.getState();
let current = state.units.find(item => item.id === unit.id)!;
console.log('flank setup', current.flankReady, current.deployed);
if (!current.flankReady || current.deployed) {
  throw new Error('Атака с Фланга не отложила миниатюру');
}

store.setState({
  setupStage: 'complete',
  phase: 'endOfTurn',
  turn: 1,
  deployingPlayer: null,
  selectionStack: [],
});
store.getState().openFlankEntry(unit.id);
state = store.getState();
const request = state.selectionStack.at(-1);
console.log('flank options', request?.options.length, request?.payload?.purpose);
if (
  request?.payload?.purpose !== 'flankEntry' ||
  !request.options.length
) {
  throw new Error('Атака с Фланга не предложила Гексы на краю поля');
}
const [q, r] = request.options[0]!.id.split(',').map(Number);
store.getState().placeFlankUnit({ q, r });
state = store.getState();
current = state.units.find(item => item.id === unit.id)!;
console.log(
  'flank placed',
  current.position,
  current.deployed,
  current.flankReady,
  current.flankEntryTurn,
);
if (
  !current.deployed ||
  current.flankReady ||
  current.flankEntryTurn !== state.turn
) {
  throw new Error('Миниатюра не вышла с фланга');
}

// «Спланированная Засада» доступна только на следующий Ход.
const planned = {
  slug: 'planned_ambush',
  name: 'Спланированная Засада',
  points: 3,
  discarded: false,
};
const withAmbush: Unit = {
  ...current,
  equipment: [planned],
};
store.setState({
  units: state.units.map(item =>
    item.id === unit.id ? withAmbush : item,
  ),
  phase: 'initiative',
  turn: 2,
  currentPlayer: 'player1',
  selectionStack: [],
  logs: [],
});
store.getState().discardEquipment(unit.id, 'planned_ambush');
state = store.getState();
current = state.units.find(item => item.id === unit.id)!;
console.log('planned ambush', current.equipment?.[0]?.discarded, state.logs[0]?.text);
if (!current.equipment?.[0]?.discarded) {
  throw new Error('Спланированная Засада не сработала после флангового выхода в прошлом Ходу');
}

const noFlank = {
  ...current,
  equipment: [planned],
  flankEntryTurn: undefined,
};
store.setState({
  units: state.units.map(item => item.id === unit.id ? noFlank : item),
  phase: 'initiative',
  turn: 3,
  selectionStack: [],
  logs: [],
});
store.getState().discardEquipment(unit.id, 'planned_ambush');
state = store.getState();
current = state.units.find(item => item.id === unit.id)!;
console.log('planned ambush blocked', current.equipment?.[0]?.discarded);
if (current.equipment?.[0]?.discarded) {
  throw new Error('Спланированная Засада сработала без флангового выхода');
}

console.log('OK flank attack');
