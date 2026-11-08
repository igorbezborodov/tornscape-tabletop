/**
 * Гибель активной миниатюры от Свободной Атаки должна завершать её
 * Активацию и передавать очередь оппоненту, а не позволять тому же игроку
 * активировать следующую миниатюру.
 */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const rush: ActionTile = {
  id: 'test-rush',
  name: 'ЯРОСТНЫЙ РЫВОК',
  kind: 'rush',
  timeCost: 2,
  range: 7,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const sword: ActionTile = {
  id: 'test-sword',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 9,
  damageType: 'physical',
  pool: { attack: 5, agility: 0, mastery: 0 },
};

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    {
      id: 'human',
      name: 'Экзо-рыцарь',
      size: 'infantry',
      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 1, agility: 0 },
      attackTiles: [sword],
      points: 50,
      isLeader: true,
    },
  ],
  [
    {
      id: 'bot-dies',
      name: 'Вольф',
      size: 'infantry',
      maxHp: 5,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 0, agility: 0 },
      attackTiles: [rush],
      points: 50,
      isLeader: true,
    },
    {
      id: 'bot-next',
      name: 'Второй бот',
      size: 'infantry',
      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 0, agility: 0 },
      attackTiles: [],
      points: 50,
      isLeader: false,
    },
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const human = base.units.find(unit => unit.player === 'player1')!;
const dying = base.units.find(unit => unit.id.includes('bot-dies'))!;
const nextBot = base.units.find(unit => unit.id.includes('bot-next'))!;
const botHex = base.grid[0]!;
const humanHex = hexNeighbors(botHex).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const destination = base.grid.find(
  hex =>
    hexDistance(hex, humanHex) === 2 &&
    hexDistance(hex, botHex) > 0 &&
    hexDistance(hex, botHex) <= 2,
)!;

const humanUnit: Unit = {
  ...human,
  position: humanHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  attackTiles: [sword],
};
const dyingUnit: Unit = {
  ...dying,
  position: botHex,
  deployed: true,
  reserve: false,
  hp: 1,
  maxHp: 5,
  timeMarkers: 2,
  activated: false,
  attackTiles: [rush],
};
const nextUnit: Unit = {
  ...nextBot,
  position: { q: botHex.q + 1, r: botHex.r + 1 },
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  attackTiles: [],
};
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === human.id
      ? humanUnit
      : unit.id === dying.id
        ? dyingUnit
        : unit.id === nextBot.id
          ? nextUnit
          : unit,
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: dying.id,
  activation: {
    unitId: dying.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: rush.id,
    reachable: [destination],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: botHex,
  },
  pendingAbilityChoice: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
  freeAttackPolicy: { player1: 'allow', player2: 'allow' },
});

const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().moveActiveUnit(destination);
  const plan = store.getState().pendingFreeAttackPlan;
  if (!plan) {
    throw new Error('Свободная Атака при выходе из ближнего боя не объявлена');
  }
  store.getState().resolveFreeAttackPlan('all');
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
} finally {
  Math.random = originalRandom;
}

const state = store.getState();
const dead = state.units.find(unit => unit.id === dying.id)!;
if (!dead.dead) {
  throw new Error('Активная миниатюра не погибла от Свободной Атаки');
}
if (state.activation || state.activeUnitId) {
  throw new Error('Активация погибшей миниатюры не завершилась');
}
if (state.pendingFreeAttackSequence || state.pendingAttackStage) {
  throw new Error('Остались окна прерванной Свободной Атаки');
}
if (state.currentPlayer !== 'player1') {
  throw new Error(
    `Очередь не перешла человеку: ${state.currentPlayer}, а бот готов активировать следующую миниатюру`,
  );
}
const next = state.units.find(unit => unit.id === nextBot.id)!;
if (next.activated) {
  throw new Error('Вторая миниатюра бота активировалась вместо перехода хода');
}
const prompt = promptFor(state);
if (prompt?.kind !== 'activationSelect' || prompt.player !== 'player1') {
  throw new Error(
    `После гибели ожидалась активация игрока 1, получено ${prompt?.kind}/${prompt?.player}`,
  );
}

console.log('free-attack-active-death-handoff-smoke: ok');
