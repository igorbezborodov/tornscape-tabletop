/**
 * Свободная Атака человека при выходе из ближнего боя должна открывать
 * окно выбора и пошаговую атаку, даже если цель уходит из радиуса атаки.
 * Раньше выбор действия строился по Гексу назначения, поэтому для
 * дальнего рывка возможность не попадала в план и атака разрешалась
 * синхронно, без окна и перебросов.
 */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { promptFor } from '../src/agent/prompts';
import { AgentRunner } from '../src/agent/runner';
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
  damage: 2,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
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
      id: 'bot',
      name: 'Вольф',
      size: 'infantry',
      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 1, agility: 0 },
      attackTiles: [rush],
      points: 50,
      isLeader: true,
    },
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const human = base.units.find(unit => unit.player === 'player1')!;
const bot = base.units.find(unit => unit.player === 'player2')!;
const botHex = base.grid[0]!;
const humanHex = hexNeighbors(botHex).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
// Цель рывка — за пределами досягаемости меча: важно, что Свободная
// Атака бьёт по Гексу выхода, а не по Гексу назначения.
const destination = base.grid.find(
  hex =>
    hexDistance(hex, humanHex) === 2 &&
    hexDistance(hex, botHex) <= 2 &&
    hexDistance(hex, botHex) > 0,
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
const botUnit: Unit = {
  ...bot,
  position: botHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  attackTiles: [rush],
};
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === human.id ? humanUnit : unit.id === bot.id ? botUnit : unit,
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: bot.id,
  activation: {
    unitId: bot.id,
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
} finally {
  Math.random = originalRandom;
}

const planned = store.getState();
const plan = planned.pendingFreeAttackPlan;
if (!plan) {
  throw new Error('Свободная Атака при выходе из ближнего боя не попала в план');
}
if (plan.player !== 'player1') {
  throw new Error(`Планом Свободных Атак владеет ${plan.player}, а не человек`);
}
const opportunity = plan.opportunities[0];
if (!opportunity) throw new Error('В плане нет ни одной Свободной Атаки');
if (
  hexKey(opportunity.targetPosition ?? { q: 0, r: 0 }) !== hexKey(botHex)
) {
  throw new Error('Свободная Атака направлена не в Гекс выхода');
}
if (!opportunity.tiles.some(tile => tile.id === sword.id)) {
  throw new Error('Для Свободной Атаки не предложено действие «Удар»');
}
if (planned.units.find(unit => unit.id === bot.id)!.hp !== 10) {
  throw new Error('Свободная Атака разрешилась до решения игрока');
}

const originalAttackRandom = Math.random;
Math.random = () => 0;
store.getState().resolveFreeAttackPlan('all');
let stage = store.getState().pendingAttackStage;
if (!stage || stage.role !== 'free' || stage.phase !== 'attackAgility') {
  throw new Error(
    `Не открыто пошаговое окно Свободной Атаки: ${stage?.role}/${stage?.phase}`,
  );
}
const prompt = promptFor(store.getState());
if (prompt?.kind !== 'attackStage' || prompt.player !== 'player1') {
  throw new Error(
    `Окно Свободной Атаки принадлежит ${prompt?.player}, а не человеку`,
  );
}
if (store.getState().units.find(unit => unit.id === bot.id)!.hp !== 10) {
  throw new Error('Урон применён вместе с запуском окна Свободной Атаки');
}

const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'human' },
    player2: {
      kind: 'bot',
      profile: 'balanced',
      difficulty: 'hard',
      seed: 1,
    },
  },
});
for (let step = 0; step < 4; step += 1) {
  runner.step();
  stage = store.getState().pendingAttackStage;
  if (!stage || stage.phase !== 'attackAgility') {
    throw new Error('Бот продвинул Свободную Атаку, принадлежащую человеку');
  }
}
if (store.getState().units.find(unit => unit.id === bot.id)!.hp !== 10) {
  throw new Error('Бот завершил Свободную Атаку за человека');
}

// Человек проходит этапы сам; проверяем, что атака доходит до урона.
let guard = 0;
while (store.getState().pendingAttackStage && guard < 24) {
  store.getState().continueAttack(true);
  guard += 1;
}
Math.random = originalAttackRandom;
if (store.getState().pendingAttackStage) {
  throw new Error('Пошаговая Свободная Атака не завершилась');
}
if (store.getState().units.find(unit => unit.id === bot.id)!.hp >= 10) {
  throw new Error('Подтверждённая Свободная Атака не нанесла урон');
}

console.log('free-attack-human-window-smoke: ok');
