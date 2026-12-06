/**
 * Маркеры, полученные Картой Бога в окне начала Активации, должны
 * сработать сразу: Замедление уменьшает движение этой Активации,
 * Оглушение отнимает Маркер Времени, Отравление ставит урон в окно.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const disease: GodCardInput = {
  slug: 'disease',
  name: 'Болезнь',
  faithCost: 5,
  domains: ['death'],
  tags: ['Ноктиис'],
  rarity: 'uncommon',
  limit: 2,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает Маркеры Эффектов Отравлен, Оглушен и Замедлен.',
  imageUrl: null,
};

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [unit('target', 'player1')],
  [unit('caster', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const target = base.units.find(item => item.player === 'player1')!;
const caster = base.units.find(item => item.player === 'player2')!;
const targetHex = base.grid[0]!;
useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === target.id
      ? {
          ...item,
          position: targetHex,
          deployed: true,
          reserve: false,
          hp: 6,
          maxHp: 6,
          timeMarkers: 2,
          stateMarkers: [],
          slowPenalty: 0,
        }
      : {
          ...item,
          deployed: true,
          reserve: false,
          hp: 6,
          maxHp: 6,
        },
  ),
  terrain: new Map(),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: target.id,
  activation: {
    unitId: target.id,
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
    startPosition: targetHex,
    startOrientation: 0,
  },
  godHand: { player1: [], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  godStack: [],
  pendingGodCard: disease,
  pendingGodCardPlayer: caster.player,
  resolvingGodCardPlayer: caster.player,
  godPriority: caster.player,
  godReactionWindow: {
    player: caster.player,
    timing: 'activationStart',
    title: 'Начало Активации: Болезнь',
    key: 'test-activation-start-disease',
  },
  pendingExternalDamage: null,
  pendingExternalDamageQueue: [],
  pendingFreeAttackPlan: null,
  pendingFreeAttackSequence: null,
  selectionStack: [],
  matchFinished: false,
});

const originalRandom = Math.random;
Math.random = () => 0.1;
try {
  useGameStore.getState().playGodCard(target.id);
} finally {
  Math.random = originalRandom;
}

const after = useGameStore.getState();
const marked = after.units.find(item => item.id === target.id)!;
if (marked.timeMarkers !== 1) {
  throw new Error(
    `Оглушение не отняло Маркер Времени: ${marked.timeMarkers}`,
  );
}
if (marked.slowPenalty !== 2) {
  throw new Error(
    `Замедление не уменьшило движение: slowPenalty=${marked.slowPenalty}`,
  );
}
if (!marked.stateMarkers.includes('poisoned')) {
  throw new Error('Отравление не осталось на миниатюре');
}
if (marked.stateMarkers.includes('stunned')) {
  throw new Error('Оглушение осталось после срабатывания');
}
if (marked.stateMarkers.includes('slowed')) {
  throw new Error('Замедление осталось после срабатывания');
}
if (!after.pendingExternalDamage) {
  throw new Error('Урон Отравления не попал в окно внешнего урона');
}

console.log('activation-start-markers-smoke: ok');
