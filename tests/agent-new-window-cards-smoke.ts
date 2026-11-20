/**
 * Бот должен осмысленно оценивать карты новых окон: рубежные карты,
 * защиту от атак и контратаки, а не играть их по общему fallback-баллу.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { useGameStore } from '../src/store/gameStore';
import type { AgentPrompt } from '../src/agent/types';
import type {
  ActionTile,
  RosterUnitInput,
} from '../src/types/game';

const meleeTile: ActionTile = {
  id: 'melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const rangedTile: ActionTile = {
  id: 'ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
  tiles: ActionTile[],
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 1 },
  attackTiles: tiles,
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [
    unit('p1-ranged', 'player1', [rangedTile]),
    unit('p1-melee', 'player1', [meleeTile]),
  ],
  [
    unit('p2-melee-1', 'player2', [meleeTile]),
    unit('p2-melee-2', 'player2', [meleeTile]),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const deployed = base.units.map(item => ({
  ...item,
  deployed: true,
  reserve: false,
  hp: 8,
  maxHp: 8,
  timeMarkers: 2,
}));
const p1 = deployed.find(item => item.player === 'player1')!;
const p2 = deployed.find(item => item.player === 'player2')!;

const policy = createHeuristicPolicy(1, undefined, 'hard', 'objective');

const choose = (
  slug: string,
  overrides: Record<string, unknown> = {},
): string | null => {
  useGameStore.setState({
    ...base,
    units: deployed,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    godHand: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 20, otraaks: 20, rouna: 20, noktiis: 20 },
    },
    faithMarkers: { player1: 0, player2: 20 },
    pendingAttackStage: null,
    pendingAreaTargets: [],
    lastMove: null,
    godReactionWindow: null,
    godStack: [],
    logs: [],
    matchFinished: false,
    ...overrides,
  } as never);
  const state = useGameStore.getState();
  const prompt: AgentPrompt = {
    id: `test-${slug}`,
    kind: 'godCard',
    player: 'player2',
    title: 'Окно Карт Богов',
    required: false,
    options: [
      { id: `card:${slug}`, label: slug },
      { id: 'pass', label: 'Пропустить' },
    ],
    payload: {
      stage: 'reactionWindow',
      pendingSlug: null,
      priority: 'player2',
    },
  };
  const decision = policy({
    state,
    observation: observationFor(state, 'player2'),
    prompt,
    commands: [
      { type: 'promptOption', optionId: `card:${slug}` },
      { type: 'promptOption', optionId: 'pass' },
    ],
  });
  return decision?.command.type === 'promptOption'
    ? decision.command.optionId
    : null;
};

const stage = (successes: number, targetId: string, damage = 2) => ({
  attackerId: p1.id,
  targetId,
  phase: 'attackAgility',
  attackDice: Array.from({ length: successes }, (_, index) => ({
    id: `die-${index}`,
    type: 'attack',
    face: 'success',
  })),
  defenseDice: [],
  steps: [],
  ctx: { action: { damage }, kind: 'melee' },
});

const expectChoice = (
  name: string,
  slug: string,
  overrides: Record<string, unknown>,
  expected: 'card' | 'pass',
) => {
  const choice = choose(slug, overrides);
  const ok =
    expected === 'card' ? choice === `card:${slug}` : choice === 'pass';
  if (!ok) {
    throw new Error(`${name}: получено «${choice ?? 'null'}» вместо ${expected}`);
  }
};

// «Провидение» — в начале Хода.
expectChoice('Провидение в начале Хода', 'providence', {
  phase: 'startOfTurn',
}, 'card');

// «Слово Войны» — выгодно при своём перевесе по атакам.
const p2Melee = deployed.filter(item => item.player === 'player2');
const p1Ranged = deployed.filter(item => item.player === 'player1');
expectChoice('Слово Войны при перевесе', 'word_of_war', {
  units: [
    ...p2Melee,
    ...p1Ranged.map(item => ({ ...item, attackTiles: [rangedTile] })),
  ],
}, 'card');
expectChoice('Слово Войны без перевеса', 'word_of_war', {
  units: [
    ...p1Ranged.map(item => ({ ...item, attackTiles: [meleeTile] })),
    ...p2Melee.map(item => ({ ...item, attackTiles: [rangedTile] })),
  ],
}, 'pass');

// «Возвращение» — только при погибшей Пехоте [Живой] в этом Ходу.
expectChoice('Возвращение без погибших', 'return', {
  phase: 'endOfTurn',
}, 'pass');
expectChoice('Возвращение с погибшим', 'return', {
  phase: 'endOfTurn',
  units: deployed.map(item =>
    item.id === p2.id
      ? {
          ...item,
          dead: true,
          hp: 0,
          diedTurn: 1,
          keywords: ['Живой'],
        }
      : item,
  ),
}, 'card');

// «Пламенная Земля» — по последнему Шагу.
expectChoice('Пламенная Земля без движения', 'flaming_earth', {}, 'pass');
expectChoice('Пламенная Земля после Шага', 'flaming_earth', {
  lastMove: { unitId: p1.id, hexes: 3 },
}, 'card');

// «Проворство» и «Плоть в Свет» — по ожидаемому урону.
expectChoice('Проворство при угрозе', 'agility', {
  pendingAttackStage: stage(2, p2.id),
}, 'card');
expectChoice('Проворство без угрозы', 'agility', {
  pendingAttackStage: stage(0, p2.id),
}, 'pass');
expectChoice('Плоть в Свет при угрозе', 'flesh_into_light', {
  pendingAttackStage: stage(2, p2.id),
}, 'card');
expectChoice('Плоть в Свет без угрозы', 'flesh_into_light', {
  pendingAttackStage: stage(0, p2.id),
}, 'pass');

// «Чемпион Смерти» — только как последний шанс.
expectChoice('Чемпион Смерти на здоровом', 'champion_of_death', {}, 'pass');
expectChoice('Чемпион Смерти на раненом', 'champion_of_death', {
  units: deployed.map(item =>
    item.id === p2.id ? { ...item, hp: 2 } : item,
  ),
}, 'card');

// «Помеха», «Щит Огня» — при успехах атаки; «Порча» — карточное преимущество.
expectChoice('Помеха при успехах', 'interference', {
  pendingAttackStage: stage(2, p2.id),
}, 'card');
expectChoice('Помеха без успехов', 'interference', {
  pendingAttackStage: stage(0, p2.id),
}, 'pass');
expectChoice('Щит Огня при успехах', 'shield_of_fire', {
  pendingAttackStage: stage(2, p2.id),
}, 'card');
expectChoice('Щит Огня без успехов', 'shield_of_fire', {
  pendingAttackStage: stage(0, p2.id),
}, 'pass');
expectChoice('Порча', 'spoilage', {}, 'card');

console.log('OK: бот оценивает карты новых окон по ситуации');
