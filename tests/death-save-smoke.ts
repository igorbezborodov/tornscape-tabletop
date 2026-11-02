import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, Unit } from '../src/types/game';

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
const zombieBase = base.units.find(unit => unit.player === 'player2')!;
const attacker = base.units.find(unit => unit.player === 'player1')!;

const unlifeCard: GodCardInput = {
  slug: 'unlife',
  name: 'Не-Жизнь',
  faithCost: 1,
  domains: ['noktiis'],
  tags: ['Ноктиис', 'Деспис'],
  rarity: 'common',
  limit: 3,
  conditionText:
    'После совершения броска Кубиков для определения успеха способности Зомби или Сыворотка Не-Жизни.',
  effectText:
    'Бросок для определения успеха способности Зомби или Сыворотка Не-Жизни считается успешным.',
};

const withPending = (
  unit: Unit,
  overrides: Partial<Unit>,
  faith = 0,
  hand: GodCardInput[] = [],
): void => {
  const target: Unit = {
    ...unit,
    hp: 0,
    maxHp: Math.max(10, unit.maxHp),
    dead: false,
    deployed: true,
    reserve: false,
    activated: false,
    stateMarkers: [],
    statuses: [],
    equipment: [],
    zombieSaveTurn: undefined,
    serumSaveTurn: undefined,
    pendingDeathSave: undefined,
    ...overrides,
  };
  const units = base.units.map(item =>
    item.id === target.id ? target : item,
  );
  store.setState({
    units,
    setupStage: 'complete',
    matchFinished: false,
    phase: 'activation',
    currentPlayer: 'player1',
    activation: null,
    pendingStep11: {
      attackerId: attacker.id,
      targetId: target.id,
      kind: 'melee',
      damageType: 'physical',
      dyingIds: [target.id],
    },
    godHand: { player1: [], player2: hand },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: null,
    godPriority: null,
    resolvingGodCardPlayer: null,
    faithMarkers: { player1: 0, player2: faith },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: faith },
    },
    stats: {
      player1: { ...base.stats.player1, godCardsPlayed: 0 },
      player2: { ...base.stats.player2, godCardsPlayed: 0 },
    },
    logs: [],
  });
};

const random = (value: number): void => {
  Math.random = () => value;
};

/** Последовательность для броска Атаки, Защиты и следующей проверки. */
const randomSequence = (values: number[]): void => {
  let index = 0;
  Math.random = () => values[index++] ?? 0.99;
};

// 1. Провал Зомби: открывается окно «Не-Жизни».
random(0.99);
withPending(zombieBase, {
  abilities: [{ name: 'ЗОМБИ', text: '' }],
}, 1, [unlifeCard]);
store.getState().finishStep11();
let state = store.getState();
let zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('zombie failure', zombie.hp, zombie.dead, zombie.pendingDeathSave?.ability);
if (zombie.dead || zombie.hp !== 0 || zombie.pendingDeathSave?.ability !== 'zombie') {
  throw new Error('Zombie failure did not open death-save window');
}
if (state.matchFinished) throw new Error('Match finished while save was pending');

store.getState().resolvePendingDeathSave(zombie.id, 'unlife');
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('unlife save', zombie.hp, zombie.activated, state.godHand.player2.length, state.godDiscard.player2.length, state.faithByDomain.player2.noktiis);
if (zombie.hp !== 1 || !zombie.activated || zombie.pendingDeathSave) {
  throw new Error('Unlife did not save the unit');
}
if (state.godHand.player2.length !== 0 || state.godDiscard.player2.length !== 1) {
  throw new Error('Unlife was not discarded');
}
if (state.faithByDomain.player2.noktiis !== 0) throw new Error('Unlife faith was not paid');
if (state.stats.player2.godCardsPlayed !== 1) throw new Error('Unlife was not counted as played');

// 2. Успех Зомби без карты.
random(0.2);
withPending(zombieBase, {
  abilities: [{ name: 'ЗОМБИ', text: '' }],
});
store.getState().finishStep11();
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('zombie success', zombie.hp, zombie.dead, zombie.pendingDeathSave, zombie.zombieSaveTurn);
if (zombie.hp !== 1 || zombie.dead || zombie.pendingDeathSave) {
  throw new Error('Zombie success did not keep the unit alive');
}
if (zombie.zombieSaveTurn !== state.turn) throw new Error('Zombie use was not recorded');

// 3. Повторно в том же Ходу Зомби не срабатывает.
random(0.2);
store.setState({
  units: state.units.map(item =>
    item.id === zombie.id ? { ...item, hp: 0, dead: false } : item,
  ),
  pendingStep11: {
    attackerId: attacker.id,
    targetId: zombie.id,
    kind: 'melee',
    damageType: 'physical',
    dyingIds: [zombie.id],
  },
  pendingAttack: null,
  activation: null,
});
store.getState().finishStep11();
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('zombie second death', zombie.hp, zombie.dead, zombie.zombieSaveTurn);
if (!zombie.dead) throw new Error('Zombie saved twice in one turn');

// 4. Сыворотка: обычный успех не спасает, критический — спасает.
random(0.2);
withPending(zombieBase, {
  abilities: [{ name: 'СЫВОРОТКА НЕ-ЖИЗНИ', text: '' }],
  equipment: [{ slug: 'improved_serum', name: 'Усиленная Сыворотка', points: 5, discarded: false }],
});
store.getState().finishStep11();
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('serum success-but-not-critical', zombie.hp, zombie.pendingDeathSave?.ability);
if (zombie.pendingDeathSave?.ability !== 'serum') {
  throw new Error('Serum should require a critical success');
}
store.getState().resolvePendingDeathSave(zombie.id, 'serum');
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('serum token save', zombie.hp, zombie.activated, zombie.equipment?.[0]?.discarded);
if (zombie.hp !== 1 || !zombie.activated) throw new Error('Improved serum did not save the unit');
if (!zombie.equipment?.[0]?.discarded) throw new Error('Improved serum was not discarded');

random(0);
withPending(zombieBase, {
  abilities: [{ name: 'СЫВОРОТКА НЕ-ЖИЗНИ', text: '' }],
});
store.getState().finishStep11();
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('serum critical', zombie.hp, zombie.pendingDeathSave, zombie.serumSaveTurn);
if (zombie.hp !== 1 || zombie.pendingDeathSave) {
  throw new Error('Serum critical success did not save the unit');
}

// 5. «Не-Жизнь» нельзя разыграть вне окна броска.
random(0.5);
withPending(zombieBase, {
  abilities: [{ name: 'ЗОМБИ', text: '' }],
}, 1, [unlifeCard]);
store.setState({ pendingStep11: null, godPriority: 'player2', currentPlayer: 'player2' });
store.getState().prepareGodCard('unlife');
state = store.getState();
console.log('unlife outside window', state.pendingGodCard, state.logs[0]?.text);
if (state.pendingGodCard) throw new Error('Unlife was prepared outside the roll window');

// 6. Спасение срабатывает и при смерти от эффекта Карты Бога (damageUnit).
const sphereOfFire: GodCardInput = {
  slug: 'sphere_of_fire',
  name: 'Сфера Огня',
  faithCost: 5,
  domains: ['otraaks'],
  tags: ['Отраакс'],
  rarity: 'rare',
  limit: 1,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Провести Атаку: 2 3 Атака по Площади.',
};
random(0.2);
withPending(zombieBase, {
  hp: 1,
  abilities: [{ name: 'ЗОМБИ', text: '' }],
}, 0);
store.setState({
  pendingStep11: null,
  pendingGodCard: sphereOfFire,
  godPriority: 'player1',
  resolvingGodCardPlayer: 'player1',
  currentPlayer: 'player1',
  godHand: { player1: [sphereOfFire], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithMarkers: { player1: 5, player2: 0 },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 5, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  activation: {
    unitId: zombieBase.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
});
store.getState().playGodCard(zombieBase.id);
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('damage spell save', zombie.hp, zombie.dead, zombie.zombieSaveTurn);
if (zombie.hp !== 1 || zombie.dead) {
  throw new Error('Zombie save did not trigger after god-card damage');
}

// 7. Провал после урона Картой Бога оставляет окно «Не-Жизни».
randomSequence([0.2, 0.2, 0.2]);
withPending(zombieBase, {
  hp: 1,
  abilities: [{ name: 'ЗОМБИ', text: '' }],
}, 1, [unlifeCard]);
store.setState({
  pendingStep11: null,
  pendingGodCard: sphereOfFire,
  godPriority: 'player1',
  resolvingGodCardPlayer: 'player1',
  currentPlayer: 'player1',
  godHand: { player1: [sphereOfFire], player2: [unlifeCard] },
  godDiscard: { player1: [], player2: [] },
  faithMarkers: { player1: 5, player2: 1 },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 5, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 1 },
  },
  activation: {
    unitId: zombieBase.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
  },
});
store.getState().playGodCard(zombieBase.id);
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
console.log('damage spell pending', zombie.hp, zombie.dead, zombie.pendingDeathSave?.ability, state.matchFinished);
if (zombie.dead || zombie.pendingDeathSave?.ability !== 'zombie') {
  throw new Error('Failed save after god-card damage did not open the window');
}
store.getState().resolvePendingDeathSave(zombie.id, 'unlife');
state = store.getState();
zombie = state.units.find(unit => unit.id === zombieBase.id)!;
if (zombie.hp !== 1 || zombie.pendingDeathSave) {
  throw new Error('Unlife did not resolve a save opened by god-card damage');
}

console.log('OK death save / unlife / improved serum');
