/**
 * Эвристические профили всего снаряжения.
 *
 * Числа — не правила, а приоритеты для бота: насколько карта усиливает
 * атаку/защиту/мобильность/исследование и насколько полезна как действие.
 * Пассивные бонусы дополнительно читаются из `equipmentBonuses` юнита.
 */
export type EquipmentProfile = {
  attack: number;
  defense: number;
  mobility: number;
  investigate: number;
  utility: number;
  consumable?:
    | 'heal'
    | 'poisonCleanse'
    | 'markerCleanse'
    | 'panicCleanse'
    | 'burningCleanse'
    | 'stunCleanse'
    | 'slowCleanse'
    | 'defensive'
    | 'movement'
    | 'faith';
};

const NONE: EquipmentProfile = {
  attack: 0,
  defense: 0,
  mobility: 0,
  investigate: 0,
  utility: 0,
};

const PROFILES: Record<string, EquipmentProfile> = {
  amulet_forest_blessing: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 1 },
  amulet_divine_gaze: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 2 },
  ap_shells: { attack: 3, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  chaos_grenade: { attack: 1, defense: 0, mobility: 0, investigate: 0, utility: 4 },
  armor_opsor: { attack: 0, defense: 3, mobility: 0, investigate: 0, utility: 1 },
  seed_stock: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 4 },
  food_supplies: { attack: 2, defense: 1, mobility: 0, investigate: 0, utility: 1, consumable: 'defensive' },
  seal_fire_defence: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 1, consumable: 'defensive' },
  will_potion: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'panicCleanse' },
  healing_potion: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 0, consumable: 'heal' },
  frost_potion: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'burningCleanse' },
  potion_of_purity: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'markerCleanse' },
  clarity_potion: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'stunCleanse' },
  symbol_of_faith: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 1 },
  fate_cards: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  blades_of_bloodthirst: { attack: 3, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  shroud_ring: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 0 },
  ring_of_resistance: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0 },
  wild_force_pendant: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 3 },
  assassins_pendant: { attack: 2, defense: 1, mobility: 0, investigate: 0, utility: 0 },
  stasis_pendant: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 3 },
  scions_mask: { attack: 0, defense: 3, mobility: 0, investigate: 0, utility: 1 },
  mark_wild_rage: { attack: 3, defense: 0, mobility: 0, investigate: 0, utility: 0 },
  sword_lightning: { attack: 4, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  sword_despis: { attack: 3, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  inevitable_merger: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 2 },
  leather_sling: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 0 },
  champions_glove: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 2 },
  seal_of_the_eradication_of_heresy: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 3 },
  seal_faith: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 2, consumable: 'faith' },
  seal_chasm_wings: { attack: 0, defense: 0, mobility: 3, investigate: 0, utility: 1, consumable: 'movement' },
  garkrand_seal: { attack: 0, defense: 3, mobility: 0, investigate: 0, utility: 0, consumable: 'defensive' },
  portal_stone: { attack: 0, defense: 0, mobility: 3, investigate: 0, utility: 2 },
  staff_fireheart: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 0 },
  belt_strength: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0 },
  call_of_the_roots: { attack: 0, defense: 0, mobility: 3, investigate: 0, utility: 1, consumable: 'movement' },
  chasm_minion: { attack: 1, defense: 1, mobility: 0, investigate: 0, utility: 0 },
  antidote: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'poisonCleanse' },
  axe_harverster: { attack: 4, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  signal_device: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 4 },
  captain_symbol: { attack: 1, defense: 0, mobility: 0, investigate: 0, utility: 2 },
  warming_potion: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 0, consumable: 'slowCleanse' },
  planned_ambush: { attack: 0, defense: 0, mobility: 0, investigate: 0, utility: 2 },
  flame_stabilizer: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 0 },
  absorption_sphere: { attack: 0, defense: 1, mobility: 0, investigate: 0, utility: 2 },
  thorny_mace: { attack: 3, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  thorn_armor: { attack: 1, defense: 2, mobility: 0, investigate: 0, utility: 0 },
  reinforced_plates: { attack: 0, defense: 3, mobility: 0, investigate: 0, utility: 0, consumable: 'defensive' },
  lion_shield: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 0 },
  necro_horse: { attack: 0, defense: 2, mobility: -1, investigate: 0, utility: 0 },
  improved_serum: { attack: 0, defense: 2, mobility: 0, investigate: 0, utility: 1 },
  black_lute: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 1 },
  aether_compass: { attack: 0, defense: 0, mobility: 0, investigate: 3, utility: 0 },
  poison_arrows: { attack: 2, defense: 0, mobility: 0, investigate: 0, utility: 1 },
};

export const hasEquipmentProfile = (slug: string): boolean => slug in PROFILES;

export const equipmentProfileFor = (slug: string): EquipmentProfile =>
  PROFILES[slug] ?? NONE;

export const equipmentProfilesOf = (unit: {
  equipment?: Array<{ slug: string; discarded?: boolean }>;
}): EquipmentProfile[] =>
  (unit.equipment ?? [])
    .filter(item => !item.discarded)
    .map(item => equipmentProfileFor(item.slug));

export const equipmentAttackScore = (unit: {
  equipment?: Array<{ slug: string; discarded?: boolean }>;
  equipmentBonuses?: {
    attackAgility?: number;
    rangedTimeReduction?: number;
    noCounter?: boolean;
  };
}): number => {
  const profiles = equipmentProfilesOf(unit);
  const base = profiles.reduce((total, profile) => total + profile.attack, 0);
  return (
    base +
    (unit.equipmentBonuses?.attackAgility ?? 0) * 1.2 +
    (unit.equipmentBonuses?.rangedTimeReduction ?? 0) * 0.4 +
    (unit.equipmentBonuses?.noCounter ? 0.4 : 0)
  );
};

export const equipmentDefenseScore = (
  unit: {
    equipment?: Array<{ slug: string; discarded?: boolean }>;
    equipmentBonuses?: {
      defenseVsType?: Record<string, number>;
      defenseVsGodCards?: number;
      rangedRangeReduction?: number;
    };
  },
  damageType?: string,
): number => {
  const profiles = equipmentProfilesOf(unit);
  const base = profiles.reduce((total, profile) => total + profile.defense, 0);
  return (
    base +
    (damageType
      ? (unit.equipmentBonuses?.defenseVsType?.[damageType] ?? 0) * 1.5
      : 0) +
    (unit.equipmentBonuses?.defenseVsGodCards ?? 0) * 0.5 +
    (unit.equipmentBonuses?.rangedRangeReduction ?? 0) * 0.5
  );
};

export const equipmentInvestigateScore = (unit: {
  equipment?: Array<{ slug: string; discarded?: boolean }>;
}): number =>
  equipmentProfilesOf(unit).reduce(
    (total, profile) => total + profile.investigate,
    0,
  );

export const equipmentMobilityScore = (unit: {
  equipment?: Array<{ slug: string; discarded?: boolean }>;
}): number =>
  equipmentProfilesOf(unit).reduce(
    (total, profile) => total + profile.mobility,
    0,
  );

export const equipmentActionScore = (
  unit: {
    equipment?: Array<{ slug: string; discarded?: boolean }>;
    statuses?: string[];
    hp?: number;
    maxHp?: number;
  },
  actionId: string,
): number => {
  if (!actionId.startsWith('equip:')) return 0;
  const slug = actionId.slice('equip:'.length);
  if (
    !(unit.equipment ?? []).some(
      item => item.slug === slug && !item.discarded,
    )
  ) {
    return 0;
  }
  // «Запасы Пищи» уже дают Разгул: повторное использование сбросит карту
  // без лечения и без нового статуса. При Голоде обмен на Разгул имеет
  // смысл только как лечение, а не как обычный бафф.
  if (slug === 'food_supplies') {
    if (unit.statuses?.includes('rampage')) return 0;
    if (
      unit.statuses?.includes('hunger') &&
      unit.hp !== undefined &&
      unit.maxHp !== undefined &&
      unit.hp > Math.ceil(unit.maxHp / 2)
    ) {
      return 0;
    }
  }
  const profile = equipmentProfileFor(slug);
  return profile.utility + profile.attack;
};

export type ConsumableTag = NonNullable<EquipmentProfile['consumable']>;

/** Ситуация, в которой бот решает, стоит ли применять расходник. */
export type ConsumableContext = {
  preserveHunger?: boolean;
  /** Бот собирается использовать Бег в этой Активации. */
  wantsRun?: boolean;
  /** Миниатюре нужно сократить дистанцию до врага или цели. */
  needsMovement?: boolean;
  /** Миниатюра под угрозой атаки до начала следующего Хода. */
  threatened?: boolean;
  /** Миниатюра специализируется на ближнем бою. */
  meleeFocused?: boolean;
  /** Враг умеет пробивать броню — актуальны «Укреплённые Пластины». */
  armorPiercingIncoming?: boolean;
  /** Рядом есть союзник, на которого можно перенести урон «Печатью Сотника». */
  allyWithin1?: boolean;
  /** Не хватает Веры на Карту Бога — актуальна «Печать Истовой Веры». */
  wantsFaith?: boolean;
};

/** Приоритет расходников: лечение и снятие состояний раньше баффов. */
const CONSUMABLE_PRIORITY: ConsumableTag[] = [
  'heal',
  'poisonCleanse',
  'markerCleanse',
  'panicCleanse',
  'burningCleanse',
  'stunCleanse',
  'slowCleanse',
  'defensive',
  'movement',
  'faith',
];

/** Первый расходник, который стоит применить сейчас. */
export const recommendedConsumable = (
  unit: {
    id: string;
    hp: number;
    maxHp: number;
    timeMarkers?: number;
    stateMarkers: string[];
    statuses?: string[];
    equipment?: Array<{ slug: string; discarded?: boolean }>;
  },
  context: ConsumableContext = {},
): string | null => {
  const candidates: Array<{
    slug: string;
    tag: ConsumableTag;
    score: number;
  }> = [];
  const markers = new Set(unit.stateMarkers);
  const missing = Math.max(0, unit.maxHp - unit.hp);
  const lowHp = unit.hp <= Math.ceil(unit.maxHp / 2);
  const threatened = Boolean(context.threatened);
  for (const item of unit.equipment ?? []) {
    if (item.discarded) continue;
    const tag = equipmentProfileFor(item.slug).consumable;
    if (!tag) continue;
    let score = -1;
    if (tag === 'heal') {
      if (missing <= 0) continue;
      score = 100 + missing * 2 + (markers.has('bleeding') ? 6 : 0);
    } else if (tag === 'poisonCleanse') {
      if (!markers.has('poisoned')) continue;
      score = 92;
    } else if (tag === 'markerCleanse') {
      if (unit.stateMarkers.length === 0) continue;
      score = 88 + unit.stateMarkers.length * 3;
    } else if (tag === 'panicCleanse') {
      if (!markers.has('panic')) continue;
      score = 84;
    } else if (tag === 'burningCleanse') {
      if (!markers.has('burning')) continue;
      score = 82;
    } else if (tag === 'stunCleanse') {
      if (!markers.has('stunned')) continue;
      score = 70;
    } else if (tag === 'slowCleanse') {
      if (!markers.has('slowed')) continue;
      score = 50;
    } else if (tag === 'defensive') {
      if (item.slug === 'food_supplies') {
        if (context.preserveHunger || unit.statuses?.includes('rampage')) continue;
        // Разгул запрещает Бег: не включаем его в план перед Рывком/Бегом.
        if (context.wantsRun && unit.hp > 2) continue;
        // При Голоде обмен оправдан, если миниатюра рискует погибнуть или
        // не полагается на ближний бой. Иначе +1 атака/движение ценнее.
        if (
          unit.statuses?.includes('hunger') &&
          unit.hp > 2 && !threatened &&
          (context.meleeFocused || unit.hp > Math.ceil(unit.maxHp / 2))
        ) {
          continue;
        }
        score = 35 + (lowHp ? 20 : 0) + (threatened ? 10 : 0);
      } else {
        // Защитные карты полезны не только при низком HP, но и под угрозой.
        if (!threatened && !lowHp) continue;
        if (item.slug === 'garkrand_seal' && !context.allyWithin1) continue;
        score =
          40 +
          (lowHp ? 20 : 0) +
          (threatened ? 12 : 0) +
          (context.armorPiercingIncoming && item.slug === 'reinforced_plates'
            ? 10
            : 0);
      }
    } else if (tag === 'movement') {
      // Мобилизационные карты не тратятся, если сокращать дистанцию не нужно.
      if (!context.needsMovement && !context.wantsRun) continue;
      score = 30 + (context.needsMovement ? 8 : 0);
    } else if (tag === 'faith') {
      // Печать Истовой Веры тратит Маркер Времени и нужна только при
      // нехватке Веры под карту из руки.
      if (!context.wantsFaith || (unit.timeMarkers ?? 0) < 1) continue;
      score = 25;
    }
    if (score < 0) continue;
    candidates.push({ slug: item.slug, tag, score });
  }
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      CONSUMABLE_PRIORITY.indexOf(a.tag) - CONSUMABLE_PRIORITY.indexOf(b.tag),
  );
  return candidates[0]?.slug ?? null;
};
