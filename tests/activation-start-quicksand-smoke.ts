/**
 * «Зыбучие Пески» в окне начала Активации: Замедление выбирается позже,
 * при выборе Гексона, но должно сработать в этой же Активации.
 */
import { hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const quicksand: GodCardInput = {
  slug: 'quicksand',
  name: 'Зыбучие Пески',
  faithCost: 5,
  domains: ['life'],
  tags: ['Роуна'],
  rarity: 'uncommon',
  limit: 2,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText:
    'Выберите Регион на поле: Пехотные и Крупные Пехотные враги в нём получают Маркер Замедлен.',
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
const targetCenter = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })[0]!;
useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === target.id
      ? {
          ...item,
          position: targetCenter,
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
    startPosition: targetCenter,
    startOrientation: 0,
  },
  godHand: { player1: [], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  godStack: [],
  pendingGodCard: quicksand,
  pendingGodCardPlayer: caster.player,
  resolvingGodCardPlayer: caster.player,
  godPriority: caster.player,
  godReactionWindow: {
    player: caster.player,
    timing: 'activationStart',
    title: 'Начало Активации: Зыбучие Пески',
    key: 'test-activation-start-quicksand',
  },
  pendingExternalDamage: null,
  pendingExternalDamageQueue: [],
  pendingFreeAttackPlan: null,
  selectionStack: [],
  matchFinished: false,
});

useGameStore.getState().playGodCard();
const center = hexsonOf(targetCenter, useGameStore.getState().hexsonCenters);
useGameStore.getState().chooseGodHex(center);

const after = useGameStore.getState();
const marked = after.units.find(item => item.id === target.id)!;
if (marked.stateMarkers.includes('slowed')) {
  throw new Error('Замедление от «Зыбучих Песков» не сработало в текущей Активации');
}
if (marked.slowPenalty !== 2) {
  throw new Error(
    `«Зыбучие Пески» не уменьшили движение: slowPenalty=${marked.slowPenalty}`,
  );
}

console.log('activation-start-quicksand-smoke: ok');
