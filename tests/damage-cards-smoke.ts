import { useGameStore } from '../src/store/gameStore';
import { emptyStats } from '../src/lib/scenarios';
import type { GodCardInput, Unit } from '../src/types/game';

const store = useGameStore;
const unit = (
  id: string,
  player: 'player1' | 'player2',
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 't',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  hp: 10,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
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
const card = (slug: string, name: string): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
});
const setup = (units: Unit[], god: GodCardInput) => {
  store.getState().resetGame();
  store.setState({
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: 'a',
    activation: {
      unitId: 'a',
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
    },
    terrain: new Map(),
    faithByDomain: {
      player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
      player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    },
    godHand: { player1: [god], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: god,
    resolvingGodCardPlayer: 'player1',
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
  });
};

const completeGodAttack = () => {
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage) {
    throw new Error('Пошаговая атака Карты Бога не завершилась');
  }
};

for (const [slug, name] of [
  ['current_of_chaos', 'Течение Хаоса'],
  ['ray_of_chaos', 'Луч Хаоса'],
] as const) {
  setup([unit('a', 'player1'), unit('b', 'player2')], card(slug, name));
  store.getState().playGodCard('b');
  completeGodAttack();
  const b = store.getState().units.find(item => item.id === 'b')!;
  console.log(slug, b.stateMarkers, b.hp);
  if (b.stateMarkers.length === 0) {
    throw new Error(`${slug} не наложил Маркер Состояния`);
  }
}

const originalRandom = Math.random;
Math.random = () => 0.9;
try {
  setup(
    [
      unit('a', 'player1'),
      unit('b', 'player2'),
      unit('c', 'player2', { position: { q: 1, r: 0 } }),
    ],
    card('searing_beam', 'Опаляющий Луч'),
  );
  store.getState().playGodCard('b');
  completeGodAttack();
} finally {
  Math.random = originalRandom;
}
const blinded = store.getState().units.find(item => item.id === 'c')!;
console.log('searing beam', blinded.statuses);
if (!blinded.statuses.includes('blinded')) {
  throw new Error('Опаляющий Луч не ослепил соседнего врага');
}
console.log('OK damage cards');
