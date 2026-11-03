/**
 * Первый Удар у Встречной Атаки: если контратакующий с Первым Ударом
 * убивает атакующего без Первого Удара, основная атака отменяется.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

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
if (!targetHex) throw new Error('Не найден смежный гекс');
const main: ActionTile = {
  id: 'main',
  name: 'Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
};
const counter: ActionTile = {
  id: 'counter',
  name: 'Первый удар',
  kind: 'meleeAttack',
  timeCost: 0,
  range: 1,
  damage: 5,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
  firstStrike: true,
};
const attacker = {
  ...attackerBase,
  position: center,
  deployed: true,
  reserve: false,
  hp: 2,
  maxHp: 2,
  attackTiles: [main],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
  timeMarkers: 2,
};
const target = {
  ...targetBase,
  position: targetHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  attackTiles: [counter],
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
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: main.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [{ unitId: target.id, tileId: counter.id }],
    startPosition: center,
  },
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
} as never);
const originalRandom = Math.random;
Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (
  let step = 0;
  step < 50 && store.getState().pendingAttackStage;
  step += 1
) {
  store.getState().continueAttack(true);
}
Math.random = originalRandom;
const after = store.getState();
const attackerAfter = after.units.find(unit => unit.id === attacker.id)!;
const targetAfter = after.units.find(unit => unit.id === target.id)!;
if (attackerAfter.hp > 0 || !attackerAfter.dead) {
  throw new Error(
    `Контратакующий с Первым Ударом не нанёс смертельный урон: Жизни ${attackerAfter.hp}`,
  );
}
if (targetAfter.hp !== 10) {
  throw new Error(
    `Основная атака не отменена Первым Ударом: Жизни цели ${targetAfter.hp}`,
  );
}
if (
  !after.logs.some(entry =>
    entry.text.includes('Встречная Атака'),
  )
) {
  throw new Error('В журнале нет Встречной Атаки');
}

console.log('first-strike-smoke: ok');
