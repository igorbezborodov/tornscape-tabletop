/**
 * Цели special-действий: Гексоны, нулевой range из данных и self-only чистка.
 */
import {
  specialActionAvailable,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';
import {
  specialActionCategory,
  specialActionCost,
  specialActionTargets,
} from '../src/lib/specialActions';
import { hexsonDistance } from '../src/lib/hex';

const unit = (
  id: string,
  name: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'special-targets',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 20,
  keywords: ['Живой', 'Человек'],
  ...extra,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('actor', 'Актёр'), unit('near', 'Близкий'), unit('far', 'Дальний')],
  [unit('enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const actor = base.units.find(item => item.id.includes('actor'))!;
const near = base.units.find(item => item.id.includes('near'))!;
const far = base.units.find(item => item.id.includes('far'))!;
const enemy = base.units.find(item => item.id.includes('enemy'))!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const center0 = centers[0]!;
const center1 = centers.find(center => hexsonDistance(center0, center) === 1)!;
const center2 = centers.find(center => hexsonDistance(center0, center) === 2)!;

const setPositions = (
  actorPosition = center0,
  nearPosition = center1,
  farPosition = center2,
  enemyPosition = center2,
) => {
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      position:
        item.id === actor.id
          ? actorPosition
          : item.id === near.id
            ? nearPosition
            : item.id === far.id
              ? farPosition
              : enemyPosition,
    })),
    faithByDomain: {
      player1: { torgvar: 3, otraaks: 0, rouna: 3, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 3, player2: 0 },
    terrain: new Map(),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  return store.getState();
};

const tile = (patch: Partial<ActionTile>): ActionTile => ({
  id: `test-${patch.name ?? 'special'}`,
  name: patch.name ?? 'SPECIAL',
  kind: 'special',
  timeCost: 1,
  range: 0,
  ...patch,
});

// «На приступ!»: данные range=null, но дистанция 1 Гексон.
{
  const state = setPositions();
  const actorNow = state.units.find(item => item.id === actor.id)!;
  const onAttack = tile({
    name: 'НА ПРИСТУП!',
    description: 'Передвиньте до двух пехотных союзников в пределах 1 Гексона.',
  });
  const targets = specialActionTargets(state, actorNow, onAttack);
  if (!targets.some(item => item.id === near.id)) {
    throw new Error('«На приступ!» не увидел союзника в 1 Гексоне');
  }
  if (targets.some(item => item.id === far.id)) {
    throw new Error('«На приступ!» увидел союзника дальше 1 Гексона');
  }
}

// «Песочный вихрь»: 2 Гексона.
{
  const state = setPositions();
  const actorNow = state.units.find(item => item.id === actor.id)!;
  const sand = tile({
    name: 'ПЕСОЧНЫЙ ВИХРЬ',
    description: 'Переместите пехотного союзника в пределах 2 Гексонов на 3 Гекса.',
  });
  if (!specialActionTargets(state, actorNow, sand).some(item => item.id === far.id)) {
    throw new Error('«Песочный вихрь» не увидел союзника в 2 Гексонах');
  }
}

// «Портал» героя: 1 Гексон и стоимость 1.
{
  const state = setPositions();
  const portal = tile({
    name: 'ПОРТАЛЬНЫЙ КАМЕНЬ',
    description:
      'Стоимость Веры: 1 · Поменяйте местами Чазза и союзного Импа в пределах 1 Гексона.',
  });
  const impState = {
    ...state,
    units: state.units.map(item =>
      item.id === near.id
        ? { ...item, name: 'Имп Бездны', keywords: ['Имп'] }
        : item,
    ),
  };
  const targets = specialActionTargets(
    impState,
    impState.units.find(item => item.id === actor.id)!,
    portal,
  );
  if (!targets.some(item => item.id === near.id)) {
    throw new Error('«Портал» героя не увидел Импа в 1 Гексоне');
  }
  if (specialActionCost(portal)?.amount !== 1) {
    throw new Error('«Портал» героя не имеет стоимости 1');
  }
}

// «Мастер Контроля» героя: 3 Гексона, а не весь стол.
{
  const state = setPositions();
  const master = tile({
    name: 'МАСТЕР КОНТРОЛЯ',
    description:
      'Стоимость Веры: 3 · Реактивируйте пехотного или крупного союзника с правилом Оптический контролер в пределах 3 Гексонов.',
  });
  const controllerState = {
    ...state,
    units: state.units.map(item =>
      item.id === near.id
        ? {
            ...item,
            abilities: [{ name: 'ОПТИЧЕСКИЙ КОНТРОЛЕР', text: '' }],
          }
        : item,
    ),
  };
  const actorNow = controllerState.units.find(
    item => item.id === actor.id,
  )!;
  if (specialActionCost(master)?.amount !== 3) {
    throw new Error('«Мастер Контроля» героя не имеет стоимости 3');
  }
  const targets = specialActionTargets(controllerState, actorNow, master);
  if (!targets.some(item => item.id === near.id)) {
    throw new Error('«Мастер Контроля» не увидел цель в 3 Гексонах');
  }
}

// «Взять камень» — только сам носитель, даже если у союзника тоже есть маркер.
{
  const state = setPositions();
  const actorWithMarker = {
    ...state,
    units: state.units.map(item =>
      item.id === actor.id || item.id === near.id
        ? { ...item, stateMarkers: ['discharged' as const] }
        : item,
    ),
  };
  const pickStone = tile({
    name: 'ВЗЯТЬ КАМЕНЬ',
    description: 'Снимает с себя Маркер Разряжен.',
  });
  if (specialActionCategory(pickStone) !== 'cleanse') {
    throw new Error('«Взять камень» не распознан как очистка');
  }
  const targets = specialActionTargets(
    actorWithMarker,
    actorWithMarker.units.find(item => item.id === actor.id)!,
    pickStone,
  );
  if (targets.length !== 1 || targets[0]!.id !== actor.id) {
    throw new Error(
      `«Взять камень» выбрал не себя: ${targets
        .map(item => item.name)
        .join(', ')}`,
    );
  }
}

// «Очищающий свет»: союзники/враги в своём Гексоне, и действие доступно
// даже без врагов, если надо снять маркеры с союзника.
{
  const state = setPositions(center0, center0, center2);
  const actorNow = state.units.find(item => item.id === actor.id)!;
  const allyWithMarker = {
    ...state,
    units: state.units
      .filter(item => item.id !== enemy.id)
      .map(item =>
        item.id === actor.id || item.id === near.id
          ? { ...item, stateMarkers: ['poisoned' as const] }
          : item,
      ),
  };
  const cleanser = tile({
    name: 'ОЧИЩАЮЩИЙ СВЕТ',
    description:
      'Стоимость: 3 золотых ромба · Все союзники в пределах Гексона теряют Маркеры Состояния. Все враги в пределах Гексона проходят Тест на Панику.',
  });
  if (!specialActionAvailable(allyWithMarker, actorNow, cleanser)) {
    throw new Error('«Очищающий свет» недоступен, хотя союзник в Гексоне имеет маркер');
  }
  if (specialActionCost(cleanser)?.amount !== 3) {
    throw new Error('«Очищающий свет» не имеет стоимости 3');
  }
}

// «Месса разрушения»: союзники чистятся без ограничения радиусом.
{
  const state = setPositions(center0, center2, center2, center1);
  const mass = tile({
    name: 'МЕССА РАЗРУШЕНИЯ',
    description:
      'Враги в пределах 2 Гексонов проходят Тест на Панику, Союзники снимают Маркер Паника и Оглушение.',
  });
  const withMarker = {
    ...state,
    units: state.units.map(item =>
      item.id === near.id
        ? { ...item, stateMarkers: ['panic' as const] }
        : item,
    ),
  };
  const actorNow = withMarker.units.find(item => item.id === actor.id)!;
  if (!specialActionAvailable(withMarker, actorNow, mass)) {
    throw new Error('«Месса разрушения» недоступна при союзнике с Паникой');
  }
}

// «Очистить от страха»: 1 Гексон и можно выбрать самого Очистителя.
{
  const state = setPositions();
  const cleanse = tile({
    name: 'ОЧИСТИТЬ ОТ СТРАХА',
    timeCost: 1,
    description:
      'Убейте Пехотную Миниатюру с ключевым словом Человек под вашим контролем в пределах 1 Гексона.',
  });
  const actorNow = state.units.find(item => item.id === actor.id)!;
  const targets = specialActionTargets(state, actorNow, cleanse);
  if (!targets.some(item => item.id === actor.id)) {
    throw new Error('«Очистить от страха» не разрешает выбрать самого Очистителя');
  }
  if (!targets.some(item => item.id === near.id)) {
    throw new Error('«Очистить от страха» не увидел цель в 1 Гексоне');
  }
  if (targets.some(item => item.id === far.id)) {
    throw new Error('«Очистить от страха» увидел цель дальше 1 Гексона');
  }
}

// «Восстановление»: цель — сам герой, а не все раненые союзники.
{
  const state = setPositions(center0, center1, center2);
  const restore = tile({
    name: 'ВОССТАНОВЛЕНИЕ',
    description: 'Стоимость Веры: X · Лечение себя +1 за каждый успех.',
  });
  const actorWounded = {
    ...state,
    units: state.units.map(item =>
      item.id === actor.id || item.id === near.id
        ? { ...item, hp: item.hp - 3 }
        : item,
    ),
  };
  const targets = specialActionTargets(
    actorWounded,
    actorWounded.units.find(item => item.id === actor.id)!,
    restore,
  );
  if (targets.length !== 1 || targets[0]!.id !== actor.id) {
    throw new Error('«Восстановление» должно лечить только себя');
  }
}

console.log('OK: цели, Гексоны и стоимости special-действий');
