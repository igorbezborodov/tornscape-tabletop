import type {
  ScenarioArtifactId,
  StateMarker,
  Unit,
  UnitAbilityInfo,
} from '../types/game';
import type { EffectDefinition } from '../types/effects';
import { normalizeKeyword as normalize, unitProperties } from './effects';
import { unitDistance, unitsAdjacent } from './footprint';
import { hexKey, hexsonDistance, hexsonOf } from './hex';

/** Несёт ли миниатюра артефакт сценария (с учётом «Вместительного»). */
export const hasScenarioArtifact = (
  unit: Unit,
  artifact: ScenarioArtifactId,
): boolean =>
  unit.scenarioArtifact === artifact ||
  (unit.scenarioArtifacts ?? []).includes(artifact);

/** Есть ли у Миниатюры именованная способность карты. */
export const hasAbility = (unit: Unit, name: string): boolean => {
  const target = normalize(name);
  return (unit.abilities ?? []).some(ability => normalize(ability.name) === target);
};

/**
 * «Высокая Платформа»: уровень в скобках задаёт число пехотных пассажиров.
 * Карты печатают и арабские цифры (3), и римские (I).
 */
export const highPlatformLevel = (unit: Unit): number => {
  const ability = (unit.abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith('ВЫСОКАЯ ПЛАТФОРМА'),
  );
  if (!ability) return 0;
  const value = ability.name.match(/\(([^)]+)\)/)?.[1]?.trim().toUpperCase();
  if (!value) return 1;
  const roman = ({ I: 1, II: 2, III: 3, IV: 4, V: 5 } as Record<string, number>)[
    value
  ];
  if (roman) return roman;
  const numeric = Number.parseInt(value, 10);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
};

/** Есть ли ключевое слово (без учёта регистра и тире). */
export const hasKeyword = (unit: Unit, keyword: string): boolean => {
  const target = normalize(keyword);
  return (unit.keywords ?? []).some(item => normalize(item) === target);
};

/**
 * «Офицер»: ключевые слова, которым должны соответствовать союзники.
 * Текст карточки перечисляет их через «и»: «Приорат Надежды и Матрос».
 */
export const officerKeywords = (
  abilities?: UnitAbilityInfo[],
): string[] => {
  const ability = (abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith('ОФИЦЕР'),
  );
  const match = ability?.text?.match(
    /с\s+ключевыми\s+словами\s+([^.]+?)(?:\.|$)/i,
  );
  if (!match) return [];
  return match[1]
    .split(/\s+и\s+/i)
    .map(keyword => keyword.trim())
    .filter(Boolean);
};

/** «Фанатик», «Бесстрашие», «Техника» и ментальный иммунитет. */
export const isPanicImmune = (unit: Unit): boolean =>
  hasAbility(unit, 'ФАНАТИК') ||
  hasAbility(unit, 'БЕССТРАШИЕ') ||
  hasAbility(unit, 'ТЕХНИКА') ||
  unitProperties(unit).immunities.includes('mental');

const withinHexsons = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
  range: number,
): boolean =>
  hexsonDistance(
    hexsonOf(a.position, hexsonCenters),
    hexsonOf(b.position, hexsonCenters),
  ) <= range;

const sameHexson = (
  a: Unit,
  b: Unit,
  hexsonCenters: Set<string>,
): boolean =>
  hexKey(hexsonOf(a.position, hexsonCenters)) ===
  hexKey(hexsonOf(b.position, hexsonCenters));

/** «Аура Бесстрашия»: союзники в 1 Гексоне получают Бесстрашие. */
export const hasFearlessAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  units.some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasAbility(other, 'АУРА БЕССТРАШИЯ') &&
      withinHexsons(other, unit, hexsonCenters, 1),
  );

/** Иммунитет к Панике с учётом союзной «Ауры Бесстрашия». */
export const isPanicImmuneWithAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  isPanicImmune(unit) ||
  hasFearlessAura(unit, units, hexsonCenters);

/**
 * «Лидер Гвардии»: при гибели Лидера союзники в 2 Гексонах проходят
 * Тест на Панику автоматически.
 */
export const hasLeaderGuardAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  units.some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasAbility(other, 'ЛИДЕР ГВАРДИИ') &&
      withinHexsons(other, unit, hexsonCenters, 2),
  );

/**
 * «Присутствие Лидера»: если носитель правила успешно прошёл Тест на Панику,
 * Линейная Пехота в том же Гексоне считается успешно прошедшей.
 */
export const isProtectedByPresenceLeader = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
  panicPassedIds: ReadonlySet<string>,
): boolean =>
  hasKeyword(unit, 'ЛИНЕЙНАЯ ПЕХОТА') &&
  units.some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      panicPassedIds.has(other.id) &&
      hasAbility(other, 'ПРИСУТСТВИЕ ЛИДЕРА') &&
      sameHexson(other, unit, hexsonCenters),
  );

/** «Вдохновляющая Баллада»: +1 зелёный кубик всем в пределах 1 Гексона. */
export const inspiringBalladBonus = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number =>
  units.some(
    other =>
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasAbility(other, 'ВДОХНОВЛЯЮЩАЯ БАЛЛАДА') &&
      withinHexsons(other, unit, hexsonCenters, 1),
  )
    ? 1
    : 0;

/** «Напарники»: переброс 1 красного кубика при союзнике в 1 Гексоне. */
export const partnerRerollFor = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number => {
  const ability = (unit.abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith('НАПАРНИКИ:'),
  );
  if (!ability) return 0;
  const partnerName = ability.name.split(':')[1]?.trim() ?? '';
  if (!partnerName) return 0;
  return units.some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      normalize(other.name).includes(normalize(partnerName)) &&
      withinHexsons(other, unit, hexsonCenters, 1),
  )
    ? 1
    : 0;
};

/** «Язык Зверей»: враги-Звери перебрасывают успешный Кубик Атаки. */
export const beastTongueRerollFor = (target: Unit, attacker: Unit): number =>
  hasAbility(target, 'ЯЗЫК ЗВЕРЕЙ') && hasKeyword(attacker, 'ЗВЕРЬ') ? 1 : 0;

/** «Авангард»: допустимое расстояние выставления от Зоны в Гексонах. */
export const avangardLevel = (unit: Unit): number => {
  const ability = (unit.abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith('АВАНГАРД'),
  );
  if (!ability) return 0;
  const match = normalize(ability.name).match(/УРОВЕНЬ\s*(\d+)/);
  return match ? Number(match[1]) : 0;
};

/** «Сопротивление Вихрям»: уровень способности или 0. */
export const whirlwindResistanceLevel = (unit: Unit): number => {
  const ability = (unit.abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith('СОПРОТИВЛЕНИЕ ВИХРЯМ'),
  );
  if (!ability) return 0;
  const match = normalize(ability.name).match(/УРОВЕНЬ\s*(\d+)/);
  return match ? Number(match[1]) : 1;
};

export const hasVisionsOfEther = (unit: Unit): boolean =>
  hasAbility(unit, 'ВИДЕНИЯ ЭФИРА');

export const hasChronicler = (unit: Unit): boolean =>
  hasAbility(unit, 'ЛЕТОПИСЕЦ');

/** «Сцепить Щиты» даёт «Твёрдую Стойку» рядом с другим носителем правила. */
export const hasToughStance = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
  pusher?: Unit,
): boolean =>
  (hasAbility(unit, 'ТВЁРДАЯ СТОЙКА') &&
    !(pusher?.size === 'huge' && unit.abilities?.some(a =>
      normalize(a.name) === 'ТВЁРДАЯ СТОЙКА' && /Пехотными или Большими/i.test(a.text ?? '')))) ||
  (hasAbility(unit, 'СЦЕПИТЬ ЩИТЫ') &&
    units.some(
      other =>
        other.id !== unit.id &&
        other.player === unit.player &&
        other.hp > 0 &&
        !other.dead &&
        hasAbility(other, 'СЦЕПИТЬ ЩИТЫ') &&
        unitsAdjacent(unit, other, hexsonCenters),
    ));

/** «Атакующее Звено»: до +2 чёрных кубиков от союзников в 2 Гексонах. */
export const attackingLinkBonus = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number =>
  Math.min(
    2,
    units.filter(
      other =>
        other.id !== unit.id &&
        other.player === unit.player &&
        other.hp > 0 &&
        !other.dead &&
        other.deployed &&
        hasAbility(other, 'АТАКУЮЩЕЕ ЗВЕНО') &&
        withinHexsons(other, unit, hexsonCenters, 2),
    ).length,
  );

/** «Защитное Звено»: до +2 белых кубиков от Гвардейцев со Щитом рядом. */
export const defensiveLinkBonus = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number =>
  Math.min(
    2,
    units.filter(
      other =>
        other.id !== unit.id &&
        other.player === unit.player &&
        other.hp > 0 &&
        !other.dead &&
        other.deployed &&
        hasKeyword(other, 'ГВАРДЕЕЦ') &&
        hasKeyword(other, 'ЩИТ') &&
        unitsAdjacent(unit, other, hexsonCenters),
    ).length,
  );

export const hasDustShield = (unit: Unit): boolean =>
  hasAbility(unit, 'ПЫЛЕВОЙ ЩИТ');

/** «Механизм»/«Техника»: иммунитет к ментальным источникам, Отравлению и Кровотечению. */
export const hasMachineImmunity = (unit: Unit): boolean =>
  unit.technique === true ||
  hasAbility(unit, 'МЕХАНИЗМ') ||
  hasAbility(unit, 'ТЕХНИКА');

/** «Защитная Маска»: иммунитет к Отравлению. */
export const hasDefenseMask = (unit: Unit): boolean =>
  hasAbility(unit, 'ЗАЩИТНАЯ МАСКА');

/**
 * Урон «Раздавить» из текста способности. Старый Осадный Голем печатает
 * 10 урона, новые Некрокампфвагены — 3; без числа оставляем прежние 10.
 */
export const crushingDamageFor = (unit: Unit): number => {
  const ability = (unit.abilities ?? []).find(candidate =>
    /^РАЗДАВИТЬ$/i.test(candidate.name.trim()),
  );
  if (!ability) return 0;
  return Math.max(0, Number(ability.text.match(/(\d+)\s*Урона/i)?.[1] ?? 10));
};

/** «Угроза»: враги не используют Мастерство и Ловкость в Свободной Атаке. */
export const hasThreat = (unit: Unit): boolean =>
  hasAbility(unit, 'УГРОЗА');

/** «Натиск Леса»: выталкивание не провоцирует Свободных Атак. */
export const hasForestCharge = (unit: Unit): boolean =>
  hasAbility(unit, 'НАТИСК ЛЕСА');

export const hasSmallTargetDefense = (unit: Unit): boolean =>
  hasAbility(unit, 'ЗАЩИТА ОТ МАЛЫХ');

export const hasHeadhunter = (unit: Unit): boolean =>
  hasAbility(unit, 'ОХОТНИК ЗА ГОЛОВАМИ');

export const hasLightStep = (unit: Unit): boolean =>
  hasAbility(unit, 'ЛЁГКАЯ ПОСТУПЬ');

export const hasUnwieldy = (unit: Unit): boolean =>
  hasAbility(unit, 'НЕПОВОРОТЛИВЫЙ');

export const hasFavoredByOraaks = (unit: Unit): boolean =>
  hasAbility(unit, 'ЛЮБИМЕЦ ОТРААКСА');

export const hasHadirLabas = (unit: Unit): boolean =>
  hasAbility(unit, 'ХАДИР-ЛАБАС');

/** «Командир Штурмптрупперов»: аура Ветерана и Кровавой Бойни. */
export const hasSturmtruppenCommanderAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  hasKeyword(unit, 'ШТУРМПТРУППЕР') &&
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'КОМАНДИР ШТУРМПТРУППЕРОВ'),
  ).length > 0;

export const hasBloodyMassacreRule = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  hasAbility(unit, 'КРОВАВАЯ БОЙНЯ') ||
  hasSturmtruppenCommanderAura(unit, units, hexsonCenters);

const abilityLevel = (unit: Unit, prefix: string): number => {
  const target = normalize(prefix);
  const ability = (unit.abilities ?? []).find(candidate =>
    normalize(candidate.name).startsWith(target),
  );
  if (!ability) return 0;
  const match = normalize(ability.name).match(/УРОВЕНЬ\s*(\d+)|УР\s*(\d+)/);
  return match ? Number(match[1] ?? match[2]) : 1;
};

export const friendlyWithin = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
  range: number,
  predicate: (other: Unit) => boolean = () => true,
): Unit[] =>
  units.filter(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      predicate(other) &&
      withinHexsons(other, unit, hexsonCenters, range),
  );

/** «Генератор Миража»: штраф атакующему, когда цель — его носитель. */
export const miragePenaltyFor = (
  target: Unit,
  attack?: { area?: boolean; multi?: boolean },
): { mastery: number; agility: number; suppress: boolean } => {
  // Против атак по площади/региону/полю и мультиатак правило не работает.
  if (attack?.area || attack?.multi) {
    return { mastery: 0, agility: 0, suppress: false };
  }
  const level = abilityLevel(target, 'ХАДИР-АЙН: ГЕНЕРАТОР МИРАЖА');
  if (level >= 3) return { mastery: 0, agility: 0, suppress: true };
  if (level === 2) return { mastery: 1, agility: 1, suppress: false };
  if (level === 1) return { mastery: 0, agility: 1, suppress: false };
  return { mastery: 0, agility: 0, suppress: false };
};

/** «Оккуляры Сумрачного Взора»: игнорирует Зону Плохой Видимости. */
export const hasOculars = (unit: Unit): boolean =>
  hasAbility(unit, 'ОККУЛЯРЫ СУМРАЧНОГО ВЗОРА');

/** «Ходячая Броня»: снижение урона и проверка против Маркеров. */
export const hasWalkingArmor = (unit: Unit): boolean =>
  hasAbility(unit, 'ХОДЯЧАЯ БРОНЯ');

/** «Орда Зурбагов»: +1 Кубик Атаки, если цель связана другим Зурбагом. */
export const zurbagOrdaBonus = (
  attacker: Unit,
  target: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number =>
  hasAbility(attacker, 'ОРДА ЗУРБАГОВ') &&
  hasKeyword(attacker, 'ЗУРБАГ') &&
  units.some(
    other =>
      other.id !== attacker.id &&
      other.player === attacker.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasKeyword(other, 'ЗУРБАГ') &&
      unitsAdjacent(target, other, hexsonCenters),
  )
    ? 1
    : 0;

/** «Мастер Абордажа»: +1 красный кубик к правилу «Натиск» у союзников. */
export const chargeAuraBonus = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number =>
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'МАСТЕР АБОРДАЖА'),
  ).length > 0
    ? 1
    : 0;

/** «Опытный Рубака»: Налётчики рядом получают Мультиатаку 2. */
export const hasBladeMasteryAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'ОПЫТНЫЙ РУБАКА'),
  ).length > 0;

/** «Мастеррезни»: союзные Демоны рядом получают Круговую Атаку. */
export const hasDemonSlayerAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  hasKeyword(unit, 'ДЕМОН') &&
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'МАСТЕРРЕЗНИ'),
  ).length > 0;

/** «Икона/Иконостас Вечного Безмолвия»: подавляет Веру за криты. */
export const faithCritSuppressed = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  friendlyWithin(unit, units, hexsonCenters, 3, other =>
    hasAbility(other, 'ИКОНА ВЕЧНОГО БЕЗМОЛВИЯ'),
  ).length > 0 ||
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'ИКОНОСТАС ВЕЧНОГО БЕЗМОЛВИЯ'),
  ).length > 0;

/** «Отрицатель Эфира»: враги рядом не могут совершать Эфирные действия. */
export const etherActionBlockedByAura = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  units.some(
    other =>
      other.player !== unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasAbility(other, 'ОТРИЦАТЕЛЬ ЭФИРА') &&
      withinHexsons(other, unit, hexsonCenters, 1),
  );

/** «Писания Стены Веры»: защита от вражеских Эфирных действий. */
export const hasPrayerWallProtection = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  friendlyWithin(unit, units, hexsonCenters, 2, other =>
    hasAbility(other, 'ПИСАНИЯ СТЕНЫ ВЕРЫ'),
  ).length > 0;

/** «Обнаружение Угрозы»: снимает скрытность у врагов рядом со Штальхундом. */
export const isThreatDetected = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): boolean =>
  units.some(
    other =>
      other.player !== unit.player &&
      other.hp > 0 &&
      !other.dead &&
      other.deployed &&
      hasKeyword(other, 'ШТАЛЬХУНД') &&
      hasAbility(other, 'ОБНАРУЖЕНИЕ УГРОЗЫ') &&
      withinHexsons(other, unit, hexsonCenters, 3),
  );

/** «Полёт»: 1 или 2 уровень; движение игнорирует эффекты ландшафта. */
export const flightLevel = (unit: Unit): number => {
  const parsed = unitProperties(unit).flightLevel ?? 0;
  if ((unit.flightLevel ?? 0) >= 2 || parsed >= 2) return 2;
  if ((unit.flightLevel ?? 0) >= 1 || parsed >= 1) return 1;
  if (
    unit.scenarioArtifact === 'skyWings' ||
    hasScenarioArtifact(unit, 'stoneRouna')
  ) {
    return 2;
  }
  return 0;
};

/** «Регенерация»: 0, 1 или 2 кубика лечения в начале Активации. */
export const regenerationLevel = (unit: Unit): number => {
  const parsed = unitProperties(unit).regenerationLevel ?? 0;
  if (parsed >= 2) return 2;
  if (parsed >= 1) return 1;
  if (hasScenarioArtifact(unit, 'stoneRouna')) return 1;
  return 0;
};

/**
 * Тест на Панику: «Ветеран» — 2 кубика, «Осторожный» — 0.
 * «Знаменосец» и «Аура Храбрости» дают союзникам +1 кубик в радиусе.
 */
export const panicDefenseDice = (
  unit: Unit,
  units?: Unit[],
  hexsonCenters?: Set<string>,
): number => {
  if (hasAbility(unit, 'ОСТОРОЖНЫЙ')) return 0;
  let dice = hasAbility(unit, 'ВЕТЕРАН') ? 2 : 1;
  if (!units || !hexsonCenters) return dice;

  if (hasSturmtruppenCommanderAura(unit, units, hexsonCenters)) {
    dice = Math.max(dice, 2);
  }

  for (const other of units) {
    if (
      other.id === unit.id ||
      other.player !== unit.player ||
      other.hp <= 0 ||
      other.dead
    ) {
      continue;
    }
    const distance = unitDistance(unit, other, hexsonCenters);
    if (hasAbility(other, 'ЗНАМЕНОСЕЦ')) {
      const range = Number(
        (other.abilities ?? [])
          .find(ability => normalize(ability.name) === 'ЗНАМЕНОСЕЦ')
          ?.text.match(/(\d+)\s*Гекс/i)?.[1] ?? 2,
      );
      if (distance <= range) dice += 1;
    }
    if (hasAbility(other, 'АУРА ХРАБРОСТИ') && distance <= 1) dice += 1;
  }

  return dice;
};

/**
 * «Стена Щитов»: при Реакции «Защита» +1 Кубик Защиты, если в смежном
 * Гексе/Гексоне есть союзник с ключевым словом «Щит».
 */
export const defendReactionBonus = (
  unit: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
): number => {
  if (!hasAbility(unit, 'СТЕНА ЩИТОВ')) return 0;
  const hasShieldAlly = units.some(
    other =>
      other.id !== unit.id &&
      other.player === unit.player &&
      other.hp > 0 &&
      !other.dead &&
      hasKeyword(other, 'ЩИТ') &&
      unitsAdjacent(unit, other, hexsonCenters),
  );
  return hasShieldAlly ? 1 : 0;
};

/** «Страх»/«Ужас»: враг не может применять Концентрацию против такой цели. */
export const blocksConcentration = (
  target: Unit,
  attacker: Unit,
  units?: Unit[],
  hexsonCenters?: Set<string>,
): boolean => {
  const targetHasFear = hasAbility(target, 'СТРАХ') || hasAbility(target, 'УЖАС');
  if (!targetHasFear) return false;
  if (hasAbility(attacker, 'СТРАХ') || hasAbility(attacker, 'УЖАС')) return false;
  if (unitProperties(attacker).immunities.includes('mental')) return false;
  // «Аура Храбрости»: союзники в 1 Гексоне от носителя игнорируют Страх.
  if (
    units &&
    hexsonCenters &&
    units.some(
      other =>
        other.id !== attacker.id &&
        other.player === attacker.player &&
        other.hp > 0 &&
        !other.dead &&
        hasAbility(other, 'АУРА ХРАБРОСТИ') &&
        unitDistance(attacker, other, hexsonCenters) <= 1,
    )
  ) {
    return false;
  }
  return true;
};

/**
 * Максимальная дистанция дистанционной атаки по конкретной цели с учётом
 * «Скрытности» (−1 Гексон) и «Покрова теней» (не дальше 1 Гексона).
 * Правила 1.13: уменьшение дальности не может опустить её ниже 1 Гексона.
 */
export const targetMaxRange = (
  target: Unit,
  baseRange: number,
  kind: 'melee' | 'ranged',
): number => {
  if (kind !== 'ranged') return baseRange;
  let range = baseRange;
  if (hasAbility(target, 'СКРЫТНОСТЬ')) range -= 1;
  range -= target.equipmentBonuses?.rangedRangeReduction ?? 0;
  if (hasAbility(target, 'ПОКРОВ ТЕНЕЙ')) range = Math.min(range, 1);
  return baseRange >= 1 ? Math.max(1, range) : Math.max(0, range);
};

/** «Защитник Слабых»: цель-союзник в том же Гексоне защищена от выбора. */
export const isProtectedByDefenderOfWeak = (
  target: Unit,
  attacker: Unit,
  units: Unit[],
  hexsonCenters: Set<string>,
  areaAttack = false,
): boolean => {
  if (areaAttack) return false;
  const targetCenter = hexsonOf(target.position, hexsonCenters);
  return units.some(other => {
    if (
      other.player === attacker.player ||
      other.hp <= 0 ||
      other.dead ||
      other.id === target.id ||
      !hasAbility(other, 'ЗАЩИТНИК СЛАБЫХ')
    ) {
      return false;
    }
    const protectorCenter = hexsonOf(other.position, hexsonCenters);
    return hexKey(protectorCenter) === hexKey(targetCenter);
  });
};

/** Список активных именованных способностей — для панели и отладки. */
export const abilityNames = (unit: Unit): string[] =>
  (unit.abilities ?? []).map(ability => ability.name);

/**
 * Слова-маркеры в названиях способностей. В отличие от ключевых слов,
 * они проверяют Маркер Состояния цели: «Отравленный» — это цель с
 * Маркером Отравления, а не цель с ключевым словом «Отравленный».
 */
const ABILITY_STATE_MARKERS: Array<[string, StateMarker]> = [
  ['ОТРАВЛ', 'poisoned'],
  ['ГОРЯЩ', 'burning'],
  ['ГОРЕНИ', 'burning'],
  ['КРОВОТОЧ', 'bleeding'],
  ['КРОВОТЕЧ', 'bleeding'],
  ['ОГЛУШ', 'stunned'],
  ['ЗАМЕДЛ', 'slowed'],
  ['ПАНИК', 'panic'],
  ['РАЗРЯЖ', 'discharged'],
  ['РАЗРЯД', 'discharged'],
];

const stateMarkerFromAbilityMarker = (
  marker: string,
): StateMarker | null => {
  const normalized = normalize(marker);
  return (
    ABILITY_STATE_MARKERS.find(([word]) => normalized.includes(word))?.[1] ??
    null
  );
};

/**
 * Компилирует именованные способности в эффекты боевых окон.
 * Пока автоматически разбирается «Заклятый Враг»; остальные способности
 * обрабатываются специализированными функциями выше.
 */
export const compileAbilityEffects = (
  abilities: UnitAbilityInfo[] | undefined,
): EffectDefinition[] => {
  const effects: EffectDefinition[] = [];
  for (const ability of abilities ?? []) {
    const name = normalize(ability.name);
    if (!name.startsWith('ЗАКЛЯТЫЙ ВРАГ')) continue;

    const marker = name.includes(':') ? name.split(':').slice(1).join(':').trim() : '';
    if (!marker || marker.includes('УБИЙЦА')) continue;

    const text = normalize(ability.text ?? '');
    const amount = Number(text.match(/\+(\d+)/)?.[1] ?? 1);
    const operations: EffectDefinition['operations'] = [];
    if (text.includes('КРАСН')) operations.push({ op: 'pool', pool: 'attack', amount });
    if (text.includes('ЧЕРН')) operations.push({ op: 'pool', pool: 'mastery', amount });
    // В части карт цвет кубика не указан — по умолчанию это Кубик Атаки.
    if (operations.length === 0) operations.push({ op: 'pool', pool: 'attack', amount });

    const stateMarker = stateMarkerFromAbilityMarker(marker);
    const condition: EffectDefinition['condition'] = marker.includes('РАНЕН')
      ? { targetWounded: true }
      : stateMarker
        ? { stateMarker }
        : marker.includes('НЕ ЧЕЛОВЕК')
          ? { targetNotKeyword: 'Человек' }
          : { targetKeyword: marker };

    effects.push({
      id: `ability:${ability.name}`,
      name: ability.name,
      trigger: 'onAttackRoll',
      condition,
      operations,
      text: ability.text,
    });
  }
  return effects;
};

