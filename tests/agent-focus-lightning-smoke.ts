/**
 * Бот должен фокусировать стрелков на ценной дальней цели (Тяжёлый
 * Стреломет), а не прятаться, и ценить «Молнию» за Оглушение, а не за 1 урон.
 */
import { lookaheadBonus } from '../src/agent/evaluate';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { emptyStats } from '../src/lib/scenarios';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { AgentPrompt } from '../src/agent/types';
import type {
  ActionTile,
  GodCardInput,
  Unit,
  UnitAbilityInfo,
  Whirlwind,
} from '../src/types/game';

const store = useGameStore;

const rangedTile = (id: string): ActionTile => ({
  id,
  name: 'ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
});

const meleeTile = (id: string): ActionTile => ({
  id,
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
});

const unit = (
  id: string,
  player: 'player1' | 'player2',
  position: { q: number; r: number },
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 'test',
  imageUrl: null,
  position,
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  abilities: [] as UnitAbilityInfo[],
  hp: 5,
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [meleeTile(`${id}-melee`)],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: [],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
  ...extra,
});

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['torgvar'],
  tags: [],
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушен. Провести Атаку: 1 1',
};

// Гексоны-соседи: (0,0), (3,-1), (6,-2), (1,2).
const C0 = { q: 0, r: 0 };
const C1 = { q: 3, r: -1 };
const C2 = { q: 6, r: -2 };
const C3 = { q: 1, r: 2 };
const centers = new Set([C0, C1, C2, C3].map(hexKey));

const baseUnits = (crossbowPosition = C2): Unit[] => [
  unit('shooter-1', 'player1', C0, {
    name: 'Стрелок 1',
    maxHp: 5,
    attackTiles: [rangedTile('shooter-1-shot')],
  }),
  unit('shooter-2', 'player1', C1, {
    name: 'Стрелок 2',
    maxHp: 5,
    attackTiles: [rangedTile('shooter-2-shot')],
  }),
  unit('crossbow', 'player2', crossbowPosition, {
    name: 'Тяжёлый Стреломет',
    size: 'big',
    points: 55,
    maxHp: 5,
    attackTiles: [rangedTile('crossbow-shot')],
  }),
  unit('decoy', 'player2', C1, {
    name: 'Дешёвая пехота',
    points: 55,
    maxHp: 5,
    attackTiles: [meleeTile('decoy-melee')],
  }),
];

const setup = (units: Unit[], activationUnitId = 'shooter-1') => {
  store.getState().resetGame();
  const base = store.getState();
  const activationUnit = units.find(entry => entry.id === activationUnitId)!;
  store.setState({
    ...base,
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: activationUnit.id,
    activation: {
      unitId: activationUnit.id,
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
      startPosition: activationUnit.position,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    terrain: new Map(),
    hexsonCenters: centers,
    whirlwinds: [],
    smokeCharges: [],
    scenarioMarkers: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    pendingGodCard: null,
    pendingGodCardPlayer: null,
    resolvingGodCardPlayer: null,
    godReactionWindow: null,
    godStack: [],
    godHand: { player1: [], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    scenario: 'meetingEngagement',
    matchFinished: false,
    logs: [],
  });
};

const policy = createHeuristicPolicy(11, undefined, 'normal', 'balanced');

const targetPrompt = (pendingSlug: string | null, stage: string): AgentPrompt => ({
  kind: 'godCard',
  player: 'player1',
  title: 'Карта Бога',
  required: false,
  options: [],
  payload: { pendingSlug, stage },
  id: `test-god-${stage}`,
});

// 1. При выборе цели фокус-огонь идёт по Тяжёлому Стреломету, хотя обе цели
//    стоят на одной дистанции и стоят одинаково.
{
  const units = baseUnits();
  setup(units);
  const state = store.getState();
  const prompt: AgentPrompt = {
    kind: 'attackTarget',
    player: 'player1',
    title: 'Выберите цель',
    required: true,
    options: [],
    payload: {},
    id: 'test-attack-target',
  };
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt,
    commands: [
      { type: 'selectAttackTarget', targetId: 'crossbow' },
      { type: 'selectAttackTarget', targetId: 'decoy' },
    ],
  });
  if (decision?.command.type !== 'selectAttackTarget') {
    throw new Error('Бот не выбрал цель атаки');
  }
  if (decision.command.targetId !== 'crossbow') {
    throw new Error(
      `Фокус-огонь не сработал: выбрана ${decision.command.targetId} вместо crossbow`,
    );
  }
}

// Привлекательный лидер не должен отвлекать Hard от совместного добивания.
{
  const units = baseUnits().map(entry => entry.id === 'decoy'
    ? { ...entry, isLeader: true, hp: 10, maxHp: 10 } : entry);
  setup(units);
  const state = store.getState();
  const aiming = {
    ...state,
    activation: { ...state.activation!, selectedActionId: 'shooter-1-shot' },
  };
  const bonus = (targetId: string) => lookaheadBonus(
    aiming,
    { kind: 'attackTarget', player: 'player1', title: '', required: true, options: [], id: 'team' },
    { type: 'selectAttackTarget', targetId }, 'hard', 'balanced',
  );
  if (bonus('crossbow') <= bonus('decoy')) {
    throw new Error('Hard отвлёкся от общей цели на лидера');
  }
}

// 2. Стрелок идёт на позицию, откуда достаёт Стреломет, а не отступает.
for (const board of [
  centers,
  // На полной линии оба варианта оставляют пехоту в пределах дальности,
  // но только движение вперёд даёт выстрел и по Стреломету.
  new Set([...centers, '-3,1', '9,-3', '12,-4', '15,-5']),
]) {
  const units = baseUnits({ q: 15, r: -5 });
  setup(units);
  store.setState({ hexsonCenters: board });
  const state = store.getState();
  const prompt: AgentPrompt = {
    kind: 'movement',
    player: 'player1',
    title: 'Выберите Гекс',
    required: true,
    options: [],
    payload: { purpose: 'moveDestination' },
    id: 'test-move',
  };
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt,
    commands: [
      { type: 'move', to: C2, path: [C0, C1, C2] },
      { type: 'move', to: { q: -3, r: 1 }, path: [C0, { q: -3, r: 1 }] },
    ],
  });
  if (decision?.command.type !== 'move') {
    throw new Error('Бот не выбрал ход');
  }
  if (decision.command.to.q !== C2.q || decision.command.to.r !== C2.r) {
    throw new Error(
      `Стрелок не пошёл на дистанцию выстрела: ${decision.command.to.q},${decision.command.to.r}`,
    );
  }
}

// 3. Даже слабая атака по ценной цели важнее «Исследования»: бот не
//    предпочитает фарм кристаллов выстрелу по Стреломету.
{
  const investigateTile: ActionTile = {
    id: 'shooter-1-investigate',
    name: 'ИССЛЕДОВАТЬ',
    kind: 'investigate',
    timeCost: 1,
    range: 1,
    pool: { attack: 2, mastery: 0, agility: 0 },
  };
  const weakShot: ActionTile = {
    id: 'shooter-1-shot',
    name: 'ВЫСТРЕЛ',
    kind: 'rangedAttack',
    timeCost: 1,
    range: 4,
    damage: 1,
    damageType: 'physical',
    pool: { attack: 0, mastery: 0, agility: 0 },
  };
  const units = [
    unit('shooter-1', 'player1', C0, {
      name: 'Слабый стрелок',
      canInvestigate: true,
      attackTiles: [weakShot, investigateTile],
    }),
    unit('crossbow', 'player2', C1, {
      name: 'Тяжёлый Стреломет',
      size: 'big',
      points: 55,
      attackTiles: [rangedTile('crossbow-shot')],
    }),
  ];
  setup(units);
  const base = store.getState();
  const whirlwind: Whirlwind = {
    id: 'test-whirlwind',
    position: C2,
    etherCrystals: 3,
    allegiance: null,
    domain: null,
  };
  const state = { ...base, whirlwinds: [whirlwind] };
  const prompt: AgentPrompt = {
    kind: 'actionSelect',
    player: 'player1',
    title: 'Выберите действие',
    required: true,
    options: [],
    payload: { unitId: 'shooter-1' },
    id: 'test-action-select',
  };
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt,
    commands: [
      { type: 'selectAction', actionId: 'shooter-1-shot' },
      { type: 'selectAction', actionId: 'shooter-1-investigate' },
    ],
  });
  if (
    decision?.command.type !== 'selectAction' ||
    decision.command.actionId !== 'shooter-1-shot'
  ) {
    throw new Error(
      `Бот предпочёл Исследование выстрелу по ценной цели: ${decision?.command.type === 'selectAction' ? decision.command.actionId : 'нет решения'}`,
    );
  }
}

// 4. «Молния» выбирает Стреломет, а не дешёвую пехоту: Оглушение важнее урона.
{
  const units = baseUnits();
  setup(units);
  const state = store.getState();
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt: targetPrompt('lightning', 'chooseTarget'),
    commands: [
      { type: 'promptOption', optionId: 'target:crossbow' },
      { type: 'promptOption', optionId: 'target:decoy' },
      { type: 'promptOption', optionId: 'cancelGodCard' },
    ],
  });
  if (
    decision?.command.type !== 'promptOption' ||
    decision.command.optionId !== 'target:crossbow'
  ) {
    throw new Error(
      `Молния выбрала не Стреломет: ${decision?.command.type === 'promptOption' ? decision.command.optionId : 'нет решения'}`,
    );
  }
}

// 4. В окне розыгрыша карта играется ради ценной цели Оглушения.
{
  const units = baseUnits();
  setup(units);
  const state = store.getState();
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt: targetPrompt(null, 'reactionWindow'),
    commands: [
      { type: 'promptOption', optionId: 'card:lightning' },
      { type: 'promptOption', optionId: 'pass' },
    ],
  });
  if (
    decision?.command.type !== 'promptOption' ||
    decision.command.optionId !== 'card:lightning'
  ) {
    throw new Error('Бот не разыграл Молнию по ценной цели');
  }
}

// 5. Без ценной цели Молнию не тратят на 1 урон по слабой пехоте.
{
  const units = baseUnits()
    .filter(entry => entry.id !== 'crossbow')
    .map(entry => (entry.id === 'decoy' ? { ...entry, points: 10 } : entry));
  setup(units);
  const state = store.getState();
  const decision = policy({
    state,
    observation: observationFor(state, 'player1'),
    prompt: targetPrompt(null, 'reactionWindow'),
    commands: [
      { type: 'promptOption', optionId: 'card:lightning' },
      { type: 'promptOption', optionId: 'pass' },
    ],
  });
  if (
    decision?.command.type !== 'promptOption' ||
    decision.command.optionId !== 'pass'
  ) {
    throw new Error(
      `Молния потрачена на слабую цель: ${decision?.command.type === 'promptOption' ? decision.command.optionId : 'нет решения'}`,
    );
  }
}

console.log('OK: фокус-огонь и Оглушение Молнией');
