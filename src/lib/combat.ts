/**
 * Разрешение Действия Атаки по правилам Tornscape.
 *
 * Глава «Бой → Структура Действия Атаки» задаёт ровно 11 шагов:
 *   1. Проверка легальности цели
 *   2. Бросок Атаки
 *   3. Использование Ловкости (атакующий)
 *   4. Переброс атакующего за способности и эфир
 *   5. Переброс защищающегося за способности и эффекты
 *   6. Бросок Защиты
 *   7. Использование Ловкости (защищающийся)
 *   8. Переброс защищающегося за способности и эфир
 *   9. Переброс атакующего за способности и эффекты
 *  10. Сравнение значений кубиков
 *  11. Нанесение урона
 *
 * Шаги 4, 5, 8, 9 в базовых правилах не имеют фиксированного эффекта: это
 * точки, где игроки применяют свойства карт, способности и тратят Кристаллы
 * Эфира. В прототипе они моделируются перебросом заданного числа кубиков
 * (`rerolls` в параметрах) — так движок остаётся честным по отношению к
 * последовательности шагов, а конкретные способности подключаются сверху.
 */

import type {
  ActionTile,
  DamageType,
  DefensePool,
  DieFace,
  DieResult,
  DicePool,
  EquipmentBonuses,
  MiniSize,
  MiniStatus,
  StateMarker,
} from '../types/game';
import {
  buildAttackPool,
  countAnySuccess,
  countCriticals,
  describeDice,
  rerollDie,
  rollDefensePool,
  rollPool,
} from './dice';
import {
  attackSources,
  defenseBonusFromProperties,
  isImmuneToSources,
  isMarkerBlockedByAttack,
  vulnerabilityMarker,
  vulnerabilityMasteryFromProperties,
} from './effects';
import {
  damageBonusFromOperations,
  effectOperationsFor,
  poolBonusFromOperations,
  rerollsFromOperations,
} from './effectRuntime';
import type { EffectDefinition, EffectOperation, UnitProperties } from '../types/effects';

/** Пул кубиков цветными квадратами: красные — Атака, зелёные — Ловкость,
 *  чёрные — Мастерство, белые — Защита. */
const describeDicePool = (pool: Partial<DicePool>): string => {
  const groups: Array<[number, string, string]> = [
    [pool.attack ?? 0, '🟥', 'Атака'],
    [pool.agility ?? 0, '🟩', 'Ловкость'],
    [pool.mastery ?? 0, '⬛', 'Мастерство'],
    [pool.defense ?? 0, '⬜', 'Защита'],
  ];
  const parts = groups
    .filter(([count]) => count > 0)
    .map(([count, square, label]) => `${square.repeat(count)} ${label}`);
  return parts.length > 0 ? parts.join(' · ') : '—';
};

export type AttackContext = {
  action: ActionTile;
  /** Вид атаки: ближний бой или дистанционная. */
  kind: 'melee' | 'ranged';
  /** Свободная Атака: Критические Успехи Защиты урона атакующему не наносят. */
  freeAttack?: boolean;
  /** «Град Ударов»/«Угроза»: атакующий не использует Мастерство и Ловкость. */
  suppressMasteryAgility?: boolean;
  /** «Генератор Миража»: сколько чёрных и зелёных кубиков снять. */
  masteryPenalty?: number;
  agilityPenalty?: number;
  /** «Икона/Иконостас Вечного Безмолвия»: не получать Веру за криты. */
  suppressAttackerFaith?: boolean;
  suppressDefenderFaith?: boolean;
  /** «Быстрая Перезарядка»: один раз перебросить все Кубики Атаки. */
  rerollAllAttackOnce?: boolean;
  /** Уклонение: Бросок Защиты совершается только Кубиками Ловкости. */
  evasion?: boolean;
  /** «Молниеносные Рефлексы»: успешное Уклонение полностью отменяет атаку. */
  fullEvasion?: boolean;
  /** Шаг 10: Критический Успех Защиты отменяет критическую атаку или бьёт в ответ. */
  defenseCriticalStrategy?: 'cancelCritical' | 'counter';
  /** «Кара»: весь урон Атаки Ближнего Боя получает атакующий. */
  redirectDamageToAttacker?: boolean;
  /** «Сломать Доспех»: защищающийся не использует Кубики Защиты. */
  ignoreDefenseDice?: boolean;
  /** «Метка Солнца» и другие бонусы к урону. */
  damageBonus?: number;
  /** Только изначальная цель получает Маркеры «Цель получает…». */
  applyTargetMarkers?: boolean;
  /** «Контрудар»: Успехи Защиты считаются Критическими для ответного урона. */
  defenseSuccessesAsCriticals?: boolean;
  /** Атака совершена Картой Бога. */
  godCardAttack?: boolean;
  /** «Изгоняющий Символ Веры»: перебросить успешные Кубики Атаки. */
  rerollSuccessfulAttackDice?: boolean;
  /** «Парирование»: перебросить 1 успешный Кубик Атаки врага. */
  parry?: boolean;
  /** «Рассечение»: дополнительные Кубики Атаки за криты первичного броска. */
  cleave?: boolean;
  /** «Кавалерийский натиск»: +1 Атака/Мастерство, успехи становятся критами. */
  cavalryCharge?: boolean;
  /** «Перегрузка»: бонусы к урону, кубикам и Пробиванию. */
  overloadDamage?: number;
  overloadAttack?: number;
  overloadBreaching?: boolean;
  /** Атака без Урона: защищающийся не совершает Бросок Защиты. */
  noDefense?: boolean;
  /** Готовый результат переброса (групповая Дистанционная Атака). */
  initialAttackDice?: DieResult[];
  /** Остановиться после Броска Атаки и вернуть частичный результат. */
  stopAfterAttack?: boolean;
  stopAfterDefense?: boolean;
  defenseDiceReady?: boolean;
  initialDefenseDice?: DieResult[];
  /** Продолжить с уже зафиксированных кубиков Атаки (без Шагов 2–5). */
  attackDiceReady?: boolean;
  /** Шаги, уже записанные на предыдущей стадии. */
  existingSteps?: CombatStepLog[];
  /** Зона Плохой Видимости: дистанционная атака перебрасывает успехи. */
  poorVisibility?: boolean;
  /** Атакующий в Зоне Плохой Видимости (тоже перебрасывает успехи). */
  attackerInPoorVisibility?: boolean;
  /** Бонусы атакующего: Концентрация, Голод, рядом Кристаллы Эфирита. */
  attackerBonuses?: {
    concentration?: number;
    /** Чёрные кубики Концентрации. */
    concentrationMastery?: number;
    /** Зелёные кубики Концентрации. */
    concentrationAgility?: number;
    hunger?: boolean;
    nearEtherCrystals?: boolean;
    /** «Заклятый Враг»: кубики Атаки/Мастерства против конкретной цели. */
    conditionalAttack?: number;
    conditionalMastery?: number;
    /** «Изгнать Зло»: +N Кубиков Атаки по помеченной цели. */
    baneOfEvil?: number;
    /** «Слово Войны»: бонус к Атаке Ближнего Боя / Дистанционной Атаке. */
    meleeAttackBonus?: number;
    /** «Дар Варгата»: бонус Мастерства/Ловкости к Атаке Ближнего Боя. */
    meleeMasteryBonus?: number;
    meleeAgilityBonus?: number;
    rangedMasteryBonus?: number;
    rangedAttackBonus?: number;
    /** Снаряжение: +N зелёных кубиков к любой Атаке. */
    equipmentAgility?: number;
  };
  /** Бонус Кубиков Защиты: Реакция «Защита», Преимущество Больших миниатюр. */
  defenseBonus?: number;
  /** Перебросы по шагам 4/5/8/9 (способности, эффекты, Кристаллы Эфира). */
  rerolls?: {
    attackerStep4?: number;
    defenderStep5?: number;
    defenderStep8?: number;
    attackerStep9?: number;
  };
  /** Эффекты атакующего, скомпилированные из способностей/карт. */
  attackerEffects?: EffectDefinition[];
  /** Эффекты защищающегося: Защита, получение урона. */
  defenderEffects?: EffectDefinition[];
  /** Ключевые слова, ранение и статусы цели — условия эффектов. */
  defenderKeywords?: string[];
  oakPower?: boolean;
  defenderWounded?: boolean;
  defenderStatuses?: MiniStatus[];
  /** Защищающаяся миниатюра: её параметры нужны для Критического Успеха Защиты. */
  defender?: {
    name: string;
    size: MiniSize;
    defensePool: DefensePool;
    /** Действие ближнего боя защищающегося — им наносится ответный урон. */
    meleeAction?: ActionTile;
    /** Максимальное количество Жизней — для правила «Сокрушительный Урон». */
    maxHp?: number;
    /** Разобранные свойства карты: Защиты, Уязвимости, Иммунитеты. */
    properties?: UnitProperties;
    /** «Толстая Шкура»: игнорирует Бронебойность, Пробивание и Сокрушительный Урон. */
    ignoreArmorRules?: boolean;
    /** «Укреплённые Пластины»: игнорирует только Бронебойность и Пробивание. */
    ignoreArmorPiercing?: boolean;
    /** «Ходячая Броня»: игнорирует Сокрушительный Урон от атаки силой 5. */
    ignoreCrushing?: boolean;
    /** Пассивные бонусы снаряжения защищающегося. */
    equipmentBonuses?: EquipmentBonuses;
    /** Маркеры Состояния цели — условия способностей вроде «Отравленный». */
    stateMarkers?: StateMarker[];
    /** «Техника»: игнорирует 1 урон и запрет Кубиков Защиты. */
    technique?: boolean;
    /** Атакующий находится в передней арке защищающегося. */
    frontArc?: boolean;
    /** Дистанция от защищающегося до атакующего для ответного Крита Защиты. */
    distanceToAttacker?: number;
  };
};

const GOD_CARD_ATTACK_IDS = new Set([
  'roasting_ritual',
  'blades_of_flame',
  'searing_beam',
  'ray_of_chaos',
  'shield_of_fire',
]);

export type CombatStepLog = {
  step: number;
  title: string;
  detail: string;
};

export type AttackResult = {
  steps: CombatStepLog[];
  attackDice: DieResult[];
  /** Результат броска после Шага 3 — для групповой Дистанционной Атаки. */
  step3Dice: DieResult[];
  defenseDice: DieResult[];
  /** Кубики Атаки, оставшиеся после отмены Защитой. */
  remainingAttack: DieResult[];
  /** Был ли хотя бы один успешный Кубик Атаки (для эффектов без урона). */
  attackSucceeded: boolean;
  /** Сколько успешных Кубиков Атаки осталось после Защиты. */
  successes: number;
  /** Количество Мастерских Кубиков Атаки (удвоенный урон). */
  masteredDice: number;
  /** Урон, который получает защищающийся. */
  damageToDefender: number;
  /** Урон, который получает атакующий (Критические Успехи Защиты). */
  damageToAttacker: number;
  /** Вид урона ответного Крита Защиты — как у атаки защищающегося. */
  damageToAttackerType?: DamageType;
  damageType: DamageType;
  /** Иммунитет цели к виду урона/атаки: урон и эффекты не применяются. */
  immune: boolean;
  /** Бонус Кубиков Защиты от свойств карты. */
  defenseFromProperties: number;
  /** Кубики Мастерства, полученные за Уязвимость цели. */
  vulnerabilityMastery: number;
  /** Маркер Состояния от «Урона с эффектом» (только от критического урона). */
  stateMarker: StateMarker | null;
  /** Дополнительные Маркеры от эффектов атакующего/защищающегося. */
  effectMarkers: StateMarker[];
  /** Статусы, которые эффекты накладывают на цель. */
  effectStatuses: MiniStatus[];
  /** Маркеры Веры атакующему за Критические Успехи броска Атаки. */
  faithToAttacker: number;
  /** Маркеры Веры защищающемуся за Критические Успехи Броска Защиты. */
  faithToDefender: number;
  /** true, если защищающийся обязан был уклоняться (Сокрушительный Урон). */
  mustEvade: boolean;
  summary: string;
};

/**
 * Шаг 3/7: использование Кубиков Ловкости.
 *
 * Каждый успешный Кубик Ловкости позволяет перебросить один «прочий» кубик:
 * на шаге 3 — Атаки или Мастерства, на шаге 7 — Защиты. Неудачные кубики
 * (Ничего) перебрасываются в первую очередь: это строго выгоднее.
 */
const applyAgility = (
  dice: DieResult[],
  targetTypes: Array<DieResult['type']>,
  onReroll?: (die: DieResult, next: DieResult) => void,
  selectedIds?: string[],
): DieResult[] => {
  const result = [...dice];
  const agilitySuccesses = result.filter(
    die => die.type === 'agility' && die.face === 'success',
  ).length;

  if (agilitySuccesses === 0) return result;

  // Явный выбор игрока: перебрасываем ровно отмеченные кубики, не трогая
  // успехи, которые он хочет сохранить.
  if (selectedIds) {
    let budget = agilitySuccesses;
    for (const id of selectedIds) {
      if (budget <= 0) break;
      const index = result.findIndex(die => die.id === id);
      if (index < 0) continue;
      const before = result[index];
      if (!targetTypes.includes(before.type)) continue;
      const after = rerollDie(before);
      result[index] = after;
      budget -= 1;
      onReroll?.(before, after);
    }
    return result;
  }

  const rerollable = () =>
    result
      .map((die, index) => ({ die, index }))
      .filter(({ die }) => targetTypes.includes(die.type) && die.face === 'blank')
      .map(({ index }) => index);

  const secondary = () =>
    result
      .map((die, index) => ({ die, index }))
      .filter(({ die }) => targetTypes.includes(die.type) && die.face === 'success')
      .map(({ index }) => index);

  let budget = agilitySuccesses;

  for (const pick of [rerollable, secondary]) {
    for (const index of pick()) {
      if (budget <= 0) break;
      const before = result[index];
      const after = rerollDie(before);
      result[index] = after;
      budget -= 1;
      onReroll?.(before, after);
    }
    if (budget <= 0) break;
  }

  return result;
};

/**
 * Переброс конкретных кубиков, выбранных игроком на Шагах 4/5/8/9.
 * Если ids передан (в том числе пустым), автоматический выбор не делается:
 * пустой список означает отказ от переброса.
 */
const rerollChosen = (
  dice: DieResult[],
  types: DieResult['type'] | Array<DieResult['type']>,
  count: number,
  ids: string[] | undefined,
): DieResult[] => {
  if (ids === undefined) return dice;
  if (count <= 0) return dice;
  const allowed = Array.isArray(types) ? types : [types];
  const chosen = new Set(
    dice
      .filter(die => allowed.includes(die.type) && ids.includes(die.id))
      .slice(0, count)
      .map(die => die.id),
  );
  return dice.map(die => (chosen.has(die.id) ? rerollDie(die) : die));
};

/** Переброс выбранных кубиков (шаги 4/5/8/9 и правило Плохой Видимости). */
const rerollFaces = (
  dice: DieResult[],
  types: DieResult['type'] | Array<DieResult['type']>,
  faces: DieFace[],
  count: number,
): DieResult[] => {
  if (count <= 0) return dice;
  const allowed = Array.isArray(types) ? types : [types];
  const result = [...dice];
  let budget = count;

  for (let i = 0; i < result.length && budget > 0; i++) {
    const die = result[i];
    if (!allowed.includes(die.type) || !faces.includes(die.face)) continue;
    result[i] = rerollDie(die);
    budget -= 1;
  }

  return result;
};

/**
 * «Рассечение»: после всех эффектов, влияющих на бросок, за каждый
 * Критический Успех бросаются дополнительные Кубики Атаки. Их результат
 * не модифицируется эффектами и не вызывает повторное Рассечение.
 */
const applyCleave = (
  dice: DieResult[],
): { dice: DieResult[]; criticals: number } => {
  const criticals = dice.filter(
    die => die.type === 'attack' && die.face === 'critical',
  ).length;
  if (criticals <= 0) return { dice, criticals: 0 };
  const extra = rollPool({ attack: criticals, agility: 0, mastery: 0 });
  return { dice: [...dice, ...extra], criticals };
};

/**
 * «Сокрушительный Урон»: защищаться от атаки можно только Уклонением.
 * Правила 1.13: сравнивается итоговое значение Урона атакующего — с учётом
 * бонусов от эффектов и Карт Богов (например, «Метка Солнца» +1).
 */
const mustEvadeFor = (
  action: ActionTile,
  ctx: AttackContext,
  immune: boolean,
  damageValue?: number,
): boolean => {
  const totalDamage =
    damageValue ??
    (action.damage ?? 0) + (ctx.damageBonus ?? 0) + (ctx.overloadDamage ?? 0);
  return (
    !immune &&
    !ctx.noDefense &&
    !ctx.defender?.ignoreArmorRules &&
    !ctx.defender?.ignoreCrushing &&
    action.damage !== undefined &&
    ctx.defender?.maxHp !== undefined &&
    totalDamage >= ctx.defender.maxHp
  );
};

/**
 * Бронебойность снижает Защиту, но не ниже 1 Кубика Защиты, если он был.
 * Правило Ур.1; для Ур.2 сохраняем тот же минимум по требованию игры.
 */
export const effectivePiercing = (base: number, entangled: boolean, oakPower?: boolean) => {
  const level = entangled ? Math.max(base, base >= 1 ? 2 : 1) : base;
  return oakPower ? Math.max(0, level - 1) : level;
};

const armorPiercingDefense = (
  defense: number,
  armorPiercing: number,
): number => {
  if (armorPiercing <= 0 || defense <= 0) return defense;
  return Math.max(1, defense - armorPiercing);
};

/**
 * Полное разрешение атаки по 11 шагам правил.
 */
export const resolveAttack = (ctx: AttackContext, targetName: string): AttackResult => {
  const steps: CombatStepLog[] = [...(ctx.existingSteps ?? [])];
  const action = ctx.action;
  let damageValue =
    (action.damage ?? 0) +
    (ctx.damageBonus ?? 0) +
    (ctx.overloadDamage ?? 0);
  const isMelee = ctx.kind === 'melee';
  const defenderName = ctx.defender?.name ?? targetName;
  const sources = attackSources(action, isMelee ? 'melee' : 'ranged');
  const defenderProperties = ctx.defender?.properties;
  const defenderTechnique = Boolean(
    ctx.defender?.technique || defenderProperties?.technique,
  );
  const defenseFromProperties = defenseBonusFromProperties(defenderProperties, sources);
  const vulnerabilityMastery = vulnerabilityMasteryFromProperties(
    defenderProperties,
    sources,
  );
  const immune = isImmuneToSources(defenderProperties, sources);
  const effectContext = {
    trigger: 'onAttackRoll' as const,
    attackKind: isMelee ? ('melee' as const) : ('ranged' as const),
    damageType: action.damageType ?? ('physical' as const),
    ether: Boolean(action.ether),
    targetKeywords: ctx.defenderKeywords ?? [],
    targetWounded: ctx.defenderWounded ?? false,
    targetStatuses: ctx.defenderStatuses ?? [],
    targetStateMarkers: ctx.defender?.stateMarkers ?? [],
    range: action.range,
  };
  const attackOperations = effectOperationsFor(ctx.attackerEffects, effectContext);
  const effectPools = poolBonusFromOperations(attackOperations);
  const effectRerolls = rerollsFromOperations(attackOperations);
  const effectDamageBonus = damageBonusFromOperations(attackOperations);
  damageValue += effectDamageBonus;

  const defenseEffectContext = {
    ...effectContext,
    trigger: 'onDefenseRoll' as const,
  };
  const defenseOperations = effectOperationsFor(
    ctx.defenderEffects,
    defenseEffectContext,
  );
  const defenseEffectPools = poolBonusFromOperations(defenseOperations);
  const defenseEffectRerolls = rerollsFromOperations(defenseOperations);

  let attackDice: DieResult[] = [];
  let step3Dice: DieResult[] = [];

  if (!ctx.attackDiceReady) {
  // --- Шаг 1: Проверка легальности цели -------------------------------------
  steps.push({
    step: 1,
    title: 'Проверка легальности цели',
    detail: `Цель «${defenderName}» в пределах дистанции ${action.range} и в пределах видимости.`,
  });

  // --- Шаг 2: Бросок Атаки ---------------------------------------------------
  const pool: DicePool = buildAttackPool(action.pool, {
    concentration: ctx.attackerBonuses?.concentration,
    // «Голод» даёт +1 Кубик Атаки только Действию: Атака Ближнего Боя.
    hunger: isMelee && ctx.attackerBonuses?.hunger,
    nearEtherCrystals: ctx.attackerBonuses?.nearEtherCrystals,
    etherAttack: action.ether,
  });
  pool.mastery +=
    vulnerabilityMastery +
    (ctx.attackerBonuses?.conditionalMastery ?? 0) +
    (ctx.attackerBonuses?.concentrationMastery ?? 0);
  pool.agility += ctx.attackerBonuses?.concentrationAgility ?? 0;
  pool.attack += ctx.attackerBonuses?.conditionalAttack ?? 0;
  pool.attack += ctx.attackerBonuses?.baneOfEvil ?? 0;
  pool.attack +=
    isMelee
      ? (ctx.attackerBonuses?.meleeAttackBonus ?? 0)
      : (ctx.attackerBonuses?.rangedAttackBonus ?? 0);
  if (isMelee) {
    pool.mastery += ctx.attackerBonuses?.meleeMasteryBonus ?? 0;
    pool.agility += ctx.attackerBonuses?.meleeAgilityBonus ?? 0;
  } else {
    pool.mastery += ctx.attackerBonuses?.rangedMasteryBonus ?? 0;
  }
  pool.attack += effectPools.attack + (ctx.overloadAttack ?? 0);
  pool.mastery += effectPools.mastery;
  pool.agility +=
    effectPools.agility + (ctx.attackerBonuses?.equipmentAgility ?? 0);
  if (ctx.cavalryCharge) {
    pool.attack += 1;
    pool.mastery += 1;
  }
  if (ctx.suppressMasteryAgility) {
    pool.mastery = 0;
    pool.agility = 0;
  } else {
    pool.mastery = Math.max(0, pool.mastery - (ctx.masteryPenalty ?? 0));
    pool.agility = Math.max(0, pool.agility - (ctx.agilityPenalty ?? 0));
  }
  pool.attack = Math.max(0, pool.attack);
  attackDice = ctx.initialAttackDice ? [...ctx.initialAttackDice] : rollPool(pool);
  steps.push({
    step: 2,
    title: 'Бросок Атаки',
    detail:
      (ctx.initialAttackDice
        ? `Групповая атака: переброшены неуспешные Кубики Атаки → ${describeDice(attackDice)}`
        : `Кубики: ${describeDicePool(pool)} → ${describeDice(attackDice)}`) +
      (vulnerabilityMastery > 0
        ? ` (+${vulnerabilityMastery} к Мастерству за Уязвимость цели)`
        : '') +
      (effectPools.attack + effectPools.mastery + effectPools.agility > 0
        ? ` (+ бонусы способностей: ${describeDicePool({
            attack: effectPools.attack,
            agility: effectPools.agility,
            mastery: effectPools.mastery,
          })})`
        : '') +
      ((ctx.attackerBonuses?.conditionalAttack ?? 0) +
        (ctx.attackerBonuses?.conditionalMastery ?? 0) >
      0
        ? ` (+ за «Заклятого Врага»: ${describeDicePool({
            attack: ctx.attackerBonuses?.conditionalAttack ?? 0,
            mastery: ctx.attackerBonuses?.conditionalMastery ?? 0,
          })})`
        : '') +
      ((ctx.attackerBonuses?.baneOfEvil ?? 0) > 0
        ? ` (+ за «Изгнать Зло»: ${describeDicePool({
            attack: ctx.attackerBonuses?.baneOfEvil ?? 0,
          })})`
        : '') +
      (immune ? ' Иммунитет цели: урон и эффекты не будут применены.' : ''),
  });

  if (ctx.rerollSuccessfulAttackDice) {
    const successful = attackDice.filter(
      die =>
        die.type === 'attack' &&
        (die.face === 'success' || die.face === 'critical'),
    ).length;
    if (successful > 0) {
      attackDice = rerollFaces(
        attackDice,
        'attack',
        ['success', 'critical'],
        successful,
      );
      steps.push({
        step: 2,
        title: 'Изгоняющий Символ Веры',
        detail: `Переброшены все успешные Кубики Атаки (${successful}) → ${describeDice(attackDice)}`,
      });
    }
  }

  if (ctx.rerollAllAttackOnce) {
    attackDice = attackDice.map(die =>
      die.type === 'attack' ? rerollDie(die) : die,
    );
    steps.push({
      step: 2,
      title: 'Быстрая Перезарядка',
      detail: `Все Кубики Атаки переброшены → ${describeDice(attackDice)}`,
    });
  }

  // --- Шаг 3: Ловкость атакующего -------------------------------------------
  attackDice = applyAgility(attackDice, ['attack', 'mastery']);
  step3Dice = [...attackDice];
  steps.push({
    step: 3,
    title: 'Использование Ловкости (атакующий)',
    detail: `После перебросов: ${describeDice(attackDice)}`,
  });

  // Зона Плохой Видимости: дистанционная атака (кроме площади/региона/поля)
  // перебрасывает все успешные Кубики Атаки после Шага 3.
  if (
    ctx.kind === 'ranged' &&
    !action.area &&
    (ctx.poorVisibility || ctx.attackerInPoorVisibility)
  ) {
    const successful = attackDice.filter(
      die => die.type === 'attack' && (die.face === 'success' || die.face === 'critical'),
    ).length;
    if (successful > 0) {
      attackDice = rerollFaces(attackDice, 'attack', ['success', 'critical'], successful);
      steps.push({
        step: 3,
        title: 'Зона Плохой Видимости',
        detail: `Переброшены все успешные Кубики Атаки (${successful}) → ${describeDice(attackDice)}`,
      });
    }
  }

  // Парирование применяется после Ловкости противоположной стороны.
  if (ctx.parry) {
    const parried = attackDice.find(
      die =>
        die.type === 'attack' &&
        (die.face === 'success' || die.face === 'critical'),
    );
    if (parried) {
      attackDice = rerollFaces(
        attackDice,
        'attack',
        ['success', 'critical'],
        1,
      );
      steps.push({
        step: 3,
        title: 'Парирование',
        detail: `Переброшен 1 успешный Кубик Атаки → ${describeDice(attackDice)}`,
      });
    }
  }

  // --- Шаги 4–5: перебросы за способности и эфир ----------------------------
  const attackerStep4 = (ctx.rerolls?.attackerStep4 ?? 0) + effectRerolls.attackerStep4;
  const defenderStep5 = (ctx.rerolls?.defenderStep5 ?? 0) + effectRerolls.defenderStep5;

  if (attackerStep4 > 0) {
    attackDice = rerollFaces(attackDice, 'attack', ['blank'], attackerStep4);
  }
  if (defenderStep5 > 0) {
    // Защищающийся перебрасывает успехи атакующего: это его ресурс.
    attackDice = rerollFaces(attackDice, 'attack', ['success'], defenderStep5);
  }
  steps.push({
    step: 4,
    title: 'Переброс атакующего за способности и эфир',
    detail: attackerStep4 > 0
      ? `Переброшено кубиков: ${attackerStep4} → ${describeDice(attackDice)}`
      : 'Способности и Кристаллы Эфира не использовались.',
  });
  steps.push({
    step: 5,
    title: 'Переброс защищающегося за способности и эффекты',
    detail: defenderStep5 > 0
      ? `Переброшено успехов атаки: ${defenderStep5} → ${describeDice(attackDice)}`
      : 'Эффекты не применялись.',
  });

  if (ctx.cleave) {
    const cleave = applyCleave(attackDice);
    if (cleave.criticals > 0) {
      attackDice = cleave.dice;
      steps.push({
        step: 5,
        title: 'Рассечение',
        detail: `За ${cleave.criticals} крит. брошено ${cleave.criticals} доп. Кубика Атаки → ${describeDice(attackDice)}`,
      });
    }
  }

  } else {
    attackDice = [...(ctx.initialAttackDice ?? [])];
    step3Dice = [...attackDice];
  }

  if (ctx.stopAfterAttack) {
    return {
      steps,
      attackDice,
      step3Dice,
      defenseDice: [],
      remainingAttack: attackDice.filter(die => die.type === 'attack' && die.face !== 'blank'),
      attackSucceeded: false,
      successes: 0,
      masteredDice: 0,
      damageToDefender: 0,
      damageToAttacker: 0,
      damageType: action.damageType ?? 'physical',
      immune,
      defenseFromProperties,
      vulnerabilityMastery,
      stateMarker: null,
      effectMarkers: [],
      effectStatuses: [],
      faithToAttacker: ctx.suppressAttackerFaith ? 0 : countCriticals(attackDice),
      faithToDefender: 0,
      mustEvade: false,
      summary: 'Бросок Атаки выполнен; ожидается Бросок Защиты.',
    };
  }

  const mustEvade = mustEvadeFor(action, ctx, immune, damageValue);
  // «Сокрушительный Урон» принудительно переводит защиту в Уклонение.
  const evasion = Boolean(ctx.evasion) || mustEvade;

  let defenseDice: DieResult[] = [];
  if (ctx.defenseDiceReady) {
    defenseDice = [...(ctx.initialDefenseDice ?? [])];
  } else {
  // --- Шаг 6: Бросок Защиты -------------------------------------------------
  const shield: DefensePool = ctx.defender?.defensePool ?? { defense: 0, agility: 0 };
  const entangled = Boolean(ctx.defenderStatuses?.includes('entangled'));
  const defenseBonus =
    (ctx.defenseBonus ?? 0) +
    defenseFromProperties +
    defenseEffectPools.defense +
    (ctx.godCardAttack || GOD_CARD_ATTACK_IDS.has(action.id)
      ? (ctx.defender?.equipmentBonuses?.defenseVsGodCards ?? 0)
      : 0);
  // «Опутан»: защищающийся не использует Кубики Ловкости.
  const shieldAgility = entangled
    ? 0
    : shield.agility + defenseEffectPools.agility;

  // Уклонение: бросаются только Кубики Ловкости из щита (правило «Уклонение»).
  defenseDice = [];
  if (ctx.noDefense) {
    steps.push({
      step: 6,
      title: 'Бросок Защиты',
      detail: 'Атака без Урона: защищающийся не совершает Бросок Защиты.',
    });
  } else {
    const ignoresArmorPiercing = Boolean(
      ctx.defender?.ignoreArmorRules || ctx.defender?.ignoreArmorPiercing,
    );
    const baseArmorPiercing = action.armorPiercing ?? 0;
    // «Опутан»: атакующий получает Бронебойность 1 (или 2, если она уже есть).
    const armorPiercing = ignoresArmorPiercing
      ? 0
      : effectivePiercing(baseArmorPiercing, Boolean(entangled), ctx.oakPower);
    const deniedDefense = Boolean(
      ctx.ignoreDefenseDice && !defenderTechnique,
    );
    const baseShieldDefense = deniedDefense
      ? 0
      : shield.defense + defenseBonus;
    const shieldDefense = deniedDefense
      ? 0
      : armorPiercingDefense(baseShieldDefense, armorPiercing);
    const appliedPiercing = baseShieldDefense - shieldDefense;
    defenseDice = evasion
      ? rollDefensePool({ defense: 0, agility: shieldAgility })
      : rollDefensePool({ defense: shieldDefense, agility: shieldAgility });

    steps.push({
      step: 6,
      title: 'Бросок Защиты',
      detail: evasion
        ? `${mustEvade ? 'Сокрушительный Урон: Защита недоступна — только Уклонение. ' : ''}Уклонение: Ловкость ${shieldAgility} → ${describeDice(defenseDice)}`
        : `Щит: Защита ${shieldDefense} · Ловкость ${shieldAgility} → ${describeDice(defenseDice)}` +
          (appliedPiercing > 0
            ? ` (Бронебойность −${appliedPiercing} Защиты)`
            : '') +
          (defenseFromProperties > 0
            ? ` (включая +${defenseFromProperties} Защиты от карты)`
            : '') +
          (defenseEffectPools.defense + defenseEffectPools.agility > 0
            ? ` (+ от способностей: ${describeDicePool({
                defense: defenseEffectPools.defense,
                agility: defenseEffectPools.agility,
              })})`
            : ''),
    });

    // --- Шаг 7: Ловкость защищающегося ---------------------------------------
    defenseDice = applyAgility(defenseDice, evasion ? [] : ['defense']);
    steps.push({
      step: 7,
      title: 'Использование Ловкости (защищающийся)',
      detail: `После перебросов: ${describeDice(defenseDice)}`,
    });
    if (
      (action.breaching || ctx.overloadBreaching) &&
      !ctx.defender?.ignoreArmorRules &&
      !ctx.defender?.ignoreArmorPiercing &&
      attackDice.some(die => die.type === 'attack' && die.face === 'critical')
    ) {
      defenseDice = rerollFaces(defenseDice, 'defense', ['success'], 1);
      steps.push({
        step: 7,
        title: 'Пробивание',
        detail: `Переброшен один Успех Защиты → ${describeDice(defenseDice)}`,
      });
    }

    // --- Шаги 8–9: перебросы --------------------------------------------------
    const defenderStep8 =
      (ctx.rerolls?.defenderStep8 ?? 0) +
      effectRerolls.defenderStep8 +
      defenseEffectRerolls.defenderStep8;
    const attackerStep9 = (ctx.rerolls?.attackerStep9 ?? 0) + effectRerolls.attackerStep9;

    if (defenderStep8 > 0) {
      defenseDice = rerollFaces(defenseDice, 'defense', ['blank'], defenderStep8);
    }
    if (attackerStep9 > 0) {
      defenseDice = rerollFaces(defenseDice, 'defense', ['success'], attackerStep9);
    }
    steps.push({
      step: 8,
      title: 'Переброс защищающегося за способности и эфир',
      detail: defenderStep8 > 0
        ? `Переброшено кубиков: ${defenderStep8} → ${describeDice(defenseDice)}`
        : 'Способности не использовались.',
    });
    steps.push({
      step: 9,
      title: 'Переброс атакующего за способности и эффекты',
      detail: attackerStep9 > 0
        ? `Переброшено успехов защиты: ${attackerStep9} → ${describeDice(defenseDice)}`
        : 'Эффекты не применялись.',
    });
  }

  }

  if (ctx.stopAfterDefense) {
    return {
      steps,
      attackDice,
      step3Dice,
      defenseDice,
      remainingAttack: attackDice.filter(die => die.type === 'attack' && die.face !== 'blank'),
      attackSucceeded: false,
      successes: 0,
      masteredDice: 0,
      damageToDefender: 0,
      damageToAttacker: 0,
      damageType: action.damageType ?? 'physical',
      immune,
      defenseFromProperties,
      vulnerabilityMastery,
      stateMarker: null,
      effectMarkers: [],
      effectStatuses: [],
      faithToAttacker: ctx.suppressAttackerFaith ? 0 : countCriticals(attackDice),
      faithToDefender: ctx.suppressDefenderFaith ? 0 : countCriticals(defenseDice),
      mustEvade: false,
      summary: 'Бросок Защиты выполнен; ожидается Шаг 11.',
    };
  }

  // --- Шаг 10: Сравнение значений -------------------------------------------
  const remaining = attackDice.map(die =>
    ctx.cavalryCharge && die.type === 'attack' && die.face === 'success'
      ? { ...die, face: 'critical' as const }
      : die,
  );
  const fullEvasionSucceeded =
    Boolean(ctx.fullEvasion) && countAnySuccess(defenseDice) > 0;
  if (fullEvasionSucceeded) {
    // Даже полное Уклонение не отменяет Критический Успех Атаки: его
    // может погасить только Критический Успех Защиты.
    const criticals = remaining.filter(
      die => die.type === 'attack' && die.face === 'critical',
    );
    remaining.splice(0, remaining.length, ...criticals);
  }
  const defenseCriticals = ctx.noDefense || fullEvasionSucceeded
    ? []
    : ctx.defenseSuccessesAsCriticals
      ? defenseDice.filter(die => die.face === 'success' || die.face === 'critical')
      : defenseDice.filter(die => die.face === 'critical');
  const defenseSuccesses =
    ctx.noDefense || ctx.defenseSuccessesAsCriticals || fullEvasionSucceeded
      ? []
      : evasion
        ? defenseDice.filter(die => die.face === 'success')
        : defenseDice.filter(die => die.type === 'defense' && die.face === 'success');

  // Критический Успех Защиты отменяет любой успех Атаки (в том числе
  // критический). Пары разбираются до обычных Успехов Защиты: иначе
  // обычный успех мог быть потрачен на Крит Защиты, и тот бил в ответ.
  let counterDamage = 0;
  let canceledByDefense = 0;
  const defenderMelee = ctx.defender?.meleeAction;
  const counterRange = defenderMelee?.range ?? 0;
  const counterInRange =
    ctx.defender?.distanceToAttacker === undefined ||
    ctx.defender.distanceToAttacker <= counterRange;
  const canCounter =
    isMelee &&
    !ctx.freeAttack &&
    Boolean(defenderMelee) &&
    (defenderMelee?.damage ?? 0) > 0 &&
    ctx.defender?.frontArc !== false &&
    counterInRange;

  for (let i = 0; i < defenseCriticals.length; i++) {
    if (ctx.defenseCriticalStrategy === 'counter') {
      // Игрок выбрал ответный урон вместо отмены критической атаки.
      // Обычный Успех Атаки Крит Защиты всё равно может отменить:
      // правило разрешает и отмену, и урон одним Критом.
      const normalIndex = remaining.findIndex(
        die => die.type === 'attack' && die.face === 'success',
      );
      if (normalIndex >= 0) {
        remaining.splice(normalIndex, 1);
        canceledByDefense += 1;
      }
      if (canCounter) {
        counterDamage += defenderMelee?.damage ?? 0;
      }
      continue;
    }

    const critIndex = action.relic
      ? -1
      : remaining.findIndex(
          die => die.type === 'attack' && die.face === 'critical',
        );
    if (critIndex >= 0) {
      remaining.splice(critIndex, 1);
      canceledByDefense += 1;
      continue;
    }

    // Крит Защиты отменяет обычный Успех Атаки и, по желанию защищающегося,
    // наносит ответный урон (правила, Шаг 10, пример Ноктиис).
    const normalIndex = remaining.findIndex(
      die => die.type === 'attack' && die.face === 'success',
    );
    if (normalIndex >= 0) {
      remaining.splice(normalIndex, 1);
      canceledByDefense += 1;
    }
    if (canCounter) {
      counterDamage += defenderMelee?.damage ?? 0;
    }
  }

  // Обычный Успех Защиты отменяет только обычный Успех Атаки и разбирается
  // после Критов Защиты.
  let cancelBudget = defenseSuccesses.length;
  for (let i = 0; i < remaining.length && cancelBudget > 0; i++) {
    const die = remaining[i];
    if (die.type !== 'attack' || die.face !== 'success') continue;
    remaining.splice(i, 1);
    i -= 1;
    cancelBudget -= 1;
    canceledByDefense += 1;
  }

  const survivingAttacks = remaining.filter(die => die.type === 'attack' && die.face !== 'blank');
  const attackSucceeded = survivingAttacks.length > 0;
  const masterySuccesses = ctx.noDefense
    ? 0
    : countAnySuccess(attackDice.filter(die => die.type === 'mastery'));

  // Кубик Мастерства удваивает значение одного Кубика Атаки (не более одного к одному).
  const masteredDice = Math.min(masterySuccesses, survivingAttacks.length);

  steps.push({
    step: 10,
    title: 'Сравнение значений кубиков',
    detail: ctx.noDefense
      ? `Атака без Урона: Бросок Защиты не совершался; успешных Кубиков Атаки: ${survivingAttacks.length}.`
      : `Отменено Защитой: ${canceledByDefense}; ` +
        `осталось Кубиков Атаки: ${survivingAttacks.length}; ` +
        `Критических Защиты: ${defenseCriticals.length}; ` +
        `Мастерских Кубиков: ${masteredDice}.`,
  });

  // --- Шаг 11: Нанесение урона ---------------------------------------------
  const normalCount = survivingAttacks.length - masteredDice;
  const rawDamage = ctx.noDefense
    ? 0
    : normalCount * damageValue + masteredDice * damageValue * 2;
  const criticalSurvived = survivingAttacks.some(die => die.face === 'critical');
  const techniqueIgnoresDamage =
    defenderTechnique && damageValue === 1 && !criticalSurvived;
  const damageToDefender = immune || techniqueIgnoresDamage ? 0 : rawDamage;

  // Урон с эффектом: срабатывает только от Критического Кубика Атаки.
  // На плитке может быть несколько значков состояний (например, Оглушение
  // и Отравление одновременно).
  const etherAttack = sources.includes('ether');
  const markerBlocked = (marker: StateMarker): boolean =>
    isMarkerBlockedByAttack(defenderProperties, marker, sources);
  const markerTileEffects =
    action.effectsOnCritical ??
    (action.effectOnCritical ? [action.effectOnCritical] : []);
  const criticalMarkers =
    !ctx.noDefense && criticalSurvived
      ? markerTileEffects.filter(marker => !markerBlocked(marker))
      : [];
  const vulnerabilityStateMarkerBaseRaw = vulnerabilityMarker(
    defenderProperties,
    sources,
  );
  const vulnerabilityStateMarkerBase =
    vulnerabilityStateMarkerBaseRaw &&
    !markerBlocked(vulnerabilityStateMarkerBaseRaw)
      ? vulnerabilityStateMarkerBaseRaw
      : null;
  const damageApplied = !immune && damageToDefender > 0;
  // «Уязвимость к Эфирным Атакам»: при уроне получает Маркер Эффекта
  // Эфирной Атаки, даже если Критический Успех не выпал.
  const etherVulnerable =
    etherAttack &&
    (defenderProperties?.vulnerabilities ?? []).some(
      item => item.source === 'ether',
    );
  const etherVulnerabilityMarker =
    damageApplied &&
    etherVulnerable &&
    !vulnerabilityStateMarkerBase &&
    markerTileEffects[0] &&
    !markerBlocked(markerTileEffects[0])
      ? markerTileEffects[0]
      : null;
  const vulnerabilityStateMarker =
    vulnerabilityStateMarkerBase ?? etherVulnerabilityMarker;
  const stateMarker = damageApplied ? criticalMarkers[0] ?? null : null;
  const vulnerabilityToApply = damageApplied ? vulnerabilityStateMarker : null;
  // «Цель получает маркер…»: срабатывает в конце Шага 7 независимо от
  // успеха атаки, но не при иммунитете к источнику.
  const targetMarkers =
    immune || ctx.applyTargetMarkers === false
      ? []
      : (action.targetMarkers ?? []).filter(marker => !markerBlocked(marker));
  const targetStatuses =
    immune || ctx.applyTargetMarkers === false
      ? []
      : (action.targetStatuses ?? []);

  const damageEffectOperations =
    damageToDefender > 0 && !immune
      ? [
          ...effectOperationsFor(ctx.attackerEffects, {
            ...effectContext,
            trigger: 'onDamageDealt' as const,
          }),
          ...effectOperationsFor(ctx.defenderEffects, {
            ...effectContext,
            trigger: 'onDamageTaken' as const,
          }),
        ]
      : [];
  const effectMarkers = [
    ...new Set([
      ...damageEffectOperations
        .filter(
          (operation): operation is Extract<EffectOperation, { op: 'stateMarker' }> =>
            operation.op === 'stateMarker',
        )
        .map(operation => operation.marker)
        .filter(marker => !markerBlocked(marker)),
      // Дополнительные Маркеры от значков на плитке: первый применяется
      // через stateMarker, остальные — здесь.
      ...(damageApplied ? criticalMarkers.slice(1) : []),
      // Уязвимость и эффект Критического Успеха — разные источники Маркеров;
      // при уроне применяются оба, если это разные Маркеры.
      ...(vulnerabilityToApply ? [vulnerabilityToApply] : []),
      // «Цель получает маркер…» — независимо от успеха атаки.
      ...targetMarkers,
    ]),
  ];
  const effectStatuses = [
    ...new Set([
      ...damageEffectOperations
        .filter(
          (operation): operation is Extract<EffectOperation, { op: 'status' }> =>
            operation.op === 'status',
        )
        .map(operation => operation.status),
      ...targetStatuses,
    ]),
  ];

  const faithToAttacker = ctx.suppressAttackerFaith
    ? 0
    : countCriticals(attackDice);
  const faithToDefender = ctx.suppressDefenderFaith
    ? 0
    : countCriticals(defenseDice);

  steps.push({
    step: 11,
    title: 'Нанесение урона',
    detail: immune
      ? `Иммунитет цели к источнику атаки: урон, Маркеры и эффекты не применяются.`
      : ctx.noDefense
        ? `Атака без Урона: урон не наносится; успех Атаки: ${attackSucceeded ? 'есть' : 'нет'}.`
        : `Защищающийся «${defenderName}» получает ${damageToDefender} урона` +
          (counterDamage > 0 ? `; атакующий получает ${counterDamage} урона от Критического Успеха Защиты` : '') +
          (damageApplied && criticalMarkers.length > 0
            ? `; цель получает Маркер(ы) «${criticalMarkers.join('», «')}»`
            : '') +
          '.',
  });

  const summary = immune
    ? `${action.name}: иммунитет «${defenderName}» — урон и эффекты не применены`
    : ctx.noDefense
      ? `${action.name}: без урона по «${defenderName}»` +
        (attackSucceeded ? ' (успех)' : ' (без успеха)') +
        (faithToAttacker > 0 ? `, +${faithToAttacker} Маркер(ов) Веры атакующему` : '')
      : `${action.name}: ${damageToDefender} урона по «${defenderName}»` +
        (counterDamage > 0 ? `, ответный урон ${counterDamage}` : '') +
        (faithToAttacker > 0 ? `, +${faithToAttacker} Веры атакующему` : '') +
        (faithToDefender > 0 ? `, +${faithToDefender} Веры защищающемуся` : '');

  return {
    steps,
    attackDice,
    step3Dice,
    defenseDice,
    remainingAttack: survivingAttacks,
    attackSucceeded,
    successes: survivingAttacks.length,
    masteredDice,
    damageToDefender,
    damageToAttacker: counterDamage,
    damageToAttackerType: counterDamage > 0
      ? defenderMelee?.damageType ?? 'physical'
      : undefined,
    damageType: action.damageType ?? 'physical',
    immune,
    defenseFromProperties,
    vulnerabilityMastery,
    stateMarker,
    effectMarkers,
    effectStatuses,
    faithToAttacker,
    faithToDefender,
    mustEvade,
    summary,
  };
};

export type AttackStage =
  | 'attackAgility'
  | 'attackerReroll'
  | 'defenderReroll'
  | 'defenseRoll'
  | 'defenseAgility'
  | 'defenderDefenseReroll'
  | 'attackerDefenseReroll'
  /** Шаги 10–11 рассчитаны, урон ещё не применён: окно Карт Богов. */
  | 'comparison'
  | 'damage';

/**
 * Пошаговая атака. Кубики и журнал фиксируются после каждого шага, поэтому
 * игрок подтверждает каждый этап, а Карты Богов можно разыграть между ними.
 */
export type StagedAttack = {
  ctx: AttackContext;
  targetName: string;
  steps: CombatStepLog[];
  attackDice: DieResult[];
  /** Кубики после Шага 3 — для правила групповой атаки. */
  attackAfterAgility: DieResult[];
  defenseDice: DieResult[];
  phase: AttackStage;
  attackerStep4: number;
  defenderStep5: number;
  defenderStep8: number;
  attackerStep9: number;
  attackCrystalUsed: boolean;
  defenseCrystalUsed: boolean;
  /** Сколько успехов Ловкости уже потрачено на перебросы Атаки. */
  attackAgilityUsed?: number;
  /** Сколько успехов Ловкости уже потрачено на перебросы Защиты. */
  defenseAgilityUsed?: number;
  /** Итог Шагов 10–11, ожидающий подтверждения и окна Карт Богов. */
  pendingResult?: AttackResult;
};

/**
 * Потратить выбранные успехи Ловкости на перебросы, оставаясь на Шаге 3/7.
 * Позволяет после каждого переброса увидеть результат и решить, тратить ли
 * следующий успех. Один и тот же кубик можно указать несколько раз.
 */
export const spendAgilityReroll = (
  state: StagedAttack,
  selectedIds: string[],
): StagedAttack => {
  const isAttack = state.phase === 'attackAgility';
  const isDefense = state.phase === 'defenseAgility';
  if ((!isAttack && !isDefense) || selectedIds.length === 0) return state;
  const dice = isAttack ? state.attackDice : state.defenseDice;
  const targetTypes: Array<DieResult['type']> = isAttack
    ? ['attack', 'mastery']
    : state.ctx.evasion
      ? []
      : ['defense'];
  if (targetTypes.length === 0) return state;
  const agilitySuccesses = dice.filter(
    die => die.type === 'agility' && die.face === 'success',
  ).length;
  const alreadyUsed = isAttack
    ? state.attackAgilityUsed ?? 0
    : state.defenseAgilityUsed ?? 0;
  const budget = Math.max(0, agilitySuccesses - alreadyUsed);
  if (budget <= 0) return state;

  let rerolled = 0;
  const nextDice = applyAgility(
    dice,
    targetTypes,
    () => {
      rerolled += 1;
    },
    selectedIds.slice(0, budget),
  );
  if (rerolled === 0) return state;
  return {
    ...state,
    steps: [
      ...state.steps,
      {
        step: isAttack ? 3 : 7,
        title: isAttack
          ? 'Использование Ловкости (атакующий)'
          : 'Использование Ловкости (защищающийся)',
        detail: `Переброшено кубиков: ${rerolled} за ${rerolled} успех(ов) Ловкости → ${describeDice(nextDice)}.`,
      },
    ],
    ...(isAttack
      ? {
          attackDice: nextDice,
          attackAgilityUsed: alreadyUsed + rerolled,
        }
      : {
          defenseDice: nextDice,
          defenseAgilityUsed: alreadyUsed + rerolled,
        }),
  };
};

const effectSetup = (ctx: AttackContext) => {
  const action = ctx.action;
  const isMelee = ctx.kind === 'melee';
  const sources = attackSources(action, isMelee ? 'melee' : 'ranged');
  const defenderProperties = ctx.defender?.properties;
  const defenseFromProperties = defenseBonusFromProperties(defenderProperties, sources);
  const vulnerabilityMastery = vulnerabilityMasteryFromProperties(
    defenderProperties,
    sources,
  );
  const immune = isImmuneToSources(defenderProperties, sources);
  const effectContext = {
    trigger: 'onAttackRoll' as const,
    attackKind: isMelee ? ('melee' as const) : ('ranged' as const),
    damageType: action.damageType ?? ('physical' as const),
    ether: Boolean(action.ether),
    targetKeywords: ctx.defenderKeywords ?? [],
    targetWounded: ctx.defenderWounded ?? false,
    targetStatuses: ctx.defenderStatuses ?? [],
    targetStateMarkers: ctx.defender?.stateMarkers ?? [],
    range: action.range,
  };
  const attackOperations = effectOperationsFor(ctx.attackerEffects, effectContext);
  const effectPools = poolBonusFromOperations(attackOperations);
  const effectRerolls = rerollsFromOperations(attackOperations);
  const defenseOperations = effectOperationsFor(ctx.defenderEffects, {
    ...effectContext,
    trigger: 'onDefenseRoll' as const,
  });
  const defenseEffectPools = poolBonusFromOperations(defenseOperations);
  const defenseEffectRerolls = rerollsFromOperations(defenseOperations);
  return {
    sources,
    defenderName: ctx.defender?.name ?? '',
    defenseFromProperties,
    vulnerabilityMastery,
    immune,
    effectContext,
    effectPools,
    effectRerolls,
    defenseEffectPools,
    defenseEffectRerolls,
    damageEffectBonus: damageBonusFromOperations(attackOperations),
  };
};

/** Пул Кубиков Атаки, который будет брошен, без самого броска. */
export const previewAttackPool = (ctx: AttackContext): DicePool => {
  const setup = effectSetup(ctx);
  const action = ctx.action;
  const pool: DicePool = buildAttackPool(action.pool, {
    concentration: ctx.attackerBonuses?.concentration,
    hunger: ctx.kind === 'melee' && ctx.attackerBonuses?.hunger,
    nearEtherCrystals: ctx.attackerBonuses?.nearEtherCrystals,
    etherAttack: action.ether,
  });
  pool.mastery +=
    setup.vulnerabilityMastery +
    (ctx.attackerBonuses?.conditionalMastery ?? 0) +
    (ctx.attackerBonuses?.concentrationMastery ?? 0);
  pool.agility += ctx.attackerBonuses?.concentrationAgility ?? 0;
  pool.attack += ctx.attackerBonuses?.conditionalAttack ?? 0;
  pool.attack += ctx.attackerBonuses?.baneOfEvil ?? 0;
  pool.attack +=
    ctx.kind === 'melee'
      ? (ctx.attackerBonuses?.meleeAttackBonus ?? 0)
      : (ctx.attackerBonuses?.rangedAttackBonus ?? 0);
  if (ctx.kind === 'melee') {
    pool.mastery += ctx.attackerBonuses?.meleeMasteryBonus ?? 0;
    pool.agility += ctx.attackerBonuses?.meleeAgilityBonus ?? 0;
  } else {
    pool.mastery += ctx.attackerBonuses?.rangedMasteryBonus ?? 0;
  }
  pool.attack += setup.effectPools.attack + (ctx.overloadAttack ?? 0);
  pool.mastery += setup.effectPools.mastery;
  pool.agility +=
    setup.effectPools.agility + (ctx.attackerBonuses?.equipmentAgility ?? 0);
  if (ctx.suppressMasteryAgility) {
    pool.mastery = 0;
    pool.agility = 0;
  } else {
    pool.mastery = Math.max(0, pool.mastery - (ctx.masteryPenalty ?? 0));
    pool.agility = Math.max(0, pool.agility - (ctx.agilityPenalty ?? 0));
  }
  pool.attack = Math.max(0, pool.attack);
  return pool;
};

/** Дополнительный урон от эффектов атакующего без броска. */
export const previewDamageBonus = (ctx: AttackContext): number =>
  effectSetup(ctx).damageEffectBonus;

/** Ожидаемый пул защищающегося с учётом Уклонения и брони. */
export const previewDefensePool = (
  ctx: AttackContext,
): {
  defense: number;
  agility: number;
  evasion: boolean;
  mustEvade: boolean;
  appliedPiercing: number;
} => {
  const setup = effectSetup(ctx);
  const action = ctx.action;
  const mustEvade = mustEvadeFor(
    action,
    ctx,
    setup.immune,
    (action.damage ?? 0) +
      (ctx.damageBonus ?? 0) +
      (ctx.overloadDamage ?? 0) +
      setup.damageEffectBonus,
  );
  if (ctx.noDefense) {
    return { defense: 0, agility: 0, evasion: false, mustEvade, appliedPiercing: 0 };
  }
  const shield: DefensePool = ctx.defender?.defensePool ?? {
    defense: 0,
    agility: 0,
  };
  const defenderTechnique = Boolean(
    ctx.defender?.technique || ctx.defender?.properties?.technique,
  );
  const entangled = Boolean(ctx.defenderStatuses?.includes('entangled'));
  const defenseBonus =
    (ctx.defenseBonus ?? 0) +
    setup.defenseFromProperties +
    setup.defenseEffectPools.defense +
    (ctx.godCardAttack || GOD_CARD_ATTACK_IDS.has(action.id)
      ? (ctx.defender?.equipmentBonuses?.defenseVsGodCards ?? 0)
      : 0);
  const shieldAgility = entangled
    ? 0
    : shield.agility + setup.defenseEffectPools.agility;
  const ignoresArmorPiercing = Boolean(
    ctx.defender?.ignoreArmorRules || ctx.defender?.ignoreArmorPiercing,
  );
  const baseArmorPiercing = action.armorPiercing ?? 0;
  const armorPiercing = ignoresArmorPiercing
    ? 0
    : effectivePiercing(baseArmorPiercing, Boolean(entangled), ctx.oakPower);
  const deniedDefense = Boolean(ctx.ignoreDefenseDice && !defenderTechnique);
  const baseDefense = deniedDefense ? 0 : shield.defense + defenseBonus;
  const defense = deniedDefense
    ? 0
    : armorPiercingDefense(baseDefense, armorPiercing);
  const evasion = Boolean(ctx.evasion) || mustEvade;
  return {
    defense: evasion ? 0 : defense,
    agility: shieldAgility,
    evasion,
    mustEvade,
    appliedPiercing: baseDefense - defense,
  };
};

export const beginStagedAttack = (
  ctx: AttackContext,
  targetName: string,
): StagedAttack => {
  const setup = effectSetup(ctx);
  const action = ctx.action;
  // «Сокрушительный Урон» должен быть учтён до Броска Защиты (Шаг 6),
  // иначе в Уклонении останутся щитовые кубики.
  const mustEvade = mustEvadeFor(
    action,
    ctx,
    setup.immune,
    (action.damage ?? 0) +
      (ctx.damageBonus ?? 0) +
      (ctx.overloadDamage ?? 0) +
      setup.damageEffectBonus,
  );
  ctx = { ...ctx, evasion: Boolean(ctx.evasion) || mustEvade };
  const steps: CombatStepLog[] = [];
  steps.push({
    step: 1,
    title: 'Проверка легальности цели',
    detail: `Цель «${setup.defenderName || targetName}» в пределах дистанции ${action.range} и в пределах видимости.`,
  });
  const pool: DicePool = buildAttackPool(action.pool, {
    concentration: ctx.attackerBonuses?.concentration,
    hunger: ctx.kind === 'melee' && ctx.attackerBonuses?.hunger,
    nearEtherCrystals: ctx.attackerBonuses?.nearEtherCrystals,
    etherAttack: action.ether,
  });
  pool.mastery +=
    setup.vulnerabilityMastery +
    (ctx.attackerBonuses?.conditionalMastery ?? 0) +
    (ctx.attackerBonuses?.concentrationMastery ?? 0);
  pool.agility += ctx.attackerBonuses?.concentrationAgility ?? 0;
  pool.attack += ctx.attackerBonuses?.conditionalAttack ?? 0;
  pool.attack += ctx.attackerBonuses?.baneOfEvil ?? 0;
  pool.attack +=
    ctx.kind === 'melee'
      ? (ctx.attackerBonuses?.meleeAttackBonus ?? 0)
      : (ctx.attackerBonuses?.rangedAttackBonus ?? 0);
  if (ctx.kind === 'melee') {
    pool.mastery += ctx.attackerBonuses?.meleeMasteryBonus ?? 0;
    pool.agility += ctx.attackerBonuses?.meleeAgilityBonus ?? 0;
  } else {
    pool.mastery += ctx.attackerBonuses?.rangedMasteryBonus ?? 0;
  }
  pool.attack += setup.effectPools.attack + (ctx.overloadAttack ?? 0);
  pool.mastery += setup.effectPools.mastery;
  pool.agility +=
    setup.effectPools.agility + (ctx.attackerBonuses?.equipmentAgility ?? 0);
  if (ctx.suppressMasteryAgility) {
    pool.mastery = 0;
    pool.agility = 0;
  } else {
    pool.mastery = Math.max(0, pool.mastery - (ctx.masteryPenalty ?? 0));
    pool.agility = Math.max(0, pool.agility - (ctx.agilityPenalty ?? 0));
  }
  pool.attack = Math.max(0, pool.attack);
  let attackDice = ctx.initialAttackDice ? [...ctx.initialAttackDice] : rollPool(pool);
  if (ctx.rerollAllAttackOnce) {
    attackDice = attackDice.map(die =>
      die.type === 'attack' ? rerollDie(die) : die,
    );
  }
  steps.push({
    step: 2,
    title: 'Бросок Атаки',
    detail: `Кубики: ${describeDicePool(pool)} → ${describeDice(attackDice)}`,
  });
  return {
    ctx,
    targetName,
    steps,
    attackDice,
    attackAfterAgility: [...attackDice],
    defenseDice: [],
    phase: 'attackAgility',
    attackerStep4: setup.effectRerolls.attackerStep4,
    defenderStep5: setup.effectRerolls.defenderStep5,
    defenderStep8:
      setup.effectRerolls.defenderStep8 + setup.defenseEffectRerolls.defenderStep8,
    attackerStep9: setup.effectRerolls.attackerStep9,
    attackCrystalUsed: false,
    defenseCrystalUsed: false,
  };
};

export const stagedAttackPreview = (state: StagedAttack): AttackResult => {
  const action = state.ctx.action;
  const setup = effectSetup(state.ctx);
  const summaries: Record<AttackStage, string> = {
    attackAgility: 'Бросок Атаки выполнен; ожидается Шаг 3 — Ловкость атакующего.',
    attackerReroll: 'Шаг 3 выполнен; ожидаются перебросы атакующего (Шаг 4).',
    defenderReroll: 'Шаг 4 выполнен; ожидаются перебросы защищающегося (Шаг 5).',
    defenseRoll: 'Шаги 2–5 выполнены; ожидается Бросок Защиты (Шаг 6).',
    defenseAgility: 'Бросок Защиты выполнен; ожидается Ловкость защищающегося (Шаг 7).',
    defenderDefenseReroll:
      'Шаг 7 выполнен; ожидаются перебросы защищающегося (Шаг 8).',
    attackerDefenseReroll:
      'Шаг 8 выполнен; ожидаются перебросы атакующего (Шаг 9).',
    comparison:
      'Шаги 2–9 выполнены; рассчитайте сравнение кубиков и ожидаемый урон.',
    damage:
      'Урон рассчитан, но ещё не применён: разыграйте Карты Богов или подтвердите Шаг 11.',
  };
  if (state.pendingResult) {
    return {
      ...state.pendingResult,
      summary:
        'Шаги 10–11 рассчитаны. Проверьте урон и разыграйте Карты Богов до применения.',
    };
  }
  return {
    steps: state.steps,
    attackDice: state.attackDice,
    step3Dice: state.attackAfterAgility,
    defenseDice: state.defenseDice,
    remainingAttack: state.attackDice.filter(
      die => die.type === 'attack' && die.face !== 'blank',
    ),
    attackSucceeded: false,
    successes: 0,
    masteredDice: 0,
    damageToDefender: 0,
    damageToAttacker: 0,
    damageType: action.damageType ?? 'physical',
    immune: setup.immune,
    defenseFromProperties: setup.defenseFromProperties,
    vulnerabilityMastery: setup.vulnerabilityMastery,
    stateMarker: null,
    effectMarkers: [],
    effectStatuses: [],
    faithToAttacker: state.ctx.suppressAttackerFaith
      ? 0
      : countCriticals(state.attackDice),
    faithToDefender: state.ctx.suppressDefenderFaith
      ? 0
      : countCriticals(state.defenseDice),
    mustEvade: mustEvadeFor(
      action,
      state.ctx,
      setup.immune,
      (action.damage ?? 0) +
        (state.ctx.damageBonus ?? 0) +
        (state.ctx.overloadDamage ?? 0) +
        setup.damageEffectBonus,
    ),
    summary: summaries[state.phase],
  };
};

/** Один Кристалл Эфира перебрасывает один кубик; после этого перебросы запрещены. */
export const spendCrystalReroll = (
  state: StagedAttack,
  side: 'attack' | 'defense',
  dieIds?: string[],
): StagedAttack => {
  const rerollSelected = (
    dice: DieResult[],
    types: Array<DieResult['type']>,
  ): { dice: DieResult[]; count: number } => {
    const ids = dieIds?.length
      ? dieIds
      : dice
          .filter(die => types.includes(die.type) && die.face === 'blank')
          .slice(0, 1)
          .map(die => die.id);
    if (ids.length === 0) return { dice, count: 0 };
    const next = [...dice];
    let count = 0;
    for (const id of ids) {
      const index = next.findIndex(
        die => die.id === id && types.includes(die.type),
      );
      if (index < 0) continue;
      next[index] = rerollDie(next[index]);
      count += 1;
    }
    return { dice: next, count };
  };

  if (side === 'attack' && state.phase === 'attackerReroll' && !state.attackCrystalUsed) {
    const rerolled = rerollSelected(state.attackDice, [
      'attack',
      'mastery',
      'agility',
    ]);
    if (rerolled.count === 0) return state;
    return {
      ...state,
      attackDice: rerolled.dice,
      attackCrystalUsed: true,
      steps: [
        ...state.steps,
        {
          step: 4,
          title: 'Кристалл Эфира',
          detail: `Переброшено кубиков: ${rerolled.count} за ${rerolled.count} Кристалл(ов) Эфира. Дальнейшие перебросы этого броска запрещены.`,
        },
      ],
    };
  }
  if (
    side === 'defense' &&
    state.phase === 'defenderDefenseReroll' &&
    !state.defenseCrystalUsed
  ) {
    const rerolled = rerollSelected(state.defenseDice, [
      'defense',
      'agility',
    ]);
    if (rerolled.count === 0) return state;
    return {
      ...state,
      defenseDice: rerolled.dice,
      defenseCrystalUsed: true,
      steps: [
        ...state.steps,
        {
          step: 8,
          title: 'Кристалл Эфира',
          detail: `Переброшено кубиков Защиты/Ловкости: ${rerolled.count} за ${rerolled.count} Кристалл(ов) Эфира. Дальнейшие перебросы этого броска запрещены.`,
        },
      ],
    };
  }
  return state;
};

/**
 * Переход к следующему этапу. Автоматически применяет Ловкость и перебросы
 * способностей, но только после подтверждения предыдущего этапа.
 */
export const advanceStagedAttack = (
  state: StagedAttack,
  options: {
    skipAgility?: boolean;
    agilityRerollIds?: string[];
    /** Ручной выбор кубиков для перебросов способностей/эффектов. */
    abilityRerollIds?: string[];
  } = {},
): { state: StagedAttack; result?: AttackResult } => {
  const next: StagedAttack = { ...state, steps: [...state.steps] };
  const setup = effectSetup(next.ctx);

  switch (state.phase) {
    case 'attackAgility': {
      if (!options.skipAgility) {
        next.attackDice = applyAgility(
          state.attackDice,
          ['attack', 'mastery'],
          undefined,
          options.agilityRerollIds,
        );
      }
      next.attackAfterAgility = [...next.attackDice];
      next.steps.push({
        step: 3,
        title: 'Использование Ловкости (атакующий)',
        detail: options.skipAgility
          ? `Ловкость не использована: ${describeDice(next.attackDice)}`
          : `После перебросов: ${describeDice(next.attackDice)}`,
      });
      // Плохая Видимость перебрасывает успехи дистанционной атаки после Шага 3.
      if (
        next.ctx.kind === 'ranged' &&
        !next.ctx.action.area &&
        (next.ctx.poorVisibility || next.ctx.attackerInPoorVisibility)
      ) {
        const successful = next.attackDice.filter(
          die => die.type === 'attack' && (die.face === 'success' || die.face === 'critical'),
        ).length;
        if (successful > 0) {
          next.attackDice = rerollFaces(next.attackDice, 'attack', ['success', 'critical'], successful);
          next.steps.push({
            step: 3,
            title: 'Зона Плохой Видимости',
            detail: `Переброшены все успешные Кубики Атаки (${successful}) → ${describeDice(next.attackDice)}`,
          });
        }
      }
      // Парирование применяется после Ловкости противоположной стороны.
      if (next.ctx.parry) {
        const parried = next.attackDice.find(
          die =>
            die.type === 'attack' &&
            (die.face === 'success' || die.face === 'critical'),
        );
        if (parried) {
          next.attackDice = rerollFaces(
            next.attackDice,
            'attack',
            ['success', 'critical'],
            1,
          );
          next.steps.push({
            step: 3,
            title: 'Парирование',
            detail: `Переброшен 1 успешный Кубик Атаки → ${describeDice(next.attackDice)}`,
          });
        }
      }
      next.phase = 'attackerReroll';
      break;
    }
    case 'attackerReroll': {
      const count = next.attackCrystalUsed ? 0 : next.attackerStep4;
      if (count > 0) {
        next.attackDice =
          options.abilityRerollIds !== undefined
            ? rerollChosen(
                next.attackDice,
                ['attack', 'mastery'],
                count,
                options.abilityRerollIds,
              )
            : rerollFaces(next.attackDice, ['attack', 'mastery'], ['blank'], count);
      }
      next.steps.push({
        step: 4,
        title: 'Переброс атакующего за способности и эфир',
        detail: next.attackCrystalUsed
          ? `Использован Кристалл Эфира; дальнейшие перебросы запрещены → ${describeDice(next.attackDice)}`
          : count > 0
            ? `Переброшено кубиков: ${count} → ${describeDice(next.attackDice)}`
            : 'Способности и Кристаллы Эфира не использовались.',
      });
      next.phase = 'defenderReroll';
      break;
    }
    case 'defenderReroll': {
      const count = next.defenderStep5;
      if (count > 0) {
        next.attackDice =
          options.abilityRerollIds !== undefined
            ? rerollChosen(
                next.attackDice,
                ['attack', 'mastery'],
                count,
                options.abilityRerollIds,
              )
            : rerollFaces(next.attackDice, ['attack', 'mastery'], ['success'], count);
      }
      next.steps.push({
        step: 5,
        title: 'Переброс защищающегося за способности и эффекты',
        detail: count > 0
          ? `Переброшено успехов атаки: ${count} → ${describeDice(next.attackDice)}`
          : 'Эффекты не применялись.',
      });
      if (next.ctx.cleave) {
        const cleave = applyCleave(next.attackDice);
        if (cleave.criticals > 0) {
          next.attackDice = cleave.dice;
          next.steps.push({
            step: 5,
            title: 'Рассечение',
            detail: `За ${cleave.criticals} крит. брошено ${cleave.criticals} доп. Кубика Атаки → ${describeDice(next.attackDice)}`,
          });
        }
      }
      next.phase = 'defenseRoll';
      break;
    }
    case 'defenseRoll': {
      const shield: DefensePool = next.ctx.defender?.defensePool ?? { defense: 0, agility: 0 };
      const defenseBonus =
        (next.ctx.defenseBonus ?? 0) +
        setup.defenseFromProperties +
        setup.defenseEffectPools.defense +
        (next.ctx.godCardAttack ||
        GOD_CARD_ATTACK_IDS.has(next.ctx.action.id)
          ? (next.ctx.defender?.equipmentBonuses?.defenseVsGodCards ?? 0)
          : 0);
      const entangled = Boolean(
        next.ctx.defenderStatuses?.includes('entangled'),
      );
      const shieldAgility = entangled
        ? 0
        : shield.agility + setup.defenseEffectPools.agility;
      if (next.ctx.noDefense) {
        next.defenseDice = [];
        next.steps.push({
          step: 6,
          title: 'Бросок Защиты',
          detail: 'Атака без Урона: защищающийся не совершает Бросок Защиты.',
        });
      } else {
        const defenderTechnique = Boolean(
          next.ctx.defender?.technique ||
            next.ctx.defender?.properties?.technique,
        );
        const ignoresArmorPiercing = Boolean(
          next.ctx.defender?.ignoreArmorRules ||
            next.ctx.defender?.ignoreArmorPiercing,
        );
        const baseArmorPiercing = next.ctx.action.armorPiercing ?? 0;
        const armorPiercing = ignoresArmorPiercing
          ? 0
          : effectivePiercing(baseArmorPiercing, Boolean(entangled), next.ctx.oakPower);
        const deniedDefense = Boolean(
          next.ctx.ignoreDefenseDice && !defenderTechnique,
        );
        const baseShieldDefense = deniedDefense
          ? 0
          : shield.defense + defenseBonus;
        const shieldDefense = deniedDefense
          ? 0
          : armorPiercingDefense(baseShieldDefense, armorPiercing);
        const appliedPiercing = baseShieldDefense - shieldDefense;
        const forcedEvasion = mustEvadeFor(
          next.ctx.action,
          next.ctx,
          setup.immune,
          (next.ctx.action.damage ?? 0) +
            (next.ctx.damageBonus ?? 0) +
            (next.ctx.overloadDamage ?? 0) +
            setup.damageEffectBonus,
        );
        next.defenseDice = next.ctx.evasion
          ? rollDefensePool({ defense: 0, agility: shieldAgility })
          : rollDefensePool({ defense: shieldDefense, agility: shieldAgility });
        next.steps.push({
          step: 6,
          title: 'Бросок Защиты',
          detail: next.ctx.evasion
            ? `${forcedEvasion ? 'Сокрушительный Урон: Защита недоступна — только Уклонение. ' : ''}Уклонение: Ловкость ${shieldAgility} → ${describeDice(next.defenseDice)}`
            : `Щит: Защита ${shieldDefense} · Ловкость ${shieldAgility} → ${describeDice(next.defenseDice)}` +
              (appliedPiercing > 0
                ? ` (Бронебойность −${appliedPiercing} Защиты)`
                : ''),
        });
      }
      next.phase = 'defenseAgility';
      break;
    }
    case 'defenseAgility': {
      if (!options.skipAgility) {
        next.defenseDice = applyAgility(
          next.defenseDice,
          next.ctx.evasion ? [] : ['defense'],
          undefined,
          options.agilityRerollIds,
        );
      }
      next.steps.push({
        step: 7,
        title: 'Использование Ловкости (защищающийся)',
        detail: options.skipAgility
          ? `Ловкость не использована: ${describeDice(next.defenseDice)}`
          : `После перебросов: ${describeDice(next.defenseDice)}`,
      });
      if (
        (next.ctx.action.breaching || next.ctx.overloadBreaching) &&
        !next.ctx.defender?.ignoreArmorRules &&
        !next.ctx.defender?.ignoreArmorPiercing &&
        next.attackDice.some(die => die.type === 'attack' && die.face === 'critical')
      ) {
        const before = next.defenseDice;
        next.defenseDice = rerollFaces(next.defenseDice, 'defense', ['success'], 1);
        if (before !== next.defenseDice) {
          next.steps.push({
            step: 7,
            title: 'Пробивание',
            detail: `Переброшен один Успех Защиты → ${describeDice(next.defenseDice)}`,
          });
        }
      }
      next.phase = 'defenderDefenseReroll';
      break;
    }
    case 'defenderDefenseReroll': {
      const count = next.defenseCrystalUsed ? 0 : next.defenderStep8;
      if (count > 0) {
        next.defenseDice =
          options.abilityRerollIds !== undefined
            ? rerollChosen(
                next.defenseDice,
                'defense',
                count,
                options.abilityRerollIds,
              )
            : rerollFaces(next.defenseDice, 'defense', ['blank'], count);
      }
      next.steps.push({
        step: 8,
        title: 'Переброс защищающегося за способности и эфир',
        detail: next.defenseCrystalUsed
          ? `Использован Кристалл Эфира; дальнейшие перебросы запрещены → ${describeDice(next.defenseDice)}`
          : count > 0
            ? `Переброшено кубиков: ${count} → ${describeDice(next.defenseDice)}`
            : 'Способности не использовались.',
      });
      next.phase = 'attackerDefenseReroll';
      break;
    }
    case 'attackerDefenseReroll': {
      const count = next.attackerStep9;
      if (count > 0) {
        next.defenseDice =
          options.abilityRerollIds !== undefined
            ? rerollChosen(
                next.defenseDice,
                'defense',
                count,
                options.abilityRerollIds,
              )
            : rerollFaces(next.defenseDice, 'defense', ['success'], count);
      }
      next.steps.push({
        step: 9,
        title: 'Переброс атакующего за способности и эффекты',
        detail: count > 0
          ? `Переброшено успехов защиты: ${count} → ${describeDice(next.defenseDice)}`
          : 'Эффекты не применялись.',
      });
      next.phase = 'comparison';
      break;
    }
    case 'comparison': {
      const result = resolveAttack(
        {
          ...next.ctx,
          attackDiceReady: true,
          initialAttackDice: next.attackDice,
          defenseDiceReady: true,
          initialDefenseDice: next.defenseDice,
          existingSteps: next.steps,
        },
        next.targetName,
      );
      next.pendingResult = { ...result, step3Dice: next.attackAfterAgility };
      next.phase = 'damage';
      break;
    }
    case 'damage': {
      const result = state.pendingResult;
      if (!result) break;
      return {
        state: { ...next, pendingResult: result },
        result: { ...result, step3Dice: next.attackAfterAgility },
      };
    }
  }
  return { state: next };
};

/**
 * Правило «Атака в Группу Миниатюр»: все неуспешные Кубики Атаки бросаются
 * вновь по ближайшей к атакующему миниатюре, смежной с изначальной целью.
 * Возвращает дополнительный пул — его разрешают отдельной атакой.
 */
export const groupAttackDice = (result: AttackResult): DieResult[] =>
  result.step3Dice.filter(die => die.type === 'attack' && die.face === 'blank');

/**
 * Тест на Панику: бросок Кубика Защиты; Успех или Критический Успех — успех.
 * Возвращает true, если миниатюра получает Маркер «Паника».
 */
export const panicTestFailed = (diceCount = 1): boolean => {
  const dice = rollPool({ attack: 0, agility: 0, mastery: 0, defense: diceCount });
  return countAnySuccess(dice) === 0;
};

/**
 * Проверка Уклонения (Глубокая Вода, Выталкивание): бросок Кубиков Ловкости.
 * Возвращает true при наличии хотя бы одного Успеха.
 */
export const evasionCheckPassed = (agilityDice = 1): boolean => {
  const dice = rollPool({ attack: 0, agility: agilityDice, mastery: 0 });
  return countAnySuccess(dice) > 0;
};
