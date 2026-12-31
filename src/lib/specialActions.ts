import type {
  ActionTile,
  DomainSlug,
  PlayerId,
  StateMarker,
  Unit,
} from '../types/game';
import {
  minHexsonDistanceBetween,
  unitDistance,
  unitFootprint,
} from './footprint';
import { deployedUnits } from './unitFactory';
import { hasAbility, hasKeyword, regenerationLevel } from './abilities';

/** Поля состояния, нужные особым Действиям. */
type SpecialActionState = {
  units: Unit[];
  hexsonCenters: Set<string>;
  faithByDomain: Record<PlayerId, Record<DomainSlug, number>>;
};

/** Общие механики особых Действий, которые уже автоматизированы. */
export type SpecialActionCategory =
  | 'heal'
  | 'cleanse'
  | 'damage'
  | 'blind'
  | 'swap'
  | 'reactivate'
  | 'order'
  | 'panic'
  | 'panicHex'
  | 'moveAlly'
  | 'whirlwind'
  | 'sacrifice'
  | 'flight'
  | 'airdrop'
  | 'platform'
  | 'telekinesis'
  | 'bane'
  /** «Вдохновение»: +1 красный кубик союзникам до конца Хода. */
  | 'regenerate'
  | 'inspire'
  /** «Восстановление»: лечение себя за X Веры и X красных кубиков. */
  | 'restore'
  /** «Случайные Эфирнации»: действия открытой карты Харгала. */
  | 'ethermation';

export const specialActionCategory = (
  tile: ActionTile,
): SpecialActionCategory | null => {
  if (tile.ethermation) return 'ethermation';
  const name = tile.name.toUpperCase();
  if (/ИСЦЕЛЕНИЕ|ИСЦЕЛЯЮЩИЙ СВЕТ|ПЕРЕВЯЗКА|ЛЕЧЕНИЕ НЕ-ЖИЗНИ|РЕМОНТ МАШИН/i.test(name)) {
    return 'heal';
  }
  if (/ВОССТАНОВЛЕНИЕ/i.test(name)) return 'restore';
  if (/ИМПУЛЬС ВОССТАНОВЛЕНИЯ/i.test(name)) return 'regenerate';
  if (/ВДОХНОВЕНИЕ/i.test(name)) return 'inspire';
  if (/ПЕРЕЗАРЯДИТЬ|ПОМОЩЬ|ВЗЯТЬ КАМЕНЬ/i.test(name)) {
    return 'cleanse';
  }
  if (/СКВЕРНА/i.test(name)) return 'damage';
  if (/ВОЛНА СВЕТА/i.test(name)) return 'blind';
  if (/ПОРТАЛЬНЫЙ КАМЕНЬ/i.test(name)) return 'swap';
  if (/ЖЕСТОКИЙ ПРИКАЗ|МАСТЕР КОНТРОЛЯ/i.test(name)) return 'reactivate';
  if (/^ПРИКАЗ!?$/i.test(name.trim())) return 'order';
  if (/УСТРАШАЮЩИЙ РЁВ/i.test(name)) return 'panicHex';
  if (/МЕССА РАЗРУШЕНИЯ|ОЧИЩАЮЩИЙ СВЕТ/i.test(name)) {
    return 'panic';
  }
  if (/НА ПРИСТУП|ПЕСОЧНЫЙ ВИХРЬ/i.test(name)) return 'moveAlly';
  if (/ЗНАНИЕ ОБ ЭФИРЕ/i.test(name)) return 'whirlwind';
  if (/ОЧИСТИТЬ ОТ СТРАХА/i.test(name)) return 'sacrifice';
  if (/ВЗЛЕТЕТЬ\s+В\s+НЕБО/i.test(name)) return 'flight';
  if (/УДАР\s+С\s+НЕБЕС/i.test(name)) return 'airdrop';
  if (/ПОДНЯТЬ\s+НА\s+ПЛАТФОРМУ/i.test(name)) return 'platform';
  if (/ТЕЛЕКИНЕЗ/i.test(name)) return 'telekinesis';
  if (/ИЗГНАТЬ\s+ЗЛО/i.test(name)) return 'bane';
  return null;
};

const baneRange = (tile: ActionTile): number => {
  const match = /пределах\s+(\d+)\s+Гексон/i.exec(tile.description ?? '');
  return Number(match?.[1] ?? 3);
};

/** Карточная дистанция «ПРИКАЗ» и подобных команд — в Гексонах, не в Гексах. */
export const specialActionRangeUsesHexsons = (
  tile: Pick<ActionTile, 'name'>,
): boolean =>
  /^ПРИКАЗ!?$/i.test(tile.name.trim()) ||
  /ЖЕСТОКИЙ ПРИКАЗ|МАСТЕР КОНТРОЛЯ/i.test(tile.name);

/** Дистанция особого Действия с учётом пропущенного поля range в данных. */
export const specialActionRange = (tile: ActionTile): number => {
  if (tile.range > 0) return tile.range;
  const text = `${tile.description ?? ''} ${tile.name}`;
  const described = /пределах\s+(\d+)\s+(?:значок\s+)?Гексон/i.exec(text);
  if (described) return Number(described[1]);
  if (/НА ПРИСТУП!/i.test(tile.name)) return 1;
  if (/ПЕСОЧНЫЙ ВИХРЬ/i.test(tile.name)) return 2;
  if (/ПОРТАЛЬНЫЙ КАМЕНЬ/i.test(tile.name)) return 1;
  if (/МАСТЕР КОНТРОЛЯ/i.test(tile.name)) return 3;
  if (/ОЧИСТИТЬ ОТ СТРАХА/i.test(tile.name)) return 1;
  if (/^ИСЦЕЛЕНИЕ$/i.test(tile.name)) return 1;
  if (/ВДОХНОВЕНИЕ/i.test(tile.name) && /пределах\s+1\s+Гексон/i.test(text)) {
    return 1;
  }
  return 0;
};

export type SpecialActionCost = {
  amount: number;
  /** Домен; если не указан, берётся домен миниатюры. */
  domain?: DomainSlug;
  variable?: boolean;
};

/** Стоимость особого Действия из его текста. */
export const specialActionCost = (
  tile: ActionTile,
): SpecialActionCost | null => {
  const text = `${tile.description ?? ''} ${tile.name}`;
  if (/ИМПУЛЬС ВОССТАНОВЛЕНИЯ/i.test(tile.name)) return { domain: 'rouna', amount: 3 };
  const faith = /Стоимость Веры:\s*(\d+|X)/i.exec(text);
  if (faith) {
    return faith[1].toUpperCase() === 'X'
      ? { amount: 0, variable: true }
      : { amount: Number(faith[1]) };
  }
  // «Золотой ромб» — Маркер Веры Торгвара. На «НА ПРИСТУП!» стоимость
  // напечатана без слова «Стоимость:», поэтому допускаем и короткую запись.
  const gold =
    /Стоимость:\s*(\d+)\s+золот/i.exec(text) ??
    /(\d+)\s+золот[а-яё]*\s+ромб/i.exec(text);
  if (gold) return { amount: Number(gold[1]), domain: 'torgvar' };
  return null;
};

export const specialOrderFaithCost = (tile: ActionTile): number => {
  const cost = specialActionCost(tile);
  return cost && !cost.variable ? cost.amount : 0;
};

/** Радиус паники: «Очищающий свет» действует в пределах своего Гексона. */
export const specialPanicRadius = (tile: ActionTile): number => {
  if (/ОЧИЩАЮЩИЙ СВЕТ/i.test(tile.name)) return 0;
  const match = /пределах\s+(\d+)\s+Гексон/i.exec(tile.description ?? '');
  return Number(match?.[1] ?? 1);
};

const specialHealKeyword = (tile: ActionTile): string | null => {
  if (/НЕ-ЖИЗНИ/i.test(tile.name)) return 'ЗОМБИ';
  if (/РЕМОНТ МАШИН/i.test(tile.name)) return 'МАШИНА';
  return null;
};

export const specialCleanseMarkers = (tile: ActionTile): StateMarker[] => {
  if (/ПОМОЩЬ/i.test(tile.name)) return ['bleeding', 'poisoned'];
  if (/ПЕРЕЗАРЯДИТЬ|ВЗЯТЬ КАМЕНЬ/i.test(tile.name)) return ['discharged'];
  return [];
};

/** Помощники дополняют собственную дистанцию владельца способности. */
export const supportOrigins = (
  state: Pick<SpecialActionState, 'units' | 'hexsonCenters'>,
  unit: Unit,
  kind: 'unlife' | 'repair',
): Unit[] => [
  unit,
  ...deployedUnits(state.units).filter(ally => {
    if (ally.reserve || ally.player !== unit.player || ally.id === unit.id) return false;
    if (kind === 'unlife') {
      return !!unit.linkGroupId && ally.linkGroupId === unit.linkGroupId &&
        hasAbility(ally, 'ПОМОЩНИК');
    }
    return hasKeyword(unit, 'ИНЖЕНЕР') && hasKeyword(unit, 'КРИГМАРК') &&
      hasAbility(ally, 'ПОМОЩНИК ИНЖЕНЕРА') &&
      minHexsonDistanceBetween(
        unitFootprint(unit, state.hexsonCenters),
        unitFootprint(ally, state.hexsonCenters),
      ) <= 2;
  }),
];

/** Союзники, подходящие под особое лечение/снятие маркеров. */
export const specialActionTargets = (
  state: SpecialActionState,
  unit: Unit,
  tile: ActionTile,
): Unit[] => {
  const category = specialActionCategory(tile);
  if (!category) return [];
  const enemies = deployedUnits(state.units).filter(
    target => target.player !== unit.player && !target.dead && target.hp > 0,
  );
  const allies = deployedUnits(state.units).filter(
    target =>
      target.player === unit.player &&
      !target.isItem &&
      !target.dead &&
      target.hp > 0,
  );
  if (category === 'ethermation' && tile.ethermation) {
    const meta = tile.ethermation;
    const range = Math.max(1, specialActionRange(tile));
    if (meta.target === 'enemy') {
      return enemies.filter(
        enemy => unitDistance(unit, enemy, state.hexsonCenters) <= range,
      );
    }
    if (meta.target === 'vepr') {
      return allies.filter(
        ally =>
          /ВЕПРЬ РАЗГУЛА/i.test(ally.name) &&
          ally.reactivations < 1 &&
          unitDistance(unit, ally, state.hexsonCenters) <= range,
      );
    }
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        hasKeyword(ally, 'БРУМГАР') &&
        unitDistance(unit, ally, state.hexsonCenters) <= range &&
        (meta.card !== 'fury' ||
          (!ally.activated &&
            (meta.tier === 1 ||
              ally.attackTiles.some(tile2 => tile2.kind === 'meleeAttack')))),
    );
  }
  if (category === 'damage') {
    const range = specialActionRange(tile);
    return enemies.filter(
      enemy =>
        range > 0 &&
        unitDistance(unit, enemy, state.hexsonCenters) <= range,
    );
  }
  if (category === 'swap') {
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        range > 0 &&
        minHexsonDistanceBetween(
          origin,
          unitFootprint(ally, state.hexsonCenters),
        ) <= range &&
        [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ИМП|КАТТИМП|ЭТТИМП/i.test(keyword),
        ),
    );
  }
  if (category === 'bane') {
    const range = baneRange(tile);
    const bearerFootprint = unitFootprint(unit, state.hexsonCenters);
    return enemies.filter(
      enemy =>
        !enemy.isItem &&
        minHexsonDistanceBetween(
          bearerFootprint,
          unitFootprint(enemy, state.hexsonCenters),
        ) <= range,
    );
  }
  if (category === 'order') {
    const text = `${tile.description ?? ''} ${tile.name}`;
    const infantryOnly = /ПЕХОТН/i.test(text);
    const variableCost = /Стоимость Веры:\s*X/i.test(text);
    const domain = unit.faithDomains?.[0] ?? unit.domain ?? 'torgvar';
    const availableFaith = state.faithByDomain[unit.player][domain] ?? 0;
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      if (
        range > 0 &&
        minHexsonDistanceBetween(
          origin,
          unitFootprint(ally, state.hexsonCenters),
        ) > range
      ) {
        return false;
      }
      if (variableCost && ally.hp > availableFaith) return false;
      return !infantryOnly || ally.size === 'infantry';
    });
  }
  if (category === 'reactivate') {
    const incubus = /ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name);
    const hexsonRange = specialActionRangeUsesHexsons(tile);
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      const distance = hexsonRange
        ? minHexsonDistanceBetween(
            origin,
            unitFootprint(ally, state.hexsonCenters),
          )
        : unitDistance(unit, ally, state.hexsonCenters);
      if (range > 0 && distance > range) {
        return false;
      }
      if (incubus) {
        return [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ИНКУБ/i.test(keyword),
        );
      }
      return (
        (ally.size === 'infantry' || ally.size === 'largeInfantry') &&
        (ally.abilities ?? []).some(ability =>
          /ОПТИЧЕСКИЙ\s+КОНТРОЛ/i.test(ability.name),
        )
      );
    });
  }
  if (category === 'moveAlly') {
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        ally.size === 'infantry' &&
        range > 0 &&
        minHexsonDistanceBetween(
          origin,
          unitFootprint(ally, state.hexsonCenters),
        ) <= range,
    );
  }
  if (category === 'platform') {
    return state.units.filter(
      ally =>
        ally.player === unit.player &&
        ally.id !== unit.id &&
        !ally.dead &&
        ally.hp > 0 &&
        (ally.onPlatform ||
          (ally.deployed &&
            ally.size === 'infantry' &&
            unitDistance(unit, ally, state.hexsonCenters) <= 1)),
    );
  }
  if (category === 'sacrifice') {
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(
      ally =>
        ally.size === 'infantry' &&
        minHexsonDistanceBetween(
          origin,
          unitFootprint(ally, state.hexsonCenters),
        ) <= range &&
        [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ЧЕЛОВЕК/i.test(keyword),
        ),
    );
  }
  if (category === 'regenerate') {
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(ally => !ally.underground && regenerationLevel(ally) > 0 &&
      minHexsonDistanceBetween(origin, unitFootprint(ally, state.hexsonCenters)) <= 2);
  }
  if (category === 'inspire') {
    const range = specialActionRange(tile);
    const origin = unitFootprint(unit, state.hexsonCenters);
    return allies.filter(
      ally =>
        range <= 0 ||
        minHexsonDistanceBetween(
          origin,
          unitFootprint(ally, state.hexsonCenters),
        ) <= range,
    );
  }
  if (category === 'restore') {
    return unit.hp < unit.maxHp ? [unit] : [];
  }
  if (
    category === 'panic' ||
    category === 'panicHex' ||
    category === 'blind' ||
    category === 'whirlwind' ||
    category === 'flight' ||
    category === 'airdrop' ||
    category === 'telekinesis'
  ) {
    return [];
  }
  if (/ВЗЯТЬ КАМЕНЬ/i.test(tile.name)) {
    return unit.stateMarkers.includes('discharged') ? [unit] : [];
  }
  const healKeyword = specialHealKeyword(tile);
  const markers = specialCleanseMarkers(tile);
  const range = specialActionRange(tile);
  const healOrigins = category === 'heal' && healKeyword
    ? supportOrigins(state, unit, healKeyword === 'ЗОМБИ' ? 'unlife' : 'repair')
    : [unit];
  return allies.filter(ally => {
    if (
      range > 0 &&
      !healOrigins.some(
        origin =>
          unitDistance(origin, ally, state.hexsonCenters) <= range,
      )
    ) {
      return false;
    }
    if (
      healKeyword &&
      !(ally.keywords ?? []).some(keyword =>
        keyword.toUpperCase().includes(healKeyword),
      ) &&
      !ally.name.toUpperCase().includes(healKeyword)
    ) {
      return false;
    }
    if (category === 'cleanse') {
      return markers.some(marker => ally.stateMarkers.includes(marker));
    }
    // Лечение с броском кубика может выбрать цель с полным запасом Жизней,
    // если у неё есть Маркер Состояния (глоссарий, «Лечение»).
    const healingRollsDice =
      (tile.pool?.attack ?? 0) + (tile.pool?.mastery ?? 0) > 0;
    return (
      ally.hp < ally.maxHp ||
      (healingRollsDice && ally.stateMarkers.length > 0)
    );
  });
};
