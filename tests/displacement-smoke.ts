/**
 * «Смещение: 1 Гекс»: после успешной атаки цель выбирает Гекс.
 * Окно выбора подсвечивается через selectionStack, а не завершает атаку сразу.
 */
import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const parsedGust = cardActionToTile({
  id: 'parsed-gust',
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'ПОРЫВ ВЕТРА',
  kind: 'rangedAttack',
  timeCost: null,
  range: 2,
  damage: null,
  damageType: null,
  pool: { attack: 2, mastery: 0, agility: 1 },
  properties: ['Смещение: 1 Гекс'],
  text: null,
});
if (parsedGust.displacement !== 1) {
  throw new Error('Парсер не прочитал «Смещение: 1 Гекс»');
}
const parsedOrder = cardActionToTile({
  ...{
    id: 'parsed-order',
    source: 'front',
    row: 1,
    sortOrder: 0,
    name: 'МЕНТАЛЬНЫЙ ПРИКАЗ',
    kind: 'rangedAttack',
    timeCost: null,
    range: 2,
    damage: null,
    damageType: 'mental',
    pool: { attack: 2, mastery: 0, agility: 1 },
  },
  properties: ['Малое Смещение: 1 Гекс'],
  text: null,
});
if (!parsedOrder.displacementSmall || parsedOrder.displacement !== 1) {
  throw new Error('Парсер не прочитал «Малое Смещение»');
}

const store = useGameStore;
const selection = createEmptySelection(300);
['Лидер', 'Воин'].forEach((name, index) => {
  selection.units.push({
    unitId: `disp-${index}`,
    slug: `disp-${index}`,
    name: `${name}`,
    points: 30,
    limit: 1,
    weight: index,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${index}`,
  });
});
selection.heroName = 'Лидер';
store.getState().startGameWithRosters(
  expandUnitsForBattle(selection),
  expandUnitsForBattle(selection),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;

const gust: ActionTile = {
  id: 'wind-gust',
  name: 'Порыв Ветра',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 0,
  displacement: 1,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
});
const attacker = { ...clean(attackerBase, center), attackTiles: [gust] };
const target = clean(targetBase, targetHex);
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: gust.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  pendingDisplacement: null,
  defenseChoice: 'defend',
  pendingAttackStage: null,
  pendingStep11: null,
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

const pending = store.getState().pendingDisplacement;
if (!pending) {
  console.log(
    'attack',
    store.getState().pendingAttack?.result.summary,
    store.getState().pendingAttack?.result.attackSucceeded,
    store.getState().pendingAttack?.result.attackDice,
    store.getState().logs.slice(0, 6).map(entry => entry.text),
  );
  throw new Error('Смещение не открыло окно выбора Гекса');
}
if (pending.candidates.length === 0) {
  throw new Error('Смещение не предложило ни одного Гекса');
}
if (
  !store
    .getState()
    .selectionStack.some(
      request => request.payload?.purpose === 'displacementHex',
    )
) {
  throw new Error('В стеке выборов нет окна displacementHex');
}
const destination = pending.candidates[0]!;
store.getState().resolveDisplacement(destination);
const after = store.getState();
if (after.pendingDisplacement) {
  throw new Error('Окно Смещения не закрылось');
}
if (
  hexKey(after.units.find(unit => unit.id === target.id)!.position) !==
  hexKey(destination)
) {
  throw new Error('Цель не сместилась в выбранный Гекс');
}

console.log('OK: Смещение — выбор Гекса и перемещение цели');
