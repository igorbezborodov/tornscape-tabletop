/**
 * Полный перебор атак: за один бюджет Маркеров Времени план добивает
 * несколько целей, а урон учитывает арку Защиты Большой миниатюры —
 * след и ориентация меняют ожидаемый результат удара.
 */
import {
  describeSequencePlan,
  expectedDamageOf,
  planAttackSequence,
} from '../src/agent/sequence';
import { hexKey, hexNeighbors, hexsonNeighbors } from '../src/lib/hex';
import { defenseArcFor } from '../src/lib/technique';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'planner-melee',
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
  hp = 10,
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'planner-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [melee],
  points: 50,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-attacker', 'player1')],
    [unit('p2-first', 'player2'), unit('p2-second', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const valid = new Set(base.grid.map(hexKey));
const center = base.grid.find(
  hex =>
    hexNeighbors(hex).filter(neighbor => valid.has(hexKey(neighbor))).length >=
    3,
)!;
if (!center) throw new Error('Не найден Гекс с тремя соседями');
const around = hexNeighbors(center).filter(hex => valid.has(hexKey(hex)));
const attackerBase = base.units.find(item => item.player === 'player1')!;
const enemies = base.units.filter(item => item.player === 'player2');

const withUnits = (hp: number) =>
  useGameStore.setState({
    ...base,
    units: base.units.map(item => {
      const enemyIndex = enemies.findIndex(enemy => enemy.id === item.id);
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: enemyIndex >= 0 ? hp : 10,
        maxHp: 10,
        timeMarkers: 3,
        position:
          enemyIndex === 0
            ? around[0]!
            : enemyIndex === 1
              ? around[1]!
              : center,
      };
    }),
    terrain: new Map(),
    smokeCharges: [],
    whirlwinds: [],
    poisonClouds: [],
  } as never);

withUnits(3);
const state = useGameStore.getState();
const attacker = state.units.find(item => item.id === attackerBase.id)!;
const plan = planAttackSequence(
  state,
  attacker,
  attacker.position,
  attacker.timeMarkers,
);
if (plan.kills < 2) {
  throw new Error(
    `План не добил две цели за 3 Маркера Времени: ${JSON.stringify(plan)}`,
  );
}
if (plan.attackValue <= 0) {
  throw new Error('План не оценил добивания положительно');
}
if (plan.sequence.length < 2) {
  throw new Error('План не сохранил порядок ударов для отладки');
}
if (!describeSequencePlan(state, plan).includes('Добито целей: 2')) {
  throw new Error('Отладочный разбор плана не показывает добитые цели');
}

// Арка Защиты Большой миниатюры: сзади защиты 0, спереди 3.
// Позиции берём по центрам Гексонов: у Гексов они «слипаются» в один
// центр, и направление удара не меняется.
const defender = state.units.find(item => item.id === enemies[0]!.id)!;
const parseCenter = (key: string) => {
  const [q, r] = key.split(',').map(Number);
  return { q: q!, r: r! };
};
const hexsonCenterKey = [...state.hexsonCenters].find(key => {
  const hex = parseCenter(key);
  return (
    hexsonNeighbors(hex).filter(neighbor =>
      state.hexsonCenters.has(hexKey(neighbor)),
    ).length >= 6
  );
});
if (!hexsonCenterKey) {
  throw new Error('Не найден Гексон с шестью соседями');
}
const hexsonCenter = parseCenter(hexsonCenterKey);
const hexsonAround = hexsonNeighbors(hexsonCenter).filter(neighbor =>
  state.hexsonCenters.has(hexKey(neighbor)),
);
const arcTile = { ...melee, range: 3 };
let bigOrientation = 0;
let arcs: Array<{
  position: (typeof hexsonAround)[number];
  arc: ReturnType<typeof defenseArcFor>;
}> = [];
for (let orientation = 0; orientation < 6; orientation += 1) {
  const candidate = hexsonAround.map(position => ({
    position,
    arc: defenseArcFor(
      {
        ...defender,
        size: 'big' as const,
        orientation,
        defenseArcs: { front: 3, left: 2, right: 2, rear: 0 },
        position: hexsonCenter,
      },
      { ...attacker, position },
      state.hexsonCenters,
    ),
  }));
  if (
    candidate.some(entry => entry.arc === 'front') &&
    candidate.some(entry => entry.arc === 'rear')
  ) {
    arcs = candidate;
    bigOrientation = orientation;
    break;
  }
}
const bigDefender = {
  ...defender,
  size: 'big' as const,
  orientation: bigOrientation,
  defenseArcs: { front: 3, left: 2, right: 2, rear: 0 },
};
const front = arcs.find(entry => entry.arc === 'front');
const rear = arcs.find(entry => entry.arc === 'rear');
if (!front || !rear) {
  throw new Error('Не удалось найти переднюю и заднюю арки вокруг цели');
}
const frontDamage = expectedDamageOf(
  state,
  { ...attacker, position: front.position },
  { ...bigDefender, position: hexsonCenter },
  arcTile,
);
const rearDamage = expectedDamageOf(
  state,
  { ...attacker, position: rear.position },
  { ...bigDefender, position: hexsonCenter },
  arcTile,
);
if (!(rearDamage > frontDamage)) {
  throw new Error(
    `Удар в заднюю арку не сильнее передней: спереди ${frontDamage}, сзади ${rearDamage}`,
  );
}

console.log('OK: план добивает цели и учитывает арки Защиты');
