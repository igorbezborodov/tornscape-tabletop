/** Свободная Атака возникает при выходе из ближнего боя, а не при входе в него. */
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const step: ActionTile = {
  id: 'test-step', name: 'Шаг', kind: 'step', timeCost: 1, range: 3,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const sword: ActionTile = {
  id: 'test-sword', name: 'Удар', kind: 'meleeAttack', timeCost: 1,
  range: 1, damage: 2, damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const store = useGameStore;
const completeFreeAttackStages = () => {
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage) {
    throw new Error('Пошаговая Свободная Атака не завершилась');
  }
};
const run = (
  startAdjacent: boolean,
  declineFreeAttacks = false,
): { hp: number; logs: string[] } => {
  store.getState().startGameWithRosters(
    [{ id: 'mover', name: 'Хадир-Шадар', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 0, agility: 0 }, attackTiles: [], points: 50, isLeader: true }],
    [{ id: 'enemy', name: 'Бессмертный', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 0 }, attackTiles: [], points: 50, isLeader: true }],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = store.getState();
  const mover = base.units.find(unit => unit.player === 'player1')!;
  const enemy = base.units.find(unit => unit.player === 'player2')!;
  const enemyHex = base.grid[0]!;
  const start = startAdjacent
    ? hexNeighbors(enemyHex).find(hex => base.grid.some(cell => hexKey(cell) === hexKey(hex)))!
    : base.grid.find(hex => hexDistance(hex, enemyHex) === 3)!;
  const target = startAdjacent
    ? base.grid.find(hex => hexDistance(hex, enemyHex) === 2 && hexDistance(hex, start) <= 2)!
    : base.grid.find(hex => hexDistance(hex, enemyHex) === 1 && hexDistance(hex, start) <= 3)!;
  if (!start || !target) throw new Error('Не найдены Гексы для проверки');
  const moverUnit: Unit = {
    ...mover, position: start, deployed: true, reserve: false, hp: 10,
    maxHp: 10, timeMarkers: 2, activated: false, defensePool: { defense: 0, agility: 0 },
    attackTiles: [step],
  };
  const enemyUnit: Unit = {
    ...enemy, position: enemyHex, deployed: true, reserve: false, hp: 10, maxHp: 10, timeMarkers: 2, activated: false, attackTiles: [sword],
    defensePool: { defense: 1, agility: 0 },
  };
  store.setState({
    ...base,
    units: base.units.map(unit =>
      unit.id === mover.id ? moverUnit : unit.id === enemy.id ? enemyUnit : unit,
    ),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: mover.id,
    activation: {
      unitId: mover.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: step.id, reachable: [target], targetIds: [],
      hazardsTriggered: [], selectedTargetId: null, counterOptions: [],
      pendingCounters: [], startPosition: start,
    },
    pendingAbilityChoice: null, selectionStack: [], logs: [], matchFinished: false,
    freeAttackPolicy: {
      player1: 'allow',
      player2: declineFreeAttacks ? 'decline' : 'allow',
    },
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().moveActiveUnit(target);
    if (store.getState().pendingFreeAttackPlan) {
      store
        .getState()
        .resolveFreeAttackPlan(declineFreeAttacks ? 'none' : 'all');
      if (!declineFreeAttacks) completeFreeAttackStages();
    }
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  return {
    hp: state.units.find(unit => unit.id === mover.id)!.hp,
    logs: state.logs.map(entry => entry.text),
  };
};

const approach = run(false);
if (approach.hp < 10) throw new Error('Свободная Атака сработала при входе в ближний бой');
if (approach.logs.some(text => text.includes('Свободная Атака'))) {
  throw new Error('При подходе в журнале появилась Свободная Атака');
}
const retreat = run(true);
if (retreat.hp >= 10) throw new Error('При выходе из ближнего боя Свободная Атака не сработала');
if (!retreat.logs.some(text => text.includes('Свободная Атака'))) {
  throw new Error('Нет записи о Свободной Атаке при выходе');
}

const declined = run(true, true);
if (declined.hp < 10) {
  throw new Error('Свободная Атака сработала после отказа игрока');
}
if (declined.logs.some(text => text.includes('Свободная Атака'))) {
  throw new Error('При отказе в журнале осталась Свободная Атака');
}

console.log('free-attack-approach-smoke: ok');
