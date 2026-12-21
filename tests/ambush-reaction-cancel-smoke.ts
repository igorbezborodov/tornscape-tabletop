/**
 * «Засада» в ответ на Дальнюю Атаку: если цель вышла из дистанции,
 * атакующий уже потратил Действие, но бросок атаки не выполняется.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { attackDistance } from '../src/lib/footprint';
import { reactionChoicesFor, useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const ranged: ActionTile = {
  id: 'cancel-shot',
  name: 'Дальний выстрел',
  kind: 'rangedAttack',
  timeCost: 2,
  range: 1,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const ambush: ActionTile = {
  id: 'ambush-reaction',
  name: 'Засада',
  kind: 'reaction',
  reaction: true,
  timeCost: 1,
  range: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
  description: 'Переместиться на расстояние движения.',
};
const build = (
  tag: string,
  defs: Array<[string, ActionTile[]]>,
): RosterSelection => {
  const selection = createEmptySelection(300);
  defs.forEach(([name], index) => {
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
// Опасный Ландшафт вокруг цели оставляет единственный безопасный проход —
// в сторону от атакующего. Вихри сценария убираем, чтобы не менять картину.
const hazardHexes = [
  { q: 11, r: -1 },
  { q: 11, r: -2 },
  { q: 10, r: -2 },
  { q: 9, r: 0 },
  { q: 10, r: 0 },
];
for (const hex of [
  targetHex,
  attackerHex,
  distantHex,
  ...hazardHexes,
]) {
  expect(
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
    `Гекс ${hexKey(hex)} отсутствует на поле`,
  );
}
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
const target = units.find(item => item.id === targetBase.id)!;
const attackerUnit = units.find(item => item.id === attacker.id)!;
const initialDistance = attackDistance(
  attackerUnit,
  target,
  base.hexsonCenters,
  'ranged',
);
expect(
  initialDistance <= ranged.range,
  `Цель должна быть в дистанции до Реакции, получено ${initialDistance}`,
);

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

const beforeReaction = useGameStore.getState();
const choices = reactionChoicesFor(beforeReaction);
const targetChoice = choices.find(choice => choice.unitId === targetBase.id);
expect(Boolean(targetChoice), 'Реакция «Засада» не появилась в списке Реакций');
expect(
  Boolean(targetChoice?.tiles.some(tile => tile.id === ambush.id)),
  'В списке Реакций цели нет «Засады»',
);

useGameStore.getState().declareReaction(targetBase.id, 'action', ambush.id);

const choice = useGameStore.getState().pendingAbilityChoice;
expect(choice?.id === 'ambushDestination', 'Игрок должен выбрать клетку Засады');
expect(!useGameStore.getState().units.find(u => u.id === targetBase.id)!.activated,
  'Реакция потрачена до выбора Гекса');
useGameStore.getState().resolveAbilityChoice('99,99');
expect(useGameStore.getState().pendingAbilityChoice === choice, 'Принят недоступный Гекс');
useGameStore.getState().resolveAbilityChoice('cancelAmbush');
expect(!useGameStore.getState().units.find(u => u.id === targetBase.id)!.activated,
  'Отмена потратила активацию');
useGameStore.getState().declareReaction(targetBase.id, 'action', ambush.id);
useGameStore.getState().resolveAbilityChoice('7,-1');

const after = useGameStore.getState();
const targetAfter = after.units.find(item => item.id === targetBase.id)!;
const attackerAfter = after.units.find(item => item.id === attacker.id)!;
const distanceAfter = attackDistance(
  attackerAfter,
  targetAfter,
  after.hexsonCenters,
  'ranged',
);
expect(
  hexKey(targetAfter.position) !== hexKey(targetHex),
  '«Засада» не переместила цель',
);
expect(
  distanceAfter > ranged.range,
  `Цель должна выйти из дистанции, получено ${distanceAfter}`,
);
expect(targetAfter.activated, 'Цель после Реакции должна быть активирована');
expect(
  targetAfter.timeMarkers === 1,
  `Реакция должна потратить 1 Маркер Времени, осталось ${targetAfter.timeMarkers}`,
);
expect(
  attackerAfter.timeMarkers === 3,
  `Атакующий должен потратить 2 Маркера Времени, осталось ${attackerAfter.timeMarkers}`,
);
expect(
  after.activation?.usage.actionIds.includes(ranged.id) === true,
  'Действие атаки не учтено в использованных Действиях',
);
expect(
  after.activation?.usage.attackUsed === true,
  'Атака должна считаться использованной',
);
expect(
  after.activation?.usage.timeSpent === ranged.timeCost,
  `Потрачено времени: ${after.activation?.usage.timeSpent}, ожидалось ${ranged.timeCost}`,
);
expect(
  after.activation?.selectedActionId === null &&
    after.activation?.selectedTargetId === null,
  'Выбор атаки не сброшен после отмены',
);
expect(
  after.pendingAttackStage === null && after.pendingAttack === null,
  'Бросок отменённой атаки не должен начинаться',
);
expect(
  after.logs.some(log => log.text.includes('Атака «Дальний выстрел» отменена')),
  'В журнале нет сообщения об отмене атаки',
);
expect(
  after.logs.some(log => log.text.includes('бросок атаки не выполняется')),
  'В журнале нет пояснения, что бросок не выполняется',
);

console.log('OK: «Засада» выводит цель из дистанции, атака отменяется с тратой Действия');
