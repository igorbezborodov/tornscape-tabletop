import { hasWalkingArmor } from '../lib/abilities';
import { DIE_FACES } from '../lib/dice';
import { defenseArcFor, defenseDiceForArc } from '../lib/technique';
import type { GameState } from '../store/gameStore';
import type { ActionTile, DieType, Unit } from '../types/game';

/** Индекс — урон, значение — вероятность. Нулевой исход включает промах. */
export type DamageLaw = readonly number[];
export const miss: DamageLaw = [1];

export const combineDamage = (a: DamageLaw, b: DamageLaw): DamageLaw => {
  if (a === miss) return b;
  if (b === miss) return a;
  const sum = Array<number>(a.length + b.length - 1).fill(0);
  a.forEach((p, i) => {
    if (p) b.forEach((q, j) => { sum[i + j] += p * q; });
  });
  return sum;
};

export const forecast = (law: DamageLaw, hp: number) => {
  let kill = 0;
  let dealt = 0;
  law.forEach((p, damage) => {
    if (damage >= hp) kill += p;
    dealt += p * Math.min(hp, damage);
  });
  return { kill: Math.min(1, kill), dealt };
};

type Roll = { normal: number; critical: number; p: number };
const pools = new Map<string, Roll[]>();
// Сводим эквивалентные броски по числу успехов, без перебора 6^n комбинаций.
export const pool = (type: DieType, count: number, agility = 0): Roll[] => {
  if (count <= 0) return [{ normal: 0, critical: 0, p: 1 }];
  const key = [type, count, agility].join('/');
  const cached = pools.get(key);
  if (cached) return cached;
  const result = new Map<number, Roll>();
  const add = (normal: number, critical: number, p: number) => {
    const id = normal * (count + 1) + critical;
    const prev = result.get(id);
    if (prev) prev.p += p;
    else result.set(id, { normal, critical, p });
  };
  if (agility > 0) {
    // Расходуем Ловкость на переброс пустых граней один раз.
    for (const a of pool(type, count)) for (const b of pool('agility', agility)) {
      for (const c of pool(type, Math.min(b.normal, count - a.normal - a.critical))) {
        add(a.normal + c.normal, a.critical + c.critical, a.p * b.p * c.p);
      }
    }
  } else {
    for (const roll of pool(type, count - 1)) for (const face of DIE_FACES[type]) {
      add(roll.normal + Number(face === 'success'), roll.critical + Number(face === 'critical'),
        roll.p / DIE_FACES[type].length);
    }
  }
  const rolls = [...result.values()];
  pools.set(key, rolls);
  return rolls;
};

const cache = new Map<string, DamageLaw>();
/** Базовый бросок без добровольных эффектов и затрат кристаллов. Дальность проверяет вызывающий код. */
export const damageLaw = (state: GameState, actor: Unit, target: Unit, tile: ActionTile): DamageLaw => {
  const bonus = tile.kind === 'rangedAttack' ? actor.rangedAttackBonus : actor.meleeAttackBonus;
  const attack = (tile.pool?.attack ?? 0) + (bonus ?? 0);
  const damage = tile.damage ?? 0;
  if (attack <= 0 || damage <= 0) return miss;
  const mastery = tile.pool?.mastery ?? 0;
  const agility = (tile.pool?.agility ?? 0) + (actor.equipmentBonuses?.attackAgility ?? 0);
  const shield = defenseDiceForArc(target, defenseArcFor(target, actor, state.hexsonCenters)) +
    (target.defenseBonus ?? 0) + (target.equipmentBonuses?.defenseVsType?.[tile.damageType ?? 'physical'] ?? 0);
  return rollDamageLaw(target, tile, attack, mastery, agility, shield);
};

// У Карты Бога нет атакующей миниатюры, её снаряжения и направления удара.
export const cardDamageLaw = (target: Unit, tile: ActionTile, shield: number): DamageLaw => {
  if (!tile.pool?.attack || !tile.damage || target.damageImmunities?.includes(tile.damageType ?? 'physical')) return miss;
  return rollDamageLaw(target, tile, tile.pool.attack, tile.pool.mastery ?? 0, tile.pool.agility ?? 0, shield);
};

const rollDamageLaw = (target: Unit, tile: ActionTile, attack: number, mastery: number,
  agility: number, shield: number): DamageLaw => {
  const damage = tile.damage ?? 0;
  const bound = target.statuses.includes('entangled');
  const piercing = target.ignoreArmorRules || target.ignoreArmorPiercing ? 0 :
    Math.min(2, (tile.armorPiercing ?? 0) + Number(bound));
  const evade = !target.ignoreArmorRules && damage >= target.maxHp && !(damage === 5 && hasWalkingArmor(target));
  const defense = evade || shield <= 0 ? 0 : Math.max(1, shield - piercing);
  const dodge = bound ? 0 : target.defensePool.agility;
  const armored = Boolean(target.technique && damage === 1);
  const key = [attack, mastery, agility, damage, defense, dodge, evade, armored, tile.relic, tile.cleave].join('/');
  const cached = cache.get(key);
  if (cached) return cached;
  const law: number[] = [0];
  const blocks = evade ? pool('agility', dodge) : pool('defense', defense, dodge);
  for (const a of pool('attack', attack, agility)) {
    for (const extra of pool('attack', tile.cleave ? a.critical : 0)) {
      for (const b of blocks) {
        const crit = a.critical + extra.critical;
        const canceled = tile.relic ? 0 : Math.min(crit, b.critical);
        const normal = Math.max(0, a.normal + extra.normal - b.normal - (b.critical - canceled));
        const hits = armored && crit === canceled ? 0 : crit - canceled + normal;
        for (const m of pool('mastery', mastery)) {
          const loss = damage * (hits + Math.min(hits, m.normal));
          law[loss] = (law[loss] ?? 0) + a.p * extra.p * b.p * m.p;
        }
      }
    }
  }
  if (cache.size >= 2048) cache.clear();
  cache.set(key, law);
  return law;
};
