/**
 * «Волна Страха» в окне начала Активации даёт Панику. Она должна сразу
 * отнять Маркер Времени, открыть Свободные Атаки при выходе из смежного
 * Гекса и только после их решения переместить миниатюру.
 */
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, GodCardInput, RosterUnitInput } from '../src/types/game';

const waveOfFear: GodCardInput = {
  slug: 'wave_of_fear',
  name: 'Волна Страха',
  faithCost: 5,
  domains: ['death'],
  tags: ['Ноктиис', 'Деспис'],
  rarity: 'rare',
  limit: 1,
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Все Миниатюры проходят Тест на Панику. Миниатюры, которые уже имеют Маркер Эффекта Паника, получают 1 Урон.',
  imageUrl: null,
};
const sword: ActionTile = {
  id: 'panic-start-sword',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'panic-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 30,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-active', 'Активная')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const active = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const ownZone = zones.find(zone => zone.player === 'player1')!;
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    !ownZone.hexsons.some(zoneHex => hexKey(zoneHex) === hexKey(hex)),
  )!;
const enemyHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;

useGameStore.setState({
  ...base,
  units: base.units.map(item =>
    item.id === active.id
      ? {
          ...item,
          position: center,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          timeMarkers: 2,
          stateMarkers: [],
          statuses: [],
          activated: false,
        }
      : {
          ...item,
          position: enemyHex,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          attackTiles: [sword],
          activated: false,
        },
  ),
  deploymentZones: zones,
  terrain: new Map(),
  whirlwinds: [],
  smokeCharges: [],
  poisonClouds: [],
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: {
    unitId: active.id,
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
    startPosition: center,
    startOrientation: 0,
  },
  pendingGodCard: waveOfFear,
  pendingGodCardPlayer: 'player2',
  resolvingGodCardPlayer: 'player2',
  godPriority: 'player2',
  godReactionWindow: {
    player: 'player2',
    timing: 'activationStart',
    title: 'Начало Активации: Волна Страха',
    key: 'test-activation-start-fear',
  },
  godHand: { player1: [], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  godStack: [],
  pendingExternalDamage: null,
  pendingExternalDamageQueue: [],
  pendingFreeAttackPlan: null,
  selectionStack: [],
  matchFinished: false,
  freeAttackPolicy: { player1: 'allow', player2: 'allow' },
  logs: [],
});

const originalRandom = Math.random;
Math.random = () => 0.9;
try {
  useGameStore.getState().playGodCard();
} finally {
  Math.random = originalRandom;
}

let state = useGameStore.getState();
const marked = state.units.find(item => item.id === active.id)!;
if (marked.stateMarkers.includes('panic')) {
  throw new Error('Паника осталась на миниатюре вместо срабатывания');
}
if (marked.timeMarkers !== 1) {
  throw new Error(`Паника не отняла Маркер Времени: ${marked.timeMarkers}`);
}
if (hexKey(marked.position) !== hexKey(center)) {
  throw new Error('Миниатюра переместилась до решения Свободных Атак');
}
const plan = state.pendingFreeAttackPlan;
if (!plan || plan.resume.kind !== 'panicMove') {
  throw new Error('Паника из окна Активации не открыла окно Свободных Атак');
}
const opportunity = plan.opportunities.find(
  item => item.attackerId === enemy.id,
);
if (!opportunity || hexKey(opportunity.targetPosition ?? { q: 99, r: 99 }) !== hexKey(center)) {
  throw new Error('Атака не направлена в покидаемый Гекс');
}

useGameStore.getState().resolveFreeAttackPlan('none');
state = useGameStore.getState();
const moved = state.units.find(item => item.id === active.id)!;
if (hexKey(moved.position) === hexKey(center)) {
  throw new Error('После отказа от Свободных Атак Паника не переместила миниатюру');
}
if (state.pendingFreeAttackPlan) {
  throw new Error('План Свободных Атак не закрылся');
}
if (state.godReactionWindow) {
  // После разрешения карты окно ответа ещё открыто; активация продолжится,
  // когда игрок закроет его.
  useGameStore.getState().passGodReactionWindow();
  state = useGameStore.getState();
}
const nextPrompt = promptFor(state);
if (!nextPrompt || nextPrompt.kind !== 'actionSelect') {
  throw new Error(
    `После Паники Активация не продолжилась: ${nextPrompt?.kind ?? 'нет окна'}`,
  );
}

console.log('activation-start-panic-smoke: ok');
