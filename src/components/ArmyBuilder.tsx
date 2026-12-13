import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  API_BASE_URL,
  fetchDomains,
  fetchFactions,
  fetchFormats,
  fetchHeroDetail,
  fetchHeroes,
  fetchAgentPriors,
  fetchOfficialRoster,
  type DomainDto,
  type FactionDto,
  type HeroCompanionDto,
  type HeroDetailDto,
  type HeroSummaryDto,
  type HeroUnitDto,
  type RosterFormatDto,
} from '../lib/api';
import {
  addCompanion,
  addEquipment,
  addSpell,
  addUnit,
  assignEquipmentBearer,
  canAddCompanion,
  canAddEquipment,
  canAddSpell,
  canAddUnit,
  companionLimitFor,
  companionQuantityOf,
  createEmptySelection,
  eligibleBearersFor,
  equipmentBearersOf,
  expandUnitsForBattle,
  equipmentQuantityOf,
  hasLinkedUnitRule,
  quantityOf,
  removeCompanion,
  removeEquipment,
  removeSpell,
  removeUnit,
  removeUnitAll,
  rosterReadyForStart,
  selectionPoints,
  selectionProblems,
  selectionSpellCount,
  selectionUnitCount,
  spellQuantityOf,
  spellSlotsLeft,
  SPELLS_PER_ROSTER,
  uniqConflictFor,
  type RosterCompanionOption,
  type RosterHeroCard,
  type RosterSelection,
  type RosterUnitOption,
} from '../lib/rosterRules';
import { useGameStore } from '../store/gameStore';
import {
  useAgentConfigStore,
  type RosterMode,
} from '../agent/configStore';
import { autoBuildRoster, type AutoRosterCatalog } from '../lib/autoRoster';
import { importOfficialRoster } from '../lib/rosterImport';
import { drawScenario } from '../lib/scenarioDraw';
import { SCENARIO_LIST, scenarioById, type ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';
import type { DomainSlug, PlayerId } from '../types/game';
import OptionCardModal, { type OptionCardData } from './OptionCardModal';
import UnitCardModal from './UnitCardModal';

export type { PlayerId };

const FIELD_OPTIONS: Array<{
  id: HazardTerrainChoice;
  label: string;
  imageUrl?: string;
}> = [
  { id: 'none', label: 'Без Опасного Ландшафта' },
  { id: 'flame', label: 'Пламенная Земля', imageUrl: '/terrain/flame.png' },
  { id: 'swamp', label: 'Губительная Топь', imageUrl: '/terrain/swamp.png' },
  { id: 'quicksand', label: 'Зыбучие Пески', imageUrl: '/terrain/quicksand.png' },
];

/** Ростеры обоих игроков: у каждого свой домен, фракция, лидер и набор юнитов. */
export type RosterMap = Record<PlayerId, RosterSelection>;

export const DEFAULT_FORMAT_POINTS = 200;

const PLAYER_META: Record<PlayerId, { title: string; side: string; accent: string }> = {
  player1: { title: 'Игрок 1', side: 'Синие', accent: '#4a6a8a' },
  player2: { title: 'Игрок 2', side: 'Красные', accent: '#8a4a4a' },
};

// История действует до перезагрузки приложения, включая следующую партию.
let recentAutoHeroes: string[] = [];
const rememberAutoHero = (slug: string | null, history = recentAutoHeroes) =>
  slug ? [slug, ...history.filter(previous => previous !== slug)].slice(0, 3) : history;

const AUTO_ROSTER_CATALOG: AutoRosterCatalog = {
  listDomains: () => fetchDomains(),
  listFactions: domainSlug => fetchFactions(domainSlug),
  listHeroes: factionSlug => fetchHeroes(factionSlug),
  loadHero: heroSlug => fetchHeroDetail(heroSlug),
};

const createEmptyRosters = (formatPoints: number): RosterMap => ({
  player1: createEmptySelection(formatPoints),
  player2: createEmptySelection(formatPoints),
});

const panelStyle = {
  background: '#2a3a4d',
  padding: 16,
  borderRadius: 8,
} as const;

const selectStyle = {
  padding: 9,
  fontSize: 15,
  width: '100%',
  background: '#3a4a5d',
  color: '#fff',
  border: 'none',
  borderRadius: 4,
} as const;

const smallButtonStyle = {
  padding: '4px 10px',
  fontSize: 13,
  cursor: 'pointer',
  background: 'transparent',
  color: '#fff',
  border: '1px solid #55708a',
  borderRadius: 6,
} as const;

/** Название юнита, оформленное как ссылка на его карточку. */
const unitNameButtonStyle = {
  padding: 0,
  border: 'none',
  background: 'transparent',
  color: '#fff',
  font: 'inherit',
  cursor: 'pointer',
  textDecoration: 'underline dotted',
  textUnderlineOffset: 3,
} as const;

type ArmyBuilderProps = {
  /** Вызывается после того, как партия инициализирована в gameStore. */
  onStart: (rosters: RosterMap) => void;
  /** Позволяет вернуться к сборке, не теряя уже выбранных юнитов. */
  initialRosters?: RosterMap;
  /** Сценарий, выбранный до начала партии. */
  initialScenario?: ScenarioId;
  /** Опасный ландшафт, выбранный в сетевом лобби. */
  initialHazard?: HazardTerrainChoice;
  /** Сетевой режим: собирается ростер только этой стороны. */
  singlePlayer?: PlayerId;
  /** Ростер стороны уже отправлен на сервер. */
  networkReady?: boolean;
  /** Сервер начал партию. */
  networkStarting?: boolean;
  /** Отправить ростер в сетевое лобби вместо запуска локальной партии. */
  onNetworkReady?: (
    selection: RosterSelection,
    scenario: ScenarioId,
    hazard: HazardTerrainChoice,
  ) => void;
};

/**
 * Строка каталога подбора: обычный юнит лидера либо спутник, который
 * выводится сразу под своим родителем — как в разметке armybuilder.
 */
type CatalogRow =
  | { kind: 'unit'; unit: HeroUnitDto }
  | { kind: 'companion'; companion: HeroCompanionDto };

/** Что показать в модальной карточке: юнит лидера или спутник. */
type PreviewTarget = {
  /** Приведённое к RosterUnitOption описание — его ожидает UnitCardModal. */
  unit: RosterUnitOption;
  quantity: number;
  canAdd: boolean;
  blockedReason: string | null;
  add: () => void;
};

const ArmyBuilder = ({
  onStart,
  initialRosters,
  initialScenario,
  initialHazard,
  singlePlayer,
  networkReady = false,
  networkStarting = false,
  onNetworkReady,
}: ArmyBuilderProps) => {
  const [internalActivePlayer, setInternalActivePlayer] =
    useState<PlayerId>('player1');
  const activePlayer = singlePlayer ?? internalActivePlayer;
  const [scenario, setScenario] = useState<ScenarioId>(
    () => initialScenario ?? useGameStore.getState().scenario,
  );
  const [drawnCard, setDrawnCard] = useState<string | null>(null);
  const [hazardField, setHazardField] = useState<HazardTerrainChoice>(
    () => initialHazard ?? 'none',
  );
  const [formats, setFormats] = useState<RosterFormatDto[]>([]);
  const [domains, setDomains] = useState<DomainDto[]>([]);
  const [factions, setFactions] = useState<FactionDto[]>([]);
  const [heroes, setHeroes] = useState<HeroSummaryDto[]>([]);
  const [heroDetail, setHeroDetail] = useState<HeroDetailDto | null>(null);
  const [search, setSearch] = useState('');
  /** Лидер, чья карточка открыта поверх выбора лидера. */
  const [previewHeroSlug, setPreviewHeroSlug] = useState<string | null>(null);
  const [previewHeroDetail, setPreviewHeroDetail] =
    useState<HeroDetailDto | null>(null);
  /** Юнит, чья полная карточка открыта поверх каталога. */
  const [previewUnitSlug, setPreviewUnitSlug] = useState<string | null>(null);
  /** Слаг заклинания, чья карточка открыта. */
  const [previewSpellSlug, setPreviewSpellSlug] = useState<string | null>(null);
  /** Слаг снаряжения, чья карточка открыта. */
  const [previewEquipmentSlug, setPreviewEquipmentSlug] = useState<string | null>(null);

  const [rosters, setRosters] = useState<RosterMap>(
    () => initialRosters ?? createEmptyRosters(DEFAULT_FORMAT_POINTS),
  );

  const startGameWithRosters = useGameStore(state => state.startGameWithRosters);
  const controllers = useAgentConfigStore(state => state.controllers);
  const setBot = useAgentConfigStore(state => state.setBot);
  const setSeed = useAgentConfigStore(state => state.setSeed);
  const setDifficulty = useAgentConfigStore(state => state.setDifficulty);
  const setProfile = useAgentConfigStore(state => state.setProfile);
  const rosterModes = useAgentConfigStore(state => state.rosterModes);
  const setRosterMode = useAgentConfigStore(state => state.setRosterMode);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoReport, setAutoReport] = useState<{
    explanation: string[];
    problems: string[];
  } | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [importCode, setImportCode] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<{
    name: string;
    problems: string[];
    unmapped: string[];
    spellsAdded: number;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Кнопка «наверх» появляется, когда каталог прокручен вниз.
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 300);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const selection = rosters[activePlayer];

  // Признак загрузки карточки лидера вычисляется из уже загруженных данных:
  // так эффект не вызывает setState синхронно.
  const detailLoading =
    selection.heroSlug !== null && heroDetail?.hero.slug !== selection.heroSlug;

  // Справочники ниже зависят от выбора, поэтому при его смене очищаем их
  // прямо в обработчиках, а не внутри эффекта.
  const resetDependentLists = () => {
    setFactions([]);
    setHeroes([]);
    setHeroDetail(null);
    setPreviewHeroSlug(null);
    setPreviewUnitSlug(null);
    setPreviewSpellSlug(null);
    setPreviewEquipmentSlug(null);
  };

  const changePlayer = (player: PlayerId) => {
    if (singlePlayer || player === activePlayer) return;
    resetDependentLists();
    setSearch('');
    setInternalActivePlayer(player);
  };

  const patchSelection = useCallback(
    (updater: (current: RosterSelection) => RosterSelection) => {
      setRosters(previous => ({ ...previous, [activePlayer]: updater(previous[activePlayer]) }));
    },
    [activePlayer],
  );

  // Форматы, домены и фракции домена — первичная загрузка справочников.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const [formatList, domainList] = await Promise.all([
          fetchFormats(controller.signal),
          fetchDomains(controller.signal),
        ]);

        if (cancelled) return;

        setFormats(formatList);
        setDomains(domainList);
      } catch (loadError) {
        if (cancelled) return;
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return;
        setError(loadError instanceof Error ? loadError.message : 'Неизвестная ошибка загрузки.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  // Фракции выбранного домена активного игрока.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    if (!selection.domainSlug) {
      return () => {
        controller.abort();
      };
    }

    fetchFactions(selection.domainSlug, controller.signal)
      .then(list => {
        if (!cancelled) setFactions(list);
      })
      .catch(loadError => {
        if (cancelled) return;
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return;
        setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить фракции.');
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selection.domainSlug, reloadKey]);

  // Лидеры выбранной фракции.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    if (!selection.factionSlug) {
      return () => {
        controller.abort();
      };
    }

    fetchHeroes(selection.factionSlug, controller.signal)
      .then(list => {
        if (!cancelled) setHeroes(list);
      })
      .catch(loadError => {
        if (cancelled) return;
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return;
        setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить лидеров.');
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selection.factionSlug, reloadKey]);

  // Карточка выбранного лидера: юниты, заклинания, снаряжение.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    if (!selection.heroSlug) {
      return () => {
        controller.abort();
      };
    }

    fetchHeroDetail(selection.heroSlug, controller.signal)
      .then(detail => {
        if (cancelled) return;
        setHeroDetail(detail);
        const heroCard: RosterHeroCard = {
          cardName: detail.hero.cardName,
          health: detail.hero.health,
          defenseDice: detail.hero.defenseDice,
          agilityDice: detail.hero.agilityDice,
          moveStep: detail.hero.moveStep,
          moveRun: detail.hero.moveRun,
          size: detail.hero.size,
          faith: detail.hero.faith,
          actions: detail.hero.actions,
          abilities: detail.hero.abilities,
          keywords: detail.hero.keywords,
        };
        patchSelection(current =>
          current.heroSlug === detail.hero.slug
            ? {
                ...current,
                heroCard,
                heroImageUrl: detail.hero.imageUrl ?? current.heroImageUrl,
                heroCardImageUrl: detail.hero.cardImageUrl ?? current.heroCardImageUrl,
                heroCardBackImageUrl:
                  detail.hero.cardBackImageUrl ?? current.heroCardBackImageUrl,
              }
            : current,
        );
      })
      .catch(loadError => {
        if (cancelled) return;
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return;
        setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить лидера.');
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selection.heroSlug, reloadKey, patchSelection]);

  // Полная карточка лидера: для выбранного лидера данные уже загружены,
  // для остальных подгружаем детали при открытии карточки.
  useEffect(() => {
    if (!previewHeroSlug) return;
    if (heroDetail?.hero.slug === previewHeroSlug) return;
    const controller = new AbortController();
    let cancelled = false;
    fetchHeroDetail(previewHeroSlug, controller.signal)
      .then(detail => {
        if (cancelled) return;
        setPreviewHeroDetail(detail);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        if (
          loadError instanceof DOMException &&
          loadError.name === 'AbortError'
        ) {
          return;
        }
        setPreviewHeroDetail(null);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [previewHeroSlug, heroDetail, reloadKey]);

  const domainName = (slug: string | null) =>
    domains.find(domain => domain.slug === slug)?.name ?? slug ?? '';

  const formatPoints = selection.formatPoints;

  const applyFormat = (points: number) => {
    setRosters(previous => {
      const next = { ...previous };

      for (const player of ['player1', 'player2'] as const) {
        next[player] = { ...previous[player], formatPoints: points };
      }

      return next;
    });
  };

  const selectDomain = (slug: string) => {
    patchSelection(current => ({
      ...createEmptySelection(current.formatPoints),
      domainSlug: slug || null,
      domainName: slug ? domainName(slug) : null,
    }));
    setFactions([]);
    setHeroes([]);
    setHeroDetail(null);
    setPreviewHeroSlug(null);
    setPreviewUnitSlug(null);
    setPreviewSpellSlug(null);
    setPreviewEquipmentSlug(null);
  };

  const selectFaction = (slug: string) => {
    patchSelection(current => ({
      ...current,
      factionSlug: slug || null,
      factionName: factions.find(faction => faction.slug === slug)?.name ?? null,
      heroSlug: null,
      heroName: null,
      heroPoints: 0,
      heroImageUrl: null,
      heroCardImageUrl: null,
      heroCardBackImageUrl: null,
      heroCard: null,
      units: [],
      // Спутники привязаны к юнитам прошлого лидера — сбрасываем вместе с ними.
      companions: [],
      spells: [],
      equipment: [],
    }));
    setHeroes([]);
    setHeroDetail(null);
    setPreviewHeroSlug(null);
    setPreviewUnitSlug(null);
    setPreviewSpellSlug(null);
    setPreviewEquipmentSlug(null);
  };

  const selectHero = (slug: string) => {
    // Повторный клик по уже выбранному лидеру не должен обнулять ростер.
    if ((slug || null) === selection.heroSlug) return;

    const hero = heroes.find(item => item.slug === slug);

    patchSelection(current => ({
      ...current,
      heroSlug: slug || null,
      heroName: hero?.name ?? null,
      heroPoints: hero?.points ?? 0,
      heroImageUrl: hero?.imageUrl ?? null,
      heroCardImageUrl: hero?.cardImageUrl ?? null,
      heroCardBackImageUrl: hero?.cardBackImageUrl ?? null,
      heroCard: null,
      // У каждого лидера свой набор юнитов, спутников, заклинаний и
      // снаряжения, поэтому при смене лидера ростер начинается заново.
      units: [],
      companions: [],
      spells: [],
      equipment: [],
    }));
    // Карточки юнитов, заклинаний и снаряжения прошлого лидера не должны
    // висеть поверх нового каталога.
    setPreviewUnitSlug(null);
    setPreviewSpellSlug(null);
    setPreviewEquipmentSlug(null);
  };

  // Порядок как на armybuilder: API отдаёт юнитов уже отсортированными по
  // weight, поэтому здесь только фильтр по поиску.
  const availableUnits = useMemo(() => {
    if (!heroDetail) return [];
    const query = search.trim().toLowerCase();
    if (!query) return heroDetail.units;

    return heroDetail.units.filter(unit => {
      const haystack = [
        unit.name,
        ...(unit.keywords ?? []),
        ...(unit.abilities ?? []).map(ability => ability.name),
        ...(unit.actions ?? []).map(action => action.name),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [heroDetail, search]);

  // Спутники видны всегда — даже пока родителя нет в ростере: на armybuilder
  // они стоят сразу под родителем и лишь помечены как недоступные. Добавить
  // их можно только после покупки родителя (это проверяет canAddCompanion).
  const availableCompanions = useMemo<RosterCompanionOption[]>(() => {
    if (!heroDetail) return [];
    const query = search.trim().toLowerCase();

    return heroDetail.companions.filter(companion =>
      query ? companion.name.toLowerCase().includes(query) : true,
    );
  }, [heroDetail, search]);

  /**
   * Единый список каталога: каждый юнит и сразу за ним его спутники.
   * Так повторяется разметка armybuilder, где вложенные юниты выводятся
   * внутри списка, а не отдельной секцией.
   */
  const catalogRows = useMemo<CatalogRow[]>(() => {
    const companionsByParent = new Map<string, RosterCompanionOption[]>();

    for (const companion of availableCompanions) {
      const list = companionsByParent.get(companion.parentSlug) ?? [];
      list.push(companion);
      companionsByParent.set(companion.parentSlug, list);
    }

    for (const list of companionsByParent.values()) {
      list.sort((a, b) => a.weight - b.weight || a.name.localeCompare(b.name, 'ru'));
    }

    const rows: CatalogRow[] = [];
    const parentsShown = new Set<string>();

    for (const unit of availableUnits) {
      rows.push({ kind: 'unit', unit });
      parentsShown.add(unit.slug);

      for (const companion of companionsByParent.get(unit.slug) ?? []) {
        rows.push({ kind: 'companion', companion });
      }
    }

    // Поиск по имени спутника: родитель мог не попасть в фильтр, но сам
    // спутник всё равно нужно показать — иначе его не найти.
    for (const companion of availableCompanions) {
      if (parentsShown.has(companion.parentSlug)) continue;
      rows.push({ kind: 'companion', companion });
    }

    return rows;
  }, [availableUnits, availableCompanions]);

  const canStart = singlePlayer
    ? rosterReadyForStart(rosters[singlePlayer], rosterModes[singlePlayer])
    : rosterReadyForStart(rosters.player1, rosterModes.player1) &&
      rosterReadyForStart(rosters.player2, rosterModes.player2);

  const rosterPoints = selectionPoints(selection);
  const problems = selectionProblems(selection);

  // Карточку ищем в полном списке лидера, а не в отфильтрованном: смена
  // поискового запроса не должна закрывать открытую карточку. Спутник
  // открывается той же карточкой — она принимает любые юнит-подобные данные.
  const previewTarget: PreviewTarget | null = (() => {
    if (!previewUnitSlug || !heroDetail) return null;

    const unit = heroDetail.units.find(item => item.slug === previewUnitSlug);
    if (unit) {
      const verdict = canAddUnit(selection, unit);

      return {
        unit,
        quantity: quantityOf(selection, unit.slug),
        canAdd: verdict.allowed,
        blockedReason: verdict.reason,
        add: () => patchSelection(current => addUnit(current, unit)),
      };
    }

    const companion = heroDetail.companions.find(item => item.slug === previewUnitSlug);
    if (!companion) return null;

    const verdict = canAddCompanion(selection, companion);

    return {
      // Спутник описывается теми же полями, а «требование» — это его родитель.
      unit: {
        ...companion,
        optionId: `companion:${companion.slug}`,
        unitId: companion.slug,
        uniqKey: null,
        requires: [
          {
            slug: companion.parentSlug,
            name: companion.parentName,
            limit: companion.limit,
            points: null,
            weight: companion.parentWeight,
          },
        ],
      },
      quantity: companionQuantityOf(selection, companion.slug),
      canAdd: verdict.allowed,
      blockedReason: verdict.reason,
      add: () => patchSelection(current => addCompanion(current, companion)),
    };
  })();

  // Карточка лидера в том же формате, что и у юнитов. До загрузки деталей
  // показываем обложку из списка лидеров, затем дополняем параметрами карты.
  const previewHeroCard: RosterUnitOption | null = (() => {
    if (!previewHeroSlug) return null;
    const summary = heroes.find(hero => hero.slug === previewHeroSlug);
    if (!summary) return null;
    const detail =
      heroDetail?.hero.slug === previewHeroSlug
        ? heroDetail.hero
        : previewHeroDetail?.hero.slug === previewHeroSlug
          ? previewHeroDetail.hero
          : null;
    return {
      optionId: `hero:${summary.slug}`,
      unitId: summary.slug,
      slug: summary.slug,
      name: summary.name,
      points: summary.points,
      limit: 1,
      weight: 0,
      uniqKey: null,
      imageUrl: summary.imageUrl,
      cardImageUrl: detail?.cardImageUrl ?? summary.cardImageUrl,
      cardBackImageUrl:
        detail?.cardBackImageUrl ?? summary.cardBackImageUrl,
      cardName: detail?.cardName ?? null,
      health: detail?.health ?? null,
      defenseDice: detail?.defenseDice ?? null,
      agilityDice: detail?.agilityDice ?? null,
      moveStep: detail?.moveStep ?? null,
      moveRun: detail?.moveRun ?? null,
      size: detail?.size ?? null,
      faith: detail?.faith ?? [],
      actions: detail?.actions ?? [],
      abilities: detail?.abilities ?? [],
      keywords: detail?.keywords ?? [],
      secondCard: detail?.secondCard ?? null,
      requires: [],
    };
  })();

  // Карточки заклинаний и снаряжения односторонние: armybuilder публикует для
  // них единственное изображение и не отдаёт текст правил. Данные берём из
  // полного списка лидера, чтобы смена поиска не закрывала открытую карточку.
  const previewSpellCard: OptionCardData | null = (() => {
    if (!previewSpellSlug || !heroDetail) return null;

    const spell = heroDetail.spells.find(item => item.slug === previewSpellSlug);
    if (!spell) return null;

    return {
      slug: spell.slug,
      name: spell.name,
      // Заклинания в armybuilder бесплатны — стоимость не показываем.
      points: null,
      limit: spell.limit,
      imageUrl: spell.imageUrl,
      domainName: spell.domainSlug ? domainName(spell.domainSlug) : null,
      faithCost: spell.faithCost,
      rarity: spell.rarity,
      tags: spell.tags,
      conditionText: spell.conditionText,
      effectText: spell.effectText,
    };
  })();

  const previewEquipmentCard: OptionCardData | null = (() => {
    if (!previewEquipmentSlug || !heroDetail) return null;

    const item = heroDetail.equipment.find(entry => entry.slug === previewEquipmentSlug);
    if (!item) return null;

    return {
      slug: item.slug,
      name: item.name,
      points: item.points,
      limit: item.limit,
      imageUrl: item.imageUrl,
      tags: item.tags,
      effectText: item.effectText,
    };
  })();

  const randomizeScenarioAndField = () => {
    setDrawnCard(null);
    const scenarioEntry =
      SCENARIO_LIST[Math.floor(Math.random() * SCENARIO_LIST.length)];
    const fieldEntry =
      FIELD_OPTIONS[Math.floor(Math.random() * FIELD_OPTIONS.length)];
    if (scenarioEntry) setScenario(scenarioEntry.id);
    if (fieldEntry) setHazardField(fieldEntry.id);
  };

  const rosterPreferences = (player: PlayerId, mode: RosterMode, history = recentAutoHeroes) => {
    const controller = controllers[player];
    const preferences = controller.kind === 'bot'
      ? { profile: controller.profile, seed: controller.seed }
      : {};
    return mode === 'auto'
      ? { ...preferences, seed: preferences.seed ?? 1, recentHeroSlugs: history }
      : preferences;
  };

  const runAutoRoster = async (mode: 'fill' | 'auto') => {
    if (autoLoading) return;
    setAutoLoading(true);
    setAutoError(null);
    setAutoReport(null);
    try {
      const priors = await fetchAgentPriors().catch(() => undefined);
      const result = await autoBuildRoster({
        mode,
        formatPoints: selection.formatPoints,
        catalog: AUTO_ROSTER_CATALOG,
        ...rosterPreferences(activePlayer, mode),
        base: mode === 'fill' ? selection : undefined,
        scenario,
        hazard: hazardField,
        priors,
      });
      if (result.problems.length === 0) {
        if (mode === 'auto') recentAutoHeroes = rememberAutoHero(result.selection.heroSlug);
        setRosters(previous =>
          previous[activePlayer] === selection
            ? { ...previous, [activePlayer]: result.selection }
            : previous,
        );
      }
      setAutoReport({
        explanation: result.explanation,
        problems: result.problems,
      });
    } catch (error) {
      setAutoError(
        error instanceof Error ? error.message : 'Не удалось собрать ростер.',
      );
    } finally {
      setAutoLoading(false);
    }
  };

  const importByCode = async () => {
    const code = importCode.trim();
    if (!code || importing) return;
    setImporting(true);
    setImportError(null);
    setImportReport(null);
    try {
      const official = await fetchOfficialRoster(code);
      const result = await importOfficialRoster(official, AUTO_ROSTER_CATALOG);
      setRosters(previous => ({
        ...previous,
        [activePlayer]: result.selection,
      }));
      resetDependentLists();
      setImportReport({
        name: result.name,
        problems: result.problems,
        unmapped: result.unmapped,
        spellsAdded: result.spellsAdded,
      });
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : 'Не удалось загрузить отряд по коду.',
      );
    } finally {
      setImporting(false);
    }
  };

  const startGame = async () => {
    if (!canStart || autoLoading || starting) return;
    setStarting(true);
    setStartError(null);

    const godCards = (selection: RosterSelection) =>
      selection.spells.flatMap(spell =>
        Array.from({ length: spell.quantity }, () => ({
          slug: spell.slug,
          name: spell.name,
          faithCost: spell.faithCost ?? null,
          domains: spell.domainSlug ? [spell.domainSlug as DomainSlug] : [],
          tags: spell.tags ?? [],
          conditionText: spell.conditionText ?? null,
          effectText: spell.effectText ?? null,
          imageUrl: spell.imageUrl ?? null,
        })),
      );

    try {
      const priors = await fetchAgentPriors().catch(() => undefined);
      if (singlePlayer) {
        let finalSelection = rosters[singlePlayer];
        const mode = rosterModes[singlePlayer];
        if (mode !== 'manual') {
          const result = await autoBuildRoster({
            mode,
            formatPoints: finalSelection.formatPoints,
            catalog: AUTO_ROSTER_CATALOG,
            ...rosterPreferences(singlePlayer, mode),
            base: mode === 'fill' ? finalSelection : undefined,
            scenario,
            hazard: hazardField,
            priors,
          });
          if (result.problems.length > 0) {
            throw new Error(
              `Ростер не собран: ${result.problems.join(' ')}`,
            );
          }
          finalSelection = result.selection;
        }
        const problems = selectionProblems(finalSelection);
        if (
          problems.length > 0 ||
          !rosterReadyForStart(finalSelection, 'manual')
        ) {
          throw new Error(
            problems.slice(0, 4).join(' ') ||
              'Выберите лидера и хотя бы одного юнита в пределах бюджета.',
          );
        }
        if (!onNetworkReady) {
          throw new Error('Сетевое лобби недоступно.');
        }
        setRosters(previous => ({
          ...previous,
          [singlePlayer]: finalSelection,
        }));
        onNetworkReady(finalSelection, scenario, hazardField);
        if (mode === 'auto') recentAutoHeroes = rememberAutoHero(finalSelection.heroSlug);
        return;
      }
      let history = recentAutoHeroes;
      const finalRosters: RosterMap = { ...rosters };
      for (const player of ['player1', 'player2'] as const) {
        const mode = rosterModes[player];
        if (mode === 'manual') continue;
        const base = rosters[player];
        const result = await autoBuildRoster({
          mode,
          formatPoints: base.formatPoints,
          catalog: AUTO_ROSTER_CATALOG,
          ...rosterPreferences(player, mode, history),
          base: mode === 'fill' ? base : undefined,
          scenario,
          hazard: hazardField,
          priors,
        });
        if (result.problems.length > 0) {
          throw new Error(
            `Ростер ${PLAYER_META[player].title} не собран: ${result.problems.join(' ')}`,
          );
        }
        finalRosters[player] = result.selection;
        if (mode === 'auto') history = rememberAutoHero(result.selection.heroSlug, history);
      }

      setRosters(finalRosters);
      startGameWithRosters(
        expandUnitsForBattle(finalRosters.player1),
        expandUnitsForBattle(finalRosters.player2),
        {
          scenario,
          hazard: hazardField,
          godCards: {
            player1: godCards(finalRosters.player1),
            player2: godCards(finalRosters.player2),
          },
        },
      );
      onStart(finalRosters);
      recentAutoHeroes = history;
    } catch (error) {
      setStartError(
        error instanceof Error ? error.message : 'Не удалось начать партию.',
      );
    } finally {
      setStarting(false);
    }
  };

  const renderPlayerTabs = () => {
    if (singlePlayer) {
      const meta = PLAYER_META[singlePlayer];
      return (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 12,
            padding: '10px 14px',
            borderRadius: 8,
            border: `1px solid ${meta.accent}`,
            background: meta.accent,
            fontWeight: 'bold',
          }}
        >
          <span>Ваш ростер · {meta.title} ({meta.side})</span>
          <span style={{ fontWeight: 'normal', opacity: 0.85 }}>
            {selectionPoints(rosters[singlePlayer])} очк.
          </span>
        </div>
      );
    }
    return (
    <div style={{ display: 'flex', gap: 8 }}>
      {(['player1', 'player2'] as const).map(player => {
        const meta = PLAYER_META[player];
        const isActive = player === activePlayer;
        const points = selectionPoints(rosters[player]);

        return (
          <button
            key={player}
            onClick={() => changePlayer(player)}
            style={{
              flex: 1,
              padding: '10px 14px',
              fontSize: 15,
              cursor: 'pointer',
              borderRadius: 8,
              border: `1px solid ${isActive ? meta.accent : '#3a4a5d'}`,
              background: isActive ? meta.accent : '#1a2634',
              color: '#fff',
              fontWeight: isActive ? 'bold' : 'normal',
            }}
          >
            {meta.title} · {points} / {rosters[player].formatPoints} очк.
          </button>
        );
      })}
    </div>
    );
  };

  const renderHeroPicker = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {heroes.length === 0 && <div style={{ opacity: 0.6, fontSize: 14 }}>Выберите фракцию.</div>}

      {heroes.map(hero => {
        const isActive = hero.slug === selection.heroSlug;

        return (
          <div
            key={hero.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: 10,
              borderRadius: 8,
              border: `1px solid ${isActive ? '#c9a227' : '#3a4a5d'}`,
              background: isActive ? '#4a3f1f' : '#3a4a5d',
              color: '#fff',
            }}
          >
            <button
              type="button"
              onClick={() => setPreviewHeroSlug(hero.slug)}
              title={`Открыть карточку: ${hero.name}`}
              aria-label={`Открыть карточку: ${hero.name}`}
              style={{
                flexShrink: 0,
                padding: 0,
                width: 44,
                height: 44,
                border: '1px solid #55708a',
                borderRadius: 6,
                background: '#1a2634',
                cursor: 'pointer',
                overflow: 'hidden',
              }}
            >
              {hero.imageUrl ? (
                <img
                  src={hero.imageUrl}
                  alt={hero.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <span style={{ fontSize: 10, opacity: 0.7 }}>карта</span>
              )}
            </button>

            <span style={{ flex: 1, minWidth: 0 }}>
              <button
                type="button"
                onClick={() => setPreviewHeroSlug(hero.slug)}
                style={unitNameButtonStyle}
              >
                {hero.name}
              </button>
            </span>

            <span style={{ flexShrink: 0, textAlign: 'right' }}>
              <span style={{ display: 'block', color: '#c9a227', fontWeight: 'bold', fontSize: 16 }}>
                {hero.points}
              </span>
              <span style={{ display: 'block', fontSize: 11, opacity: 0.6 }}>очк.</span>
            </span>

            <button
              type="button"
              onClick={() => selectHero(hero.slug)}
              disabled={isActive}
              style={{
                flexShrink: 0,
                padding: '6px 10px',
                borderRadius: 6,
                border: `1px solid ${isActive ? '#c9a227' : '#55708a'}`,
                background: isActive ? '#c9a227' : '#2f4560',
                color: isActive ? '#101820' : '#fff',
                cursor: isActive ? 'default' : 'pointer',
                fontWeight: 'bold',
                fontSize: 12,
              }}
            >
              {isActive ? 'Выбран' : 'Выбрать'}
            </button>
          </div>
        );
      })}
    </div>
  );

  const renderUnitCatalog = () => {
    if (!selection.heroSlug) {
      return <div style={{ opacity: 0.6, fontSize: 14 }}>Выберите лидера, чтобы увидеть армию.</div>;
    }

    if (detailLoading) {
      return <div style={{ opacity: 0.7, fontSize: 14 }}>Загрузка армии лидера…</div>;
    }

    if (!heroDetail) return null;

    // Тело строки вынесено в функцию, чтобы каталог собирался единым списком:
    // спутники встают сразу под своим родителем, а не отдельной секцией.
    const renderUnitRow = (unit: HeroUnitDto) => {
      const quantity = quantityOf(selection, unit.slug);
      const verdict = canAddUnit(selection, unit);
      const conflict = uniqConflictFor(selection, unit);
      const linkedRows = hasLinkedUnitRule(unit.abilities)
        ? heroDetail.companions.filter(
            companion =>
              companion.parentSlug === unit.slug &&
              hasLinkedUnitRule(companion.abilities),
          )
        : [];
      const linkedSelected = linkedRows.reduce(
        (total, companion) =>
          total + companionQuantityOf(selection, companion.slug),
        0,
      );

      return (
        <div
          key={unit.slug}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: '#3a4a5d',
            padding: 10,
            borderRadius: 8,
            border: quantity > 0 ? '1px solid #c9a227' : '1px solid transparent',
            opacity: conflict ? 0.55 : 1,
          }}
        >
          <button
            onClick={() => setPreviewUnitSlug(unit.slug)}
            title={`Открыть карточку: ${unit.name}`}
            aria-label={`Открыть карточку: ${unit.name}`}
            style={{
              flexShrink: 0,
              padding: 0,
              width: 44,
              height: 44,
              border: '1px solid #55708a',
              borderRadius: 6,
              background: '#1a2634',
              cursor: 'pointer',
              overflow: 'hidden',
            }}
          >
            {unit.imageUrl ? (
              <img
                src={unit.imageUrl}
                alt={unit.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <span style={{ fontSize: 10, opacity: 0.7 }}>карта</span>
            )}
          </button>

          <div style={{ flex: '1 1 200px', minWidth: 160 }}>
            <div style={{ fontSize: 15 }}>
              <button
                onClick={() => setPreviewUnitSlug(unit.slug)}
                style={unitNameButtonStyle}
              >
                {unit.name}
              </button>{' '}
              <span style={{ color: '#c9a227', fontWeight: 'bold' }}>{unit.points} очк.</span>
            </div>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
              Доступно: {unit.limit}
              {unit.requires.length > 0 && (
                <> · требует: {unit.requires.map(item => item.name).join(', ')}</>
              )}
            </div>
            {linkedRows.length > 0 && (
              <div
                style={{
                  fontSize: 11,
                  color: quantity > 0 && linkedSelected === 0 ? '#e0b060' : '#8fb8a0',
                  marginTop: 2,
                }}
              >
                {quantity > 0 && linkedSelected === 0
                  ? `Связка не укомплектована: добавьте ${linkedRows
                      .map(companion => companion.name)
                      .join(', ')}.`
                  : 'Связанная группа: при выставлении спутники встанут в соседние Гексы.'}
              </div>
            )}
            {(verdict.reason || conflict) && (
              <div style={{ fontSize: 11, color: '#e0a0a0', marginTop: 2 }}>
                {conflict ? `Взаимоисключающий вариант: ${conflict}` : verdict.reason}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              onClick={() => patchSelection(current => removeUnit(current, unit.slug))}
              disabled={quantity === 0}
              style={{
                width: 26,
                height: 26,
                borderRadius: 4,
                border: 'none',
                cursor: quantity === 0 ? 'not-allowed' : 'pointer',
                opacity: quantity === 0 ? 0.4 : 1,
                background: '#55708a',
                color: '#fff',
                fontWeight: 'bold',
              }}
            >
              −
            </button>
            <span style={{ minWidth: 18, textAlign: 'center', fontWeight: 'bold' }}>{quantity}</span>
            <button
              onClick={() => patchSelection(current => addUnit(current, unit))}
              disabled={!verdict.allowed}
              style={{
                width: 26,
                height: 26,
                borderRadius: 4,
                border: 'none',
                cursor: verdict.allowed ? 'pointer' : 'not-allowed',
                opacity: verdict.allowed ? 1 : 0.4,
                background: PLAYER_META[activePlayer].accent,
                color: '#fff',
                fontWeight: 'bold',
              }}
            >
              +
            </button>
          </div>
        </div>
      );
    };

    // Спутник выводится сразу под родителем и виден всегда; добавить его
    // можно только после покупки родителя (canAddCompanion).
    const renderCompanionRow = (companion: HeroCompanionDto) => {
      const quantity = companionQuantityOf(selection, companion.slug);
      const verdict = canAddCompanion(selection, companion);
      const limit = companionLimitFor(selection, companion);

      return (
        <div
          key={`companion:${companion.slug}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            // Спутник визуально вложен в родителя, как на armybuilder.
            marginLeft: 28,
            background: '#33404f',
            padding: 10,
            borderRadius: 8,
            border: quantity > 0 ? '1px dashed #c9a227' : '1px dashed transparent',
            opacity: limit < 1 ? 0.55 : 1,
          }}
        >
          {/* Иконка спутника тоже открывает карточку — даже пока он
              недоступен: посмотреть карту можно всегда. */}
          <button
            onClick={() => setPreviewUnitSlug(companion.slug)}
            title={`Открыть карточку: ${companion.name}`}
            aria-label={`Открыть карточку: ${companion.name}`}
            style={{
              flexShrink: 0,
              padding: 0,
              width: 44,
              height: 44,
              border: '1px solid #55708a',
              borderRadius: 6,
              background: '#1a2634',
              cursor: 'pointer',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {companion.imageUrl ? (
              <img
                src={companion.imageUrl}
                alt={companion.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <span style={{ fontSize: 10, opacity: 0.7 }}>карта</span>
            )}
          </button>

          <div style={{ flex: '1 1 200px', minWidth: 160 }}>
            <div style={{ fontSize: 15 }}>
              <button
                onClick={() => setPreviewUnitSlug(companion.slug)}
                style={unitNameButtonStyle}
              >
                {companion.name}
              </button>{' '}
              <span style={{ color: '#c9a227', fontWeight: 'bold' }}>
                {companion.points} очк.
              </span>{' '}
              <span style={{ color: '#8fb8a0', fontSize: 12 }}>спутник</span>
            </div>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
              Привязан к «{companion.parentName}» · доступно: {limit}
            </div>
            {hasLinkedUnitRule(companion.abilities) && (
              <div style={{ fontSize: 11, color: '#8fb8a0', marginTop: 2 }}>
                Связан: выставляется одновременно с «{companion.parentName}» в пределах 1 Гекса.
              </div>
            )}
            {verdict.reason && (
              <div style={{ fontSize: 11, color: '#e0a0a0', marginTop: 2 }}>{verdict.reason}</div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              onClick={() => patchSelection(current => removeCompanion(current, companion.slug))}
              disabled={quantity === 0}
              style={{
                width: 26,
                height: 26,
                borderRadius: 4,
                border: 'none',
                cursor: quantity === 0 ? 'not-allowed' : 'pointer',
                opacity: quantity === 0 ? 0.4 : 1,
                background: '#55708a',
                color: '#fff',
                fontWeight: 'bold',
              }}
            >
              −
            </button>
            <span style={{ minWidth: 18, textAlign: 'center', fontWeight: 'bold' }}>{quantity}</span>
            <button
              onClick={() => patchSelection(current => addCompanion(current, companion))}
              disabled={!verdict.allowed}
              style={{
                width: 26,
                height: 26,
                borderRadius: 4,
                border: 'none',
                cursor: verdict.allowed ? 'pointer' : 'not-allowed',
                opacity: verdict.allowed ? 1 : 0.4,
                background: PLAYER_META[activePlayer].accent,
                color: '#fff',
                fontWeight: 'bold',
              }}
            >
              +
            </button>
          </div>
        </div>
      );
    };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {catalogRows.map(row =>
          row.kind === 'unit' ? renderUnitRow(row.unit) : renderCompanionRow(row.companion),
        )}

        {catalogRows.length === 0 && (
          <div style={{ opacity: 0.6, fontSize: 14 }}>Нет юнитов под фильтр.</div>
        )}
      </div>
    );
  };

  const renderOptions = () => {
    if (!heroDetail) return null;

    // Количество заклинаний строго фиксировано: 10 — обязательный минимум
    // и максимум одновременно.
    const spellCount = selectionSpellCount(selection);
    const slotsLeft = spellSlotsLeft(selection);

    /** Иконка карты — открывает модальную карточку заклинания/снаряжения. */
    const renderOptionIcon = (
      imageUrl: string | null,
      name: string,
      onOpen: () => void,
      size = 34,
    ) => (
      <button
        onClick={onOpen}
        title={`Открыть карточку: ${name}`}
        aria-label={`Открыть карточку: ${name}`}
        style={{
          flexShrink: 0,
          padding: 0,
          width: size,
          height: size,
          border: '1px solid #55708a',
          borderRadius: 5,
          background: '#1a2634',
          cursor: 'pointer',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <span style={{ fontSize: 9, opacity: 0.7 }}>карта</span>
        )}
      </button>
    );

    return (
      <div
        style={{
          display: 'grid',
          gap: 16,
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        }}
      >
        <div>
          <h3 style={{ margin: '0 0 8px', fontSize: 17 }}>
            Колода Богов{' '}
            <span
              style={{
                fontSize: 13,
                fontWeight: 'bold',
                color: spellCount === SPELLS_PER_ROSTER ? '#8fce8f' : '#c9a227',
              }}
            >
              {spellCount} / {SPELLS_PER_ROSTER}
            </span>
          </h3>
          <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 6, lineHeight: 1.4 }}>
            {slotsLeft === 0
              ? 'Набор полон — игру можно начинать.'
              : `Нужно ровно ${SPELLS_PER_ROSTER} Карт Богов: доберите ещё ${slotsLeft}.`}
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              maxHeight: 260,
              overflowY: 'auto',
            }}
          >
            {heroDetail.spells.map(spell => {
              const quantity = spellQuantityOf(selection, spell.slug);
              // Добавление ограничено и лимитом карты, и общими 10 заклинаниями.
              const verdict = canAddSpell(selection, spell);

              return (
                <div
                  key={spell.slug}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 8px',
                    fontSize: 13,
                    borderRadius: 6,
                    background: '#3a4a5d',
                    border: quantity > 0 ? '1px solid #c9a227' : '1px solid transparent',
                    opacity: verdict.allowed || quantity > 0 ? 1 : 0.55,
                  }}
                >
                  {renderOptionIcon(spell.imageUrl, spell.name, () =>
                    setPreviewSpellSlug(spell.slug),
                  )}

                  <button
                    onClick={() => setPreviewSpellSlug(spell.slug)}
                    style={{ ...unitNameButtonStyle, flex: '1 1 auto', minWidth: 0, textAlign: 'left' }}
                  >
                    {spell.name}
                  </button>

                  {/* Снятие не зависит от общего лимита: набор из 10
                      заклинаний всегда можно пересобрать. */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      onClick={() => patchSelection(current => removeSpell(current, spell.slug))}
                      disabled={quantity === 0}
                      title="Убрать одну Карту Бога"
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 4,
                        border: 'none',
                        cursor: quantity === 0 ? 'not-allowed' : 'pointer',
                        opacity: quantity === 0 ? 0.4 : 1,
                        background: '#55708a',
                        color: '#fff',
                        fontWeight: 'bold',
                      }}
                    >
                      −
                    </button>
                    <span style={{ minWidth: 34, textAlign: 'center', fontWeight: 'bold' }}>
                      {quantity} / {spell.limit}
                    </span>
                    <button
                      onClick={() => patchSelection(current => addSpell(current, spell))}
                      disabled={!verdict.allowed}
                      title={verdict.reason ?? 'Добавить одну Карту Бога'}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 4,
                        border: 'none',
                        cursor: verdict.allowed ? 'pointer' : 'not-allowed',
                        opacity: verdict.allowed ? 1 : 0.4,
                        background: PLAYER_META[activePlayer].accent,
                        color: '#fff',
                        fontWeight: 'bold',
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <h3 style={{ margin: '0 0 8px', fontSize: 17 }}>Снаряжение</h3>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              maxHeight: 260,
              overflowY: 'auto',
            }}
          >
            {heroDetail.equipment.map(item => {
              const quantity = equipmentQuantityOf(selection, item.slug);
              const verdict = canAddEquipment(selection, item);
              const bearers = equipmentBearersOf(selection, item.slug);
              const bearerOptions = eligibleBearersFor(selection, item);

              return (
                <div
                  key={item.slug}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    padding: '6px 8px',
                    fontSize: 13,
                    borderRadius: 6,
                    background: '#3a4a5d',
                    border: quantity > 0 ? '1px solid #c9a227' : '1px solid transparent',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {renderOptionIcon(item.imageUrl, item.name, () =>
                      setPreviewEquipmentSlug(item.slug),
                    )}

                    <button
                      onClick={() => setPreviewEquipmentSlug(item.slug)}
                      style={{
                        ...unitNameButtonStyle,
                        flex: '1 1 auto',
                        minWidth: 0,
                        textAlign: 'left',
                      }}
                    >
                      {item.name} <span style={{ color: '#c9a227' }}>{item.points}</span>
                    </button>

                    <span
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                    >
                      <button
                        onClick={() =>
                          patchSelection(current => removeEquipment(current, item.slug))
                        }
                        disabled={quantity === 0}
                        style={{
                          width: 22,
                          height: 22,
                          border: 'none',
                          borderRadius: 4,
                          background: '#55708a',
                          color: '#fff',
                          cursor: quantity === 0 ? 'not-allowed' : 'pointer',
                          opacity: quantity === 0 ? 0.4 : 1,
                        }}
                      >
                        −
                      </button>
                      <span style={{ minWidth: 30, textAlign: 'center' }}>
                        {quantity}/{item.limit}
                      </span>
                      <button
                        onClick={() => patchSelection(current => addEquipment(current, item))}
                        disabled={!verdict.allowed}
                        style={{
                          width: 22,
                          height: 22,
                          border: 'none',
                          borderRadius: 4,
                          background: PLAYER_META[activePlayer].accent,
                          color: '#fff',
                          cursor: verdict.allowed ? 'pointer' : 'not-allowed',
                          opacity: verdict.allowed ? 1 : 0.4,
                        }}
                      >
                        +
                      </button>
                    </span>
                  </div>

                  {/* На кого надето: список только из выбранных персонажей. */}
                  {quantity > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <span style={{ opacity: 0.7, flexShrink: 0 }}>Носитель:</span>
                      <select
                        value={bearers[0]?.slug ?? ''}
                        onChange={event =>
                          patchSelection(current =>
                            assignEquipmentBearer(
                              current,
                              item.slug,
                              event.target.value === '' ? null : event.target.value,
                            ),
                          )
                        }
                        title={
                          bearerOptions.length === 0
                            ? 'Сначала выберите лидера и юнитов'
                            : 'Кому надеть снаряжение'
                        }
                        style={{
                          flex: '1 1 auto',
                          minWidth: 0,
                          padding: '4px 6px',
                          fontSize: 12,
                          background: '#243243',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 4,
                        }}
                      >
                        <option value="">— в запасе —</option>
                        {bearerOptions.map(bearer => (
                          <option key={bearer.slug} value={bearer.slug}>
                            {bearer.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {verdict.reason && quantity > 0 && (
                    <div style={{ fontSize: 11, color: '#e0a0a0' }}>{verdict.reason}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderSelectionSummary = () => {
    const meta = PLAYER_META[activePlayer];
    const usedPercent = Math.min(100, Math.round((rosterPoints / formatPoints) * 100));

    return (
      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>
            {meta.title} <span style={{ fontSize: 13, opacity: 0.7 }}>({meta.side})</span>
          </h3>
          <button
            onClick={() =>
              setRosters(previous => ({
                ...previous,
                [activePlayer]: createEmptySelection(previous[activePlayer].formatPoints),
              }))
            }
            style={smallButtonStyle}
          >
            Очистить
          </button>
        </div>

        <div style={{ fontSize: 14, opacity: 0.85 }}>
          {selection.heroName ?? 'Лидер не выбран'} · {rosterPoints} / {formatPoints} очков ·{' '}
          {selectionUnitCount(selection)} моделей
        </div>

        <div style={{ height: 6, borderRadius: 3, background: '#1a2634', overflow: 'hidden' }}>
          <div
            style={{
              width: `${usedPercent}%`,
              height: '100%',
              background: rosterPoints > formatPoints ? '#a33' : meta.accent,
              transition: 'width 180ms ease',
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
          {selection.units.length === 0 && (
            <div style={{ opacity: 0.55 }}>Юниты не выбраны.</div>
          )}

          {selection.units.map(unit => (
            <div
              key={unit.slug}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                background: '#3a4a5d',
                padding: '5px 8px',
                borderRadius: 4,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {unit.quantity}× {unit.name}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span style={{ opacity: 0.7, fontSize: 12 }}>{unit.points * unit.quantity}</span>
                <button
                  onClick={() => patchSelection(current => removeUnitAll(current, unit.slug))}
                  aria-label={`Убрать ${unit.name}`}
                  style={{
                    width: 20,
                    height: 20,
                    border: 'none',
                    borderRadius: 4,
                    background: '#a33',
                    color: '#fff',
                    cursor: 'pointer',
                    lineHeight: '16px',
                  }}
                >
                  ×
                </button>
              </span>
            </div>
          ))}
          {selection.companions.map(companion => (
            <div
              key={`companion:${companion.slug}`}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                background: '#33404f',
                padding: '5px 8px',
                borderRadius: 4,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {companion.quantity}× {companion.name}{' '}
                <span style={{ fontSize: 11, opacity: 0.65 }}>(к «{companion.parentName}»)</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span style={{ opacity: 0.7, fontSize: 12 }}>
                  {companion.points * companion.quantity}
                </span>
                <button
                  onClick={() => patchSelection(current => removeCompanion(current, companion.slug))}
                  aria-label={`Убрать ${companion.name}`}
                  style={{
                    width: 20,
                    height: 20,
                    border: 'none',
                    borderRadius: 4,
                    background: '#a33',
                    color: '#fff',
                    cursor: 'pointer',
                    lineHeight: '16px',
                  }}
                >
                  ×
                </button>
              </span>
            </div>
          ))}
        </div>

        {selection.spells.length > 0 && (
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            Карты Богов: {selection.spells.map(spell => `${spell.name} (${spell.quantity})`).join(', ')}
          </div>
        )}

        {selection.equipment.length > 0 && (
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            Снаряжение:{' '}
            {selection.equipment
              .map(item => {
                const bearers = equipmentBearersOf(selection, item.slug);
                const bearerNote =
                  bearers.length > 0 ? ` → ${bearers.map(bearer => bearer.name).join(', ')}` : '';

                return `${item.name} (${item.quantity}${bearerNote})`;
              })
              .join(', ')}
          </div>
        )}

        {problems.length > 0 && (
          <div style={{ fontSize: 12, color: '#e0a0a0' }}>
            {problems.map(problem => (
              <div key={problem}>• {problem}</div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        padding: 20,
        fontFamily: 'sans-serif',
        background: '#0a1220',
        minHeight: '100vh',
        color: '#fff',
      }}
    >
      <h1 style={{ marginTop: 0, marginBottom: 4, fontSize: 32 }}>Сборка Ростера</h1>
      <p style={{ margin: 0, opacity: 0.7, fontSize: 15, lineHeight: 1.5 }}>
        Правила набора повторяют{' '}
        <a href="https://armybuilder.torn-world.com" style={{ color: '#7fb0d8' }}>
          armybuilder.torn-world.com
        </a>
        : домен → фракция → лидер → юниты с лимитами, Карты Богов и снаряжение. Каталог из{' '}
        <code style={{ background: '#1a2634', padding: '2px 6px', borderRadius: 4 }}>
          {API_BASE_URL}/api
        </code>
        .
      </p>

      {error && (
        <div
          style={{
            marginTop: 16,
            padding: '12px 16px',
            background: '#4a1f1f',
            border: '1px solid #8a4a4a',
            borderRadius: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <span style={{ fontSize: 15 }}>{error}</span>
          <button
            onClick={() => setReloadKey(value => value + 1)}
            style={{ padding: '8px 14px', cursor: 'pointer', borderRadius: 6, border: 'none', fontWeight: 'bold' }}
          >
            Повторить
          </button>
        </div>
      )}

      <div style={{ marginTop: 16, maxWidth: 520 }}>
        {renderPlayerTabs()}

        <div
          style={{
            marginTop: 10,
            display: singlePlayer ? 'none' : 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ fontSize: 14, opacity: 0.8 }}>Формат:</span>
          {formats.map(format => {
            const isActive = format.points === formatPoints;

            return (
              <button
                key={format.id}
                onClick={() => applyFormat(format.points)}
                style={{
                  padding: '6px 14px',
                  fontSize: 14,
                  cursor: 'pointer',
                  borderRadius: 6,
                  border: `1px solid ${isActive ? '#c9a227' : '#3a4a5d'}`,
                  background: isActive ? '#4a3f1f' : '#1a2634',
                  color: '#fff',
                  fontWeight: isActive ? 'bold' : 'normal',
                }}
              >
                {format.points}
              </button>
            );
          })}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          gap: 14,
          marginTop: 14,
          maxWidth: 1240,
        }}
      >
          <div
            style={{
              flex: '2 1 600px',
              display: singlePlayer ? 'none' : 'flex',
              flexDirection: 'column',
              gap: 7,
              padding: 10,
              borderRadius: 8,
              border: '1px solid #3a4a5d',
              background: '#243243',
            }}
          >
            <b style={{ fontSize: 14 }}>Контроллеры игроков</b>
            {(['player1', 'player2'] as const).map(player => {
              const controller = controllers[player];
              const isBot = controller.kind === 'bot';
              const seed = isBot ? controller.seed : 1;
              return (
                <div
                  key={player}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 6,
                    rowGap: 6,
                    fontSize: 13,
                    minWidth: 0,
                  }}
                >
                  <span style={{ width: 64 }}>{PLAYER_META[player].title}</span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={isBot}
                      aria-label={`Бот, ${PLAYER_META[player].title}`}
                      onChange={event => setBot(player, event.target.checked, seed)}
                    />
                    Бот
                  </label>
                  <select
                    value={rosterModes[player]}
                    onChange={event =>
                      setRosterMode(player, event.target.value as RosterMode)
                    }
                    aria-label={`Способ сборки ростера, ${PLAYER_META[player].title}`}
                    title="Способ сборки ростера"
                    style={{ padding: '2px 3px', marginLeft: isBot ? 0 : 'auto' }}
                  >
                    <option value="manual">вручную</option>
                    <option value="fill">дополнить</option>
                    <option value="auto">авто</option>
                  </select>
                  {isBot && (
                    <>
                      <select
                        value={controller.difficulty}
                        onChange={event =>
                          setDifficulty(
                            player,
                            event.target.value as 'easy' | 'normal' | 'hard',
                          )
                        }
                        title="Сложность"
                        aria-label={`Сложность, ${PLAYER_META[player].title}`}
                        style={{ padding: '2px 3px' }}
                      >
                        <option value="easy">лёгкий</option>
                        <option value="normal">обычный</option>
                        <option value="hard">сложный</option>
                      </select>
                      <select
                        value={controller.profile}
                        onChange={event =>
                          setProfile(
                            player,
                            event.target.value as
                              | 'balanced'
                              | 'aggressive'
                              | 'defensive'
                              | 'objective',
                          )
                        }
                        title="Характер"
                        aria-label={`Характер, ${PLAYER_META[player].title}`}
                        style={{ padding: '2px 3px' }}
                      >
                        <option value="balanced">ровный</option>
                        <option value="aggressive">агрессивный</option>
                        <option value="defensive">оборонительный</option>
                        <option value="objective">на ПО</option>
                      </select>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        Сид
                        <input
                          type="number"
                          value={seed}
                          onChange={event =>
                            setSeed(player, Number(event.target.value) || 1)
                          }
                          style={{ width: 48, padding: '2px 4px' }}
                        />
                      </label>
                    </>
                  )}
                  {!isBot && (
                    <span style={{ marginLeft: 'auto', fontSize: 11, opacity: 0.55 }}>
                      управляет человек
                    </span>
                  )}
                </div>
              );
            })}
            <div style={{ fontSize: 11, opacity: 0.55 }}>
              Бот играет ростером, собранным вручную или автоматически.
              После старта партии запуск, пауза и шаг доступны в панели
              наблюдателя.
            </div>
          </div>

          <div
            style={{
              flex: '1 1 320px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              padding: 10,
              borderRadius: 8,
              border: '1px solid #3a4a5d',
              background: '#243243',
            }}
          >
            <b style={{ fontSize: 14 }}>
              Автоподбор — {PLAYER_META[activePlayer].title}
            </b>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={autoLoading || starting}
                onClick={() => void runAutoRoster('fill')}
                style={{ ...smallButtonStyle, opacity: autoLoading ? 0.5 : 1 }}
              >
                Дополнить
              </button>
              <button
                type="button"
                disabled={autoLoading || starting}
                onClick={() => void runAutoRoster('auto')}
                style={{ ...smallButtonStyle, opacity: autoLoading ? 0.5 : 1 }}
              >
                Авто с нуля
              </button>
            </div>
            <div style={{ fontSize: 11, opacity: 0.55 }}>
              «Дополнить» сохраняет ручной выбор и добирает состав в пределах бюджета.
              «Авто» собирает с нуля и по возможности меняет лидера при повторной сборке.
            </div>
            {autoLoading && (
              <div style={{ fontSize: 12, opacity: 0.75 }}>
                Подбираю ростер…
              </div>
            )}
            {autoError && (
              <div style={{ fontSize: 12, color: '#ffb0b0' }}>{autoError}</div>
            )}
            {autoReport && (
              <div
                style={{
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  maxHeight: 180,
                  overflowY: 'auto',
                }}
              >
                {autoReport.explanation.map(line => (
                  <div key={line} style={{ opacity: line.startsWith('Проблемы') ? 0.9 : 0.8 }}>
                    {line}
                  </div>
                ))}
                {autoReport.problems.length > 0 && (
                  <div style={{ color: '#ffb0b0' }}>
                    Нужна ручная правка: {autoReport.problems.join(' ')}
                  </div>
                )}
              </div>
            )}
          </div>

      </div>

      <div
        style={{
          marginTop: 14,
          maxWidth: 900,
          padding: 10,
          borderRadius: 8,
          border: '1px solid #3a4a5d',
          background: '#1a2634',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        <b style={{ fontSize: 14 }}>Импорт отряда по коду armybuilder</b>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            value={importCode}
            onChange={event => setImportCode(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') void importByCode();
            }}
            placeholder="введите код отряда"
            aria-label="Код отряда armybuilder"
            style={{ flex: '1 1 220px', minWidth: 160, padding: '6px 8px', borderRadius: 5, border: '1px solid #55708a' }}
          />
          <button
            type="button"
            disabled={importing || importCode.trim().length === 0}
            onClick={() => void importByCode()}
            style={{ ...smallButtonStyle, opacity: importing || importCode.trim().length === 0 ? 0.5 : 1 }}
          >
            {importing ? 'Загружаю…' : `Загрузить в ${PLAYER_META[activePlayer].title}`}
          </button>
        </div>
        <div style={{ fontSize: 11, opacity: 0.55 }}>
          Код берётся из кнопки «Поделиться» официального конструктора. Импорт
          заменит текущий ростер активного игрока. Если официальный отряд не
          содержит Карт Богов, они добираются до десяти автоматически.
          Снаряжение раскладывается по подходящим персонажам; носителя можно
          сменить в блоке снаряжения.
        </div>
        {importError && <div style={{ fontSize: 12, color: '#ffb0b0' }}>{importError}</div>}
        {importReport && (
          <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div>Загружен «{importReport.name}».</div>
            {importReport.spellsAdded > 0 && (
              <div style={{ opacity: 0.8 }}>
                Карты Богов: в отряде не хватало карт — автоматически добрано{' '}
                {importReport.spellsAdded} до {SPELLS_PER_ROSTER}.
              </div>
            )}
            {importReport.unmapped.length > 0 && (
              <div style={{ color: '#e0c98a' }}>
                Не найдено в каталоге: {importReport.unmapped.join(', ')}.
              </div>
            )}
            {importReport.problems.length > 0 && (
              <div style={{ color: '#ffb0b0' }}>
                Нужна ручная правка: {importReport.problems.join(' ')}
              </div>
            )}
          </div>
        )}
      </div>

      <div
        style={{ display: 'flex', gap: 20, marginTop: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}
      >
        {/* Каталог */}
        <div style={{ flex: '2 1 620px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={panelStyle}>
            <h2 style={{ marginTop: 0, fontSize: 20 }}>1. Домен и фракция</h2>

            <select
              value={selection.domainSlug ?? ''}
              onChange={event => selectDomain(event.target.value)}
              disabled={loading || domains.length === 0}
              style={{ ...selectStyle, marginBottom: 10 }}
            >
              <option value="">Выберите домен…</option>
              {domains.map(domain => (
                <option key={domain.id} value={domain.slug}>
                  {domain.name}
                </option>
              ))}
            </select>

            <select
              value={selection.factionSlug ?? ''}
              onChange={event => selectFaction(event.target.value)}
              disabled={!selection.domainSlug || factions.length === 0}
              style={selectStyle}
            >
              <option value="">Выберите фракцию…</option>
              {factions.map(faction => (
                <option key={faction.id} value={faction.slug}>
                  {faction.name}
                </option>
              ))}
            </select>

            {domains.length === 0 && !error && (
              <div style={{ marginTop: 10, fontSize: 13, opacity: 0.6 }}>
                Каталог пуст. Запустите npm run db:seed.
              </div>
            )}
          </div>

          <div style={panelStyle}>
            <h2 style={{ marginTop: 0, fontSize: 20 }}>2. Лидер</h2>
            {renderHeroPicker()}
          </div>

          <div style={panelStyle}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 12,
                marginBottom: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 20 }}>3. Юниты</h2>
              <input
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Поиск по названию…"
                style={{ ...selectStyle, width: 220 }}
              />
            </div>
            {renderUnitCatalog()}
          </div>

          <div style={panelStyle}>
            <h2 style={{ marginTop: 0, fontSize: 20 }}>4. Карты Богов и снаряжение</h2>
            {heroDetail ? renderOptions() : (
              <div style={{ opacity: 0.6, fontSize: 14 }}>Сначала выберите лидера.</div>
            )}
          </div>
        </div>

        {/* Ростеры: панель закреплена при прокрутке каталога. */}
        <div
          style={{
            flex: '1 1 340px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            position: 'sticky',
            top: 16,
            alignSelf: 'flex-start',
            maxHeight: 'calc(100vh - 32px)',
            overflowY: 'auto',
            paddingBottom: 4,
          }}
        >
          {renderSelectionSummary()}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              fontSize: 13,
              opacity: 0.75,
            }}
          >
            {singlePlayer ? (
              <span>
                Ваш ростер: {selectionPoints(rosters[singlePlayer])} очк.
              </span>
            ) : (
              <>
                <span>Синие: {selectionPoints(rosters.player1)} очк.</span>
                <span>Красные: {selectionPoints(rosters.player2)} очк.</span>
              </>
            )}
          </div>

          <div
            style={{
              display: singlePlayer ? 'none' : 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: 12,
              background: '#1d2a38',
              borderRadius: 8,
              border: '1px solid #3a5068',
            }}
          >
            <div style={{ fontWeight: 'bold', fontSize: 15 }}>Сценарий сражения</div>
            <select
              value={scenario}
              onChange={event => {
                setDrawnCard(null);
                setScenario(event.target.value as ScenarioId);
              }}
              style={{ padding: '8px 10px', fontSize: 15, borderRadius: 6 }}
            >
              {SCENARIO_LIST.map(item => (
                <option key={item.id} value={item.id}>
                  {item.number}. {item.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const draw = drawScenario();
                setScenario(draw.scenario);
                setDrawnCard(draw.cardName);
              }}
              style={{ padding: '7px 9px', borderRadius: 6, border: '1px solid #527b91',
                background: '#203643', color: '#fff', cursor: 'pointer', fontSize: 13 }}
            >
              Вытянуть карту сценария (1–16)
            </button>
            {drawnCard && (
              <div role="status" style={{ fontSize: 13, color: '#9ecbff' }}>
                «{drawnCard}» → {scenarioById(scenario).name}
              </div>
            )}
            <div style={{ fontSize: 13, opacity: 0.8 }}>
              {scenarioById(scenario).summary}
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, opacity: 0.8 }}>
              {scenarioById(scenario).conditions.map(condition => (
                <li key={condition}>{condition}</li>
              ))}
            </ul>
            <div style={{ marginTop: 6, fontWeight: 'bold', fontSize: 14 }}>
              Поле сражения
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 6,
              }}
            >
              {FIELD_OPTIONS.map(option => {
                const selected = hazardField === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setHazardField(option.id)}
                    style={{
                      padding: 4,
                      borderRadius: 6,
                      border: selected
                        ? '2px solid #c9a227'
                        : '1px solid #3a5068',
                      background: selected ? '#2f3b2a' : '#172331',
                      color: '#fff',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: 12,
                    }}
                  >
                    {option.imageUrl ? (
                      <img
                        src={option.imageUrl}
                        alt={option.label}
                        style={{
                          width: '100%',
                          height: 68,
                          objectFit: 'cover',
                          borderRadius: 4,
                          display: 'block',
                          marginBottom: 4,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          height: 68,
                          display: 'grid',
                          placeItems: 'center',
                          background: '#243243',
                          borderRadius: 4,
                          marginBottom: 4,
                          color: '#9ecbff',
                        }}
                      >
                        —
                      </div>
                    )}
                    {option.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={randomizeScenarioAndField}
              style={{
                padding: '7px 9px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#3a2f1f',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              Случайные сценарий и поле
            </button>
            <div style={{ fontSize: 12, opacity: 0.55 }}>
              После начала партии сценарий изменить нельзя.
            </div>
          </div>


          <button
            onClick={() => {
              void startGame();
            }}
            disabled={
              !canStart ||
              autoLoading ||
              starting ||
              networkReady ||
              networkStarting
            }
            title={
              !canStart
                ? singlePlayer
                  ? 'Выберите лидера и хотя бы один юнит в пределах бюджета'
                  : 'У каждого игрока должен быть лидер и хотя бы один юнит в пределах бюджета'
                : networkReady
                  ? 'Ростер уже отправлен на сервер'
                  : singlePlayer
                    ? 'Отправить ростер и ждать соперника'
                    : 'Перейти на игровое поле'
            }
            style={{
              padding: 15,
              fontSize: 18,
              background: canStart ? '#c9a227' : '#5a5540',
              color: canStart ? '#000' : '#bdbdbd',
              border: 'none',
              borderRadius: 8,
              cursor:
                canStart && !starting && !networkReady && !networkStarting
                  ? 'pointer'
                  : 'not-allowed',
              fontWeight: 'bold',
              opacity: starting || networkStarting ? 0.65 : 1,
            }}
          >
            {networkStarting
              ? 'Начинаем партию…'
              : networkReady
                ? 'Готовность отправлена'
                : starting
                  ? 'Подбираю ростер…'
                  : singlePlayer
                    ? 'Готов'
                    : 'Начать игру'}
          </button>

          {startError && (
            <div style={{ fontSize: 12, color: '#ffb0b0', textAlign: 'center' }}>
              {startError}
            </div>
          )}

          {!canStart && (
            <div style={{ fontSize: 13, opacity: 0.6, textAlign: 'center', marginTop: -6 }}>
              {singlePlayer
                ? 'Выберите лидера и юнитов в пределах бюджета.'
                : 'Оба игрока должны выбрать лидера и юнитов в пределах бюджета либо включить автоподбор ростера.'}
            </div>
          )}

          <div style={{ fontSize: 12, opacity: 0.45, textAlign: 'center' }}>
            Доменов: {domains.length} · форматов: {formats.length}
            {heroDetail ? ` · у лидера ${heroDetail.units.length} юнитов` : ''}
          </div>
        </div>
      </div>

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          title="Прокрутить наверх"
          aria-label="Прокрутить наверх"
          style={{
            position: 'fixed',
            right: 24,
            bottom: 24,
            zIndex: 900,
            width: 48,
            height: 48,
            borderRadius: '50%',
            border: '1px solid #55708a',
            background: '#2a3a4d',
            color: '#fff',
            fontSize: 22,
            lineHeight: 1,
            cursor: 'pointer',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
          }}
        >
          ↑
        </button>
      )}

      {previewHeroCard && (
        <UnitCardModal
          key={`hero:${previewHeroCard.slug}`}
          unit={previewHeroCard}
          quantity={selection.heroSlug === previewHeroCard.slug ? 1 : 0}
          canAdd={false}
          blockedReason={null}
          factionName={selection.factionName}
          heroName={null}
          showAdd={false}
          onAdd={() => undefined}
          onClose={() => {
            setPreviewHeroSlug(null);
            setPreviewHeroDetail(null);
          }}
        />
      )}

      {previewTarget && (
        <UnitCardModal
          // Смена юнита должна открывать карточку снова с лицевой стороны.
          key={previewTarget.unit.slug}
          unit={previewTarget.unit}
          quantity={previewTarget.quantity}
          canAdd={previewTarget.canAdd}
          blockedReason={previewTarget.blockedReason}
          factionName={selection.factionName}
          heroName={selection.heroName}
          onAdd={previewTarget.add}
          onClose={() => setPreviewUnitSlug(null)}
        />
      )}

      {previewSpellCard && (
        <OptionCardModal
          kind="spell"
          option={previewSpellCard}
          quantity={spellQuantityOf(selection, previewSpellCard.slug)}
          factionName={selection.factionName}
          heroName={selection.heroName}
          onClose={() => setPreviewSpellSlug(null)}
        />
      )}

      {previewEquipmentCard && (
        <OptionCardModal
          kind="equipment"
          option={previewEquipmentCard}
          quantity={equipmentQuantityOf(selection, previewEquipmentCard.slug)}
          factionName={selection.factionName}
          heroName={selection.heroName}
          bearerSection={{
            bearers: equipmentBearersOf(selection, previewEquipmentCard.slug),
            candidates: eligibleBearersFor(selection, previewEquipmentCard),
            onAssign: bearerSlug =>
              patchSelection(current =>
                assignEquipmentBearer(current, previewEquipmentCard.slug, bearerSlug),
              ),
          }}
          onClose={() => setPreviewEquipmentSlug(null)}
        />
      )}
    </div>
  );
};

export default ArmyBuilder;
