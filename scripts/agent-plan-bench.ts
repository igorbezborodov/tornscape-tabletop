/**
 * Бенчмарк перебора последовательностей атак.
 *
 * Запуск: npm run agent:plan-bench
 * Сравнивает холодный перебор (без кэша) и повторные вызовы из кэша,
 * попутно печатает разбор лучшей серии.
 */
import {
  clearSequencePlanCache,
  describeSequencePlan,
  planAttackSequence,
} from '../src/agent/sequence';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'bench-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
  hp: number,
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'plan-bench',
  size: 'infantry',
  maxHp: hp,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 50,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-attacker', 'player1', 12)],
    [
      unit('p2-a', 'player2', 3),
      unit('p2-b', 'player2', 6),
      unit('p2-c', 'player2', 8),
      unit('p2-d', 'player2', 10),
    ],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const valid = new Set(base.grid.map(hexKey));
const center = base.grid.find(
  hex =>
    hexNeighbors(hex).filter(neighbor => valid.has(hexKey(neighbor))).length >=
    4,
)!;
const around = hexNeighbors(center).filter(hex => valid.has(hexKey(hex)));
const attackerBase = base.units.find(item => item.player === 'player1')!;
const enemies = base.units.filter(item => item.player === 'player2');

useGameStore.setState({
  ...base,
  units: base.units.map(item => {
    const enemyIndex = enemies.findIndex(enemy => enemy.id === item.id);
    return {
      ...item,
      deployed: true,
      reserve: false,
      timeMarkers: 3,
      position:
        enemyIndex >= 0 ? around[enemyIndex]! : center,
    };
  }),
  terrain: new Map(),
  smokeCharges: [],
  whirlwinds: [],
  poisonClouds: [],
} as never);

const state = useGameStore.getState();
const attacker = state.units.find(item => item.id === attackerBase.id)!;
const positions = [center, ...around.slice(0, 4)];
const plan = planAttackSequence(state, attacker, center, 3);
console.log(describeSequencePlan(state, plan));

const coldRuns = 300;
let started = performance.now();
for (let index = 0; index < coldRuns; index += 1) {
  clearSequencePlanCache();
  planAttackSequence(state, attacker, positions[index % positions.length]!, 3);
}
const coldMs = performance.now() - started;
console.log(
  `Холодный перебор: ${coldRuns} планов за ${coldMs.toFixed(1)} мс (${(coldMs / coldRuns).toFixed(2)} мс/план)`,
);

const cachedRuns = 5000;
planAttackSequence(state, attacker, center, 3);
started = performance.now();
for (let index = 0; index < cachedRuns; index += 1) {
  planAttackSequence(state, attacker, center, 3);
}
const cachedMs = performance.now() - started;
console.log(
  `Кэш: ${cachedRuns} вызовов за ${cachedMs.toFixed(1)} мс (${((cachedMs / cachedRuns) * 1000).toFixed(1)} мкс/вызов)`,
);
