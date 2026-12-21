import assert from 'node:assert/strict';
import { cardActionToTile, createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors, hexesOfHexson, hexsonOf } from '../src/lib/hex';
import {
  reactionChoicesFor,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок', 'Гвардеец'].forEach((name, index) => {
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
const zones = base.deploymentZones.map((item, index) => ({
  ...item,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const defenderBase = base.units.find(unit => unit.player === 'player2')!;
const captainBase = base.units.filter(unit => unit.player === 'player2')[1]!;
const secondaryBase = base.units.filter(unit => unit.player === 'player1')[1]!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const neighbors = hexNeighbors(center).filter(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
);
const defenderHex = neighbors[0]!;
const captainHex = neighbors[1] ?? neighbors[0]!;
const secondaryHex = hexesOfHexson(hexsonOf(center, base.hexsonCenters)).find(
  hex =>
    base.grid.some(cell => cell.q === hex.q && cell.r === hex.r) &&
    !(hex.q === center.q && hex.r === center.r) &&
    !(hex.q === defenderHex.q && hex.r === defenderHex.r) &&
    !(hex.q === captainHex.q && hex.r === captainHex.r),
)!;

const attackTile: ActionTile = {
  id: 'attacker-strike',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 3,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const defendTile: ActionTile = {
  id: 'defend',
  name: 'Защита',
  kind: 'defend',
  timeCost: 0,
  range: 0,
  reaction: true,
  description: '+1 Кубик Защиты · +1 Кубик Ловкости',
};
const counterShot: ActionTile = {
  id: 'counter-shot',
  name: 'Встречный выстрел',
  kind: 'rangedAttack',
  timeCost: 0,
  range: 3,
  damage: 2,
  reaction: true,
  pool: { attack: 2, agility: 1, mastery: 1 },
  area: 'area',
  description: 'Атака по площади · Реакция',
};
const chainReaction: ActionTile = {
  id: 'chain-reaction',
  name: 'Цепной выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  reaction: true,
  pool: { attack: 2, agility: 1, mastery: 1 },
  chain: 'small',
  description: 'Атака по цели Малая · Реакция',
};
const normalMelee: ActionTile = {
  id: 'normal-melee',
  name: 'Ближний бой',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const escapeReaction: ActionTile = {
  id: 'escape-reaction',
  name: 'Бегство',
  kind: 'reaction',
  timeCost: 0,
  range: 0,
  reaction: true,
};
const thornlingReaction: ActionTile = {
  id: 'thornling-reaction',
  name: 'Призыв Терновника',
  kind: 'reaction',
  timeCost: 0,
  range: 2,
  reaction: true,
};
const ambushReaction: ActionTile = {
  id: 'ambush-reaction',
  name: 'Засада',
  kind: 'reaction',
  timeCost: 0,
  range: 0,
  reaction: true,
};
const mappedCounterShot = cardActionToTile({
  id: 'mapped-counter-shot',
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'ВСТРЕЧНЫЙ ВЫСТРЕЛ',
  kind: 'reaction',
  timeCost: null,
  range: 3,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 1, agility: 1 },
  properties: ['Атака по площади', 'Реакция'],
  text: null,
});
const mappedNaturalDefense = cardActionToTile({
  id: 'mapped-natural-defense',
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'ПРИРОДНАЯ ЗАЩИТА',
  kind: 'reaction',
  timeCost: null,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: [],
  text: null,
});
const mappedDefend = cardActionToTile({
  id: 'mapped-defend',
  source: 'back',
  row: 1,
  sortOrder: 0,
  name: 'ЗАЩИТА',
  kind: 'reaction',
  timeCost: null,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: ['+1 Кубик Защиты'],
  text: null,
});
console.log(
  'mapped reactions',
  mappedCounterShot.kind,
  mappedNaturalDefense.kind,
  mappedDefend.kind,
  mappedCounterShot.timeCost,
  mappedDefend.timeCost,
);
if (
  mappedCounterShot.kind !== 'rangedAttack' ||
  !mappedCounterShot.reaction ||
  mappedCounterShot.timeCost !== 2 ||
  mappedNaturalDefense.kind !== 'meleeAttack' ||
  mappedDefend.kind !== 'defend' ||
  mappedDefend.timeCost !== 2
) {
  throw new Error('Reaction-плитки разобраны неверно');
}

const prepare = (options: {
  marker?: boolean;
  guardAura?: boolean;
  defenderMelee?: boolean;
} = {}): Unit => {
  const defender: Unit = {
    ...defenderBase,
    position: defenderHex,
    size: 'infantry',
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    activated: false,
    stateMarkers: options.marker ? ['poisoned'] : [],
    statuses: [],
    keywords: ['Гвардеец'],
    abilities: [],
    effects: [],
    properties: undefined,
    defensePool: { defense: 1, agility: 1 },
    attackTiles: options.defenderMelee
      ? [
          defendTile,
          counterShot,
          chainReaction,
          normalMelee,
          escapeReaction,
          thornlingReaction,
          ambushReaction,
        ]
      : [
          defendTile,
          counterShot,
          chainReaction,
          escapeReaction,
          thornlingReaction,
          ambushReaction,
        ],
    timeMarkers: 2,
    equipment: [],
  };
  const captain: Unit = {
    ...captainBase,
    position: captainHex,
    size: 'infantry',
    deployed: options.guardAura ?? false,
    reserve: false,
    hp: 10,
    maxHp: 10,
    activated: false,
    stateMarkers: [],
    statuses: [],
    keywords: ['Гвардеец'],
    abilities: [{ name: 'КАПИТАН ГВАРДИИ', text: '' }],
    effects: [],
    defensePool: { defense: 1, agility: 1 },
    attackTiles: [],
    timeMarkers: 2,
    equipment: [],
  };
  const attacker: Unit = {
    ...attackerBase,
    position: center,
    size: 'infantry',
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    activated: false,
    stateMarkers: [],
    statuses: [],
    keywords: [],
    abilities: [],
    effects: [],
    properties: undefined,
    defensePool: { defense: 0, agility: 0 },
    attackTiles: [attackTile],
    timeMarkers: 2,
    equipment: [],
  };

  const secondary: Unit = {
    ...secondaryBase,
    position: secondaryHex,
    size: 'infantry',
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    activated: false,
    stateMarkers: [],
    statuses: [],
    keywords: [],
    abilities: [],
    effects: [],
    defensePool: { defense: 0, agility: 0 },
    attackTiles: [defendTile],
    timeMarkers: 2,
    equipment: [],
  };

  store.setState({
    units: base.units.map(unit => {
      if (unit.id === attacker.id) return attacker;
      if (unit.id === defender.id) return defender;
      if (unit.id === captain.id) return captain;
      if (unit.id === secondary.id) return secondary;
      return { ...unit, deployed: false, reserve: false, hp: 1 };
    }),
    whirlwinds: [],
    deploymentZones: zones,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: attackTile.id,
      selectedTargetId: defender.id,
      targetConfirmed: false,
      reachable: [],
      targetIds: [defender.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
    },
    defenseChoice: 'defend',
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  });
  return defender;
};

const tileNames = (): string[] =>
  reactionChoicesFor(store.getState()).flatMap(choice =>
    choice.tiles.map(tile => tile.name),
  );

let defender = prepare();
console.log('base reactions', tileNames());
if (!tileNames().includes('Встречный выстрел') || !tileNames().includes('Защита')) {
  throw new Error('Базовые Реакции не найдены');
}
if (
  !reactionChoicesFor(store.getState()).some(
    choice => choice.player === 'player1' && choice.tiles.length > 0,
  )
) {
  throw new Error('Реакции активной стороны не предложены');
}

defender = prepare({ marker: true });
console.log('marker reactions', tileNames());
if (tileNames().includes('Встречный выстрел')) {
  throw new Error('Реакция доступна при Маркере Состояния');
}

defender = prepare({ marker: true, guardAura: true });
console.log('guard aura reactions', tileNames());
if (!tileNames().includes('Встречный выстрел')) {
  throw new Error('Аура «Капитан Гвардии» не разрешила Реакцию');
}

// Реакционный выстрел должен сразу нанести урон атакующему и активировать стрелка.
defender = prepare();
Math.random = () => 0;
store.setState({
  scenario: 'rescue',
  scenarioMarkers: [{
    id: 'held', kind: 'prisoner', position: secondaryHex, owner: 'player1',
    carrierUnitId: secondaryBase.id, hp: 3, maxHp: 3, defense: 0,
  }],
});
store.getState().declareReaction(defender.id, 'action', counterShot.id);
let state = store.getState();
let defenderAfter = state.units.find(unit => unit.id === defender.id)!;
let attackerAfter = state.units.find(unit => unit.id === attackerBase.id)!;
console.log('counter shot', defenderAfter.activated, attackerAfter.hp, state.logs[0]?.text);
if (!defenderAfter.activated) throw new Error('Реакция не активировала стрелка');
if (attackerAfter.hp >= 10) throw new Error('Встречный выстрел не нанёс урон');
if (!state.activation) throw new Error('Основная атака должна остаться активной');
const secondaryAfter = state.units.find(unit => unit.id === secondaryBase.id)!;
console.log('area secondary', secondaryAfter.hp);
if (secondaryAfter.hp >= 10) {
  throw new Error('Атака по площади не задела вторичную цель');
}
if (!state.logs.some(entry => entry.text.includes('вторичная цель'))) {
  throw new Error('Нет записи о вторичной цели');
}

assert.equal(state.scenarioMarkers.length, 0);
assert.equal(state.stats[defender.player].prisonersKilled, 1);

// Иммунитет носителя не защищает отдельную цель в том же гексе.
defender = prepare();
store.setState({
  units: store.getState().units.map(u => u.id === secondaryBase.id
    ? { ...u, damageImmunities: ['physical'] } : u),
  scenario: 'rescue',
  scenarioMarkers: [{
    id: 'second', kind: 'prisoner', position: secondaryHex, owner: 'player1',
    carrierUnitId: secondaryBase.id, hp: 10, maxHp: 10, defense: 0,
  }],
});
store.getState().declareReaction(defender.id, 'action', counterShot.id);
state = store.getState();
assert.equal(state.units.find(u => u.id === secondaryBase.id)?.hp, 10);
assert.equal(state.scenarioMarkers[0].hp, secondaryAfter.hp);
// Защита Связанного Маркера после общей атаки. Соседний союзник
// уже получил свой урон, реакцию нельзя оплатить повторно.
defender = prepare();
const field = { ...mappedCounterShot, area: 'field' as const };
store.setState({
  scenario: 'otraaksHarvest',
  units: store.getState().units.map(u => u.id === defender.id
    ? { ...u, attackTiles: [field] }
    : u.id === secondaryBase.id ? { ...u, faithDomains: ['torgvar'], defensePool: { defense: 1, agility: 0 } } : u),
  scenarioMarkers: [{
    id: 'guard', kind: 'bound', homeOwner: 'player1', owner: 'player1',
    position: captainHex, carrierUnitId: null, hp: 3, maxHp: 3, defense: 0,
  }],
});
const faithBefore = store.getState().faithMarkers.player1;
store.getState().declareReaction(defender.id, 'action', field.id);
state = store.getState();
assert.equal(state.pendingAbilityChoice?.id, 'markerGuard');
assert.equal(state.pendingAbilityChoice.player, 'player1');
assert.ok(state.pendingAbilityChoice.options.some(o => o.id === attackerBase.id));
assert.equal(state.faithMarkers.player1, faithBefore + 1);
assert.equal(state.units.find(u => u.id === defender.id)?.timeMarkers, 0);
state.resolveAbilityChoice(attackerBase.id);
state = store.getState();
assert.equal(state.pendingAbilityChoice, null);
assert.equal(state.scenarioMarkers[0].hp, 3);
assert.equal(state.units.find(u => u.id === attackerBase.id)?.hp, 0);
assert.equal(state.activeUnitId, null);
store.setState({ scenarioMarkers: [], scenario: 'meetingEngagement' });

// Защита добавляет кубики и активирует защитника.
defender = prepare();
store.getState().declareReaction(defender.id, 'action', defendTile.id);
state = store.getState();
defenderAfter = state.units.find(unit => unit.id === defender.id)!;
console.log(
  'defend reaction',
  defenderAfter.activated,
  defenderAfter.defenseBonus,
  defenderAfter.defenseAgilityBonus,
);
if (
  !defenderAfter.activated ||
  defenderAfter.defenseBonus < 1 ||
  (defenderAfter.defenseAgilityBonus ?? 0) < 1
) {
  throw new Error('Реакция «Защита» не применила бонус');
}

// Цепная Реакция: вторая цель получает урон от продолжения цепи.
defender = prepare();
Math.random = () => 0;
store.getState().declareReaction(defender.id, 'action', chainReaction.id);
state = store.getState();
assert.equal(state.pendingAbilityChoice?.id, 'chainTarget');
assert.equal(state.pendingAbilityChoice.player, defender.player);
assert.equal(state.units.find(u => u.id === defender.id)?.timeMarkers, 2);
state.resolveAbilityChoice(secondaryBase.id);
state = store.getState();
if (state.pendingAbilityChoice?.id === 'chainTarget') {
  state.resolveAbilityChoice(state.pendingAbilityChoice.options[0].id);
  state = store.getState();
}
assert.equal(state.pendingAbilityChoice, null);
assert.equal(state.units.find(u => u.id === defender.id)?.timeMarkers, 1);
const chainAttacker = state.units.find(unit => unit.id === attackerBase.id)!;
const chainSecondary = state.units.find(unit => unit.id === secondaryBase.id)!;
console.log('reaction chain', chainAttacker.hp, chainSecondary.hp);
if (chainAttacker.hp >= 10 || chainSecondary.hp >= 10) {
  throw new Error('Цепная Реакция не задела вторую цель');
}
if (!state.logs.some(entry => entry.text.includes('Цепь (1)'))) {
  throw new Error('Нет продолжения цепи у Реакции');
}

// «Бегство» двигает к своей Зоне и выдаёт Панику.
defender = prepare();
const escapeFrom = { ...defender.position };
store.getState().declareReaction(defender.id, 'action', escapeReaction.id);
state = store.getState();
defenderAfter = state.units.find(unit => unit.id === defender.id)!;
console.log(
  'escape',
  escapeFrom,
  defenderAfter.position,
  defenderAfter.stateMarkers,
);
if (
  defenderAfter.position.q === escapeFrom.q &&
  defenderAfter.position.r === escapeFrom.r
) {
  throw new Error('«Бегство» не переместило миниатюру');
}
if (!defenderAfter.stateMarkers.includes('panic')) {
  throw new Error('«Бегство» не выдало Панику');
}

// «Призыв Терновника» запрещает Шаг/Бег цели без Полёта и травит её.
defender = prepare();
store.getState().declareReaction(defender.id, 'action', thornlingReaction.id);
state = store.getState();
assert.equal(state.pendingAbilityChoice?.id, 'thornTarget');
assert.equal(state.pendingAbilityChoice.player, defender.player);
assert.equal(state.units.find(u => u.id === defender.id)?.activated, false);
assert.ok(state.pendingAbilityChoice.options.some(o => o.id === secondaryBase.id));
state.resolveAbilityChoice(secondaryBase.id);
state = store.getState();
assert.equal(state.pendingAbilityChoice, null);
assert.ok(!state.units.find(u => u.id === attackerBase.id)?.noStepRunUntilActivation);
assert.equal(state.units.find(u => u.id === defender.id)?.activated, true);
const rooted = state.units.find(unit => unit.id === secondaryBase.id)!;
console.log(
  'thornling',
  rooted.noStepRunUntilActivation,
  rooted.stateMarkers,
);
if (!rooted.noStepRunUntilActivation || !rooted.stateMarkers.includes('poisoned')) {
  throw new Error('«Призыв Терновника» не применил эффект');
}

// «Засада» перемещает миниатюру на дистанцию до 3 Гексов.
defender = prepare();
const ambushFrom = { ...defender.position };
store.getState().declareReaction(defender.id, 'action', ambushReaction.id);
const destination = store.getState().pendingAbilityChoice;
if (destination?.id !== 'ambushDestination') throw new Error('Нет выбора Гекса для «Засады»');
const cell = destination.options.find(option => /^-?\d+,-?\d+$/.test(option.id));
if (!cell) throw new Error('Нет доступных позиций «Засады»');
store.getState().resolveAbilityChoice(cell.id);
state = store.getState();
defenderAfter = state.units.find(unit => unit.id === defender.id)!;
console.log('ambush', ambushFrom, defenderAfter.position);
if (
  defenderAfter.position.q === ambushFrom.q &&
  defenderAfter.position.r === ambushFrom.r
) {
  throw new Error('«Засада» не переместила миниатюру');
}

// Маркер состояния блокирует и Реакцию, и Встречную Атаку.
defender = prepare({ marker: true, defenderMelee: true });
store.getState().confirmAttack(defender.id);
state = store.getState();
console.log('marker counter options', state.activation?.counterOptions.length);
if ((state.activation?.counterOptions.length ?? 0) > 0) {
  throw new Error('Встречная Атака доступна при Маркере Состояния');
}

// Встречная Атака: обычная melee-плитка, не Reaction-плитка.
defender = prepare({ defenderMelee: true });
store.getState().confirmAttack(defender.id);
state = store.getState();
console.log(
  'counter options',
  state.activation?.counterOptions.map(option => option.tiles.map(tile => tile.name)),
);
const counterNames = state.activation?.counterOptions.flatMap(option =>
  option.tiles.map(tile => tile.name),
) ?? [];
if (!counterNames.includes('Ближний бой')) {
  throw new Error('Обычная Встречная Атака не предложена');
}
if (counterNames.includes('Встречный выстрел')) {
  throw new Error('Reaction-плитка попала в список Встречных Атак');
}

// Плитки с карточек Бойда и Кёфера. В ауре учитываются только фигуры на поле.
const uniqueReaction = (name: string, range: number, properties: string[]) =>
  cardActionToTile({
    id: name, name, kind: 'reaction', source: 'front', row: 2, sortOrder: 1,
    timeCost: null, range, damage: null, damageType: null,
    pool: { attack: 1, mastery: 0, agility: 1 }, properties, text: null,
  });
const melody = uniqueReaction('ИСЦЕЛЯЮЩАЯ МЕЛОДИЯ', 3, ['Лечение: +1 за каждый успех', 'Аура: все миниатюры']);
const song = uniqueReaction('ПЕСНЬ ОБОДРЕНИЯ', 1, ['Цель снимает маркер Паника', 'Аура: все миниатюры']);
const finale = uniqueReaction('ВЗРЫВ', 1, ['Смертельный Финал']);
const unsupported = uniqueReaction('Тестовая реакция', 1, []);
assert.equal(melody.aura, 'both');
assert.equal(song.aura, 'both');
const scream = uniqueReaction('ЖУТКИЙ КРИК', 3, [
  'Стоимость Веры: 3 (жизнь) + 3 (смерть)', 'Аура: все Враги', 'Цель проходит Тест на Панику.',
]);
assert.equal(scream.aura, 'enemies');
defender = prepare();
store.setState({
  units: store.getState().units.map(u => u.id === defender.id ? { ...u, attackTiles: [scream] }
    : u.id === attackerBase.id ? { ...u, abilities: [{ name: 'БЕССТРАШИЕ', text: '' }] } : u),
  faithMarkers: { player1: 0, player2: 6 },
  faithByDomain: {
    ...base.faithByDomain,
    player2: { torgvar: 0, otraaks: 0, rouna: 3, noktiis: 3 },
  },
});
Math.random = () => 0.9;
store.getState().declareReaction(defender.id, 'action', scream.id);
Math.random = () => 0;
state = store.getState();
assert.equal(state.faithMarkers.player2, 0);
assert.equal(state.faithByDomain.player2.rouna, 0);
assert.equal(state.faithByDomain.player2.noktiis, 0);
assert.ok(!state.units.find(u => u.id === attackerBase.id)?.stateMarkers.includes('panic'));
assert.ok(state.units.find(u => u.id === secondaryBase.id)?.stateMarkers.includes('panic'));
assert.ok(!state.units.find(u => u.id === defender.id)?.stateMarkers.includes('panic'));

for (const tile of [melody, song]) {
  defender = prepare();
  store.setState({
    units: store.getState().units.map(u => ({
      ...u, hp: 5, maxHp: 10,
      attackTiles: u.id === defender.id ? [tile] : [],
      stateMarkers: tile === song && u.id !== defender.id ? ['panic'] : [],
      position: u.id === captainBase.id ? defenderHex : u.position,
    })),
  });
  assert.ok(tileNames().includes(tile.name));
  store.getState().declareReaction(defender.id, 'action', tile.id);
  const affected = store.getState().units;
  const enemy = affected.find(u => u.id === attackerBase.id)!;
  const reserve = affected.find(u => u.id === captainBase.id)!;
  if (tile === melody) {
    assert.equal(enemy.hp, 7);
    assert.equal(affected.find(u => u.id === defender.id)?.hp, 7);
    assert.equal(reserve.hp, 5);
  } else {
    assert.ok(!enemy.stateMarkers.includes('panic'));
    assert.ok(reserve.stateMarkers.includes('panic'));
  }
}

defender = prepare();
store.setState({
  units: store.getState().units.map(u => u.id === defender.id ? {
    ...u, name: 'Кёфер Модификация С', isLeader: false, attackTiles: [finale, unsupported],
    abilities: [{ name: 'СМЕРТЕЛЬНЫЙ ФИНАЛ', text: 'После смерти атакует всех в пределах дистанции 1 гекса' }],
  } : u),
});
assert.ok(!tileNames().includes(unsupported.name));
store.getState().declareReaction(defender.id, 'action', unsupported.id);
assert.equal(store.getState().units.find(u => u.id === defender.id)?.activated, false);
assert.ok(tileNames().includes(finale.name));
store.getState().declareReaction(defender.id, 'action', finale.id);
if (store.getState().pendingStep11) store.getState().finishStep11();
state = store.getState();
assert.ok(state.units.find(u => u.id === defender.id)?.dead);
assert.equal(state.units.find(u => u.id === attackerBase.id)?.hp, 4);
assert.equal(state.activation?.selectedTargetId, null);
assert.equal(state.activation?.usage.timeSpent, attackTile.timeCost);
assert.equal(state.logs.filter(l => l.text.includes('срабатывает «Смертельный Финал»')).length, 1);

console.log('OK reactions');
