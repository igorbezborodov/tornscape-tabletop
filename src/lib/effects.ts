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

const normalizeKeyword = (keyword: string): string =>
  keyword
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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

/** Разбирает ключевые слова карты в Уязвимости, Защиты и Иммунитеты. */
export const parseUnitProperties = (keywords: string[] = []): UnitProperties => {
  const defenses: DamageDefense[] = [];
  const vulnerabilities: DamageVulnerability[] = [];
  const immunities: AttackSource[] = [];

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
    }
  }

  return { defenses, vulnerabilities, immunities };
};

/** Свойства Миниатюры: кэш из карточки или разбор ключевых слов. */
export const unitProperties = (unit: Unit): UnitProperties => {
  const base = unit.properties ?? parseUnitProperties(unit.keywords ?? []);
  if (!unit.technique) return base;
  return {
    ...base,
    technique: true,
    immunities: base.immunities.includes('mental')
      ? base.immunities
      : [...base.immunities, 'mental'],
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
  ];
};

/** Пустые свойства — удобно для тестов и юнитов без карточки. */
export const emptyUnitProperties = (): UnitProperties => ({
  defenses: [],
  vulnerabilities: [],
  immunities: [],
});

export type { AttackSource, UnitProperties };
