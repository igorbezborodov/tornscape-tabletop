import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { addStateMarker } from '../src/lib/stateMarkers';
import {
  hasBloodyMassacreRule,
  miragePenaltyFor,
  zurbagOrdaBonus,
} from '../src/lib/abilities';
import { resolveAttack } from '../src/lib/combat';
import { hexNeighbors } from '../src/lib/hex';
import type { ActionTile, Unit } from '../src/types/game';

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

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const [a, b, c] = p1;
const [e1, e2] = p2;
if (!a || !b || !c || !e1 || !e2) throw new Error('Не хватает миниатюр');
const center = base.grid.find(
  hex => !base.terrain.has(`${hex.q},${hex.r}`),
)!;
const neighbor = hexNeighbors(center)[0]!;

const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  dead: false,
  hp: unit.maxHp,
  stateMarkers: [],
  statuses: [],
  effects: [],
  equipment: [],
  timeMarkers: 2,
  activated: false,
  ...patch,
});

// «Генератор Миража» уровней 1–3.
const mirage1 = ready(a, {
  abilities: [{ name: 'ХАДИР-АЙН: ГЕНЕРАТОР МИРАЖА - УРОВЕНЬ 1', text: '' }],
});
if (miragePenaltyFor(mirage1).agility !== 1) throw new Error('Мирадж Ур.1');
const mirage2 = ready(a, {
  abilities: [{ name: 'ХАДИР-АЙН: ГЕНЕРАТОР МИРАЖА - УРОВЕНЬ 2', text: '' }],
});
if (
  miragePenaltyFor(mirage2).agility !== 1 ||
  miragePenaltyFor(mirage2).mastery !== 1
) {
  throw new Error('Мирадж Ур.2');
}
const mirage3 = ready(a, {
  abilities: [{ name: 'ХАДИР-АЙН: ГЕНЕРАТОР МИРАЖА - УРОВЕНЬ 3', text: '' }],
});
if (!miragePenaltyFor(mirage3).suppress) throw new Error('Мирадж Ур.3');

// «Орда Зурбагов» и аура «Командира Штурмптрупперов».
const zurbag = ready(a, {
  name: 'Зурбаг Тест',
  abilities: [{ name: 'ОРДА ЗУРБАГОВ', text: '' }],
  keywords: ['Зурбаг'],
});
const zurbagAlly = ready(b, {
  position: neighbor,
  name: 'Зурбаг Союзник',
  keywords: ['Зурбаг'],
});
const enemy = ready(e1, { position: center });
if (
  zurbagOrdaBonus(zurbag, enemy, [zurbag, zurbagAlly, enemy], base.hexsonCenters) !== 1
) {
  throw new Error('Орда Зурбагов не дала кубик');
}
if (
  !hasBloodyMassacreRule(
    ready(c, {
      keywords: ['Штурмптруппер'],
    }),
    [
      ready(c, { keywords: ['Штурмптруппер'] }),
      ready(b, {
        position: neighbor,
        abilities: [{ name: 'КОМАНДИР ШТУРМПТРУППЕРОВ', text: '' }],
      }),
    ],
    base.hexsonCenters,
  )
) {
  throw new Error('Командир Штурмптрупперов не дал Кровавую Бойню');
}

// «Ходячая Броня»: бросок против Маркера.
const armor = ready(a, {
  abilities: [{ name: 'ХОДЯЧАЯ БРОНЯ', text: '' }],
});
const originalRandom = Math.random;
Math.random = () => 0.99;
if (!addStateMarker(armor, 'bleeding').applied) {
  throw new Error('Ходячая Броня не смогла получить Маркер при провале');
}
Math.random = () => 0;
if (addStateMarker(armor, 'burning').applied) {
  throw new Error('Ходячая Броня не отменила Маркер успешным броском');
}
Math.random = originalRandom;

// «Молниеносные Рефлексы»: успешное Уклонение полностью отменяет атаку.
const shot: ActionTile = {
  id: 'test-shot',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const reflexContext = {
  action: shot,
  kind: 'ranged' as const,
  evasion: true,
  fullEvasion: true,
  defender: {
    name: 'Цель',
    size: 'infantry' as const,
    defensePool: { defense: 3, agility: 3 },
    maxHp: 10,
  },
};
Math.random = () => 0.2;
const dodged = resolveAttack(reflexContext, 'Цель');
Math.random = originalRandom;
if (dodged.damageToDefender !== 0) {
  throw new Error('Молниеносные Рефлексы не отменили обычный урон');
}
if (!dodged.steps.some(step => step.step === 10)) {
  throw new Error('Нет шага сравнения');
}

// «Дыхание Бездны» на старте Активации.
const breathUnit = ready(b, {
  position: center,
  abilities: [{ name: 'ДЫХАНИЕ БЕЗДНЫ - УРОВЕНЬ 1', text: '' }],
});
store.setState({
  units: [breathUnit, ready(e1, { position: neighbor, hp: 1 })],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  selectionStack: [],
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  matchFinished: false,
});
store.getState().beginActivation(breathUnit.id);
let state = store.getState();
if (state.pendingAbilityChoice?.id !== 'breath') {
  throw new Error('Дыхание Бездны не предложило выбор');
}
store.getState().resolveAbilityChoice('use');
state = store.getState();
let active = state.units.find(unit => unit.id === breathUnit.id)!;
if (
  (active.movementBonus ?? 0) < 1 ||
  (active.meleeMasteryBonusUntilActivation ?? 0) < 1
) {
  throw new Error('Дыхание Бездны не дало бонусы');
}

// «Боевой Вожак»: автоматическая совместная Активация.
const warchief = ready(a, {
  abilities: [{ name: 'БОЕВОЙ ВОЖАК', text: '' }],
  keywords: ['Зурбаг'],
});
const zurbag2 = ready(c, {
  position: neighbor,
  keywords: ['Зурбаг'],
});
store.setState({
  units: [warchief, zurbag2, ready(e1, { position: hexNeighbors(center)[2]! })],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  selectionStack: [],
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  matchFinished: false,
});
store.getState().beginActivation(warchief.id);
state = store.getState();
if (!state.pendingActivationGroupId) {
  throw new Error('Боевой Вожак не создал группу');
}
const groupUnits = state.units.filter(
  unit => unit.temporaryActivationGroupId === state.pendingActivationGroupId,
);
if (groupUnits.length < 2) throw new Error('Боевой Вожак не взял союзника');

// «Пища Брумгаров»: котёл даёт действие и убирается после еды.
const boiler: Unit = ready(a, {
  name: 'Котёл с Супом',
  hp: 3,
  maxHp: 3,
  abilities: [{ name: 'ПИЩА БРУМГАРОВ - КОТЕЛ С СУПОМ', text: '' }],
  attackTiles: [],
});
const eater: Unit = ready(b, {
  abilities: [],
  keywords: ['Брумгар'],
  hp: 3,
  maxHp: 6,
  stateMarkers: ['bleeding'],
  attackTiles: [
    {
      id: `boiler:${boiler.id}:soup`,
      name: 'Опустошить котёл',
      kind: 'investigate',
      timeCost: 1,
      range: 0,
    },
  ],
});
store.setState({
  units: [eater, boiler, ready(e1, { position: base.grid[base.grid.length - 1]! })],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: eater.id,
  activation: {
    unitId: eater.id,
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
  selectionStack: [],
  matchFinished: false,
});
Math.random = () => 0;
store.getState().selectAction(`boiler:${boiler.id}:soup`);
Math.random = originalRandom;
state = store.getState();
const boilerAfter = state.units.find(unit => unit.id === boiler.id)!;
if (!boilerAfter.dead) throw new Error('Котёл не убран после действия');
const eaterAfter = state.units.find(unit => unit.id === eater.id)!;
if (eaterAfter.hp <= 3) throw new Error('Суп не восстановил Жизни');

console.log('OK: миражи, Орда, Ходячая Броня, Рефлексы, Дыхание, Вожак и Пища Брумгаров');
