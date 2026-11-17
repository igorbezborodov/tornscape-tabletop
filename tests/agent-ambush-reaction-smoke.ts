/**
 * Бот-защитник должен сам заявить Реакцию «Засада» в окне Шага 6 и не
 * зависнуть в этом окне: после Реакции атака отменяется, а Активация
 * атакующего продолжается.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { AgentRunner } from '../src/agent/runner';
import type { ControllerConfig } from '../src/agent/types';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const ranged: ActionTile = {
  id: 'agent-cancel-shot',
  name: 'Дальний выстрел',
  kind: 'rangedAttack',
  timeCost: 2,
  range: 1,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const ambush: ActionTile = {
  id: 'agent-ambush-reaction',
  name: 'Засада',
  kind: 'reaction',
  reaction: true,
  timeCost: 1,
  range: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
  description: 'Переместиться на расстояние движения.',
};
const unit = (
  id: string,
  name: string,
  tiles: ActionTile[],
): RosterUnitInput => ({
  id,
  name,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
});
const build = (
  tag: string,
  defs: Array<[string, ActionTile[]]>,
): RosterSelection => {
  const selection = createEmptySelection(300);
  defs.forEach(([name, tiles], index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = tag;
  return selection;
};

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(
    build('p1', [
      ['Атакующий', [ranged]],
      ['Дальний', []],
    ]),
  ),
  expandUnitsForBattle(build('p2', [['Цель', [ambush]]])),
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const p1 = base.units.filter(item => item.player === 'player1');
const targetBase = base.units.find(item => item.player === 'player2')!;
const attacker = p1[0]!;
const distant = p1[1]!;
const targetHex = { q: 10, r: -1 };
const attackerHex = { q: 13, r: -1 };
const distantHex = { q: 5, r: -1 };
const hazardHexes = [
  { q: 11, r: -1 },
  { q: 11, r: -2 },
  { q: 10, r: -2 },
  { q: 9, r: 0 },
  { q: 10, r: 0 },
];
const terrain = new Map(
  hazardHexes.map(hex => [
    hexKey(hex),
    { type: 'flame' as const, coverBonus: 0 },
  ]),
);
const units = base.units.map(item => {
  if (item.id === attacker.id) {
    return {
      ...item,
      position: attackerHex,
      size: 'infantry' as const,
      orientation: 0,
      deployed: true,
      reserve: false,
      hp: 10,
      maxHp: 10,
      activated: false,
      timeMarkers: 5,
      attackTiles: [ranged],
    };
  }
  if (item.id === distant.id) {
    return {
      ...item,
      position: distantHex,
      size: 'infantry' as const,
      orientation: 0,
      deployed: true,
      reserve: false,
      hp: 10,
      maxHp: 10,
      activated: false,
      timeMarkers: 3,
      attackTiles: [],
    };
  }
  if (item.id === targetBase.id) {
    return {
      ...item,
      position: targetHex,
      size: 'infantry' as const,
      orientation: 0,
      deployed: true,
      reserve: false,
      hp: 10,
      maxHp: 10,
      activated: false,
      timeMarkers: 2,
      attackTiles: [ambush],
      stateMarkers: [],
      statuses: [],
    };
  }
  return item;
});
useGameStore.setState({
  ...base,
  units,
  terrain,
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  selectionStack: [],
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  defenseChoice: 'defend',
  matchFinished: false,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: ranged.id,
    reachable: [],
    targetIds: [targetBase.id],
    selectedTargetId: targetBase.id,
    targetConfirmed: false,
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
});

const controller = (seed: number): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty: 'normal',
  seed,
});
const runner = new AgentRunner({
  controllers: {
    player1: controller(1),
    player2: controller(2),
  },
  reactions: true,
});

const reactionDecision = runner.step();
expect(Boolean(reactionDecision), 'Бот не принял решение в окне Реакций');
expect(
  reactionDecision?.command.type === 'declareReaction' &&
    reactionDecision.command.unitId === targetBase.id &&
    reactionDecision.command.reaction === 'action' &&
    reactionDecision.command.tileId === ambush.id,
  `Бот-защитник не заявил «Засаду»: ${JSON.stringify(reactionDecision?.command)}`,
);

const afterReaction = useGameStore.getState();
const targetAfter = afterReaction.units.find(
  item => item.id === targetBase.id,
)!;
expect(targetAfter.activated, 'Бот-защитник не потратил Активацию на Реакцию');
expect(
  afterReaction.activation?.usage.actionIds.includes(ranged.id) === true &&
    afterReaction.activation?.selectedTargetId === null,
  'Отменённая атака не учтена как потраченное Действие',
);
expect(
  afterReaction.pendingAttackStage === null &&
    afterReaction.pendingAttack === null,
  'После отмены не должно открываться окно броска атаки',
);

const nextDecision = runner.step();
expect(
  Boolean(nextDecision),
  'Бот завис в окне Реакций: следующего решения нет',
);
expect(
  nextDecision?.command.type !== 'declareReaction',
  `Бот повторно заявляет Реакцию вместо продолжения Активации: ${JSON.stringify(nextDecision?.command)}`,
);
const afterNext = useGameStore.getState();
expect(
  afterNext.activation?.unitId === attacker.id,
  'Активация атакующего прервалась после Реакции',
);

console.log('OK: бот сам заявляет «Засаду» и не зависает в окне Реакций');
