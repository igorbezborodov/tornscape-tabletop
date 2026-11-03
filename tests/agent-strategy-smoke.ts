/**
 * Многотуровый план: бот учитывает цели сценария, ключевых врагов и
 * защиту своих миниатюр на горизонте нескольких ходов.
 */
import {
  describeStrategicPlan,
  strategicCommandBonus,
  strategicPlanFor,
} from '../src/agent/strategy';
import type { AgentPrompt } from '../src/agent/types';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  isLeader: boolean,
  points = 50,
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 12,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points,
  isLeader,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [
    unit('own-leader', true, 100),
    unit('own-soldier', false, 40),
  ],
  [
    unit('enemy-leader', true, 100),
    unit('enemy-soldier', false, 40),
    unit('enemy-extra-1', false, 10),
    unit('enemy-extra-2', false, 10),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const ownLeader = base.units.find(entry => entry.name === 'own-leader')!;
const ownSoldier = base.units.find(entry => entry.name === 'own-soldier')!;
const enemyLeader = base.units.find(entry => entry.name === 'enemy-leader')!;
const enemySoldier = base.units.find(entry => entry.name === 'enemy-soldier')!;
const enemyExtra = base.units.find(entry => entry.name === 'enemy-extra-2')!;
const cells = base.grid;
const center = cells.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const objectiveHex = cells.find(
  hex => hexKey(hex) !== hexKey(center),
)!;
const nearHex = cells.find(
  hex =>
    hexKey(hex) !== hexKey(center) &&
    hexKey(hex) !== hexKey(objectiveHex),
)!;
const farHex = cells[cells.length - 1]!;
const units = base.units.map(entry => {
  if (entry.id === ownLeader.id) {
    return {
      ...entry,
      position: center,
      deployed: true,
      reserve: false,
      hp: 12,
      maxHp: 12,
    };
  }
  if (entry.id === ownSoldier.id) {
    return {
      ...entry,
      position: nearHex,
      deployed: true,
      reserve: false,
    };
  }
  return {
    ...entry,
    position: entry.id === enemyLeader.id ? objectiveHex : farHex,
    deployed: true,
    reserve: false,
  };
});
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: ownLeader.id,
  activation: {
    unitId: ownLeader.id,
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
    whirlwindHits: [],
    whirlwindStabilized: [],
  },
  units,
  scenarioMarkers: [
    {
      id: 'objective-1',
      kind: 'common',
      position: objectiveHex,
      owner: null,
      carrierUnitId: null,
    },
  ],
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const state = useGameStore.getState();
const plan = strategicPlanFor(state, 'player1');
if (plan.horizon < 2 || plan.horizon > 3) {
  throw new Error(`Ожидался горизонт 2–3 хода, получено ${plan.horizon}`);
}
if (!plan.turns || plan.turns.length !== plan.horizon) {
  throw new Error('План не разложен по ходам');
}
if (!plan.current.keyEnemyIds.includes(enemyLeader.id)) {
  throw new Error('В плане нет ключевого врага-Лидера');
}
if (!plan.current.protectUnitIds.includes(ownLeader.id)) {
  throw new Error('В плане нет защиты своего Лидера');
}
if (plan.current.objectiveHexes.length === 0) {
  throw new Error('В плане нет целей сценария');
}
if (!describeStrategicPlan(plan).includes('горизонт')) {
  throw new Error('Описание плана не содержит горизонт');
}

const prompt = {
  kind: 'movement',
  player: 'player1',
  title: '',
  required: true,
  options: [],
  payload: { purpose: 'moveDestination' },
  id: 'strategy-test',
} as AgentPrompt;

const towardObjective = strategicCommandBonus(plan, state, prompt, {
  type: 'move',
  to: objectiveHex,
  path: [center, objectiveHex],
});
const awayFromObjective = strategicCommandBonus(plan, state, prompt, {
  type: 'move',
  to: farHex,
  path: [center, farHex],
});
if (!(towardObjective > awayFromObjective)) {
  throw new Error(
    `План не приближает к цели: к цели ${towardObjective}, от цели ${awayFromObjective}`,
  );
}

const keyTarget = strategicCommandBonus(plan, state, prompt, {
  type: 'selectAttackTarget',
  targetId: enemyLeader.id,
});
const ordinaryTarget = strategicCommandBonus(plan, state, prompt, {
  type: 'selectAttackTarget',
  targetId: enemyExtra.id,
});
if (!(keyTarget > ordinaryTarget)) {
  throw new Error(
    `План не выделяет ключевую цель: ключевая ${keyTarget}, обычная ${ordinaryTarget}`,
  );
}

console.log('OK: многотуровый план бота');
