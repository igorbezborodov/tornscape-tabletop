/**
 * Правила 1.13 (23.12.2026): проверки обновлённых механик.
 *  - дальность не может быть уменьшена ниже 1 Гексона;
 *  - Большая миниатюра: каждые 3 Гекса = 1 Гексон (Толчок и движение);
 *  - Мультиатака: «сначала ближайший» только для Атаки Ближнего Боя;
 *  - Регион: все три Гекса внутри одного Гексона;
 *  - «Ядовитое облако»: только «Живой» и правило Атаки по площади Ур.2.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors, hexesOfHexson, hexsonOf } from '../src/lib/hex';
import {
  hexDistanceForSize,
  normalizeRegionOrientation,
  regionAttackHexesForOrientation,
  regionAttackOrientations,
  stepRegionOrientation,
} from '../src/lib/footprint';
import { targetMaxRange } from '../src/lib/abilities';
import { secondaryTargetCandidates, useGameStore } from '../src/store/gameStore';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const store = useGameStore;
const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

// --- 1. Дальность не ниже 1 Гексона ---
const stealthUnit = {
  id: 'stealth',
  name: 'Скрытник',
  player: 'player1',
  position: { q: 0, r: 0 },
  size: 'infantry',
  hp: 5,
  maxHp: 5,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [{ name: 'СКРЫТНОСТЬ', text: '' }],
  equipmentBonuses: { rangedRangeReduction: 1 },
} as unknown as Unit;
expect(
  targetMaxRange(stealthUnit, 2, 'ranged') === 1,
  'Дальность 2 со Скрытностью и −1 от снаряжения должна остаться 1 Гексоном',
);
expect(
  targetMaxRange(stealthUnit, 1, 'ranged') === 1,
  'Уменьшение дальности не может опустить её ниже 1 Гексона',
);
const shadowUnit = {
  ...stealthUnit,
  abilities: [{ name: 'ПОКРОВ ТЕНЕЙ', text: '' }],
} as unknown as Unit;
expect(
  targetMaxRange(shadowUnit, 3, 'ranged') === 1,
  'Покров Теней по-прежнему ограничивает дальность 1 Гексоном',
);

// --- 2. Большие миниатюры: 3 Гекса = 1 Гексон ---
expect(hexDistanceForSize(4, 'big') === 1, 'Большая: +4 Гекса считаются как +1 Гексон');
expect(hexDistanceForSize(2, 'big') === 0, 'Большая: 2 Гекса — меньше 1 Гексона');
expect(hexDistanceForSize(3, 'big') === 1, 'Большая: 3 Гекса = 1 Гексон');
expect(hexDistanceForSize(4, 'infantry') === 4, 'Пехотная: Гексы не пересчитываются');
expect(hexDistanceForSize(4, 'huge') === 4, 'Огромная: правило только про Большую');

// --- 3. Регион: все три Гекса внутри одного Гексона ---
const singleCenter = new Set(['0,0']);
const ringUnit = {
  id: 'ring',
  position: { q: 1, r: 0 },
  size: 'infantry',
  orientation: 0,
} as unknown as Unit;
const ringOrientations = regionAttackOrientations(ringUnit, singleCenter);
expect(
  ringOrientations.length === 2,
  `У цели на краю Гексона допустимы 2 ориентации, получено ${ringOrientations.length}`,
);
for (const orientation of ringOrientations) {
  const region = regionAttackHexesForOrientation(ringUnit, orientation, singleCenter);
  expect(
    region.every(hex => hexKey(hexsonOf(hex, singleCenter)) === '0,0'),
    'Все три Гекса Региона должны лежать в одном Гексоне',
  );
}
const centerUnit = { ...ringUnit, position: { q: 0, r: 0 } } as Unit;
expect(
  regionAttackOrientations(centerUnit, singleCenter).length === 6,
  'У цели в центре Гексона допустимы все 6 ориентаций',
);
const snapped = normalizeRegionOrientation(ringUnit, 5, singleCenter);
expect(
  ringOrientations.includes(snapped),
  'Недопустимая ориентация должна заменяться ближайшей допустимой',
);
const stepped = stepRegionOrientation(ringUnit, ringOrientations[0]!, 1, singleCenter);
expect(
  stepped === ringOrientations[1] || stepped === ringOrientations[0],
  'Поворот региона идёт только по допустимым ориентациям',
);

// --- Общая подготовка поля для проверок через стор ---
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок', 'Гвардеец', 'Резерв'].forEach((name, index) => {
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
const gridKeys = new Set(base.grid.map(hexKey));
const onGrid = (hex: HexCoord) => gridKeys.has(hexKey(hex));
const centers = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  });

const bare = (source: Unit, position: HexCoord, patch: Partial<Unit> = {}): Unit => ({
  ...source,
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
  keywords: ['Живой'],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
  orientation: 0,
  ...patch,
});
const basePlayer1 = base.units.find(unit => unit.player === 'player1')!;
const basePlayer2 = base.units.find(unit => unit.player === 'player2')!;
const basePlayer2b = base.units.filter(unit => unit.player === 'player2')[1]!;
const basePlayer2c = base.units.filter(unit => unit.player === 'player2')[2]!;

const activationFor = (actor: Unit, tile: ActionTile, targetId: string) => ({
  unitId: actor.id,
  owner: 'player1' as const,
  controller: 'player1' as const,
  usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
  selectedActionId: tile.id,
  selectedTargetId: targetId,
  targetConfirmed: true,
  reachable: [],
  targetIds: [targetId],
  hazardsTriggered: [],
  counterOptions: [],
  pendingCounters: [],
});
const finishStaged = () => {
  for (let step = 0; step < 16 && store.getState().pendingAttackStage; step += 1) {
    store.getState().continueAttack(true);
  }
};

// --- 4. Толчок по Большой миниатюре: 2 Гекса — остаётся на месте, 3 — 1 Гексон ---
const bigTargetCenter = centers.find(center =>
  hexNeighbors(center).some(onGrid),
);
expect(Boolean(bigTargetCenter), 'Нет Гексона-центра с соседним Гексом на поле');
const bigTargetHex = bigTargetCenter!;
const attackerHex = hexNeighbors(bigTargetHex).find(onGrid)!;

const runPush = (push: number): HexCoord => {
  const tile: ActionTile = {
    id: `push-${push}`,
    name: `Толчок ${push}`,
    kind: 'meleeAttack',
    timeCost: 1,
    range: 1,
    damage: 1,
    pool: { attack: 1, agility: 0, mastery: 0 },
    push,
  };
  const actor = bare(basePlayer1, attackerHex, { attackTiles: [tile] });
  const bigTarget = bare(basePlayer2, bigTargetHex, {
    id: 'big-push-target',
    name: 'Большая Цель',
    size: 'big',
  });
  store.setState({
    units: [actor, bigTarget],
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: actor.id,
    activation: activationFor(actor, tile, bigTarget.id),
    defenseChoice: 'defend',
    pendingAttackStage: null,
    pendingStep11: null,
    pendingAbilityChoice: null,
    matchFinished: false,
  } as never);
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().confirmAttack(bigTarget.id, { skipReactions: true });
    finishStaged();
  } finally {
    Math.random = originalRandom;
  }
  return store.getState().units.find(unit => unit.id === bigTarget.id)!.position;
};
expect(
  hexKey(runPush(2)) === hexKey(bigTargetHex),
  '«Толчок: 2 Гекса» по Большой миниатюре оставляет её на месте',
);
const pushedBy3 = runPush(3);
expect(
  hexKey(pushedBy3) !== hexKey(bigTargetHex) &&
    hexDistance(pushedBy3, bigTargetHex) % 3 === 0,
  '«Толчок: 3 Гекса» по Большой миниатюре сдвигает её на 1 Гексон',
);

// --- 5. Мультиатака: порядок «сначала ближайший» только для ближнего боя ---
const multiCenter = centers.find(center => {
  const ring = hexNeighbors(center).filter(onGrid);
  return ring.length >= 4;
});
expect(Boolean(multiCenter), 'Нет Гексона с достаточно соседними Гексами');
const c = multiCenter!;
const ring = hexNeighbors(c).filter(onGrid);
const attackerUnit = bare(basePlayer1, ring[0]!);
const nearEnemy = bare(basePlayer2, c, { id: 'z-near', name: 'Ближний' });
const farEnemy = bare(basePlayer2b, ring[3]!, { id: 'a-far', name: 'Дальний' });
const primaryEnemy = bare(basePlayer2c, ring[1]!, { id: 'm-primary', name: 'Первичная' });
store.setState({
  units: [attackerUnit, nearEnemy, farEnemy, primaryEnemy],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attackerUnit.id,
  activation: null,
  matchFinished: false,
} as never);
const rangedMulti: ActionTile = {
  id: 'multi-ranged',
  name: 'Мультиатака (дальняя)',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 99,
  damage: 1,
  multi: 3,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const meleeMulti: ActionTile = {
  ...rangedMulti,
  id: 'multi-melee',
  name: 'Мультиатака (ближняя)',
  kind: 'meleeAttack',
};
const multiState = store.getState();
const rangedIds = secondaryTargetCandidates(
  multiState,
  attackerUnit,
  primaryEnemy,
  rangedMulti,
).multi.map(unit => unit.id);
const meleeIds = secondaryTargetCandidates(
  multiState,
  attackerUnit,
  primaryEnemy,
  meleeMulti,
).multi.map(unit => unit.id);
expect(
  rangedIds[0] === 'a-far' && rangedIds[1] === 'z-near',
  `Дальняя Мультиатака не обязана ставить ближайшего первым: ${rangedIds.join(', ')}`,
);
expect(
  meleeIds[0] === 'z-near' && meleeIds[1] === 'a-far',
  `Ближняя Мультиатака должна ставить ближайшего первым: ${meleeIds.join(', ')}`,
);

// --- 6. «Ядовитое облако»: только «Живой», Атака по площади Ур.2 ---
const poisonLayout = centers
  .map(center => {
    const sameHexsonHex = hexNeighbors(center).find(onGrid);
    const adjacentHex = base.grid.find(
      hex =>
        hexDistance(hex, center) === 2 &&
        hexKey(hexsonOf(hex, base.hexsonCenters)) !== hexKey(center),
    );
    return sameHexsonHex && adjacentHex
      ? { center, sameHexsonHex, adjacentHex }
      : null;
  })
  .find(Boolean);
expect(Boolean(poisonLayout), 'Нет подходящей геометрии для Ядовитого облака Ур.2');
const layout = poisonLayout!;
const poisonTile: ActionTile = {
  id: 'area-poison-2',
  name: 'ВЫСТРЕЛ «ГУБИТЕЛЯ»',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 0,
  pool: { attack: 3, agility: 0, mastery: 0 },
  area: 'area',
  areaLevel: 2,
  poisonCloud: 3,
};
const poisonActor = bare(basePlayer1, layout.center, {
  id: 'poison-actor',
  name: 'Стрелок',
  attackTiles: [poisonTile],
});
const poisonTarget = bare(basePlayer2, layout.center, {
  id: 'poison-target',
  name: 'Цель в Гексоне',
});
const poisonRing = bare(basePlayer2b, layout.sameHexsonHex, {
  id: 'poison-ring',
  name: 'Живой в Гексоне',
  keywords: ['Живой'],
});
const poisonAdjacent = bare(basePlayer2c, layout.adjacentHex, {
  id: 'poison-adjacent',
  name: 'Живой в смежном Гексе',
  keywords: ['Живой'],
});
const poisonMachine = bare(basePlayer2c, layout.center, {
  id: 'poison-machine',
  name: 'Машина в Гексоне',
  keywords: ['Машина'],
});
// Стрелок стоит вне зоны взрыва: отодвигаем его на другой Гекс.
const shooterHex = base.grid.find(
  hex => hexDistance(hex, layout.center) >= 4,
)!;
poisonActor.position = shooterHex;
store.setState({
  units: [poisonActor, poisonTarget, poisonRing, poisonAdjacent, poisonMachine],
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: poisonActor.id,
  activation: activationFor(poisonActor, poisonTile, poisonTarget.id),
  defenseChoice: 'defend',
  pendingAttackStage: null,
  pendingStep11: null,
  pendingAreaTargets: [],
  pendingAbilityChoice: null,
  matchFinished: false,
} as never);
{
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().confirmAttack(poisonTarget.id, { skipReactions: true });
    finishStaged();
    for (
      let guard = 0;
      guard < 20 && store.getState().pendingAreaTargets.length > 0;
      guard += 1
    ) {
      if (store.getState().pendingStep11) {
        store.getState().finishStep11();
      } else {
        store.getState().confirmAreaTarget();
      }
    }
  } finally {
    Math.random = originalRandom;
  }
}
const poisonAfter = store.getState();
const afterOf = (id: string) => poisonAfter.units.find(unit => unit.id === id)!;
expect(
  poisonAfter.poisonClouds.length === 1 &&
    hexKey(poisonAfter.poisonClouds[0]!.position) === hexKey(layout.center),
  'Облако при Атаке по площади Ур.2 ставится в Гексон цели',
);
expect(
  afterOf(poisonTarget.id).hp === 17 && afterOf(poisonTarget.id).stateMarkers.includes('poisoned'),
  'Цель в Гексоне: −3 Жизни и Отравление',
);
expect(
  afterOf(poisonRing.id).hp === 17 && afterOf(poisonRing.id).stateMarkers.includes('poisoned'),
  'Живой в Гексоне цели: −3 Жизни и Отравление',
);
expect(
  afterOf(poisonAdjacent.id).hp === 17 &&
    !afterOf(poisonAdjacent.id).stateMarkers.includes('poisoned'),
  'Живой в смежном Гексе: −3 Жизни, но без Отравления',
);
expect(
  afterOf(poisonMachine.id).hp === 20 &&
    afterOf(poisonMachine.id).stateMarkers.length === 0,
  'Машина без ключа «Живой» не получает эффект Ядовитого облака',
);

console.log('rulebook-113-smoke: ok');
