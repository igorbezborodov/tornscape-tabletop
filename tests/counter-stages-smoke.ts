import assert from 'node:assert/strict';
/**
 * Встречная Атака проходит отдельные окна этапов до основной атаки,
 * а после последней Встречной Атаки автоматически начинается основная.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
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
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;

const mainTile: ActionTile = {
  id: 'stage-main',
  name: 'Тестовая основная атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const counterTile: ActionTile = {
  id: 'stage-counter',
  name: 'Тестовая Встречная Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const attacker = {
  ...attackerBase,
  position: center,
  size: 'infantry' as const,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  equipmentBonuses: undefined,
  keywords: [],
  abilities: [],
  effects: [],
  properties: undefined,
  defenseArcs: undefined,
  technique: undefined,
  attackTiles: [mainTile],
  timeMarkers: 2,
  activated: false,
};
const target = {
  ...targetBase,
  position: targetHex,
  size: 'infantry' as const,
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  equipmentBonuses: undefined,
  keywords: [],
  abilities: [],
  effects: [],
  properties: undefined,
  defenseArcs: undefined,
  technique: undefined,
  defensePool: { defense: 2, agility: 0 },
  defenseBonus: 0,
  attackTiles: [counterTile],
  timeMarkers: 2,
  activated: false,
};

store.setState({
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: mainTile.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [
      {
        unitId: target.id,
        name: target.name,
        tiles: [{ id: counterTile.id, name: counterTile.name }],
      },
    ],
    pendingCounters: [{ unitId: target.id, tileId: counterTile.id }],
    counterDefenseChoice: 'defend',
  },
  pendingAttackStage: null,
  pendingCounterPlan: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  matchFinished: false,
});

const beforeCounter = store.getState();
store.getState().confirmAttack(target.id, { skipReactions: true });

let stage = store.getState().pendingAttackStage;
if (!stage || stage.role !== 'counter') {
  throw new Error('Встречная Атака не открыла отдельное окно этапов');
}
if (stage.attackerId !== target.id || stage.targetId !== attacker.id) {
  throw new Error('В окне Встречной Атаки перепутаны атакующий и цель');
}

let guard = 0;
while (
  store.getState().pendingAttackStage?.role === 'counter' &&
  guard < 12
) {
  store.getState().continueAttack(true);
  guard += 1;
}

const afterCounters = store.getState();
if (guard >= 12) {
  throw new Error('Встречная Атака не завершила этапы');
}
if (afterCounters.pendingCounterPlan?.results.length !== 1) {
  throw new Error('Результат Встречной Атаки не сохранён');
}
stage = afterCounters.pendingAttackStage;
if (!stage || stage.role === 'counter') {
  throw new Error('После Встречной Атаки не началась основная атака');
}
if (stage.attackerId !== attacker.id || stage.targetId !== target.id) {
  throw new Error('После Встречной Атаки основная атака потеряла цель');
}

guard = 0;
while (store.getState().pendingAttackStage && guard < 12) {
  store.getState().continueAttack(true);
  guard += 1;
}
if (guard >= 12 || store.getState().pendingAttackStage) {
  throw new Error('Основная атака не завершилась после Встречной');
}
if (store.getState().pendingCounterPlan) {
  throw new Error('Очередь Встречных Атак не очищена после разрешения');
}

// Защита от источника блокирует и прямой маркер, и эффекты действия.
const random = Math.random;
try {
  Math.random = () => 0;
  for (const immune of [false, true]) {
    store.setState({
      ...beforeCounter,
      units: beforeCounter.units.map(u => u.id === attacker.id
        ? { ...u, defensePool: { defense: 0, agility: 0 }, damageImmunities: immune ? ['electric'] : [] }
        : u.id === target.id ? { ...u, attackTiles: [{
            ...counterTile, damageType: 'electric', effectOnCritical: 'poisoned',
            targetMarkers: ['bleeding'],
          }] } : u),
    });
    store.getState().confirmAttack(target.id, { skipReactions: true });
    for (let i = 0; i < 24 && store.getState().pendingAttackStage; i++) {
      store.getState().continueAttack(true);
    }
    const affected = store.getState().units.find(u => u.id === attacker.id)!;
    assert.equal(affected.stateMarkers.includes('poisoned'), !immune);
    assert.equal(affected.stateMarkers.includes('bleeding'), !immune);
    assert.equal(affected.hp === 20, immune);
    assert.equal(store.getState().pendingCounterPlan, null);
  }
} finally {
  Math.random = random;
}
console.log('counter-stages-smoke: ok');
