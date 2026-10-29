import { cardActionToTile } from '../src/lib/rosterRules';
import { checkActionLegality } from '../src/lib/actions';
import { resolveAttack } from '../src/lib/combat';
import { gainStatus } from '../src/lib/stateMarkers';
import type { ActionTile, Unit } from '../src/types/game';

const attack: ActionTile = {
  id: 'rules-112-attack',
  name: 'Тестовая атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 1, mastery: 1 },
};

const emptyUsage = { actionIds: [], attackUsed: false, timeSpent: 0 };

// 1. Разбор свойств карточек.
const entangledTile = cardActionToTile({
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'ОБЪЯТЬЯ',
  kind: 'rangedAttack',
  timeCost: 1,
  costGems: 1,
  range: 2,
  damage: null,
  damageType: null,
  pool: { attack: 1, mastery: 0, agility: 1 },
  properties: ['Опутывание: Ур.1'],
  text: null,
} as never);
if (entangledTile.entangle !== 1) {
  throw new Error('«Опутывание» не разобрано из свойств плитки');
}
const cleaveTile = cardActionToTile({
  source: 'front',
  row: 1,
  sortOrder: 1,
  name: 'РАЗРЕЗ',
  kind: 'meleeAttack',
  timeCost: 1,
  costGems: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  properties: ['Рассечение'],
  text: null,
} as never);
if (!cleaveTile.cleave) {
  throw new Error('«Рассечение» не разобрано из свойств плитки');
}

// 2. Статус «Опутан» запрещает всё, кроме «Распутаться».
const unit = {
  id: 'u',
  name: 'Опутанный',
  hp: 10,
  maxHp: 10,
  statuses: ['entangled'],
  timeMarkers: 2,
  attackTiles: [],
  equipment: [],
  abilities: [],
  keywords: [],
} as unknown as Unit;
const blocked = checkActionLegality(unit, attack, emptyUsage);
if (blocked.allowed) {
  throw new Error('Атака разрешена опутанной миниатюре');
}
const untangle: ActionTile = {
  id: 'untangle',
  name: 'Распутаться',
  kind: 'untangle',
  timeCost: 2,
  range: 0,
};
if (!checkActionLegality(unit, untangle, emptyUsage).allowed) {
  throw new Error('«Распутаться» запрещено опутанной миниатюре');
}

// 2b. «Уйти под землю» запрещено, пока на миниатюре есть Маркеры Состояний.
const burrow: ActionTile = {
  id: 'burrow',
  name: 'Уйти под землю',
  kind: 'burrow',
  timeCost: 1,
  range: 0,
};
const marked = { ...unit, statuses: [], stateMarkers: ['burning'] } as Unit;
if (checkActionLegality(marked, burrow, emptyUsage).allowed) {
  throw new Error('«Уйти под землю» разрешено с Маркером Состояния');
}
const clean = { ...marked, stateMarkers: [] } as Unit;
if (!checkActionLegality(clean, burrow, emptyUsage).allowed) {
  throw new Error('«Уйти под землю» запрещено без Маркеров Состояний');
}

// 2c. Под землёй первым действием доступен только Выход на поверхность.
const underground = {
  ...unit,
  statuses: [],
  stateMarkers: [],
  underground: true,
} as Unit;
const surface: ActionTile = {
  id: 'surface',
  name: 'Выйти на поверхность',
  kind: 'surface',
  timeCost: 1,
  range: 1,
};
const step: ActionTile = {
  id: 'step',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 3,
};
if (checkActionLegality(underground, step, emptyUsage).allowed) {
  throw new Error('Под землёй разрешён Шаг до Выхода на поверхность');
}
if (!checkActionLegality(underground, surface, emptyUsage).allowed) {
  throw new Error('Под землёй запрещён Выход на поверхность');
}

// 3. Статус добавляется и снимается.
const gained = gainStatus({ ...unit, statuses: [] }, 'entangled');
if (!gained.unit.statuses.includes('entangled')) {
  throw new Error('Статус «Опутан» не добавлен');
}
const cleared = gainStatus({ ...unit, statuses: [] }, 'entangled');
if (!cleared.log.includes('Опутан')) {
  throw new Error('Нет записи о статусе «Опутан»');
}

// 4. Опутанная цель не бросает Кубики Ловкости, по ней работает Бронебойность.
const originalRandom = Math.random;
Math.random = () => 0;
try {
  const result = resolveAttack(
    {
      action: attack,
      kind: 'melee',
      defender: {
        name: 'Цель',
        size: 'infantry',
        defensePool: { defense: 2, agility: 2 },
        maxHp: 10,
      },
      defenderStatuses: ['entangled'],
    },
    'Цель',
  );
  if (result.defenseDice.some(die => die.type === 'agility')) {
    throw new Error('Опутанная цель бросила Кубики Ловкости');
  }
  if (result.defenseDice.length !== 1) {
    throw new Error(`Ожидался 1 Кубик Защиты после Бронебойности, получено ${result.defenseDice.length}`);
  }

  // 5. Рассечение добавляет Кубики Атаки за криты.
  const cleave = resolveAttack(
    {
      action: { ...attack, cleave: true },
      kind: 'melee',
      noDefense: true,
      cleave: true,
    },
    'Цель',
  );
  const cleaveStep = cleave.steps.find(step => step.title === 'Рассечение');
  if (!cleaveStep) throw new Error('Нет шага «Рассечение»');
  const attackDice = cleave.attackDice.filter(die => die.type === 'attack');
  if (attackDice.length !== 4) {
    throw new Error(`Ожидалось 4 Кубика Атаки с Рассечением, получено ${attackDice.length}`);
  }

  // 6. Ответный Крит Защиты несёт вид урона атаки защищающегося.
  const counter = resolveAttack(
    {
      action: attack,
      kind: 'melee',
      defenseCriticalStrategy: 'counter',
      defender: {
        name: 'Защитник',
        size: 'infantry',
        defensePool: { defense: 2, agility: 0 },
        maxHp: 10,
        meleeAction: { ...attack, damageType: 'fire' },
      },
    },
    'Защитник',
  );
  if (counter.damageToAttackerType !== 'fire') {
    throw new Error('Ответный урон Крита Защиты потерял вид урона');
  }
} finally {
  Math.random = originalRandom;
}

console.log('OK: правила 1.12 — Опутывание, Опутан, Распутаться и Рассечение');
