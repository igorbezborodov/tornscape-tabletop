import {
  cardActionToTile,
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { checkActionLegality } from '../src/lib/actions';
import { hexNeighbors } from '../src/lib/hex';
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

const vineCall = cardActionToTile({
  id: 'vine-call',
  name: 'ПРИЗЫВ ЛИАН',
  kind: 'action',
  timeCost: 1,
  range: 3,
  damage: null,
  damageType: null,
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: [],
  text: 'Цель - пехотный враг без Полета не может совершать движение до конца хода',
} as never);
if (
  vineCall.kind !== 'rangedAttack' ||
  !vineCall.noDamageAttack ||
  !vineCall.targetNoStepRunUntilTurn
) {
  throw new Error('ПРИЗЫВ ЛИАН не распознан как действие запрета движения');
}

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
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
  equipment: [],
  keywords: [],
  abilities: [],
  attackTiles: [vineCall],
  timeMarkers: 2,
  activated: false,
};
const target: Unit = {
  ...targetBase,
  position: targetHex,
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
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: vineCall.id,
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
const affected = state.units.find(unit => unit.id === target.id)!;
console.log(
  'vine call',
  affected.noStepRunUntilTurn,
  state.logs.slice(0, 10).map(entry => entry.text),
);
if (!affected.noStepRunUntilTurn) {
  throw new Error('ПРИЗЫВ ЛИАН не запретил цели движение');
}
if (!state.logs.some(entry => entry.text.includes('не может совершать Шаг и Бег'))) {
  throw new Error('Нет записи о запрете движения');
}
const stepTile: ActionTile = {
  id: 'step',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 3,
};
const legality = checkActionLegality(affected, stepTile, {
  actionIds: [],
  attackUsed: false,
  timeSpent: 0,
});
if (legality.allowed) {
  throw new Error('Шаг разрешён цели под ПРИЗЫВОМ ЛИАН');
}

console.log('OK Vine Call blocks movement');
