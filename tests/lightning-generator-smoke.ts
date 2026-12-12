/**
 * «Генератор Молний» — метка союзников, которых усиливает Конденсатор:
 *  - «Удар молнии» получает только связанный союзник с меткой;
 *  - «Заряженное оружие» срабатывает только у союзника с меткой в 1 Гексе
 *    от Конденсатора, а не у любого носителя и не на любой дистанции.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexsonDistance, hexsonOf } from '../src/lib/hex';
import {
  hasLightningGenerator,
  itemRoleFit,
} from '../src/lib/itemUtility';
import { activeActions, useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const lightningTile: ActionTile = {
  id: 'condenser-lightning',
  name: 'УДАР МОЛНИИ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 3, mastery: 0, agility: 0 },
  chain: 'small',
};
const chargedTile: ActionTile = {
  id: 'condenser-charged',
  name: 'ЗАРЯЖЕННОЕ ОРУЖИЕ',
  kind: 'reaction',
  timeCost: 0,
  range: 0,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 2, mastery: 0, agility: 0 },
  chain: 'small',
};
const strikeTile: ActionTile = {
  id: 'lightning-test-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-tagged`,
    slug: `${tag}-tagged`,
    name: `Проводник ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-tagged`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    moveRun: 6,
    size: 'infantry',
    attackTiles: [strikeTile],
    abilities: [
      {
        name: 'ГЕНЕРАТОР МОЛНИЙ',
        text: 'Может быть выбран целью способностей, ссылающихся на союзников с Генератором Молний.',
      },
    ],
  });
  selection.units.push({
    unitId: `${tag}-plain`,
    slug: `${tag}-plain`,
    name: `Боец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-plain`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    moveRun: 6,
    size: 'infantry',
    attackTiles: [strikeTile],
  });
  selection.units.push({
    unitId: `${tag}-condenser`,
    slug: 'condesator_of_lightning',
    name: 'Конденсатор Молний',
    points: 3,
    limit: 1,
    weight: 1,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-condenser`,
    health: 3,
    defenseDice: 2,
    moveStep: null,
    moveRun: null,
    size: 'infantry',
    keywords: ['Предмет', 'Ангельн'],
    abilities: [
      { name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' },
      { name: 'УДАР МОЛНИИ', text: 'Даёт действие связанному союзнику.' },
      { name: 'ЗАРЯЖЕННОЕ ОРУЖИЕ', text: 'Атакует после атаки союзника.' },
    ],
    attackTiles: [lightningTile, chargedTile],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const tagged = base.units.find(unit => unit.name === 'Проводник p1')!;
const plain = base.units.find(unit => unit.name === 'Боец p1')!;
const item = base.units.find(unit => unit.name === 'Конденсатор Молний')!;
const target = base.units.find(unit => unit.player === 'player2' && !unit.isItem)!;
if (!tagged || !plain || !item || !target) throw new Error('Не найдены тестовые миниатюры');
if (!item.isItem) throw new Error('Конденсатор не распознан как предмет');

if (!hasLightningGenerator(tagged)) {
  throw new Error('Метка «Генератор Молний» не распознана');
}
if (hasLightningGenerator(plain)) {
  throw new Error('Метка «Генератор Молний» ложна для обычного бойца');
}
if (itemRoleFit(item, tagged) <= 0) {
  throw new Error('Конденсатор не считается полезным союзнику с меткой');
}
if (itemRoleFit(item, plain) !== 0) {
  throw new Error('Конденсатор считается полезным союзнику без метки');
}

const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const baseHex = plainHexes[0]!;
const neighborHex = plainHexes.find(hex => hexDistance(hex, baseHex) === 1)!;
const secondNeighborHex = plainHexes.find(
  hex => hexDistance(hex, baseHex) === 1 && hexKey(hex) !== hexKey(neighborHex),
)!;
const farHex = plainHexes.find(
  hex =>
    hexsonDistance(
      hexsonOf(hex, base.hexsonCenters),
      hexsonOf(baseHex, base.hexsonCenters),
    ) > 1,
)!;
if (!neighborHex || !secondNeighborHex || !farHex) {
  throw new Error('Не найдены подходящие Гексы');
}

const withPositions = (
  activeId: string,
  boundId: string | null,
  condenserHex: typeof baseHex,
): typeof base.units =>
  base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    timeMarkers: 0,
    position:
      unit.id === activeId
        ? baseHex
        : unit.id === item.id
          ? condenserHex
          : unit.id === target.id
            ? neighborHex
            : secondNeighborHex,
    boundToUnitId: unit.id === item.id ? boundId : null,
    attackTiles:
      unit.id === item.id ? [lightningTile, chargedTile] : unit.attackTiles,
    statuses: [],
    stateMarkers: [],
    hp: unit.id === target.id ? 10 : unit.hp,
    maxHp: unit.id === target.id ? 10 : unit.maxHp,
    defensePool:
      unit.id === target.id ? { defense: 0, agility: 0 } : unit.defensePool,
  }));

const activationFor = (unitId: string, actionId: string | null) => ({
  unitId,
  owner: 'player1' as const,
  controller: 'player1' as const,
  usage: { actionIds: [] as string[], attackUsed: false, timeSpent: 0 },
  selectedActionId: actionId,
  reachable: [],
  targetIds: [] as string[],
  hazardsTriggered: [],
  selectedTargetId: actionId ? target.id : null,
  counterOptions: [],
  pendingCounters: [],
  startPosition: baseHex,
});

// «Удар молнии» получает только связанный союзник с меткой.
store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: withPositions(tagged.id, tagged.id, secondNeighborHex),
  pendingStep11: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingRampageCancel: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(tagged.id);
let actions = activeActions(store.getState());
const lightningAction = actions.find(tile => /УДАР МОЛНИИ/i.test(tile.name));
if (!lightningAction) {
  throw new Error('Связанный союзник с меткой не получил «Удар молнии»');
}

// После потери связи предмета действие не должно оставаться доступным,
// даже если оно уже лежит в temporaryActionTiles.
const beforeDrop = store.getState();
const timeBefore = beforeDrop.units.find(unit => unit.id === tagged.id)!.timeMarkers;
store.setState({
  units: beforeDrop.units.map(unit =>
    unit.id === item.id ? { ...unit, boundToUnitId: null } : unit,
  ),
});
if (
  activeActions(store.getState()).some(tile =>
    /УДАР МОЛНИИ/i.test(tile.name),
  )
) {
  throw new Error('«Удар молнии» остался в списке после потери связи');
}
store.getState().selectAction(lightningAction.id);
const afterStale = store.getState();
if (
  afterStale.units.find(unit => unit.id === tagged.id)!.timeMarkers !==
    timeBefore ||
  afterStale.activation?.usage.timeSpent !==
    beforeDrop.activation?.usage.timeSpent
) {
  throw new Error('Устаревший «Удар молнии» списал Маркеры Времени');
}

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: withPositions(plain.id, plain.id, secondNeighborHex),
  pendingStep11: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingRampageCancel: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(plain.id);
actions = activeActions(store.getState());
if (actions.some(tile => /УДАР МОЛНИИ/i.test(tile.name))) {
  throw new Error('«Удар молнии» выдан союзнику без метки');
}

const runChargedWeapon = (
  attackerId: string,
  boundId: string | null,
  condenserHex: typeof baseHex,
) => {
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attackerId,
    activation: activationFor(attackerId, strikeTile.id),
    units: withPositions(attackerId, boundId, condenserHex),
    pendingStep11: {
      attackerId,
      targetId: target.id,
      kind: 'melee',
      damageType: 'physical',
      dyingIds: [],
    },
    pendingAttack: null,
    pendingAttackStage: null,
    pendingRampageCancel: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const random = Math.random;
  Math.random = () => 0.1;
  try {
    store.getState().finishStep11();
    const choice = store.getState().pendingAbilityChoice;
    if (choice?.id === 'chainTarget') {
      if (!choice.options.some(o => o.id === attackerId)) throw new Error('В цепи нет атакующего');
      store.getState().resolveAbilityChoice(attackerId);
    }
  } finally {
    Math.random = random;
  }
  const state = store.getState();
  return {
    state,
    targetAfter: state.units.find(unit => unit.id === target.id)!,
    charged: state.logs.some(entry => entry.text.includes('Заряженное оружие')),
  };
};

const taggedAdjacent = runChargedWeapon(tagged.id, null, secondNeighborHex);
if (!taggedAdjacent.charged || taggedAdjacent.targetAfter.hp >= 10) {
  throw new Error('«Заряженное оружие» не сработало у союзника с меткой в 1 Гексе');
}

if (taggedAdjacent.state.units.find(unit => unit.id === tagged.id)!.hp >= tagged.hp ||
    taggedAdjacent.state.units.find(unit => unit.id === plain.id)!.hp !== plain.hp) {
  throw new Error('Вторая цель цепи должна соответствовать выбору игрока');
}

const plainAdjacent = runChargedWeapon(plain.id, null, secondNeighborHex);
if (plainAdjacent.charged || plainAdjacent.targetAfter.hp !== 10) {
  throw new Error('«Заряженное оружие» сработало у союзника без метки');
}

const taggedFarBound = runChargedWeapon(tagged.id, tagged.id, farHex);
if (taggedFarBound.charged || taggedFarBound.targetAfter.hp !== 10) {
  throw new Error('«Заряженное оружие» сработало на дистанции больше 1 Гекса');
}

console.log('OK: Генератор Молний усиливает только союзников с меткой');
