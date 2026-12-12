import assert from 'node:assert/strict';
/** Свободные Атаки перед действием: окно с выбором по каждому врагу. */
import { hexNeighbors, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
const unit = (id: string, name: string) => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'infantry' as const,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 30,
});
store.getState().startGameWithRosters(
  [unit('mover', 'Хадир')],
  [unit('enemy', 'Бессмертный')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const moverBase = base.units.find(item => item.player === 'player1')!;
const enemyBase = base.units.find(item => item.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const enemyHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const heal: ActionTile = {
  id: 'test-heal',
  name: 'Перевязать раны',
  kind: 'healWounds',
  timeCost: 1,
  range: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const sword: ActionTile = {
  id: 'test-sword',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const overhead: ActionTile = {
  ...sword,
  id: 'test-overhead',
  name: 'Удар сверху',
};
const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  equipment: [],
  attackTiles: [],
});
const setup = (): void => {
  store.setState({
    ...base,
    units: base.units.map(item =>
      item.id === moverBase.id
        ? {
            ...clean(item, center),
            stateMarkers: ['bleeding' as const],
            attackTiles: [heal],
          }
        : { ...clean(item, enemyHex), attackTiles: [sword, overhead] },
    ),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: moverBase.id,
    activation: {
      unitId: moverBase.id,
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
    },
    pendingAbilityChoice: null,
    selectionStack: [],
    pendingFreeAttackPlan: null,
    logs: [],
    matchFinished: false,
  });
};

setup();
store.getState().selectAction(heal.id);
let state = store.getState();
if (state.pendingFreeAttackPlan?.kind !== 'action') {
  console.log(
    'debug',
    state.activation?.selectedActionId,
    state.activation?.usage,
    state.logs.slice(0, 8).map(entry => entry.text),
  );
  throw new Error('Перед действием не открылось окно Свободных Атак');
}
if (state.pendingFreeAttackPlan.opportunities.length !== 1) {
  throw new Error('В окне не оказалось атакующего врага');
}
if (state.pendingFreeAttackPlan.opportunities[0]!.tiles.length < 2) {
  throw new Error('В окно не попали оба Действия для Свободной Атаки');
}
store.getState().resolveFreeAttackPlan('none');
state = store.getState();
if (state.pendingFreeAttackPlan) {
  throw new Error('Окно Свободных Атак не закрылось');
}
if (!state.activation?.usage.actionIds.includes(heal.id)) {
  throw new Error('После отказа от Свободной Атаки действие не выполнилось');
}

setup();
store.getState().selectAction(heal.id);
state = store.getState();
const planKey = state.pendingFreeAttackPlan?.opportunities[0]?.key;
if (!planKey) throw new Error('Нет ключа случая Свободной Атаки');
store.getState().setFreeAttackDecision(planKey, false);
store.getState().resolveFreeAttackPlan();
state = store.getState();
if (state.pendingFreeAttackPlan) {
  throw new Error('Ручной выбор по случаю не применился');
}
if (
  state.units.find(item => item.id === moverBase.id)!.hp !== 10 ||
  state.logs.some(entry => entry.text.includes('Свободная Атака'))
) {
  throw new Error('Отказ по конкретному случаю не сработал');
}

setup();
store.getState().selectAction(heal.id);
state = store.getState();
const attackKey = state.pendingFreeAttackPlan?.opportunities[0]?.key;
if (!attackKey) throw new Error('Нет случая для выбора Действия');
store.getState().setFreeAttackTile(attackKey, overhead.id);
const originalRandom = Math.random;
// Два Кубика Атаки без Защиты должны гарантированно нанести урон.
Math.random = () => 0;
store.getState().resolveFreeAttackPlan('all');
if (store.getState().pendingAttackStage?.role !== 'free') {
  throw new Error('Свободная Атака не открыла пошаговое окно боя');
}
completeFreeAttackStages();
Math.random = originalRandom;
state = store.getState();
if (!state.logs.some(entry => entry.text.includes('Удар сверху'))) {
  throw new Error('Свободная Атака не использовала выбранное Действие');
}
if (state.pendingFreeAttackPlan) {
  throw new Error('Окно Свободных Атак не закрылось после «Провести все»');
}
if (state.units.find(item => item.id === moverBase.id)!.hp >= 10) {
  throw new Error('Свободная Атака не нанесла урон');
}
if (!state.activation?.usage.actionIds.includes(heal.id)) {
  throw new Error('После Свободной Атаки действие не продолжилось автоматически');
}

// Иммунитет от карты не отменяет провокацию и продолжение действия.
setup();
store.setState({ units: store.getState().units.map(u => u.id === moverBase.id
  ? { ...u, damageImmunities: ['electric'] }
  : { ...u, attackTiles: [{ ...sword, damageType: 'electric', effectOnCritical: 'poisoned' }] }) });
try {
  Math.random = () => 0;
  store.getState().selectAction(heal.id);
  store.getState().resolveFreeAttackPlan('all');
  completeFreeAttackStages();
} finally {
  Math.random = originalRandom;
}
state = store.getState();
const protectedMover = state.units.find(u => u.id === moverBase.id)!;
assert.equal(protectedMover.hp, 10);
assert.ok(!protectedMover.stateMarkers.includes('poisoned'));
assert.ok(state.units.find(u => u.id === enemyBase.id)?.freeAttacksUsed.includes(moverBase.id));
assert.ok(state.activation?.usage.actionIds.includes(heal.id));

console.log('OK: Свободные Атаки перед действием — выбор по каждому случаю');
