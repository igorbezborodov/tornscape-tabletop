/**
 * «Однозарядный»: заряд тратится при подтверждении атаки, а не при
 * выборе действия. Иначе маркер «Разряжена» блокирует собственную атаку.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { checkActionLegality } from '../src/lib/actions';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `${tag}-0`,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
const center = plain[0]!;
const targetHex = hexNeighbors(center).find(hex =>
  plain.some(cell => hexKey(cell) === hexKey(hex)),
)!;

const shot: ActionTile = {
  id: 'one-shot',
  name: 'ЗАЛИП',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
  oneShot: true,
};

const attacker: Unit = {
  ...attackerBase,
  position: center,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  dead: false,
  attackTiles: [shot],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
  timeMarkers: 2,
};
const target: Unit = {
  ...targetBase,
  position: targetHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  dead: false,
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
  timeMarkers: 2,
};

store.setState({
  ...base,
  units: [attacker, target],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  godHand: { player1: [{
    slug: 'word_of_war', name: 'Слово войны', faithCost: 0, domains: ['torgvar'],
    tags: [], conditionText: 'Перед совершением Броска Кубиков Атаки', effectText: '',
  }], player2: [] },
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: shot.id,
    selectedTargetId: target.id,
    targetConfirmed: false,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  pendingCounterPlan: null,
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
} as never);

const originalRandom = Math.random;
Math.random = () => 0;
store.getState().confirmAttack(target.id);
store.getState().confirmAttack(target.id, { skipReactions: true });
const windowState = store.getState();
if (windowState.godReactionWindow?.timing !== 'preAttack' ||
    windowState.units.find(u => u.id === attacker.id)?.stateMarkers.includes('discharged')) {
  throw new Error('Заряд должен сохраняться до завершения окна Карт Богов');
}
windowState.passGodReactionWindow();
if (!store.getState().pendingAttackStage) {
  store.getState().confirmAttack(target.id, { skipReactions: true });
}
for (
  let step = 0;
  step < 60 && store.getState().pendingAttackStage;
  step += 1
) {
  store.getState().continueAttack(true);
}
Math.random = originalRandom;

const after = store.getState();
const attackerAfter = after.units.find(unit => unit.id === attacker.id)!;
const targetAfter = after.units.find(unit => unit.id === target.id)!;
if (targetAfter.hp >= 10) {
  throw new Error(`Однозарядная атака не нанесла урон: ${targetAfter.hp} Жизней`);
}
if (!attackerAfter.stateMarkers.includes('discharged')) {
  throw new Error('После выстрела не поставлен Маркер «Разряжена»');
}
const legality = checkActionLegality(attackerAfter, shot, {
  actionIds: [],
  attackUsed: false,
  timeSpent: 0,
});
if (legality.allowed) {
  throw new Error('Разряженная миниатюра снова может использовать Однозарядное действие');
}

console.log('one-shot-attack-smoke: ok');
