import type { ActionTile, StateMarker, Unit } from '../types/game';
import type {
  AttackSource,
  DamageDefense,
  DamageVulnerability,
  UnitProperties,
} from '../types/effects';

const MARKER_BY_SOURCE: Partial<Record<AttackSource, StateMarker>> = {
  physical: 'bleeding',
  fire: 'burning',
  cold: 'slowed',
  electric: 'stunned',
  poison: 'poisoned',
  mental: 'panic',
};

const normalizedNames = new Map<string, string>();
export const normalizeKeyword = (value: string): string => {
  const cached = normalizedNames.get(value);
  if (cached !== undefined) return cached;
  const result = value
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalizedNames.size >= 4096) normalizedNames.clear();
  normalizedNames.set(value, result);
  return result;
};

const sourceFromText = (text: string): AttackSource | null => {
  if (text.includes('ФИЗИЧ')) return 'physical';
  if (text.includes('ОГН')) return 'fire';
  if (text.includes('ХОЛОД')) return 'cold';
  if (text.includes('ЭЛЕКТР')) return 'electric';
  if (text.includes('ЯД')) return 'poison';
  if (text.includes('МЕНТАЛЬ') || text.includes('ПСИХ')) return 'mental';
  if (text.includes('ЭФИР')) return 'ether';
  if (text.includes('БЛИЖН')) return 'melee';
  if (text.includes('ДИСТАНЦ')) return 'ranged';
  return null;
};

const levelFromText = (text: string): number => {
  const match = text.match(/УРОВЕНЬ\s*([12])/);
  return match ? Number(match[1]) : 1;
};

const numericLevelFromText = (text: string, fallback = 1): number => {
  const match = text.match(/(\d+)/);
  return match ? Number(match[1]) : fallback;
};

/** Разбирает ключевые слова карты в Уязвимости, Защиты и Иммунитеты. */
export const parseUnitProperties = (keywords: string[] = []): UnitProperties => {
  const defenses: DamageDefense[] = [];
  const vulnerabilities: DamageVulnerability[] = [];
  const immunities: AttackSource[] = [];
  let regenerationLevel = 0;
  let deathConduitLevel = 0;
  let lifeConduitLevel = 0;
  let flightLevel = 0;
  let godCardTargetImmune = false;
  let chainImmuneElectric = false;

  for (const raw of keywords) {
    const keyword = normalizeKeyword(raw);
    if (!keyword) continue;

    if (keyword.startsWith('ИММУНИТЕТ К')) {
      const source = sourceFromText(keyword);
      if (source && !immunities.includes(source)) immunities.push(source);
      continue;
    }

    if (keyword.startsWith('ЗАЩИТА ОТ')) {
      const source = sourceFromText(keyword);
      if (!source) continue;
      const level = levelFromText(keyword);
      const existing = defenses.find(defense => defense.source === source);
      if (existing) existing.level = Math.max(existing.level, level);
      else {
        defenses.push({
          source,
          level,
          blocksMarker: MARKER_BY_SOURCE[source] ?? null,
        });
      }
      continue;
    }

    if (keyword.startsWith('УЯЗВИМОСТЬ К')) {
      const source = sourceFromText(keyword);
      if (!source) continue;
      const level = levelFromText(keyword);
      const existing = vulnerabilities.find(item => item.source === source);
      if (existing) existing.level = Math.max(existing.level, level);
      else {
        vulnerabilities.push({
          source,
          level,
          marker: MARKER_BY_SOURCE[source] ?? null,
        });
      }
      continue;
    }

    if (keyword.startsWith('РЕГЕНЕРАЦИЯ')) {
      regenerationLevel = Math.max(
        regenerationLevel,
        numericLevelFromText(keyword),
      );
      continue;
    }

    if (keyword.startsWith('ПРОВОДНИК СМЕРТИ')) {
      deathConduitLevel = Math.max(
        deathConduitLevel,
        numericLevelFromText(keyword),
      );
      continue;
    }

    if (keyword.startsWith('ПРОВОДНИК ЖИЗНИ')) {
      lifeConduitLevel = Math.max(
        lifeConduitLevel,
        numericLevelFromText(keyword),
      );
      continue;
    }

    if (keyword.startsWith('ПОЛЕТ')) {
      flightLevel = Math.max(flightLevel, numericLevelFromText(keyword));
      continue;
    }

    if (keyword.startsWith('ЛЮБИМЕЦ БОГОВ')) {
      godCardTargetImmune = true;
      continue;
    }

    if (keyword.startsWith('ДОСПЕХ МОЛНИИ')) {
      chainImmuneElectric = true;
    }
  }

  return {
    defenses,
    vulnerabilities,
    immunities,
    ...(regenerationLevel > 0 ? { regenerationLevel } : {}),
    ...(deathConduitLevel > 0 ? { deathConduitLevel } : {}),
    ...(lifeConduitLevel > 0 ? { lifeConduitLevel } : {}),
    ...(flightLevel > 0 ? { flightLevel } : {}),
    ...(godCardTargetImmune ? { godCardTargetImmune } : {}),
    ...(chainImmuneElectric ? { chainImmuneElectric } : {}),
  };
};

/** Свойства Миниатюры: разбор текущих ключевых слов и имён способностей. */
export const unitProperties = (unit: Unit): UnitProperties => {
  const base =
    unit.properties && (unit.keywords?.length ?? 0) === 0 && (unit.abilities?.length ?? 0) === 0
      ? unit.properties
      : parseUnitProperties([
          ...(unit.keywords ?? []),
          ...(unit.abilities ?? []).map(ability => ability.name),
        ]);
  const markerBlockSources = new Set<AttackSource>();
  for (const ability of unit.abilities ?? []) {
    const text = `${ability.name} ${ability.text ?? ''}`.toUpperCase();
    if (!/НЕ ПОЛУЧАЕТ МАРКЕР/.test(text)) continue;
    if (/ФИЗИЧЕСК/.test(text)) markerBlockSources.add('physical');
    if (/БЛИЖН/.test(text)) markerBlockSources.add('melee');
    if (/ДИСТАНЦ/.test(text)) markerBlockSources.add('ranged');
    if (/ЭФИР/.test(text)) markerBlockSources.add('ether');
    if (/ОГН/.test(text)) markerBlockSources.add('fire');
    if (/ХОЛОД/.test(text)) markerBlockSources.add('cold');
    if (/ЭЛЕКТР/.test(text)) markerBlockSources.add('electric');
    if (/ЯД/.test(text)) markerBlockSources.add('poison');
    if (/МЕНТАЛЬ/.test(text)) markerBlockSources.add('mental');
  }
  const withMarkerBlocks: UnitProperties =
    markerBlockSources.size > 0
      ? {
          ...base,
          blocksAllMarkerSources: [...markerBlockSources],
        }
      : base;
  const hasMachine =
    unit.technique ||
    (unit.abilities ?? []).some(ability =>
      ability.name.toUpperCase().includes('МЕХАНИЗМ'),
    );
  if (!hasMachine) return withMarkerBlocks;
  return {
    ...withMarkerBlocks,
    ...(unit.technique ? { technique: true } : {}),
    immunities: withMarkerBlocks.immunities.includes('mental')
      ? withMarkerBlocks.immunities
      : [...withMarkerBlocks.immunities, 'mental'],
  };
};

/** Источники атаки: вид урона, вид боя и признак Эфирной Атаки. */
export const attackSources = (
  action: Pick<ActionTile, 'damageType' | 'ether'>,
  kind: 'melee' | 'ranged',
): AttackSource[] => {
  const sources: AttackSource[] = [action.damageType ?? 'physical', kind];
  if (action.ether) sources.push('ether');
  return sources;
};

/** Сумма Защит от подходящих источников. */
export const defenseBonusFromProperties = (
  properties: UnitProperties | undefined,
  sources: AttackSource[],
): number =>
  (properties?.defenses ?? [])
    .filter(defense => sources.includes(defense.source))
    .reduce((sum, defense) => sum + defense.level, 0);

/** Сумма Уязвимостей цели: сколько Кубиков Мастерства получает атакующий. */
export const vulnerabilityMasteryFromProperties = (
  properties: UnitProperties | undefined,
  sources: AttackSource[],
): number =>
  (properties?.vulnerabilities ?? [])
    .filter(vulnerability => sources.includes(vulnerability.source))
    .reduce((sum, vulnerability) => sum + vulnerability.level, 0);

/** Есть ли у цели Иммунитет к одному из источников атаки. */
export const isImmuneToSources = (
  properties: UnitProperties | undefined,
  sources: AttackSource[],
): boolean =>
  (properties?.immunities ?? []).some(source => sources.includes(source));

/** «Защита от Эфира»: блокирует все Маркеры Эффекта Эфирных Атак. */
export const blocksEtherMarkers = (
  properties: UnitProperties | undefined,
): boolean =>
  (properties?.defenses ?? []).some(
    defense => defense.source === 'ether' && defense.level > 0,
  );

/**
 * Маркер от Уязвимости при получении урона. Защита от того же источника
 * блокирует соответствующий Маркер.
 */
export const vulnerabilityMarker = (
  properties: UnitProperties | undefined,
  sources: AttackSource[],
): StateMarker | null => {
  if (!properties) return null;
  const blocked = new Set(
    properties.defenses
      .filter(defense => sources.includes(defense.source) && defense.blocksMarker)
      .map(defense => defense.blocksMarker),
  );
  const vulnerability = properties.vulnerabilities.find(
    item => sources.includes(item.source) && item.marker && !blocked.has(item.marker),
  );
  return vulnerability?.marker ?? null;
};

/** Блокирует ли Защита конкретный Маркер Состояния. */
export const isMarkerBlockedByDefense = (
  properties: UnitProperties | undefined,
  marker: StateMarker,
): boolean =>
  (properties?.defenses ?? []).some(defense => defense.blocksMarker === marker);

/** Блокирует ли карта конкретный Маркер от указанных источников атаки. */
export const isMarkerBlockedByAttack = (
  properties: UnitProperties | undefined,
  marker: StateMarker,
  sources: AttackSource[],
): boolean => {
  if (!properties) return false;
  if (isMarkerBlockedByDefense(properties, marker)) return true;
  if (marker === 'panic' && properties.immunities.includes('mental')) {
    return true;
  }
  if (
    properties.immunities.includes('physical') &&
    sources.includes('physical')
  ) {
    return true;
  }
  return (properties.blocksAllMarkerSources ?? []).some(source =>
    sources.includes(source),
  );
};

/** Краткое описание свойств для интерфейса и журнала. */
export const describeUnitProperties = (properties: UnitProperties): string[] => {
  const labels: Record<AttackSource, string> = {
    physical: 'физического урона',
    fire: 'огня',
    cold: 'холода',
    electric: 'электричества',
    poison: 'яда',
    mental: 'ментальных источников',
    ether: 'эфира',
    melee: 'ближнего боя',
    ranged: 'дистанционных атак',
  };
  return [
    ...properties.defenses.map(
      defense => `Защита от ${labels[defense.source]} — ур. ${defense.level}`,
    ),
    ...properties.vulnerabilities.map(
      vulnerability => `Уязвимость к ${labels[vulnerability.source]} — ур. ${vulnerability.level}`,
    ),
    ...properties.immunities.map(source => `Иммунитет к ${labels[source]}`),
    ...(properties.regenerationLevel
      ? [`Регенерация — ур. ${properties.regenerationLevel}`]
      : []),
    ...(properties.deathConduitLevel
      ? [`Проводник Смерти — ур. ${properties.deathConduitLevel}`]
      : []),
    ...(properties.lifeConduitLevel
      ? [`Проводник Жизни — ур. ${properties.lifeConduitLevel}`]
      : []),
    ...(properties.flightLevel
      ? [`Полёт — ур. ${properties.flightLevel}`]
      : []),
    ...(properties.godCardTargetImmune ? ['Любимец Богов'] : []),
    ...(properties.chainImmuneElectric
      ? ['Доспех Молнии: иммунитет к электрической цепи']
      : []),
  ];
};

/** Пустые свойства — удобно для тестов и юнитов без карточки. */
export const emptyUnitProperties = (): UnitProperties => ({
  defenses: [],
  vulnerabilities: [],
  immunities: [],
});

export type { AttackSource, UnitProperties };
