import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexesOfHexson, hexKey, hexsonNeighbors } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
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

const parsedCloud = cardActionToTile({
  id: 'stormtrooper-poison-cloud',
  name: 'ВЫСТРЕЛ «ГУБИТЕЛЯ»',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: null,
  damageType: 'poison',
  pool: { attack: 2, mastery: 0, agility: 1 },
  properties: ['Ядовитое облако: Ур. 2', 'Штурмовое'],
  text: null,
} as never);
if (parsedCloud.poisonCloud !== 2) {
  throw new Error('Ядовитое облако Ур. 2 не распознано');
}

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const centers = base.hexsonCenters;
const center = [...centers]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    hexsonNeighbors(hex).some(next => centers.has(hexKey(next))),
  )!;
const attackerCenter = hexsonNeighbors(center).find(next =>
  centers.has(hexKey(next)),
)!;
const otherHex = hexesOfHexson(center).find(
  hex => hexKey(hex) !== hexKey(center),
)!;

const cloudAttack: ActionTile = {
  id: 'test-poison-cloud',
  name: 'Ядовитый выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  damageType: 'poison',
  pool: { attack: 3, mastery: 0, agility: 0 },
  poisonCloud: 2,
};
const attacker: Unit = {
  ...attackerBase,
  position: attackerCenter,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  keywords: [],
  abilities: [],
  attackTiles: [cloudAttack],
  timeMarkers: 2,
  activated: false,
};
const target: Unit = {
  ...targetBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  keywords: ['Живой'],
  abilities: [],
  defensePool: { defense: 0, agility: 0 },
  defenseBonus: 0,
  attackTiles: [],
  activated: false,
};
const other: Unit = {
  ...target,
  id: 'other-poison-target',
  name: 'Второй в Гексоне',
  position: otherHex,
};
// «Ядовитое облако» действует только на миниатюры с ключом «Живой».
const machineHex = hexesOfHexson(center).find(
  hex => hexKey(hex) !== hexKey(center) && hexKey(hex) !== hexKey(otherHex),
)!;
const machine: Unit = {
  ...target,
  id: 'machine-poison-target',
  name: 'Машина в Гексоне',
  position: machineHex,
  keywords: ['Машина'],
};
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : { ...unit, deployed: false, reserve: false },
  ).concat(other, machine),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: cloudAttack.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  pendingAttackStage: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  ethereal: emptyEtherealState(),
  logs: [],
  matchFinished: false,
});

const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().confirmAttack(target.id, { skipReactions: true });
  for (
    let step = 0;
    step < 12 && store.getState().pendingAttackStage;
    step += 1
  ) {
    store.getState().continueAttack(true);
  }
} finally {
  Math.random = originalRandom;
}
const state = store.getState();
const targetNow = state.units.find(unit => unit.id === target.id)!;
const otherNow = state.units.find(unit => unit.id === other.id)!;
console.log(
  'poison cloud',
  state.poisonClouds,
  targetNow.hp,
  targetNow.stateMarkers,
  otherNow.hp,
  otherNow.stateMarkers,
);
if (state.poisonClouds.length !== 1) {
  throw new Error('Маркер Ядовитого Облака не создан');
}
const cloud = state.poisonClouds[0]!;
if (hexKey(cloud.position) !== hexKey(center) || cloud.level !== 2) {
  throw new Error('Облако создано не в Гексоне цели или неверного уровня');
}
if (targetNow.hp >= 10 || otherNow.hp >= 10) {
  throw new Error('Облако не нанесло урон всем миниатюрам в Гексоне');
}
if (!targetNow.stateMarkers.includes('poisoned') || !otherNow.stateMarkers.includes('poisoned')) {
  throw new Error('Облако не наложило Отравление на всех в Гексоне');
}
const machineNow = state.units.find(unit => unit.id === machine.id)!;
if (machineNow.hp !== 10 || machineNow.stateMarkers.length > 0) {
  throw new Error('Ядовитое облако задело Машину без ключа «Живой»');
}

// Начало Активации в облаке даёт Отравление; Вихрь на это не влияет.
store.setState(current => ({
  ...current,
  units: current.units.map(unit =>
    unit.id === target.id
      ? { ...unit, position: center, stateMarkers: [], activated: false, timeMarkers: 2 }
      : unit.id === attacker.id
        ? { ...unit, position: attackerCenter, activated: false, timeMarkers: 2 }
        : unit,
  ),
  whirlwinds: [createWhirlwind(center, { domain: 'torgvar' })],
  ethereal: { ...emptyEtherealState(), deck: [], unreturned: [] },
  activation: null,
  activeUnitId: null,
  currentPlayer: 'player2',
  logs: [],
}));
store.getState().beginActivation(target.id);
const afterStartState = store.getState();
const afterStart = afterStartState.units.find(unit => unit.id === target.id)!;
if (!afterStart.stateMarkers.includes('poisoned')) {
  throw new Error('Начало Активации в Ядовитом Облаке не дало Отравление');
}
if (afterStartState.poisonClouds.length !== 1) {
  throw new Error('Вихрь ошибочно убрал или изменил Ядовитое Облако');
}

// Начало Фазы V убирает облака.
store.setState(current => ({
  ...current,
  phase: 'whirlwindMovement',
  whirlwindMovement: null,
  whirlwinds: [],
  poisonClouds: [cloud],
  activation: null,
  activeUnitId: null,
}));
store.getState().startWhirlwindMovement();
const afterPhaseV = store.getState();
if (afterPhaseV.poisonClouds.length !== 0) {
  throw new Error('Ядовитые Облака не убраны в начале Фазы V');
}

console.log('OK poison cloud marker and rules');
