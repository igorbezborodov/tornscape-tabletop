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
import { hasAbility } from './abilities';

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
  | 'bane';

export const specialActionCategory = (
  tile: ActionTile,
): SpecialActionCategory | null => {
  const name = tile.name.toUpperCase();
  if (/ИСЦЕЛЕНИЕ|ПЕРЕВЯЗКА|ЛЕЧЕНИЕ НЕ-ЖИЗНИ|РЕМОНТ МАШИН/i.test(name)) {
    return 'heal';
  }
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

export const specialOrderFaithCost = (tile: ActionTile): number => {
  const match = /Стоимость Веры:\s*(\d+)/i.exec(
    `${tile.description ?? ''} ${tile.name}`,
  );
  return match ? Number(match[1]) : 0;
};

const specialHealKeyword = (tile: ActionTile): string | null => {  if (/НЕ-ЖИЗНИ/i.test(tile.name)) return 'ЗОМБИ';
  if (/РЕМОНТ МАШИН/i.test(tile.name)) return 'МАШИНА';
  return null;
};

export const specialCleanseMarkers = (tile: ActionTile): StateMarker[] => {
  if (/ПОМОЩЬ/i.test(tile.name)) return ['bleeding', 'poisoned'];
  if (/ПЕРЕЗАРЯДИТЬ|ВЗЯТЬ КАМЕНЬ/i.test(tile.name)) return ['discharged'];
  return [];
};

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
  if (category === 'damage') {
    return enemies.filter(
      enemy =>
        tile.range > 0 &&
        unitDistance(unit, enemy, state.hexsonCenters) <= tile.range,
    );
  }
  if (category === 'swap') {
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) <= tile.range &&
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
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      if (
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) > tile.range
      ) {
        return false;
      }
      if (variableCost && ally.hp > availableFaith) return false;
      return (
        !infantryOnly ||
        ally.size === 'infantry' ||
        ally.size === 'largeInfantry'
      );
    });
  }
  if (category === 'reactivate') {
    const incubus = /ЖЕСТОКИЙ ПРИКАЗ/i.test(tile.name);
    return allies.filter(ally => {
      if (ally.id === unit.id) return false;
      if (tile.range > 0 && unitDistance(unit, ally, state.hexsonCenters) > tile.range) {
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
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        ally.size === 'infantry' &&
        tile.range > 0 &&
        unitDistance(unit, ally, state.hexsonCenters) <= tile.range,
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
    return allies.filter(
      ally =>
        ally.id !== unit.id &&
        ally.size === 'infantry' &&
        unitDistance(unit, ally, state.hexsonCenters) <= Math.max(1, tile.range) &&
        [...(ally.keywords ?? []), ally.name].some(keyword =>
          /ЧЕЛОВЕК/i.test(keyword),
        ),
    );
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
  const healKeyword = specialHealKeyword(tile);
  const markers = specialCleanseMarkers(tile);
  // «Помощник»: Некро-Алхимик измеряет дистанцию Лечения Не-Жизни
  // от связанного Гомункула, а не от себя.
  const healOrigins =
    category === 'heal' && /НЕ-ЖИЗНИ/i.test(tile.name)
      ? [
          unit,
          ...deployedUnits(state.units).filter(
            ally =>
              ally.player === unit.player &&
              ally.id !== unit.id &&
              ally.linkGroupId &&
              ally.linkGroupId === unit.linkGroupId &&
              hasAbility(ally, 'ПОМОЩНИК'),
          ),
        ]
      : [unit];
  return allies.filter(ally => {
    if (
      tile.range > 0 &&
      !healOrigins.some(
        origin =>
          unitDistance(origin, ally, state.hexsonCenters) <= tile.range,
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
    return ally.hp < ally.maxHp;
  });
};
