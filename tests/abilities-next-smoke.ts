import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { addStateMarker } from '../src/lib/stateMarkers';
import { unitProperties } from '../src/lib/effects';
import {
  hasForestCharge,
  hasLeaderGuardAura,
  hasThreat,
  isPanicImmuneWithAura,
  isProtectedByPresenceLeader,
} from '../src/lib/abilities';
import { resolveAttack, type AttackContext } from '../src/lib/combat';
import { hexDistance, hexNeighbors, hexsonOf } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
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
const [leaderBase, warriorBase, scoutBase] = p1;
const [enemyBase, enemySecond, enemyThird] = p2;
if (!leaderBase || !warriorBase || !scoutBase || !enemyBase || !enemySecond || !enemyThird) {
  throw new Error('Не хватило тестовых миниатюр');
}

const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  deployed: true,
  reserve: false,
  activated: false,
  dead: false,
  hp: unit.maxHp,
  stateMarkers: [],
  statuses: [],
  effects: [],
  equipment: [],
  ...patch,
});

const center = base.grid.find(
  hex =>
    base.whirlwinds.every(whirlwind => hexDistance(hex, whirlwind.position) > 4) &&
    !base.terrain.has(`${hex.q},${hex.r}`),
)!;
const neighbors = hexNeighbors(center).filter(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
);
const reactorPos = neighbors[0]!;
const helperPos =
  neighbors.find(
    hex => hexDistance(hex, reactorPos) === 1 && hexDistance(hex, center) === 1,
  ) ?? neighbors[1]!;

// --- Панические ауры ---
const auraBearer = ready(leaderBase, {
  position: reactorPos,
  abilities: [{ name: 'АУРА БЕССТРАШИЯ', text: '' }],
});
const soldier = ready(warriorBase, {
  position: center,
  keywords: ['Линейная Пехота'],
});
const officer = ready(scoutBase, {
  position: center,
  abilities: [{ name: 'ПРИСУТСТВИЕ ЛИДЕРА', text: '' }],
});
if (!isPanicImmuneWithAura(soldier, [auraBearer, soldier], base.hexsonCenters)) {
  throw new Error('Аура Бесстрашия не защитила союзника');
}
if (
  !isProtectedByPresenceLeader(
    soldier,
    [officer, soldier],
    base.hexsonCenters,
    new Set([officer.id]),
  )
) {
  throw new Error('Присутствие Лидера не защитило Линейную Пехоту');
}
const guard = ready(warriorBase, {
  id: `${warriorBase.id}-guard`,
  position: reactorPos,
  abilities: [{ name: 'ЛИДЕР ГВАРДИИ', text: '' }],
});
if (!hasLeaderGuardAura(soldier, [guard, soldier], base.hexsonCenters)) {
  throw new Error('Лидер Гвардии не дал аура-защиту');
}
if (!hasThreat(ready(warriorBase, { abilities: [{ name: 'УГРОЗА', text: '' }] }))) {
  throw new Error('Угроза не распознана');
}
if (!hasForestCharge(ready(warriorBase, { abilities: [{ name: 'НАТИСК ЛЕСА', text: '' }] }))) {
  throw new Error('Натиск Леса не распознан');
}

// --- Иммунитеты Маркеров ---
const machine = ready(warriorBase, {
  abilities: [{ name: 'МЕХАНИЗМ', text: '' }],
});
if (addStateMarker(machine, 'poisoned').applied) {
  throw new Error('Механизм получил Отравление');
}
if (addStateMarker(machine, 'bleeding').applied) {
  throw new Error('Механизм получил Кровотечение');
}
if (!addStateMarker(machine, 'burning').applied) {
  throw new Error('Механизм не должен быть иммунен к Горению');
}
if (!unitProperties(machine).immunities.includes('mental')) {
  throw new Error('Механизм не получил иммунитет к ментальным источникам');
}
const dusty = ready(warriorBase, {
  abilities: [{ name: 'ПЫЛЕВОЙ ЩИТ', text: '' }],
});
if (addStateMarker(dusty, 'burning').applied) {
  throw new Error('Пылевой Щит получил Горение');
}
const masked = ready(warriorBase, {
  abilities: [{ name: 'ЗАЩИТНАЯ МАСКА', text: '' }],
});
if (addStateMarker(masked, 'poisoned').applied) {
  throw new Error('Защитная Маска получила Отравление');
}

// --- Подавление Мастерства/Ловкости ---
const suppressionTile: ActionTile = {
  id: 'suppression-test',
  name: 'Подавление',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 1, agility: 3, mastery: 3 },
};
const suppressionContext: AttackContext = {
  action: suppressionTile,
  kind: 'melee',
  suppressMasteryAgility: true,
  defender: {
    name: 'Цель',
    size: 'infantry',
    defensePool: { defense: 0, agility: 0 },
    maxHp: 10,
  },
};
const suppressed = resolveAttack(suppressionContext, 'Цель');
const suppressionStep = suppressed.steps.find(step => step.step === 2);
if (
  !suppressionStep?.detail.includes('Кубики: 🟥 Атака') ||
  suppressionStep.detail.includes('Ловкость') ||
  suppressionStep.detail.includes('Мастерство')
) {
  throw new Error(`Мастерство и Ловкость не подавлены: ${suppressionStep?.detail}`);
}
const notSuppressed = resolveAttack(
  { ...suppressionContext, suppressMasteryAgility: false },
  'Цель',
);
const controlStep = notSuppressed.steps.find(step => step.step === 2);
if (
  !controlStep?.detail.includes('🟩🟩🟩 Ловкость') ||
  !controlStep.detail.includes('⬛⬛⬛ Мастерство')
) {
  throw new Error(`Контрольный бросок потерял кубики: ${controlStep?.detail}`);
}

// --- Запас Зелий ---
const potionUnit = ready(warriorBase, {
  hp: 3,
  maxHp: 10,
  abilities: [{ name: 'ЗАПАС ЗЕЛИЙ', text: '' }],
  equipment: [
    {
      slug: 'healing_potion',
      name: 'Лечебное зелье',
      points: 5,
      discarded: false,
    },
  ],
});
store.setState({
  units: base.units.map(unit => (unit.id === potionUnit.id ? potionUnit : unit)),
  pendingPotion: {
    unitId: potionUnit.id,
    player: potionUnit.player,
    unitName: potionUnit.name,
    slug: 'healing_potion',
    name: 'Лечебное зелье',
    markers: [],
  },
});
const originalRandom = Math.random;
Math.random = () => 0;
store.getState().confirmPotionUse();
Math.random = originalRandom;
let potionAfter = store.getState().units.find(unit => unit.id === potionUnit.id)!;
if (potionAfter.equipment?.[0]?.discarded) {
  throw new Error('Запас Зелий не сохранил зелье при успехе');
}
if (!store.getState().logs.some(entry => entry.text.includes('не сбрасывается'))) {
  throw new Error('Нет записи о сохранении зелья');
}

store.setState({
  units: store
    .getState()
    .units.map(unit =>
      unit.id === potionUnit.id ? { ...unit, hp: 3 } : unit,
    ),
  pendingPotion: {
    unitId: potionUnit.id,
    player: potionUnit.player,
    unitName: potionUnit.name,
    slug: 'healing_potion',
    name: 'Лечебное зелье',
    markers: [],
  },
});
Math.random = () => 0.99;
store.getState().confirmPotionUse();
Math.random = originalRandom;
potionAfter = store.getState().units.find(unit => unit.id === potionUnit.id)!;
if (!potionAfter.equipment?.[0]?.discarded) {
  throw new Error('Зелье не сброшено при провале Запаса Зелий');
}

// --- Стена Копий и Град Ударов во Встречной Атаке ---
const attackTile: ActionTile = {
  id: 'attacker-sword',
  name: 'Удар мечом',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const spearTile: ActionTile = {
  id: 'reactor-spear',
  name: 'Удар копьём',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 5, agility: 0, mastery: 0 },
};
const attackerUnit = ready(leaderBase, {
  position: center,
  size: 'big',
  hp: 5,
  maxHp: 5,
  timeMarkers: 2,
  attackTiles: [attackTile],
  abilities: [{ name: 'ГРАД УДАРОВ', text: '' }],
});
const reactorUnit = ready(enemyBase, {
  position: reactorPos,
  hp: 20,
  maxHp: 20,
  attackTiles: [spearTile],
  abilities: [{ name: 'СТЕНА КОПИЙ', text: '' }],
});
const helperUnit = ready(enemySecond, {
  position: helperPos,
  hp: 20,
  maxHp: 20,
  attackTiles: [spearTile],
  abilities: [{ name: 'СТЕНА КОПИЙ', text: '' }],
});
const targetUnit = ready(enemyThird, {
  position: center,
  size: 'big',
  hp: 20,
  maxHp: 20,
  attackTiles: [],
});

store.setState({
  units: [attackerUnit, reactorUnit, helperUnit, targetUnit],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attackerUnit.id,
  activation: {
    unitId: attackerUnit.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: attackTile.id,
    selectedTargetId: reactorUnit.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [reactorUnit.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [{ unitId: reactorUnit.id, tileId: spearTile.id }],
  },
  pendingAttackStage: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  matchFinished: false,
});

Math.random = () => 0;
store.getState().confirmAttack(reactorUnit.id, { skipReactions: true });
for (let step = 0; step < 40 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
Math.random = originalRandom;
const combatState = store.getState();
const reactorAfter = combatState.units.find(unit => unit.id === reactorUnit.id)!;
const logs = combatState.logs.map(entry => entry.text);
if (!logs.some(text => text.includes('«Стена Копий»: +1'))) {
  throw new Error('Стена Копий не дала бонус во Встречной Атаке');
}
if (!logs.some(text => text.includes('«Град Ударов»'))) {
  throw new Error('Град Ударов не подавил кубики Встречной Атаки');
}
if (
  !logs.some(
    text =>
      text.includes('Первый Удар') &&
      text.includes('основная Атака не совершается'),
  )
) {
  throw new Error('Первый Удар Стены Копий не сработал');
}
if (reactorAfter.hp !== 20) {
  throw new Error(`Основная атака не отменена Первым Ударом: Жизни ${reactorAfter.hp}`);
}

console.log('OK: панические ауры, иммунитеты, Запас Зелий, Стена Копий/Град Ударов');
