import type { EffectDefinition, UnitProperties } from './effects';

/**
 * Типы данных настольной игры Tornscape: Эфирные Экспедиции.
 *
 * Модель повторяет структуру правил (rulebook.torn-world.com):
 *  - четыре вида Костей Торна и значения на их гранях;
 *  - размеры миниатюр (Пехотная / Крупная / Большая / Огромная);
 *  - Плитки Действий с Пулом Кубиков, значением Урона и Маркерами Времени;
 *  - Маркеры Состояний и Статусы;
 *  - Эфирные Вихри, Кристаллы Эфира и Маркеры Веры;
 *  - Сценарии с Победными Очками.
 */

export type HexCoord = { q: number; r: number };

/** Владелец миниатюры. Принадлежность хранится явно, а не выводится из фракции:
 *  оба игрока могут собрать ростер из одной и той же фракции. */
export type PlayerId = 'player1' | 'player2';

/**
 * Размер Миниатюры. Влияет на движение, укрытие, выталкивание и получение
 * Маркеров Состояний (Огромные миниатюры почти не получают их).
 */
export type MiniSize = 'infantry' | 'largeInfantry' | 'big' | 'huge';

export const MINI_SIZE_LABEL: Record<MiniSize, string> = {
  infantry: 'Пехотная',
  largeInfantry: 'Крупная Пехотная',
  big: 'Большая',
  huge: 'Огромная',
};

/**
 * Четыре вида Костей Торна.
 *  - attack  — Кубик Атаки (красный), определяет степень успеха действия;
 *  - defense — Кубик Защиты (белый), отменяет успехи атаки;
 *  - agility — Кубик Ловкости (зелёный), даёт перебросы;
 *  - mastery — Кубик Мастерства (чёрный), удваивает урон.
 */
export type DieType = 'attack' | 'defense' | 'agility' | 'mastery';

/**
 * Значение на грани:
 *  - success  — Успех;
 *  - critical — Критический Успех (только Атака и Защита);
 *  - blank    — Ничего.
 */
export type DieFace = 'success' | 'critical' | 'blank';

export type DieResult = {
  /** Уникальный идентификатор кубика внутри броска (нужен для интерфейса). */
  id: string;
  type: DieType;
  face: DieFace;
};

/** Пул Кубиков: сколько кубиков каждого вида бросается одновременно. */
export type DicePool = {
  attack: number;
  agility: number;
  mastery: number;
  defense?: number;
};

/** Пул Кубиков Защиты из пиктограммы щита на Карточке Миниатюры. */
export type DefensePool = {
  defense: number;
  agility: number;
};

/** Арки защиты «Техники»: передняя, две боковые и задняя. */
export type DefenseArc = 'front' | 'left' | 'right' | 'rear';
export type DefenseArcs = Record<DefenseArc, number>;

/** Виды Урона (глава «Бой → Виды урона»). */
export type DamageType =
  | 'physical'
  | 'fire'
  | 'cold'
  | 'electric'
  | 'poison'
  | 'mental'
  | 'ether';

export const DAMAGE_TYPE_LABEL: Record<DamageType, string> = {
  physical: 'Физический',
  fire: 'Огненный',
  cold: 'Холод',
  electric: 'Электрический',
  poison: 'Ядовитый',
  mental: 'Ментальный',
  ether: 'Эфирный',
};

/**
 * Маркеры Состояний (кубик состояний, 6 граней).
 * Эффекты срабатывают на «Шаге 4: Срабатывание Маркеров Состояний».
 */
export type StateMarker =
  | 'burning'
  | 'slowed'
  | 'poisoned'
  | 'stunned'
  | 'bleeding'
  | 'panic'
  | 'discharged';

export const STATE_MARKER_LABEL: Record<StateMarker, string> = {
  burning: 'Горение',
  slowed: 'Замедление',
  poisoned: 'Отравление',
  stunned: 'Оглушение',
  bleeding: 'Кровотечение',
  panic: 'Паника',
  discharged: 'Разряжен',
};

export const STATE_MARKER_ICON: Record<StateMarker, string> = {
  burning: '🔥',
  slowed: '🐌',
  poisoned: '☠️',
  stunned: '💫',
  bleeding: '🩸',
  panic: '😱',
  discharged: '🔋',
};

/** Порядок Маркеров Состояний для интерфейса и случайных эффектов. */
export const STATE_MARKER_ORDER: StateMarker[] = [
  'burning',
  'slowed',
  'poisoned',
  'stunned',
  'bleeding',
  'panic',
];

/**
 * Грани Кубика Состояний:
 * 1 — Отравлен, 2 — Замедлен, 3 — Оглушён, 4 — Горение,
 * 5 — Паника, 6 — Кровотечение.
 */
export const STATE_DIE_FACES: StateMarker[] = [
  'poisoned',
  'slowed',
  'stunned',
  'burning',
  'panic',
  'bleeding',
];

/**
 * Статусы миниатюр. Статус — не Маркер: правила, работающие с Маркерами,
 * на него не влияют.
 */
export type MiniStatus = 'rampage' | 'hunger' | 'blinded' | 'flammable' | 'entangled';

export const MINI_STATUS_LABEL: Record<MiniStatus, string> = {
  rampage: 'Разгул',
  hunger: 'Голод',
  blinded: 'Ослеплён',
  flammable: 'Горючий',
  entangled: 'Опутан',
};

/** Домены (для Маркеров Веры и приверженности Вихрей). */
export type DomainSlug = 'torgvar' | 'otraaks' | 'rouna' | 'noktiis';

export const DOMAIN_LABEL: Record<DomainSlug, string> = {
  torgvar: 'Торгвар',
  otraaks: 'Отраакс',
  rouna: 'Роуна',
  noktiis: 'Ноктиис',
};

/** Враждебные пары доменов: приверженность Вихря определяет, кому он мешает. */
export const HOSTILE_DOMAINS: Record<DomainSlug, DomainSlug> = {
  torgvar: 'otraaks',
  otraaks: 'torgvar',
  rouna: 'noktiis',
  noktiis: 'rouna',
};

/**
 * Вид Плитки Действия. Реакции (Защита, Встречная Атака) помечены отдельно:
 * их можно заявлять только неактивированной миниатюрой.
 */
export type ActionKind =
  | 'step'
  | 'run'
  | 'concentrate'
  | 'defend'
  | 'investigate'
  | 'takeItem'
  | 'meleeAttack'
  | 'rangedAttack'
  | 'healWounds'
  | 'counterAttack'
  | 'reaction'
  | 'equipment'
  | 'itemAction'
  | 'burrow'
  | 'surface'
  | 'summon'
  | 'dispel'
  /** «Яростный рывок»: движение и следующая за ним разрешённая Атака. */
  | 'rush'
  /** «Прыжок»/«Разбег и Взлёт»: движение через ландшафт и врагов. */
  | 'leap'
  /** Второе движение после атаки по «Налёту». */
  | 'raidMove'
  /** «Распутаться»: снять статус «Опутан». */
  | 'untangle'
  /** Особая плитка карты без отдельного автоматизированного вида. */
  | 'special';

export const ACTION_LABEL: Record<ActionKind, string> = {
  step: 'Шаг',
  run: 'Бег',
  concentrate: 'Концентрация',
  defend: 'Защита',
  investigate: 'Исследовать',
  takeItem: 'Взять предмет',
  meleeAttack: 'Атака ближнего боя',
  rangedAttack: 'Дистанционная атака',
  healWounds: 'Перевязать раны',
  counterAttack: 'Встречная атака',
  reaction: 'Реакция',
  equipment: 'Снаряжение',
  itemAction: 'Действие предмета',
  burrow: 'Уйти под землю',
  surface: 'Выйти на поверхность',
  summon: 'Призыв',
  dispel: 'Развеять облака',
  rush: 'Движение + Атака',
  leap: 'Прыжок',
  raidMove: 'Движение после Налёта',
  untangle: 'Распутаться',
  special: 'Особое действие',
};

/**
 * Плитка Действия Миниатюры.
 * 1 — дистанция, 2 — название, 3 — Маркеры Времени (стоимость),
 * 5 — значение Урона, 6 — Пул Кубиков, 7 — свойства.
 */
export type ActionTile = {
  id: string;
  name: string;
  kind: ActionKind;
  /** Стоимость в Маркерах Времени (1 или 2, у Реакций — тоже 1). */
  timeCost: number;
  /** Максимальная дистанция в гексах (для движения — дистанция перемещения). */
  range: number;
  /** Реакция заявляется только неактивированной миниатюрой. */
  reaction?: boolean;
  /** Значение Урона за каждый успешный Кубик Атаки. 0 — атака без урона. */
  damage?: number;
  damageType?: DamageType;
  /** Пул Кубиков, который бросается при выполнении действия. */
  pool?: DicePool;
  /** Эфирная Атака (пиктограмма «Эфирная»). */
  ether?: boolean;
  /** Маркер Состояния, который накладывается при Критическом Уроне. */
  effectOnCritical?: StateMarker;
  /** Все Маркеры Состояния, которые накладываются при Критическом Уроне. */
  effectsOnCritical?: StateMarker[];
  /** Атака без Урона: цель не совершает Бросок Защиты. */
  noDamageAttack?: boolean;
  /** Стоимость в Маркерах Веры (Действия за Веру). */
  faithCost?: { domain: DomainSlug; amount: number };
  /** Несколько доменов Веры одновременно (например, 3 Жизни + 3 Смерти). */
  faithCosts?: Partial<Record<DomainSlug, number>>;
  /** Действие доступно только как Свободная Атака (например, «Штурмовое»). */
  assault?: boolean;
  /** Быстрая Атака: не учитывается в лимите одной Атаки за Активацию. */
  fastAttack?: boolean;
  /** «Парирование»: при Встречной Атаке можно перебросить 1 успех врага. */
  parry?: boolean;
  /** Бронебойность: 1 — минус 1 Кубик Защиты, 2 — минус 2. */
  armorPiercing?: 1 | 2;
  /** Пробивание: после Ловкости защищающегося перебросить 1 успех Защиты. */
  breaching?: boolean;
  /** Вытягивание Жизни: союзник рядом с целью лечится на нанесённый урон. */
  lifeDrain?: boolean;
  /** «Последний удар»: Атака Ближнего Боя разрешается после атак без него. */
  lastStrike?: boolean;
  /** «Реликт»: Криты Защиты не отменяют Криты Атаки. */
  relic?: boolean;
  /** «Рикошет»: неуспешные кубики атаки бросаются по цели рядом с первой. */
  ricochet?: boolean;
  /** «Кавалерийский натиск»: бонус после Шага/Бега, успехи считаются критами. */
  cavalryCharge?: boolean;
  /** «2 Успеха: цель умирает»: порог успехов и допустимые размеры цели. */
  executeSuccesses?: number;
  executeSizes?: MiniSize[];
  /** Атака без видимости: цель может быть вне видимости, но получает +1 Защиты. */
  attackWithoutVisibility?: boolean;
  /** «Наступление Ур.N» с плитки действия. */
  advanceLevel?: 1 | 2;
  /** «Эфирный щит»: Реакция игнорирует Бронебойность. */
  ignoreArmorPiercing?: boolean;
  /** «Знак Огня»: цель не использует Кубики Защиты до конца Активации. */
  noDefenseDiceUntilActivation?: boolean;
  /** «Однозарядный»: после действия миниатюра получает Маркер «Разряжен». */
  oneShot?: boolean;
  /** Маркеры, которые цель получает в конце Шага 7 независимо от успеха. */
  targetMarkers?: StateMarker[];
  /** Статусы, которые цель получает в конце Шага 7 независимо от успеха. */
  targetStatuses?: MiniStatus[];
  /** «Аура»: действие действует на всех союзников/врагов в дистанции. */
  aura?: 'allies' | 'enemies' | 'both';
  /** Первый Удар: при убийстве цели Встречные Атаки не отыгрываются. */
  firstStrike?: boolean;
  /** Круговая Атака: атака задевает всех врагов в дистанции. */
  circular?: boolean;
  /** Толчок: на сколько гексов цель смещается при успехе. */
  push?: number;
  /** «Смещение: N»: цель сама выбирает Гекс и уходит на N без Свободных Атак. */
  displacement?: number;
  /** «Малое Смещение» действует только на Пехотные Миниатюры. */
  displacementSmall?: boolean;
  /** «Притянуть»: после урона цель смещается к атакующему. */
  pull?: boolean;
  /** «Натиск Тауроса»: действие доступно только после Бега. */
  requiresRunAction?: boolean;
  /** «Натиск»: бонусные кубики, если действие совершено после Бега. */
  charge?: DicePool;
  /** «Яростный рывок»: какие Атаки доступны после движения. */
  rushAttackNames?: string[];
  /** Действие с правилом «Контроль» (для «Хадир-айн»). */
  control?: boolean;
  /** Атака по площади / региону / полю: особая зона поражения. */
  area?: 'area' | 'region' | 'field';
  /** Уровень Атаки по площади: 2 — Гексон и кольцо вокруг (19 гексов). */
  areaLevel?: 1 | 2 | 3;
  /** Атака по цепи: вторая и третья цели. */
  chain?: 'small' | 'large';
  /** «Мультиатака: N»: до N целей одним броском Атаки. */
  multi?: number;
  /** Действие призывает указанную миниатюру. */
  summon?: {
    kind: string;
    name: string;
    limit: number;
    /** Призыв исчезает вместе с источником (Живые Врата). */
    dependsOnSource?: boolean;
    /** Содержание призыва в начале его Активации. */
    upkeepDomain?: DomainSlug;
    upkeepAmount?: number;
    /** Где искать свободный Гекс: смежный или в пределах одного Гексона. */
    placement?: 'adjacent' | 'hexson';
  };
  /** «Призыв Лиан»: цель не может совершать Шаг и Бег до конца Хода. */
  targetNoStepRunUntilTurn?: boolean;
  /** Атака с правилом «Ядовитое облако»: уровень 1–3. */
  poisonCloud?: 1 | 2 | 3;
  /** Атака с правилом «Дымовой заряд». */
  smokeCharge?: boolean;
  /** «Опутывание»: накладывает статус «Опутан» при успехе. */
  entangle?: 1 | 2;
  /** «Рассечение»: дополнительные Кубики Атаки за криты. */
  cleave?: boolean;
  /** «Крылья Ветра»: рассеять все дымовые и ядовитые облака. */
  dispelClouds?: boolean;
  /** Карта Случайной Эфирнации: слаг карты и уровень действия. */
  ethermation?: {
    card: string;
    tier: number;
    /** Тип цели: союзник-Брумгар, враг или Вепрь Разгула. */
    target: 'broomgarAlly' | 'enemy' | 'vepr';
    /** Сколько союзников затронуть (Великий Пир). */
    targets?: number;
    /** Дальность перемещения союзника (Разжигание Голода). */
    moveRange?: number;
    /** Сколько Кубиков Состояний бросить (Хаос). */
    stateDice?: number;
  };
  description?: string;
};

/**
 * Миниатюра на игровом поле.
 *
 * Поля `hp/maxHp/size/defensePool/attackTiles` — статические параметры карточки,
 * остальные поля меняются в ходе партии.
 */
/** Вид спасения от смерти, который сейчас ожидает реакции. */
export type DeathSaveAbility = 'zombie' | 'serum';

/** Проваленный бросок спасения: карты могут сделать его успешным. */
export type PendingDeathSave = {
  ability: DeathSaveAbility;
  roll: DieResult[];
  /** Кто нанёс смертельный удар и был ли он в Ближнем Бою (для «Мародера»). */
  killerId?: string;
  killerMelee?: boolean;
};

export type EquipmentBonuses = {
  /** +1 зелёный кубик к любой Атаке. */
  attackAgility?: number;
  /** Бонус чёрного кубика к Концентрации. */
  concentrationMastery?: number;
  /** Бонус зелёного кубика к Концентрации. */
  concentrationAgility?: number;
  /** Уменьшение дальности Дистанционных Атак по носителю. */
  rangedRangeReduction?: number;
  /** Уменьшение стоимости Дистанционных Атак. */
  rangedTimeReduction?: number;
  /** Бонус Защиты против видов урона. */
  defenseVsType?: Partial<Record<DamageType, number>>;
  /** +1 Защиты от атак Карт Богов. */
  defenseVsGodCards?: number;
  /** Враги в смежных Гексах не могут заявлять Встречную Атаку. */
  noCounter?: boolean;
  /** Начинает игру со статусом «Разгул». */
  startRampage?: boolean;
};

export type Unit = {
  id: string;
  name: string;
  player: PlayerId;
  /** Исходный владелец на время «Слова Власти» / взятия под контроль. */
  originalPlayer?: PlayerId;
  /** Слаг фракции из БД (krigmark, angelin, ...). */
  faction: string;
  /** Портрет юнита из каталога: на поле заменяет подпись из первых букв. */
  imageUrl: string | null;
  /** Лицевая сторона двусторонней карты юнита (для карточки в бою). */
  cardImageUrl?: string | null;
  /** Обратная сторона двусторонней карты (рубашка с текстом умений). */
  cardBackImageUrl?: string | null;
  position: HexCoord;
  /** Ориентация треугольника следа Крупной Пехоты/Огромной: 0–5. */
  orientation: number;
  /** Ключевые слова карты: из них разбираются Защиты, Уязвимости, Иммунитеты. */
  keywords?: string[];
  /** Именованные способности карты. */
  abilities?: UnitAbilityInfo[];
  /** Скомпилированные эффекты способностей для боевых окон. */
  effects?: EffectDefinition[];
  /** Разобранные свойства карты (кэш `parseUnitProperties`). */
  properties?: UnitProperties;
  /** Назначенное снаряжение: действия и добавочная стоимость потерь. */
  equipment?: EquipmentCardInput[];

  size: MiniSize;
  hp: number;
  maxHp: number;
  /** Дистанция действия «Шаг» в гексах (у Больших/Огромных — в гексонах). */
  movement: number;
  /** Дистанция действия «Бег» с карты; если нет — удвоенный Шаг. */
  runMovement?: number;
  /** Карта разрешает действие «Шаг». */
  canStep?: boolean;
  /** Карта разрешает действие «Бег». */
  canRun?: boolean;
  /** Пул Кубиков Защиты (пиктограмма щита). */
  defensePool: DefensePool;
  /** «Техника»: особые правила машин и арки защиты. */
  technique?: boolean;
  /** Кубики Защиты по аркам; для «Техники» задаётся картой. */
  defenseArcs?: DefenseArcs;
  /** Доступные Плитки Действий (атаки + стандартные). */
  attackTiles: ActionTile[];
  /** Атаки из текста способностей: не показываются как обычные Действия. */
  specialAttackTiles?: ActionTile[];
  /**
   * Плитки взяты с карты: стандартные действия (Защита, Исследовать,
   * Взять предмет) добавляются только если они напечатаны на карте.
   * Для неразмеченных юнитов false — работает прежний набор стандартных.
   */
  cardActions?: boolean;
  /** Карта разрешает стандартное Действие «Исследовать». */
  canInvestigate?: boolean;
  /** Карта разрешает стандартное Действие «Взять предмет». */
  canTakeItem?: boolean;
  /** Лидер Экспедиции: его гибель triggers Тест на Панику у всего отряда. */
  isLeader: boolean;
  /** «Походное Снаряжение»: миниатюра-предмет, а не боевая миниатюра. */
  isItem?: boolean;
  /** Предмет связан с этой миниатюрой после действия «Взять Предмет». */
  boundToUnitId?: string | null;
  /** Связанная группа: одинаковый id у Лидера связки и его спутников. */
  linkGroupId?: string;
  /** Роль в связанной группе: лидер выставляет и ведёт связку. */
  linkRole?: 'leader' | 'member';
  /** Составная миниатюра: одинаковый id у Головы и Хвоста. */
  compositeGroupId?: string;
  /** Роль части Составной миниатюры. */
  compositeRole?: 'head' | 'tail';
  /** Общая Активация: одинаковый id у всех миниатюр одной группы. */
  coActivationGroupId?: string;
  /** Временная группа, заявленная «Офицером» на текущую Активацию. */
  temporaryActivationGroupId?: string;
  /** Миниатюра вошла из Резерва в составе группы: −1 Маркер Времени. */
  reserveActivationPenalty?: boolean;
  /** «Видения Эфира»: ход, в котором способность уже предлагалась. */
  visionsEtherTurn?: number;
  /** «Засада»: миниатюра ждёт выхода в конце Хода. */
  ambushReady?: boolean;
  ambushDeferredTurn?: number;
  ambushEnteredTurn?: number;
  /** «Лесная Засада» дополнительно разрешает выход у Великого Аэнта. */
  forestAmbush?: boolean;
  /** Роль в сценарии: Лейтенант/Сержант, Цель Охоты или Цель Одержимости. */
  scenarioRole?:
    | 'lieutenant'
    | 'sergeant'
    | 'huntTarget'
    | 'firstTarget'
    | 'secondTarget';
  /** Сценарий «Эфирные колодцы»: Кристаллы Эфира, которые несёт миниатюра. */
  carriedCrystals?: number;
  /** Артефакт сценария, который несёт миниатюра (пока действует его свойство). */
  scenarioArtifact?: ScenarioArtifactId;
  /** Все артефакты сценария у носителя: «Вместительный» может нести два. */
  scenarioArtifacts?: ScenarioArtifactId[];
  /** Ход, в котором сработал «Камень Ноктиис» (не более раза в ход). */
  artifactTriggerTurn?: number;
  /** Стоимость в очках — нужна для подсчёта потерь и сценариев. */
  points: number;
  /** Домен фракции. */
  domain?: DomainSlug;
  /** Приверженности с карточки: при получении Веры игрок выбирает один домен. */
  faithDomains?: DomainSlug[];

  // --- изменяемое состояние в партии ---
  /** Текущие Маркеры Времени (при активации выдаётся 2, максимум 3). */
  timeMarkers: number;
  /** Активирована ли миниатюра в текущем ходу. */
  activated: boolean;
  /** Сколько раз миниатюру реактивировали в этом ходу (не более одного раза). */
  reactivations: number;
  /** Маркеры Состояний (не более одного каждого вида). */
  stateMarkers: StateMarker[];
  /** Статусы (не более одного каждого вида). */
  statuses: MiniStatus[];
  /** Бонус красных кубиков от «Концентрации» к следующему Действию. */
  concentration: number;
  /** Полный пул бонусов Концентрации: красные, чёрные и зелёные кубики. */
  concentrationPool?: DicePool;
  /** Бонус Кубиков Защиты от Реакции «Защита» до конца активации. */
  defenseBonus: number;
  /** Бонус Кубиков Ловкости от Реакции «Защита» до конца активации. */
  defenseAgilityBonus?: number;
  /** «Слово Войны»: бонус Кубиков Атаки Ближнего Боя до конца Хода. */
  meleeAttackBonus?: number;
  /** Бонус Кубиков Атаки Ближнего Боя до конца Активации. */
  sildPowerUntilActivation?: boolean;
  meleeAttackBonusUntilActivation?: number;
  /** Бонус Кубиков Атаки Дистанционной Атаки до конца Активации. */
  rangedAttackBonusUntilActivation?: number;
  /** Бонус Кубиков Мастерства к Атаке Ближнего Боя до конца Активации. */
  meleeMasteryBonusUntilActivation?: number;
  /** Бонус Кубиков Мастерства к Дистанционной Атаке до конца Активации. */
  rangedMasteryBonusUntilActivation?: number;
  /** Бонус Кубиков Ловкости к Атаке Ближнего Боя до конца Активации. */
  meleeAgilityBonusUntilActivation?: number;
  /** «Дар Варгата»: получить «Разгул» в конце Активации за убийство. */
  pendingRampageAtActivationEnd?: boolean;
  /** «Кровавая Бойня»: в этой Активации был убит враг в Ближнем Бою. */
  bloodyMassacreThisActivation?: boolean;
  /** «Боевые Трофеи»: Зурбаг-Разоритель убил врага стоимостью 20+. */
  battleTrophyKill?: boolean;
  /** «Метка Охотника»: выбранная цель. */
  hunterMarkTargetId?: string;
  /** «Метка Охотника»: награда уже получена. */
  hunterMarkClaimed?: boolean;
  /** «Метка Охотника»: игрок отказался отмечать цель. */
  hunterMarkDeclined?: boolean;
  /** «Дыхание Бездны» уже заявлено в этой Активации. */
  breathOfAbyssUsed?: boolean;
  /** «Око Вихря» уже использовано в этом Ходу. */
  okoWhirlTurn?: number;
  /** «Дыхание Бездны» даёт Боевое Безумие до конца Активации. */
  forcedMeleeUntilActivation?: boolean;
  /** «На Грани Слияния»: убит подходящий враг, трансформация в конце Активации. */
  nagraniReady?: boolean;
  /** «Благословение Отраакса» уже оплачено в этой Активации. */
  blessingOtraaksUsed?: boolean;
  /** «Мы-Покорители!»: переброс красного/белого кубика уже использован. */
  weConquerorsRedUsed?: boolean;
  weConquerorsWhiteUsed?: boolean;
  /** «Быстрая Перезарядка» уже использована в этой Активации. */
  quickReloadUsed?: boolean;
  /** «Хадир-айн»: бонусы к действиям с правилом «Контроль». */
  hadirControlAttack?: number;
  hadirControlMastery?: number;
  hadirControlAgility?: number;
  /** «Слово Войны»: бонус Кубиков Дистанционной Атаки до конца Хода. */
  rangedAttackBonus?: number;
  /** «Вдохновение»: +1 красный кубик к любым Действиям до конца Хода. */
  inspiredUntilTurn?: boolean;
  /** «Ускорение»: временный бонус к Шагу до конца Активации. */
  movementBonus?: number;
  /** «Ускорение»: временный бонус к Бегу до конца Активации. */
  runBonus?: number;
  /** «Сломать Доспех»: цель не бросает Кубики Защиты до конца Активации. */
  noShieldDiceUntilActivation?: boolean;
  /** «Метка Солнца»: +1 к урону Дистанционных Атак до конца Активации. */
  rangedDamageBonus?: number;
  /** «Световой Мираж»/«Размытый Облик»: нельзя выбрать целью Дистанционной Атаки. */
  untargetableByRangedUntilActivation?: boolean;
  /** «Полёт»: уровень полёта до конца Активации. */
  flightLevel?: number;
  /** «Толстая Шкура»: игнорирует Бронебойность, Пробивание и Сокрушительный Урон. */
  ignoreArmorRules?: boolean;
  /** «Укреплённые Пластины»: игнорирует только Бронебойность и Пробивание. */
  ignoreArmorPiercing?: boolean;
  /** «Проводник Смерти»: уровень способности. */
  deathConduitLevel?: number;
  /** Временный бонус к уровню «Проводника Смерти» до конца Активации. */
  deathConduitBonus?: number;
  /** «Чемпион Терновника»: Вытягивание Жизни у Атак Ближнего Боя до конца Активации. */
  meleeLifeDrainUntilActivation?: boolean;
  /** Ход, в котором уже срабатывала способность «Зомби». */
  zombieSaveTurn?: number;
  /** Ход, в котором уже срабатывала «Сыворотка Не-Жизни». */
  serumSaveTurn?: number;
  /** «Возвратить к Не-Жизни» уже срабатывала в текущей Активации. */
  unlifeUsedActivation?: boolean;
  /**
   * Проваленный бросок спасения от смерти. Миниатюра уже с 0 Жизней, но ещё
   * не убита: открыто окно «Не-Жизни» и «Усиленной Сыворотки».
   */
  pendingDeathSave?: PendingDeathSave;
  /** Временные Плитки Действий, добавленные Картой Бога. */
  temporaryActionTiles?: ActionTile[];
  /** «Случайные Эфирнации»: оставшаяся колода карт. */
  ethermationDeck?: string[];
  /** «Случайные Эфирнации»: карта, открытая в текущем Ходу. */
  ethermationCard?: string;
  /** «Воля Света»/«Укрепить Доспех»: бонус Защиты против видов урона. */
  defenseBonusVsType?: Partial<Record<DamageType, number>>;
  /** Иммунитет к видам урона от Карт Богов до конца Активации. */
  damageImmunities?: DamageType[];
  /** Штраф к Шагу/Бегу от Маркера «Замедление» до конца активации. */
  slowPenalty: number;
  /** «Призыв Терновника»: Шаг и Бег запрещены до конца активации. */
  noStepRunUntilActivation?: boolean;
  /** «Призыв Лиан»: Шаг и Бег запрещены до конца текущего Хода. */
  noStepRunUntilTurn?: boolean;
  /** id врагов, по которым миниатюра уже совершила Свободную Атаку в эту активацию. */
  freeAttacksUsed: string[];
  /** Признак того, что миниатюра убита (убирается с поля, но остаётся в списке). */
  dead?: boolean;
  /** Ход, в котором миниатюра погибла: «Возвращение» ищет умерших в текущем Ходу. */
  diedTurn?: number;
  /** «Смертельный Финал» уже отыгран при этой смерти. */
  deathFinaleResolved?: boolean;
  /** Событие смерти уже записано в структурированный журнал. */
  deathJournalRecorded?: boolean;
  /** Миниатюра была трансформирована и не может быть целью «Возвращения». */
  transformed?: boolean;
  /** Призванная миниатюра: источник и плата в начале Активации. */
  summoned?: {
    kind: string;
    /** Миниатюра, создавшая призыв. */
    sourceUnitId?: string;
    sourceName?: string;
    /** Призыв уничтожается вместе с источником. */
    dependsOnSource?: boolean;
    upkeepDomain?: DomainSlug;
    upkeepAmount?: number;
  };
  /** Пассивные бонусы назначенного снаряжения. */
  equipmentBonuses?: EquipmentBonuses;
  /** «Эфирный Компас Экспедитора» уже использован в этой Активации. */
  aetherCompassUsed?: boolean;
  /**
   * Шаг 3 «Расстановка»: миниатюра уже выставлена в зоне расстановки.
   * До выставления миниатюра не показывается на поле, не блокирует гексы
   * и не может быть активирована.
   */
  deployed: boolean;
  /** «Уйти под землю»: миниатюра вне поля до действия «Выйти на поверхность». */
  underground?: boolean;
  /** «Взлететь в небо»: миниатюра вне поля до «Удара с Небес». */
  airborne?: boolean;
  /** Гекс/Гексон, откуда миниатюра взлетела. */
  airborneOrigin?: HexCoord;
  /** «Поднять на Платформу»: миниатюра находится на платформе носителя. */
  onPlatform?: boolean;
  platformCarrierId?: string;
  /** «Призрачные Врата»: миниатюра убрана до конца Хода. */
  ghostGateRemoved?: boolean;
  /** Гекс/Гексон, где миниатюра ушла под землю. */
  burrowOrigin?: HexCoord;
  /** Ориентация следа на момент ухода под землю. */
  burrowOriginOrientation?: number;
  /**
   * Резерв: миниатюра не поместилась в зону расстановки (или игрок сам
   * отправил её туда). Активируется из Резерва по правилам scenario.txt.
   */
  reserve: boolean;
  /** «Атака с Фланга»: не выставлена на Шаге 3 и ждёт выхода в Фазе VI. */
  flankReady?: boolean;
  /** Ход, в котором миниатюра вышла с фланга. */
  flankEntryTurn?: number;
};

/** Именованная способность с карты: имя и текст для реестра эффектов. */
export type UnitAbilityInfo = {
  name: string;
  text: string;
};

/** Карта Бога, выбранная в колоду и используемая в бою. */
export type GodCardInput = {
  slug: string;
  name: string;
  faithCost: number | string | Record<DomainSlug, number> | null;
  domains?: DomainSlug[];
  tags: string[];
  rarity?: string;
  limit?: number;
  conditionText?: string | null;
  effectText?: string | null;
  imageUrl?: string | null;
};

/** Ожидающий выбор домена Веры после критического успеха. */
export type PendingFaithChoice = {
  id: string;
  player: PlayerId;
  unitId: string;
  unitName: string;
  amount: number;
  fromDomain: DomainSlug;
  domains: DomainSlug[];
};

/** Карта снаряжения, назначенная конкретной миниатюре. */
export type EquipmentCardInput = {
  slug: string;
  name: string;
  points: number;
  effectText?: string | null;
  /** Действие, которое карта добавляет носителю. */
  action?: ActionTile | null;
  /** Свойства/способности, которые карта даёт носителю. */
  properties?: string[];
  /** Разовый эффект уже использован, карта сброшена. */
  discarded?: boolean;
};

/**
 * Запись ростера, приходящая из ArmyBuilder: шаблон юнита из БД
 * плюс слаг его фракции. Координат здесь нет — их выдаёт `gameStore`.
 */
export type RosterUnitInput = {
  id: string;
  /** Стабильный слаг карточки: используется в аналитике после ребаланса. */
  slug?: string;
  name: string;
  factionSlug?: string;
  /** Портрет юнита (image_path из каталога armybuilder). */
  imageUrl?: string;
  /** Лицевая сторона двусторонней карты юнита. */
  cardImageUrl?: string;
  /** Обратная сторона двусторонней карты (рубашка с текстом умений). */
  cardBackImageUrl?: string;
  domain?: DomainSlug;
  faithDomains?: DomainSlug[];
  size: MiniSize;
  maxHp: number;
  movement: number;
  /** Дистанция «Бега» с карты; по умолчанию — удвоенный Шаг. */
  runMovement?: number;
  /** Карта разрешает «Шаг»/«Бег» (по умолчанию — да). */
  canStep?: boolean;
  canRun?: boolean;
  defensePool: DefensePool;
  /** «Техника»: особые правила машин и арки защиты. */
  technique?: boolean;
  defenseArcs?: DefenseArcs;
  attackTiles: ActionTile[];
  /** Атаки, напечатанные в тексте способностей. */
  specialAttackTiles?: ActionTile[];
  /** Плитки взяты с карты (см. Unit.cardActions). */
  cardActions?: boolean;
  /** Карта разрешает стандартное Действие «Исследовать». */
  canInvestigate?: boolean;
  /** Карта разрешает стандартное Действие «Взять предмет». */
  canTakeItem?: boolean;
  /** Ключевые слова карты для разбора свойств. */
  keywords?: string[];
  /** Именованные способности карты для реестра эффектов. */
  abilities?: UnitAbilityInfo[];
  /** Назначенные карты снаряжения. */
  equipment?: EquipmentCardInput[];
  /** Пассивные бонусы назначенного снаряжения. */
  equipmentBonuses?: EquipmentBonuses;
  /** Связанная группа: значение задаёт `expandUnitsForBattle`. */
  linkGroupId?: string;
  linkRole?: 'leader' | 'member';
  /** Составная миниатюра: одинаковый id у Головы и Хвоста. */
  compositeGroupId?: string;
  compositeRole?: 'head' | 'tail';
  /** Группа «Совместная Активация»: значение задаёт `expandUnitsForBattle`. */
  coActivationGroupId?: string;
  isLeader?: boolean;
  points: number;
};

/**
 * Виды Ландшафта.
 *  - ruins/etherCrystals — Объёмный Ландшафт (даёт Укрытие, занимает 1 гексон);
 *  - flame/swamp/quicksand/deepWater — Опасный Ландшафт.
 */
export type TerrainType =
  | 'plain'
  | 'ruins'
  | 'etherCrystals'
  | 'flame'
  | 'swamp'
  | 'quicksand'
  | 'deepWater';

export type TerrainData = {
  type: TerrainType;
  /** Бонус Кубиков Защиты от укрытия (для Объёмного Ландшафта — 0: укрытие
   *  работает через невидимость, а не через бонусные кубики). */
  coverBonus: number;
};

export const TERRAIN_LABEL: Record<TerrainType, string> = {
  plain: 'Равнина',
  ruins: 'Руины Весторна',
  etherCrystals: 'Кристаллы Эфирита',
  flame: 'Пламенная Земля',
  swamp: 'Губительная Топь',
  quicksand: 'Зыбучие Пески',
  deepWater: 'Глубокая Вода',
};

/** Объёмный Ландшафт даёт Укрытие (цель пропадает из видимости). */
export const isCoverTerrain = (type: TerrainType): boolean =>
  type === 'ruins' || type === 'etherCrystals';

/** Опасный Ландшафт срабатывает при входе/начале/конце активации. */
export const isHazardTerrain = (type: TerrainType): boolean =>
  type === 'flame' || type === 'swamp' || type === 'quicksand' || type === 'deepWater';

/** Эфирный Вихрь: запас Эфира, приверженность и домен. */
export type Whirlwind = {
  id: string;
  /** Гексон, который занимает вихрь (центр «цветка» из 7 гексов). */
  position: HexCoord;
  etherCrystals: number;
  /** Приверженность: чей игрок контролирует вихрь (null — нейтрален). */
  allegiance: PlayerId | null;
  /** Домен, к которому вихрь привержен. */
  domain: DomainSlug | null;
  /** Направление стороны «Успех + Успех» (индекс направления Гексонов 0–5). */
  orientation?: number;
  /** Вихрь-смерч (сценарий 16): приверженность определяется при каждом взаимодействии. */
  isMaelstrom?: boolean;
  /** Вихрь из схемы сценария: двигается только по правилам сценария. */
  special?: boolean;
  /** Вихрь стоял на поле с начала партии (сценарии 2, 10, 15, 16). */
  initial?: boolean;
  /** «Кулон Эфирного Стасиса»: пропустить следующее движение в Фазе V. */
  skipNextMove?: boolean;
};

/**
 * Идентификатор зоны расстановки. У каждого сценария две зоны: одну выбирает
 * Атакующий Игрок (Шаг 3), во вторую выставляется его противник.
 */
export type DeploymentZoneId = 'west' | 'east';

export type DeploymentZone = {
  id: DeploymentZoneId;
  /** Игрок, который выставляется в этой зоне (назначается на Шаге 3). */
  player: PlayerId | null;
  /** Гексоны (центры) зоны расстановки согласно схеме сценария. */
  hexsons: HexCoord[];
  /** Подпись стороны света по схеме: Верхняя/Нижняя/Западная/Восточная. */
  label?: string;
};

/**
 * Этапы подготовки партии (Шаги 1–3 structure_game.txt).
 *  - scenario   — выбран сценарий, поле ещё не подготовлено;
 *  - initiative — Шаг 2: бросок инициативы тремя Кубиками Атаки;
 *  - attacker   — победитель инициативы выбирает Атакующего Игрока;
 *  - zone       — Атакующий Игрок выбирает зону расстановки;
 *  - deployment — Шаг 3: поочерёдное выставление миниатюр и Резерв;
 *  - complete   — подготовка завершена, начинается первый Ход.
 */
export type SetupStage =
  | 'scenario'
  | 'initiative'
  | 'attacker'
  | 'zone'
  | 'deployment'
  | 'complete';

export const SETUP_STAGE_LABEL: Record<SetupStage, string> = {
  scenario: 'Шаг 1: Подготовка к игре',
  initiative: 'Шаг 2: Определение Инициативы',
  attacker: 'Шаг 2: Выбор Атакующего Игрока',
  zone: 'Шаг 3: Зона расстановки',
  deployment: 'Шаг 3: Расстановка',
  complete: 'Подготовка завершена',
};

/** Маркер Сценария: Переносимый, Связанный, Пленник, общий или Эфирная Нежить. */
export type ScenarioMarkerKind =
  | 'portable'
  | 'bound'
  | 'prisoner'
  | 'common'
  | 'undead'
  | 'lindwurmTail';

/** Лицевая сторона сценарного артефакта/реликвии. */
export type ScenarioArtifactId =
  | 'livingMetalShield'
  | 'bloodStone'
  | 'skyWings'
  | 'obfuscationSphere'
  | 'ringOfFour'
  | 'doomBlade'
  | 'cursedHorn'
  | 'blackStone'
  | 'eternalHungerDagger'
  | 'weaknessRing'
  | 'stoneTorgvar'
  | 'stoneOtraaks'
  | 'stoneRouna'
  | 'stoneNoktiis';

/**
 * Иконки Маркеров Сценария (scenario.txt, раздел «Маркеры Сценария»):
 *  - Переносимый — миниатюра может нести его с собой;
 *  - Связанный — снимается только при выполнении условия сценария;
 *  - Пленник — «Общий Маркер», забирается действием «Взять Предмет»;
 *  - Общий — переворачивается и открывает свою сторону по правилам сценария.
 */
export const SCENARIO_MARKER_ICON: Record<ScenarioMarkerKind, string> = {
  portable: '🎒',
  bound: '⛓️',
  prisoner: '🧍',
  common: '❔',
  undead: '💀',
  lindwurmTail: '➰',
};

export const SCENARIO_MARKER_LABEL: Record<ScenarioMarkerKind, string> = {
  portable: 'Переносимый Маркер',
  bound: 'Связанный Маркер',
  prisoner: 'Пленник (Общий Маркер)',
  common: 'Общий Маркер',
  undead: 'Эфирная Нежить',
  lindwurmTail: 'Хвост Линдвурма',
};

export type ScenarioMarker = {
  id: string;
  kind: ScenarioMarkerKind;
  position: HexCoord;
  /** Союзный/вражеский статус маркера. */
  owner: PlayerId | null;
  /** id миниатюры-носителя (для Переносимых, Связанных и Пленников). */
  carrierUnitId: string | null;
  /** Исходная принадлежность по схеме сценария (для «Саботажа» и «Жатвы»). */
  homeOwner?: PlayerId | null;
  /** Артефакт/реликвия на лицевой стороне (сценарии 2, 5, 8). */
  artifactId?: ScenarioArtifactId;
  /** Домен закрытого маркера «Утерянной Реликвии» (для стороны Торгвара). */
  relicDomain?: DomainSlug;
  /** Маркер ещё не перевёрнут действием «Взять Предмет». */
  revealed?: boolean;
  /** Эфирный Заряд «Саботажа»: маркер переносится и взрывается в конце хода. */
  isCharge?: boolean;
  /** «Эфирный Колодец»: в Гекс нельзя вставать, в него сдают Кристаллы. */
  isWell?: boolean;
  /** «Порталы»: маркер Торгвара, образующий пару с другим Порталом. */
  isPortal?: boolean;
  /** Общий ключ пары Порталов. */
  portalPairId?: string;
  /** Сколько Кристаллов Эфира сдано в Колодец. */
  wellCrystals?: number;
  /** Защита и Жизни маркеров-пленников и Эфирной Нежити. */
  defense?: number;
  hp?: number;
  maxHp?: number;
  /** Накопленный урон по Эфирной Нежити (для распределения ПО). */
  damageBy?: Partial<Record<PlayerId, number>>;
  /** Игрок, из Второй Цели которого возникла эта Эфирная Нежить. */
  transformedFrom?: PlayerId;
};

/**
 * «Ядовитое облако»: маркер на Гексоне (вся область «цветка»), который
 * держится до начала Фазы V. `position` — центр Гексона.
 */
export type PoisonCloud = {
  id: string;
  position: HexCoord;
  level: 1 | 2 | 3;
  owner: PlayerId;
  sourceUnitId?: string;
  createdTurn: number;
};

/** «Дымовой заряд»: облако на весь Гексон, дающее Укрытие и Плохую Видимость. */
export type SmokeCharge = {
  id: string;
  /** Центр Гексона, накрытого облаком. */
  position: HexCoord;
  owner: PlayerId;
  sourceUnitId?: string;
  createdTurn: number;
};

/** Фазы Хода (Фазы I–VI). */
export type TurnPhase =
  | 'startOfTurn'
  | 'drawGodCard'
  | 'initiative'
  | 'activation'
  | 'whirlwindMovement'
  | 'endOfTurn';

export const TURN_PHASE_LABEL: Record<TurnPhase, string> = {
  startOfTurn: 'Фаза I: Начало хода',
  drawGodCard: 'Фаза II: Взятие карты Богов',
  initiative: 'Фаза III: Бросок инициативы',
  activation: 'Фаза IV: Активация миниатюр',
  whirlwindMovement: 'Фаза V: Движение вихрей',
  endOfTurn: 'Фаза VI: Конец хода',
};

/** Шаги Активации (1–8). */
export type ActivationStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Результат броска на Инициативу (3 Кубика Атаки). */
export type InitiativeRoll = {
  player: PlayerId;
  dice: DieResult[];
  criticals: number;
  successes: number;
};

/** Запись в журнале партии. */
export type BattleLog = {
  id: string;
  text: string;
  timestamp: number;
  /** Шаг правил, к которому относится запись (для обучающего лога). */
  step?: string;
};

/** Машиночитаемое событие журнала: кто, что, кем и с каким результатом. */
export type BattleLogEventType =
  | 'battle_start'
  | 'setup'
  | 'initiative'
  | 'deployment'
  | 'turn_start'
  | 'phase'
  | 'activation_start'
  | 'activation_end'
  | 'move'
  | 'action'
  | 'attack'
  | 'reaction'
  | 'damage'
  | 'death'
  | 'status'
  | 'summon'
  | 'god_card'
  | 'ethereal'
  | 'whirlwind'
  | 'vp'
  | 'match_end'
  | 'agent_decision'
  | 'system';

export type BattleLogUnitRef = {
  id: string;
  name: string;
  player: PlayerId;
};

export type BattleLogActionRef = {
  id: string;
  name: string;
  kind?: string;
  timeCost?: number;
};

/**
 * Структурированная запись журнала. Хранится рядом с текстовыми записями и
 * привязана к тому же Ходу/Фазе; `data` содержит детали конкретного события
 * (броски, урон, путь, идентификаторы эффектов) в JSON-совместимом виде.
 */
export type BattleLogEvent = {
  id: string;
  timestamp: number;
  turn: number;
  phase: TurnPhase;
  step?: string;
  type: BattleLogEventType;
  player?: PlayerId;
  actor?: BattleLogUnitRef;
  target?: BattleLogUnitRef;
  action?: BattleLogActionRef;
  from?: HexCoord;
  to?: HexCoord;
  amount?: number;
  data?: Record<string, unknown>;
};
