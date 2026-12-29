import { useGameStore } from '../src/store/gameStore';
import { emptyStats } from '../src/lib/scenarios';
import type { ActionTile, GodCardInput, Unit } from '../src/types/game';

const store = useGameStore;
const attack: ActionTile = {
  id: 'test-attack',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  player: 'player1' | 'player2',
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 't',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  hp: 10,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [attack],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: [],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
  ...extra,
});
const card = (
  slug: string,
  name: string,
  effectText = '',
): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText,
});
const stage = (attackerId: string, targetId: string) => {
  const ctx = {
    action: attack,
    kind: 'melee' as const,
    defender: {
      name: targetId,
      size: 'infantry' as const,
      defensePool: { defense: 0, agility: 0 },
    },
  };
  return {
    attackerId,
    targetId,
    phase: 'comparison' as const,
    attackDice: [{ id: 'a1', type: 'attack' as const, face: 'success' as const }],
    defenseDice: [],
    steps: [],
    ctx,
    staged: {
      ctx,
      targetName: targetId,
      steps: [],
      attackDice: [{ id: 'a1', type: 'attack' as const, face: 'success' as const }],
      attackAfterAgility: [],
      defenseDice: [],
      phase: 'comparison' as const,
      attackerStep4: 0,
      defenderStep5: 0,
      defenderStep8: 0,
      attackerStep9: 0,
      attackCrystalUsed: false,
      defenseCrystalUsed: false,
    },
  };
};
const setup = (
  units: Unit[],
  god: GodCardInput,
  extra: Record<string, unknown> = {},
) => {
  store.getState().resetGame();
  store.setState({
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: 'a',
    activation: {
      unitId: 'a',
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
    },
    terrain: new Map(),
    faithByDomain: {
      player1: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
      player2: { torgvar: 9, otraaks: 9, rouna: 9, noktiis: 9 },
    },
    godHand: { player1: [god], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: god,
    resolvingGodCardPlayer: 'player1',
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    ...extra,
  });
};

// Наказание перенаправляет урон ближнего боя.
setup(
  [unit('a', 'player1'), unit('b', 'player2')],
  card('punishment', 'Наказание'),
  { pendingAttackStage: stage('a', 'b') },
);
store.getState().playGodCard();
if (!store.getState().pendingAttackStage?.ctx.redirectDamageToAttacker) {
  throw new Error('Наказание не перенаправило урон');
}
console.log('punishment Ok');

// Щит Огня отвечает атакующему.
setup(
  [unit('a', 'player1'), unit('b', 'player2')],
  card('shield_of_fire', 'Щит Огня'),
  {
    currentPlayer: 'player2',
    activeUnitId: 'b',
    resolvingGodCardPlayer: 'player2',
    godHand: { player1: [], player2: [card('shield_of_fire', 'Щит Огня')] },
    pendingAttackStage: stage('a', 'b'),
  },
);
const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().playGodCard();
} finally {
  Math.random = originalRandom;
}
if (!store.getState().logs.some(entry => entry.text.includes('Щит Огня'))) {
  throw new Error('Щит Огня не ответил на атаку');
}
const shieldAttacker = store
  .getState()
  .units.find(item => item.id === 'a')!;
if (shieldAttacker.hp !== 8) {
  throw new Error(
    `Щит Огня должен бросить X=1 кубик с уроном 2, сейчас у атакующего ${shieldAttacker.hp} Жизней`,
  );
}
console.log('shield of fire Ok');

// Внезапная Атака бьёт ближайшего врага.
Math.random = () => 0;
try {
  setup(
    [
      unit('a', 'player1', { position: { q: 0, r: 0 }, keywords: ['Дриадинта'] }),
      unit('b', 'player2', { position: { q: 4, r: 0 } }),
    ],
    card('sudden_attack', 'Внезапная Атака', 'Союзная Миниатюра атакует ближайшего врага.'),
  );
  store.getState().playGodCard('a');
} finally {
  Math.random = originalRandom;
}
if (!store.getState().logs.some(entry => entry.text.includes('Внезапная Атака'))) {
  throw new Error('Внезапная Атака не выполнилась');
}
console.log('sudden attack Ok');

// Пламенная Земля наносит урон за провалы защиты.
Math.random = () => 0.9;
try {
  setup(
    [unit('a', 'player1'), unit('b', 'player2')],
    card('flaming_earth', 'Пламенная Земля'),
    { lastMove: { unitId: 'b', player: 'player2', hexes: 3 } },
  );
  store.getState().playGodCard('b');
} finally {
  Math.random = originalRandom;
}
const burned = store.getState().units.find(entry => entry.id === 'b')!;
if (burned.hp >= 10) {
  throw new Error('Пламенная Земля не нанесла урон');
}
console.log('flaming earth Ok');

for (const [slug, phase, conditionText] of [
  ['counterattack', 'comparison', 'После совершения бросков кубиков Защиты.'],
  ['shield_of_fire', 'attackAgility', 'После совершения броска кубиков Атаки для определения успеха Действия: Атака Ближнего Боя, которое совершает Вражеская Миниатюра.'],
] as const) {
  const reaction = { ...card(slug, slug), conditionText, faithCost: 3 };
  const attackStage = stage('a', 'b');
  setup([unit('a', 'player1'), unit('b', 'player2')], reaction, {
    pendingGodCard: null, resolvingGodCardPlayer: null,
    godHand: { player1: [], player2: [reaction] },
    pendingAttackStage: { ...attackStage, phase, staged: { ...attackStage.staged, phase } },
    godReactionWindow: { timing: 'combat', player: 'player2', key: phase, title: phase },
  });
  const status = store.getState().godCardStatus(slug);
  if (!status.allowed) throw Error(slug + ' ' + status.reason);
  store.getState().prepareGodCard(slug);
  store.getState().playGodCard();
  store.getState().passGodReactionWindow();
  if (!store.getState().godReactionWindow || !store.getState().godStack.length) throw Error(slug + ' потерял стек');
  store.getState().passGodPriority();
  store.getState().passGodPriority();
  if (store.getState().godStack.length || !store.getState().godDiscard.player2.some(c => c.slug === slug))
    throw Error(slug + ' не разрешился');
  if (slug === 'counterattack' && !store.getState().pendingAttackStage?.ctx.defenseSuccessesAsCriticals)
    throw Error('Контрудар не изменил защиту');
}

// При разрешении реакции вложенное окно может закончить атаку до возврата к выбору цели.
setup([unit('a', 'player1'), unit('b', 'player2')], card('luck', 'Удача'), {
  pendingGodCard: null, resolvingGodCardPlayer: null,
  selectionStack: [{ id: 'target', kind: 'unit', selectedId: 'b', options: [], payload: { purpose: 'attackTarget' } }],
});
store.getState().confirmAttack('b');
if (store.getState().selectionStack.length) throw Error('Осталась цель завершённой атаки');

const active = store.getState().activation!;
store.setState({
  units: [unit('a', 'player1', { hp: 0, dead: true }), unit('b', 'player2'), unit('c', 'player1')],
  activation: { ...active, selectedActionId: attack.id, selectedTargetId: 'b', targetIds: ['b'], targetConfirmed: true },
});
store.getState().confirmAttack('b');
if (store.getState().activation?.unitId === 'a' || store.getState().pendingAttackStage)
  throw Error('Погибшая миниатюра повторяет атаку');
