/**
 * Групповая Дистанционная Атака продолжается только по цели, стоящей
 * в соседнем Гексе от изначальной цели. Для Большой цели соседний Гексон
 * сам по себе недостаточен: учитывается реальная дистанция в Гексах.
 */
import {
  hexDistance,
  hexesOfHexson,
  hexKey,
  hexsonDistance,
  hexsonNeighbors,
  hexsonOf,
} from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const ranged: ActionTile = {
  id: 'group-test-shot',
  name: 'ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  size: RosterUnitInput['size'],
): RosterUnitInput => ({
  id,
  name: id,
  size,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

const run = (
  primaryPosition: { q: number; r: number },
  candidatePosition: { q: number; r: number },
  attackerPosition: { q: number; r: number },
  expectGroup: boolean,
) => {
  useGameStore.getState().startGameWithRosters(
    [unit('group-attacker', 'infantry')],
    [unit('group-primary', 'big'), unit('group-candidate', 'infantry')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = useGameStore.getState();
  const attacker = base.units.find(entry => entry.name === 'group-attacker')!;
  const primary = base.units.find(entry => entry.name === 'group-primary')!;
  const candidate = base.units.find(entry => entry.name === 'group-candidate')!;
  useGameStore.setState({
    units: base.units.map(entry => {
      if (entry.id === attacker.id) {
        return {
          ...entry,
          deployed: true,
          hp: 10,
          maxHp: 10,
          position: attackerPosition,
          attackTiles: [ranged],
          timeMarkers: 2,
        };
      }
      if (entry.id === primary.id) {
        return {
          ...entry,
          deployed: true,
          hp: 10,
          maxHp: 10,
          position: primaryPosition,
        };
      }
      if (entry.id === candidate.id) {
        return {
          ...entry,
          deployed: true,
          hp: 10,
          maxHp: 10,
          position: candidatePosition,
        };
      }
      return { ...entry, deployed: false, hp: 1 };
    }),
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
      selectedActionId: ranged.id,
      reachable: [],
      targetIds: [primary.id],
      hazardsTriggered: [],
      selectedTargetId: primary.id,
      targetConfirmed: true,
      counterOptions: [],
      pendingCounters: [],
      startPosition: attackerPosition,
    },
    pendingAttackStage: null,
    pendingStep11: null,
    pendingAreaTargets: [],
    logs: [],
    matchFinished: false,
  });
  const originalRandom = Math.random;
  Math.random = () => 0.9;
  let sawGroupStage = false;
  try {
    useGameStore.getState().confirmAttack(primary.id, { skipReactions: true });
    for (
      let guard = 0;
      guard < 24 && useGameStore.getState().pendingAttackStage;
      guard += 1
    ) {
      if (useGameStore.getState().pendingAttackStage?.role === 'group') {
        sawGroupStage = true;
      }
      useGameStore.getState().continueAttack(true);
    }
  } finally {
    Math.random = originalRandom;
  }
  const grouped = useGameStore
    .getState()
    .logs.some(entry => entry.text.includes('Групповая Дистанционная Атака'));
  if (grouped !== expectGroup) {
    throw new Error(
      `Ожидалась групповая атака: ${expectGroup}, получено: ${grouped}`,
    );
  }
  if (sawGroupStage !== expectGroup) {
    throw new Error(
      `Пошаговое окно групповой атаки: ожидалось ${expectGroup}, получено ${sawGroupStage}`,
    );
  }
  if (
    expectGroup &&
    !useGameStore
      .getState()
      .logs.some(entry => entry.text.includes('Итог групповой атаки'))
  ) {
    throw new Error('Пошаговая групповая атака не применила итог');
  }
};

const base = useGameStore.getState();
const centerA = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q: q!, r: r! };
  })
  .find(center =>
    hexsonNeighbors(center).some(next => base.hexsonCenters.has(hexKey(next))),
  )!;
const centerB = hexsonNeighbors(centerA).find(next =>
  base.hexsonCenters.has(hexKey(next)),
)!;
const primaryHexes = hexesOfHexson(centerA);
const candidateHexes = hexesOfHexson(centerB).filter(
  hex => !primaryHexes.some(cell => hexKey(cell) === hexKey(hex)),
);
const adjacentHex = candidateHexes.find(hex =>
  primaryHexes.some(cell => hexDistance(cell, hex) <= 1),
)!;
const farHex = candidateHexes.find(hex =>
  primaryHexes.every(cell => hexDistance(cell, hex) > 1),
)!;
const attackerHex = base.grid.find(
  hex =>
    hexsonDistance(hexsonOf(hex, base.hexsonCenters), centerA) <= 2 &&
    !primaryHexes.some(cell => hexKey(cell) === hexKey(hex)) &&
    hexKey(hex) !== hexKey(adjacentHex) &&
    hexKey(hex) !== hexKey(farHex),
)!;

// Соседний Гекс — групповая атака продолжается.
run(centerA, adjacentHex, attackerHex, true);
// Тот же соседний Гексон, но не соседний Гекс — продолжения быть не должно.
run(centerA, farHex, attackerHex, false);

console.log('group-attack-adjacency-smoke: ok');
