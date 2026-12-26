import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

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
const necroBase = base.units.find(unit => unit.player === 'player1')!;
const allyBase = base.units.filter(unit => unit.player === 'player1')[1]!;
const ally2Base = base.units.filter(unit => unit.player === 'player1')[2]!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;

const make = (
  source: Unit,
  id: string,
  name: string,
  player: 'player1' | 'player2',
  position: { q: number; r: number },
  overrides: Partial<Unit> = {},
): Unit => ({
  ...source,
  id,
  name,
  player,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  dead: false,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  keywords: ['Живой'],
  abilities: [],
  timeMarkers: 2,
  activated: false,
  ...overrides,
});

const setup = (
  necroPosition: { q: number; r: number },
  dying: Array<{ id: string; name: string; position: { q: number; r: number } }>,
): void => {
  const necro = make(necroBase, 'necro', 'Некро-Алхимик', 'player1', necroPosition, {
    abilities: [{ name: 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ', text: '' }],
  });
  const allies = dying.map((item, index) =>
    make(
      index === 0 ? allyBase : ally2Base,
      item.id,
      item.name,
      'player1',
      item.position,
      { hp: 0 },
    ),
  );
  store.setState(current => ({
    ...current,
    units: [
      necro,
      ...allies,
      make(enemyBase, 'enemy', 'Враг', 'player2', { q: 0, r: 0 }),
    ],
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    scenarioMarkers: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player2',
    activeUnitId: null,
    activation: null,
    pendingStep11: {
      attackerId: 'enemy',
      targetId: dying[0]!.id,
      kind: 'melee',
      damageType: 'physical',
      dyingIds: dying.map(item => item.id),
    },
    pendingAttack: null,
    pendingAttackStage: null,
    ethereal: { ...current.ethereal, deck: [], unreturned: [] },
    logs: [],
    matchFinished: false,
  }));
};

const finish = (random: number): Unit[] => {
  const original = Math.random;
  Math.random = () => random;
  try {
    store.getState().finishStep11();
  } finally {
    Math.random = original;
  }
  return store.getState().units;
};

const returnedCount = (units: Unit[]): number =>
  units.filter(unit => unit.name === 'Возвратившийся Мод.1').length;

// 1. Успех в радиусе: союзник трансформируется.
setup({ q: 9, r: 0 }, [{ id: 'ally-1', name: 'Союзник 1', position: { q: 9, r: 2 } }]);
let units = finish(0);
let returned = units.find(unit => unit.name === 'Возвратившийся Мод.1');
if (
  !returned ||
  returned.hp !== 6 ||
  returned.maxHp !== 6 ||
  !returned.activated
) {
  throw new Error(
    'Возвратить к Не-Жизни не создал активированного Возвратившегося с полными Жизнями',
  );
}
if (returned.keywords?.includes('Живой')) {
  throw new Error('Возвратившийся остался Живым');
}
if (!returned.imageUrl?.includes('untoten_1')) {
  throw new Error('У Возвратившегося нет иконки');
}
const necroAfter = units.find(unit => unit.id === 'necro')!;
if (!necroAfter.unlifeUsedActivation) {
  throw new Error('Не отмечена попытка Возвратить к Не-Жизни');
}
let logText = store.getState().logs.map(entry => entry.text).join(' | ');
if (!logText.includes('бросок 1 Кубика Атаки')) {
  throw new Error('В журнале нет строки о броске Возвратить к Не-Жизни');
}

// 2. Две смерти в одной Активации: только одна попытка и один Возвратившийся.
setup({ q: 9, r: 0 }, [
  { id: 'ally-1', name: 'Союзник 1', position: { q: 9, r: 2 } },
  { id: 'ally-2', name: 'Союзник 2', position: { q: 10, r: 0 } },
]);
units = finish(0);
if (returnedCount(units) !== 1) {
  throw new Error('За одну Активацию поднято больше одного союзника');
}
if (!units.some(unit => unit.id === 'ally-2' && unit.dead)) {
  throw new Error('Второй погибший союзник должен остаться мёртвым');
}
logText = store.getState().logs.map(entry => entry.text).join(' | ');
if (!logText.includes('уже срабатывала в этой Активации')) {
  throw new Error('В журнале нет причины, почему вторая трансформация не сработала');
}

// 3. Провал броска тоже расходует попытку: второй союзник не трансформируется.
setup({ q: 9, r: 0 }, [
  { id: 'ally-1', name: 'Союзник 1', position: { q: 9, r: 2 } },
  { id: 'ally-2', name: 'Союзник 2', position: { q: 10, r: 0 } },
]);
units = finish(0.99);
if (returnedCount(units) !== 0) {
  throw new Error('Провал броска не должен поднимать союзников');
}
if (!units.every(unit => unit.id === 'necro' || unit.id === 'enemy' || unit.dead)) {
  throw new Error('После провала все погибшие должны остаться мёртвыми');
}

// 4. Вне радиуса способность не срабатывает.
setup({ q: 0, r: 0 }, [{ id: 'ally-1', name: 'Союзник 1', position: { q: 20, r: 0 } }]);
units = finish(0);
if (returnedCount(units) !== 0) {
  throw new Error('Способность сработала вне радиуса 3 Гексов');
}

// Перестановка помощников не должна менять область действия.
for (const [caster, second, expected] of [
  [3, 8, 1], [8, 3, 1], [8, 4, 0],
] as const) {
  setup({ q: 9, r: caster }, [{ id: 'fallen', name: 'Пехотинец', position: { q: 9, r: 0 } }]);
  const helper = (id: string, r: number, overrides: Partial<Unit> = {}) =>
    make(allyBase, id, 'Гомункул', 'player1', { q: 9, r }, {
      linkGroupId: 'group', abilities: [{ name: 'ПОМОЩНИК', text: '' }], ...overrides,
    });
  store.setState(current => ({
    units: [
      ...current.units.map(u => u.id === 'necro' ? { ...u, linkGroupId: 'group' } : u),
      helper('first', 7), helper('second', second),
      helper('dead', 1, { dead: true }), helper('foreign', 2, { linkGroupId: 'other' }),
      helper('reserve', -1, { reserve: true }),
    ],
  }));
  if (returnedCount(finish(0)) !== expected) throw new Error('Ошибка дистанции Возвратить к Не-Жизни');
}

console.log('OK: Возвратить к Не-Жизни — одна попытка за Активацию');
