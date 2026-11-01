/**
 * Проводники: очередь одновременных срабатываний, фильтр Резерва,
 * «Волны Боли» только для Ближнего Боя и уровень 0 под «Гневом Терновника».
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  deathConduitLevel,
  lifeConduitAlliesFor,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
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

const clean = (
  unit: Unit,
  position: { q: number; r: number },
  abilities: Unit['abilities'] = [],
  keywords: string[] = [],
): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  flankReady: false,
  hp: 20,
  maxHp: 20,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords,
  abilities,
  faithDomains: [],
  attackTiles: [],
  equipment: [],
});

const levelZero = {
  abilities: [{ name: 'ПРОВОДНИК СМЕРТИ - УРОВЕНЬ 0', text: '' }],
  deathConduitBonus: 1,
} as Unit;
if (deathConduitLevel(levelZero) !== 1) {
  throw new Error('«Гнев Терновника» не поднимает Проводника Смерти с 0 до 1');
}

const runDeathAttack = (kind: 'meleeAttack' | 'rangedAttack'): number => {
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
  const base = store.getState();
  const attackerBase = base.units.find(unit => unit.player === 'player1')!;
  const targetBase = base.units.filter(unit => unit.player === 'player2')[0]!;
  const allyBase = base.units.filter(unit => unit.player === 'player2')[1]!;
  const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
  const attackerHex = hexNeighbors(center)[0]!;
  const allyHex = hexNeighbors(center)[1]!;
  const weapon: ActionTile = {
    id: `conduit-${kind}`,
    name: 'Тестовая атака',
    kind,
    timeCost: 1,
    range: 1,
    damage: 1,
    damageType: 'physical',
    pool: { attack: 3, agility: 0, mastery: 0 },
  };
  const attacker = {
    ...clean(attackerBase, attackerHex),
    attackTiles: [weapon],
  };
  const target = {
    ...clean(
      targetBase,
      center,
      [{ name: 'ПРОВОДНИК СМЕРТИ - УРОВЕНЬ 1', text: '' }],
      ['Дриадинта'],
    ),
    defensePool: { defense: 0, agility: 0 },
  };
  const ally = clean(allyBase, allyHex, [
    { name: 'ВОЛНЫ БОЛИ', text: '' },
  ]);
  store.setState({
    units: base.units.map(unit =>
      unit.id === attacker.id
        ? attacker
        : unit.id === target.id
          ? target
          : unit.id === ally.id
            ? ally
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
      selectedActionId: weapon.id,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      selectedTargetId: target.id,
      targetConfirmed: true,
      counterOptions: [],
      pendingCounters: [],
      startPosition: attackerHex,
    },
    pendingAttackStage: null,
    pendingCounterPlan: null,
    pendingStep11: null,
    pendingDeathConduit: null,
    pendingDeathConduitQueue: [],
    pendingLifeConduit: null,
    pendingLifeConduitQueue: [],
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().confirmAttack(target.id, { skipReactions: true });
    for (let guard = 0; guard < 20; guard += 1) {
      if (!store.getState().pendingAttackStage) break;
      store.getState().continueAttack(true);
    }
  } finally {
    Math.random = originalRandom;
  }
  const pending = store.getState().pendingDeathConduit;
  const level = pending?.level ?? -1;
  if (pending) store.getState().resolveDeathConduit('cancel');
  return level;
};

const meleeLevel = runDeathAttack('meleeAttack');
if (meleeLevel !== 2) {
  throw new Error(
    `«Волны Боли» должны давать +1 к Ближнему Бою, получено ${meleeLevel}`,
  );
}
const rangedLevel = runDeathAttack('rangedAttack');
if (rangedLevel !== 1) {
  throw new Error(
    `«Волны Боли» не должны усиливать Дистанционную Атаку, получено ${rangedLevel}`,
  );
}

// Очередь Проводника Смерти: после отказа открывается следующее срабатывание.
const queueState = store.getState();
const source = queueState.units.find(unit => unit.player === 'player2')!;
store.setState({
  pendingDeathConduit: {
    sourceUnitId: source.id,
    player: source.player,
    sourceName: 'Первый',
    level: 1,
    candidateIds: [],
  },
  pendingDeathConduitQueue: [
    {
      sourceUnitId: source.id,
      player: source.player,
      sourceName: 'Второй',
      level: 1,
      candidateIds: [],
    },
  ],
});
store.getState().resolveDeathConduit('cancel');
if (store.getState().pendingDeathConduit?.sourceName !== 'Второй') {
  throw new Error('Второе срабатывание Проводника Смерти потерялось');
}
store.getState().resolveDeathConduit('cancel');

// Очередь Проводника Жизни.
const lifeState = store.getState();
const lifeSource = lifeState.units.find(unit => unit.player === 'player2')!;
store.setState({
  pendingLifeConduit: {
    unitId: lifeSource.id,
    player: lifeSource.player,
    unitName: 'Первый',
    kind: 'loss',
    amountMax: 1,
  },
  pendingLifeConduitQueue: [
    {
      unitId: lifeSource.id,
      player: lifeSource.player,
      unitName: 'Второй',
      kind: 'gain',
      amountMax: 1,
    },
  ],
});
store.getState().resolveLifeConduit('cancel');
if (store.getState().pendingLifeConduit?.unitName !== 'Второй') {
  throw new Error('Второе срабатывание Проводника Жизни потерялось');
}
store.getState().resolveLifeConduit('cancel');

// Резерв не входит в список целей Проводника Жизни.
const reserveState = store.getState();
const lifeAlly = reserveState.units.find(
  unit => unit.player === lifeSource.player && unit.id !== lifeSource.id,
)!;
const reserveStateWithAlly = {
  ...reserveState,
  units: reserveState.units.map(unit =>
    unit.id === lifeAlly.id
      ? { ...unit, reserve: true, deployed: false }
      : unit,
  ),
};
if (
  lifeConduitAlliesFor(reserveStateWithAlly, lifeSource).some(
    unit => unit.id === lifeAlly.id,
  )
) {
  throw new Error('Проводник Жизни видит союзника в Резерве');
}

console.log('conduit-fixes-smoke: ok');
