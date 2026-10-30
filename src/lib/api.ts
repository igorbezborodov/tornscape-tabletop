// Типизированный клиент для REST API бэкенда (server/index.ts).
// Фронтенд обращается к API напрямую: на сервере включён `cors()`,
// поэтому прокси в vite.config.ts не нужен.
//
// Структура ответов повторяет публичный каталог armybuilder.torn-world.com:
// домен → фракция → лидер → доступные юниты / заклинания / снаряжение.

import type { MiniSize } from '../types/game';
import type { AgentPriors } from './agentPriors';

export type DomainDto = {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  sortOrder: number;
  factionCount: number;
};

export type FactionDto = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  domainId: string | null;
  domainSlug: string | null;
  sortOrder: number;
  heroCount: number;
};

export type HeroSummaryDto = {
  id: string;
  slug: string;
  name: string;
  nameEn: string | null;
  points: number;
  imageUrl: string | null;
  cardImageUrl: string | null;
  cardBackImageUrl: string | null;
  factionId: string;
  factionSlug: string;
  factionName: string;
  domainSlug: string | null;
  unitCount: number;
  spellCount: number;
  equipmentCount: number;
};

export type UnitRequirementDto = {
  slug: string;
  name: string;
  limit: number;
  points: number | null;
  /** Порядок в списке у armybuilder (по возрастанию). */
  weight: number;
};

/** Плитка Действия с карты (атака, реакция или стандартное действие). */
export type UnitActionDto = {
  id: string;
  /** front | back — сторона карты. */
  source: string;
  row: number;
  sortOrder: number;
  name: string;
  /** meleeAttack | rangedAttack | reaction | action. */
  kind: string;
  timeCost: number | null;
  range: number | null;
  damage: number | null;
  /** physical | fire | cold | electric | poison | mental. */
  damageType: string | null;
  pool: { attack: number; mastery: number; agility: number };
  properties: string[];
  text: string | null;
};

export type UnitAbilityDto = {
  id: string;
  name: string;
  text: string;
  sortOrder: number;
};

/** Вторая карточка Составной миниатюры (например, Хвост Линдвурма). */
export type UnitSecondCardDto = UnitCardDto & {
  name: string;
  cardImageUrl: string | null;
  cardBackImageUrl: string | null;
  iconUrl: string | null;
};

/** Распознанные данные лицевой и оборотной стороны карты. */
export type UnitCardDto = {
  cardName: string | null;
  health: number | null;
  defenseDice: number | null;
  agilityDice: number | null;
  moveStep: number | null;
  moveRun: number | null;
  size: MiniSize | null;
  faith: string[];
  actions: UnitActionDto[];
  abilities: UnitAbilityDto[];
  keywords: string[];
  secondCard?: UnitSecondCardDto | null;
};

export type HeroUnitDto = UnitCardDto & {
  optionId: string;
  unitId: string;
  slug: string;
  name: string;
  points: number;
  limit: number;
  /** Порядок в списке выбора: armybuilder сортирует по weight по возрастанию. */
  weight: number;
  uniqKey: string | null;
  imageUrl: string | null;
  cardImageUrl: string | null;
  /** Обратная сторона двусторонней карты. */
  cardBackImageUrl: string | null;
  requires: UnitRequirementDto[];
};

export type HeroSpellDto = {
  optionId: string;
  spellId: string;
  slug: string;
  name: string;
  limit: number;
  /** Порядок в списке заклинаний (по возрастанию). */
  weight: number;
  domainSlug: string | null;
  imageUrl: string | null;
  /** Стоимость в Маркерах Веры: число, X или разбивка по доменам. */
  faithCost: number | string | Record<string, number> | null;
  rarity: string | null;
  /** Теги карты (ключевые слова, фракции, персонажи). */
  tags: string[];
  conditionText: string | null;
  effectText: string | null;
};

export type HeroEquipmentDto = {
  optionId: string;
  equipmentId: string;
  slug: string;
  name: string;
  points: number;
  limit: number;
  /** Порядок в списке снаряжения (по возрастанию). */
  weight: number;
  imageUrl: string | null;
  /** Ограничения носителя (Персонаж / имя персонажа). */
  tags: string[];
  effectText: string | null;
};

/** Привязанный юнит: открывается только после добавления родителя. */
export type HeroCompanionDto = UnitCardDto & {
  slug: string;
  name: string;
  /** Стоимость одной модели в очках. */
  points: number;
  parentSlug: string;
  parentName: string;
  /** weight родителя — спутник выводится сразу под ним. */
  parentWeight: number;
  limit: number;
  /** Собственный weight спутника (порядок среди «детей» родителя). */
  weight: number;
  imageUrl: string | null;
  cardImageUrl: string | null;
  cardBackImageUrl: string | null;
};

/** Лидер в полной карточке: каталожные поля + распознанная карта. */
export type HeroDetailHeroDto = HeroSummaryDto & UnitCardDto;

export type HeroDetailDto = {
  hero: HeroDetailHeroDto;
  units: HeroUnitDto[];
  companions: HeroCompanionDto[];
  spells: HeroSpellDto[];
  equipment: HeroEquipmentDto[];
};

export type RosterFormatDto = {
  id: string;
  points: number;
  isDefault: boolean;
};

export type CatalogSummaryDto = {
  domains: number;
  factions: number;
  heroes: number;
  units: number;
  spells: number;
  equipment: number;
  formats: RosterFormatDto[];
};

/** Публичный JSON отряда, полученный с официального armybuilder. */
export type OfficialRosterItem = {
  tech_name: string;
  quantity: number;
  point_cost?: number;
  uniq_key?: string | null;
  available_units?: OfficialRosterItem[];
};

export type OfficialRosterDto = {
  code: string;
  roster: {
    name: string;
    points_overall: number | null;
    structure: {
      max_points: number;
      point_cost: number;
      domain: { tech_name: string } | null;
      faction: { tech_name: string } | null;
      hero: { tech_name: string } | null;
      units: OfficialRosterItem[];
      spells: OfficialRosterItem[];
      equipment: OfficialRosterItem[];
    };
  };
};

/**
 * Базовый адрес API. Переопределяется через `VITE_API_URL`
 * (например, при деплое бэкенда на другой домен).
 */
export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');

/**
 * Человеко-читаемая причина сетевой ошибки: помогает отличить
 * «бэкенд не запущен» от ошибки самого API.
 */
const describeNetworkError = (path: string): string => {
  const hint = API_BASE_URL.includes('localhost')
    ? ' Проверьте, что бэкенд запущен (npm run dev:back, порт 3001).'
    : ` Проверьте, что API доступен по адресу ${API_BASE_URL}.`;
  return `Не удалось получить данные (${path}).${hint}`;
};

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(describeNetworkError(path));
  }

  if (!response.ok) {
    let serverMessage: string | null = null;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === 'string' && body.error.trim()) {
        serverMessage = body.error;
      }
    } catch {
      // Тело ошибки не обязательно JSON — ниже покажем статус запроса.
    }
    throw new Error(
      serverMessage ??
        `API вернул ошибку ${response.status} при запросе ${path}.`,
    );
  }

  return (await response.json()) as T;
}

export const fetchDomains = (signal?: AbortSignal): Promise<DomainDto[]> =>
  request<DomainDto[]>('/api/domains', signal);

export const fetchFactions = (domainSlug?: string, signal?: AbortSignal): Promise<FactionDto[]> =>
  request<FactionDto[]>(
    domainSlug ? `/api/factions?domainSlug=${encodeURIComponent(domainSlug)}` : '/api/factions',
    signal,
  );

export const fetchHeroes = (factionSlug?: string, signal?: AbortSignal): Promise<HeroSummaryDto[]> =>
  request<HeroSummaryDto[]>(
    factionSlug ? `/api/heroes?factionSlug=${encodeURIComponent(factionSlug)}` : '/api/heroes',
    signal,
  );

export const fetchHeroDetail = (heroSlug: string, signal?: AbortSignal): Promise<HeroDetailDto> =>
  request<HeroDetailDto>(`/api/heroes/${encodeURIComponent(heroSlug)}`, signal);

export const fetchFormats = (signal?: AbortSignal): Promise<RosterFormatDto[]> =>
  request<RosterFormatDto[]>('/api/formats', signal);

export const fetchAgentPriors = (signal?: AbortSignal): Promise<AgentPriors> =>
  request<AgentPriors>('/api/agent-priors', signal);

export const fetchCatalogSummary = (signal?: AbortSignal): Promise<CatalogSummaryDto> =>
  request<CatalogSummaryDto>('/api/catalog', signal);

export const fetchOfficialRoster = (
  code: string,
  signal?: AbortSignal,
): Promise<OfficialRosterDto> =>
  request<OfficialRosterDto>(
    `/api/roster-code/${encodeURIComponent(code)}`,
    signal,
  );
