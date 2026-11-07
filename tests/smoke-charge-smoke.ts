import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import {
  hexesOfHexson,
  hexKey,
  hexsonDirectionIndex,
  hexsonNeighbors,
} from '../src/lib/hex';
import { bigMiniatureDefenseBonus } from '../src/lib/visibility';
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

const smokeAction = cardActionToTile({
  id: 'smoke-grenade',
  name: 'ДЫМОВАЯ ГРАНАТА',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: null,
  damageType: null,
  pool: { attack: 1, mastery: 0, agility: 1 },
  properties: ['Штурмовое', 'Дымовой заряд'],
  text: null,
} as never);
const wingsAction = cardActionToTile({
  id: 'wings-of-wind',
  name: 'КРЫЛЬЯ ВЕТРА',
  kind: 'action',
  timeCost: 1,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [],
  text: 'Уберите все маркеры Дымового Заряда и Ядовитого Облака с игрового поля.',
} as never);
if (!smokeAction.smokeCharge) {
  throw new Error('Дымовой заряд не распознан у атаки');
}
if (wingsAction.kind !== 'dispel' || !wingsAction.dispelClouds) {
  throw new Error('Крылья Ветра не распознаны как рассеивание');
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
const targetCenter = hexsonNeighbors(center).find(next =>
  centers.has(hexKey(next)),
)!;
const attacker: Unit = {
  ...attackerBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  equipment: [],
  attackTiles: [smokeAction],
  timeMarkers: 2,
  activated: false,
};
const target: Unit = {
  ...targetBase,
  position: targetCenter,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  equipment: [],
  defensePool: { defense: 0, agility: 0 },
  defenseBonus: 0,
  attackTiles: [],
  activated: false,
};
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : { ...unit, deployed: false, reserve: false },
  ),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: smokeAction.id,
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
let state = store.getState();
console.log('smoke pending', state.pendingSmokeCharge?.candidateHexes.length);
if (!state.pendingSmokeCharge) {
  throw new Error('Не открылся выбор Гексона для Дымового заряда');
}
const candidateKeys = state.pendingSmokeCharge.candidateHexes.map(hexKey);
if (new Set(candidateKeys).size !== candidateKeys.length) {
  throw new Error('В вариантах Дымового заряда повторяются Гексоны');
}
if (!candidateKeys.includes(hexKey(targetCenter))) {
  throw new Error('Гексон цели не попал в варианты Дымового заряда');
}
const clickedHex = hexesOfHexson(targetCenter).find(
  hex =>
    hexKey(hex) !== hexKey(targetCenter) &&
    state.grid.some(cell => hexKey(cell) === hexKey(hex)),
);
if (!clickedHex) {
  throw new Error('Не найден Гекс внутри Гексона цели');
}
// Клик по любому Гексу внутри Гексона ставит облако на весь Гексон.
store.getState().resolveSmokeCharge(clickedHex);
state = store.getState();
console.log('smoke charge', state.smokeCharges);
const attackEvent = state.battleJournal.events.find(
  event => event.type === 'attack',
);
if (
  !attackEvent ||
  attackEvent.actor?.id !== attacker.id ||
  attackEvent.target?.id !== target.id ||
  typeof attackEvent.data?.damage !== 'number'
) {
  throw new Error('Атака не попала в структурированный журнал');
}
if (state.smokeCharges.length !== 1) {
  throw new Error('Дымовой заряд не создан');
}
const smoke = state.smokeCharges[0]!;
if (hexKey(smoke.position) !== hexKey(targetCenter)) {
  throw new Error('Дымовой заряд не нормализован к центру Гексона');
}

// Повторная постановка в тот же Гексон не создаёт второй жетон: облако
// накрывает Гексон целиком, поэтому заряд в нём один.
const anotherHex = hexesOfHexson(targetCenter).find(
  hex =>
    hexKey(hex) !== hexKey(targetCenter) &&
    hexKey(hex) !== hexKey(clickedHex),
);
if (!anotherHex) {
  throw new Error('Не найден второй Гекс внутри Гексона цели');
}
store.setState(current => ({
  ...current,
  pendingSmokeCharge: {
    player: attacker.player,
    attackerId: attacker.id,
    candidateHexes: [targetCenter],
  },
}));
store.getState().resolveSmokeCharge(anotherHex);
state = store.getState();
if (state.smokeCharges.length !== 1) {
  throw new Error('В одном Гексоне оказалось несколько дымовых зарядов');
}
if (
  state.smokeCharges[0]!.id !== smoke.id ||
  hexKey(state.smokeCharges[0]!.position) !== hexKey(targetCenter)
) {
  throw new Error('Повторный заряд не заменил облако в Гексоне');
}

// Дым считается Укрывающим Ландшафтом для бонуса Больших миниатюр.
const smokeCover = hexsonNeighbors(center).find(next =>
  centers.has(hexKey(next)),
)!;
const smokeDirection = hexsonDirectionIndex(center, smokeCover);
const enemyHex = hexsonNeighbors(center).find(next => {
  if (!centers.has(hexKey(next))) return false;
  const direction = hexsonDirectionIndex(center, next);
  if (direction < 0) return false;
  const diff = Math.abs(smokeDirection - direction);
  return Math.min(diff, 6 - diff) <= 1;
})!;
const bigDefender = { ...attacker, position: center, size: 'big' as const };
const enemy = { ...target, position: enemyHex };
const defenseWithoutSmoke = bigMiniatureDefenseBonus(
  bigDefender,
  enemy,
  new Map(),
  centers,
);
const defenseWithSmoke = bigMiniatureDefenseBonus(
  bigDefender,
  enemy,
  new Map(),
  centers,
  new Set([hexKey(smokeCover)]),
);
if (defenseWithoutSmoke !== 0 || defenseWithSmoke !== 1) {
  throw new Error(
    `Дым не даёт Укрытие Большой миниатюре: ${defenseWithoutSmoke}/${defenseWithSmoke}`,
  );
}

// Крылья Ветра рассеивают и дым, и Ядовитое облако.
store.setState(current => ({
  ...current,
  units: current.units.map(unit =>
    unit.id === attacker.id
      ? { ...unit, attackTiles: [wingsAction], activated: false, timeMarkers: 2 }
      : unit,
  ),
  smokeCharges: [smoke],
  poisonClouds: [
    {
      id: 'poison-for-dispel',
      position: center,
      level: 1,
      owner: 'player1',
      createdTurn: 1,
    },
  ],
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
  activeUnitId: attacker.id,
  phase: 'activation',
  currentPlayer: 'player1',
  logs: [],
}));
store.getState().selectAction(wingsAction.id);
state = store.getState();
console.log(
  'dispel',
  state.smokeCharges.length,
  state.poisonClouds.length,
  state.logs[0]?.text,
);
if (state.smokeCharges.length !== 0 || state.poisonClouds.length !== 0) {
  throw new Error('Крылья Ветра не рассеяли облака');
}
if (!state.logs.some(entry => entry.text.includes('рассеяно дымовых зарядов — 1'))) {
  throw new Error('Нет записи о рассеивании');
}

// Начало Фазы V убирает дымовой заряд.
store.setState(current => ({
  ...current,
  phase: 'whirlwindMovement',
  whirlwindMovement: null,
  whirlwinds: [],
  smokeCharges: [smoke],
  poisonClouds: [],
  activation: null,
  activeUnitId: null,
}));
store.getState().startWhirlwindMovement();
if (store.getState().smokeCharges.length !== 0) {
  throw new Error('Дымовой заряд не убран в начале Фазы V');
}

console.log('OK smoke charge and dispel');
