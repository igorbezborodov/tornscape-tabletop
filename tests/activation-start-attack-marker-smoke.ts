/**
 * Карта Бога с атакой в окне начала Активации: Маркер, наложенный до/после
 * атаки, должен сработать в этой же Активации, а не ждать следующей.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 5,
  domains: ['death'],
  tags: ['Ноктиис'],
  rarity: 'uncommon',
  limit: 2,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушен. Провести Атаку: 1 1',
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
  pendingGodCard: lightning,
  pendingGodCardPlayer: caster.player,
  resolvingGodCardPlayer: caster.player,
  godPriority: caster.player,
  godReactionWindow: {
    player: caster.player,
    timing: 'activationStart',
    title: 'Начало Активации: Молния',
    key: 'test-activation-start-lightning',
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
  for (
    let guard = 0;
    guard < 24 && useGameStore.getState().pendingAttackStage;
    guard += 1
  ) {
    useGameStore.getState().continueAttack(true);
  }
} finally {
  Math.random = originalRandom;
}

const after = useGameStore.getState();
const marked = after.units.find(item => item.id === target.id)!;
if (marked.stateMarkers.includes('stunned')) {
  throw new Error('Оглушение от «Молнии» не сработало в текущей Активации');
}
if (marked.timeMarkers !== 1) {
  throw new Error(
    `Оглушение от «Молнии» не отняло Маркер Времени: ${marked.timeMarkers}`,
  );
}

console.log('activation-start-attack-marker-smoke: ok');
