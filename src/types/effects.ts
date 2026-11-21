import type { DamageType, MiniStatus, StateMarker } from './game';

/** Источник атаки: вид урона, вид боя или Эфирная Атака. */
export type AttackSource = DamageType | 'melee' | 'ranged' | 'ether';

export type DamageDefense = {
  source: AttackSource;
  level: number;
  /** Маркер, который Защита не даёт наложить. */
  blocksMarker: StateMarker | null;
};

export type DamageVulnerability = {
  source: AttackSource;
  level: number;
  /** Маркер, который накладывает Уязвимость при получении урона. */
  marker: StateMarker | null;
};

/** Свойства Миниатюры, разобранные из ключевых слов карты. */
export type UnitProperties = {
  defenses: DamageDefense[];
  vulnerabilities: DamageVulnerability[];
  immunities: AttackSource[];
  /** Источники, от которых карта запрещает любые Маркеры Эффекта. */
  blocksAllMarkerSources?: AttackSource[];
  /** «Техника»: машина с особыми защитными правилами. */
  technique?: boolean;
  /** «Регенерация» — уровень 1–2. */
  regenerationLevel?: number;
  /** «Проводник Смерти» — уровень способности. */
  deathConduitLevel?: number;
  /** «Проводник Жизни» — уровень способности. */
  lifeConduitLevel?: number;
  /** «Полёт» — уровень 1–2. */
  flightLevel?: number;
  /** «Любимец Богов»: нельзя выбирать целью Карт Богов оппонента. */
  godCardTargetImmune?: boolean;
  /** «Доспех Молнии»: нельзя выбирать вторичной целью электрической цепи. */
  chainImmuneElectric?: boolean;
};

/**
 * Триггеры эффектов карт. Пока используется только разбор пассивных
 * свойств; тип задаёт единый формат для способностей, снаряжения,
 * заклинаний и Карт Богов в следующих шагах.
 */
export type EffectTrigger =
  | 'passive'
  | 'activationStart'
  | 'activationEnd'
  | 'onAttackRoll'
  | 'onDefenseRoll'
  | 'onDamageDealt'
  | 'onDamageTaken'
  | 'cast';

export type EffectCondition = {
  attackKind?: 'melee' | 'ranged';
  damageType?: DamageType;
  ether?: boolean;
  /** У цели есть этот Маркер Состояния. */
  stateMarker?: StateMarker;
  status?: MiniStatus;
  keyword?: string;
  maxRange?: number;
  /** Цель должна иметь/не иметь ключевое слово. */
  targetKeyword?: string;
  targetNotKeyword?: string;
  /** Цель ранена (не полный запас Жизней). */
  targetWounded?: boolean;
  /** Статус цели, например Голод. */
  targetStatus?: MiniStatus;
};

/** Контекст боевого окна для выбора сработавших эффектов. */
export type EffectRuntimeContext = {
  trigger: EffectTrigger;
  attackKind?: 'melee' | 'ranged';
  damageType?: DamageType;
  ether?: boolean;
  targetKeywords?: string[];
  targetWounded?: boolean;
  targetStatuses?: MiniStatus[];
  targetStateMarkers?: StateMarker[];
  range?: number;
};

export type EffectOperation =
  | { op: 'pool'; pool: 'attack' | 'mastery' | 'defense' | 'agility'; amount: number }
  | { op: 'reroll'; step: 4 | 5 | 8 | 9; count: number; face: 'blank' | 'success' | 'critical' }
  | { op: 'damage'; amount: number; damageType?: DamageType }
  | { op: 'heal'; amount: number }
  | { op: 'stateMarker'; marker: StateMarker }
  | { op: 'status'; status: MiniStatus }
  | { op: 'immunity'; sources: AttackSource[] }
  | { op: 'defense'; sources: AttackSource[]; level: number }
  | { op: 'vulnerability'; sources: AttackSource[]; level: number }
  | { op: 'redirectDamage' }
  | { op: 'move'; distance: number }
  | { op: 'note'; text: string };

export type EffectDefinition = {
  id: string;
  name: string;
  trigger: EffectTrigger;
  condition?: EffectCondition;
  operations: EffectOperation[];
  /** Исходный текст карты для отображения игроку. */
  text?: string;
};
