import type {
  ActionTile,
  DamageType,
  DomainSlug,
  MiniSize,
  MiniStatus,
  StateMarker,
} from '../types/game';

export type SimpleGodCardOperation =
  | { op: 'damage'; amount: number; target: 'target' | 'allUnits' }
  | { op: 'heal'; amount: number; target: 'target' | 'allAllies' }
  | { op: 'marker'; markers: StateMarker[]; target: 'target' }
  | { op: 'status'; status: MiniStatus; target: 'target' }
  | { op: 'slow'; amount: number; target: 'target' }
  | {
      op: 'concentration';
      amount: number;
      defense?: number;
      target: 'target';
    }
  | { op: 'faith'; amount: number }
  | { op: 'immunity'; sources: DamageType[]; target: 'target' }
  | {
      op: 'defenseVsType';
      sources: DamageType[];
      amount: number;
      target: 'target';
    }
  | { op: 'noShieldDice'; target: 'target' }
  | { op: 'rangedDamage'; amount: number; target: 'target' }
  | { op: 'flight'; target: 'target' }
  | { op: 'untargetableRanged'; target: 'target' }
  | { op: 'giftOfLife'; target: 'target' }
  | { op: 'teamIgnoreArmor'; keyword: string }
  | { op: 'powerOfHooves'; target: 'target' }
  | { op: 'defenseBonus'; amount: number; target: 'target' }
  | { op: 'movementBonus'; small: number; large: number; target: 'target' }
  | { op: 'attackBonusAll'; melee: number; ranged: number }
  | { op: 'exhaust'; target: 'target' }
  | {
      op: 'execute';
      sizes: MiniSize[];
      livingOnly?: boolean;
      halfHpOrLess?: boolean;
      target: 'target';
    }
  | {
      op: 'damageByDiscard';
      base: number;
      cardSlug: string;
      target: 'target';
    }
  | { op: 'maxHpAllLiving'; small: number; large: number }
  | { op: 'statusTeam'; status: MiniStatus; keyword: string }
  | { op: 'recoverGodCard' }
  | {
      op: 'grantAction';
      action: Omit<ActionTile, 'id'>;
      target: 'target';
    }
  | { op: 'panicAll' }
  | { op: 'counterattackStage' }
  | { op: 'rerollAttackDice'; successful: boolean }
  | { op: 'blackthornWrath' }
  | {
      op: 'meleeModifier';
      target: 'target';
      attack?: number;
      mastery?: number;
      agility?: number;
      lifeDrain?: boolean;
      deathConduitBonus?: number;
      stepBonus?: { sizes: MiniSize[]; amount: number };
      requiresStatus?: MiniStatus;
      requiresDeathConduit?: boolean;
      onKill?: 'rampage';
    }
  | { op: 'vengeanceOfThorns'; target: 'target' }
  | { op: 'seedsOfDeath'; target: 'target' }
  | { op: 'strikeFromShadows'; target: 'target' }
  | {
      op: 'summonTwin';
      variant: 'woody' | 'hungry';
      target: 'target';
      placement: 'adjacent' | 'withinHexes';
      maxHexDistance?: number;
      requiresStatus?: MiniStatus;
      requiresSize?: MiniSize[];
      requiresKeyword?: string;
      upkeep?: { domain: DomainSlug; amount: number };
      attackNearest?: boolean;
    }
  | { op: 'summonAlraun'; target: 'target'; limit: number }
  | { op: 'summonUntoten'; target: 'target'; count: number }
  | { op: 'takeControl'; target: 'target' }
  | { op: 'forcedMeleeAttack'; target: 'target' }
  | { op: 'initiativeBonus'; amount: number }
  | { op: 'denyCard' }
  | {
      op: 'openGodHexChoice';
      kind:
        | 'quicksand'
        | 'lightMirage'
        | 'rift'
        | 'decay'
        | 'dustFist'
        | 'callAether'
        | 'ritualPain'
        | 'tornado'
        | 'teleport'
        | 'bellyEmptying'
        | 'ghostGate';
    }
  | { op: 'backToNature'; target: 'target' }
  | { op: 'spoilage' }
  | { op: 'foretell' }
  | { op: 'reconnaissance' }
  | { op: 'randomMarkers'; count: number; target: 'target' }
  | { op: 'chaosRay'; target: 'target' }
  | {
      op: 'godAttack';
      target: 'target' | 'allUnits';
      action: Omit<ActionTile, 'id'>;
      markerBefore?: StateMarker[];
      blindNearby?: number;
      burningIfFlammable?: boolean;
      panicAfter?: boolean;
    }
  | { op: 'punishment' }
  | { op: 'returnUnit'; target: 'target' }
  | { op: 'restlessness'; target: 'target' }
  | { op: 'flamingEarth'; target: 'target' }
  | { op: 'revelryBreakthrough'; target: 'target' }
  | { op: 'unlifeWindow' }
  | { op: 'attackNearest'; target: 'target'; maxDistance: number }
  | { op: 'mastersWord'; target: 'target' }
  | { op: 'spur'; target: 'target' }
  | { op: 'feast'; target: 'target' }
  | { op: 'shieldOfFire' };

/**
 * Простые эффекты Карт Богов без выбора Гекса и особых окон.
 * Остальные карты пока остаются в специализированном resolver.
 */
export const SIMPLE_GOD_CARD_EFFECTS: Record<
  string,
  SimpleGodCardOperation[]
> = {
  healing: [{ op: 'heal', amount: 1, target: 'target' }],
  recovery: [{ op: 'heal', amount: 2, target: 'target' }],
  wave_of_life: [{ op: 'heal', amount: 1, target: 'allAllies' }],
  growth_of_faith: [{ op: 'faith', amount: 3 }],
  lightning: [
    {
      op: 'godAttack',
      target: 'target',
      markerBefore: ['stunned'],
      action: {
        name: 'Молния',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        damageType: 'electric',
        pool: { attack: 1, agility: 0, mastery: 0 },
      },
    },
  ],
  disease: [
    {
      op: 'marker',
      markers: ['poisoned', 'stunned', 'slowed'],
      target: 'target',
    },
  ],
  ignition: [{ op: 'marker', markers: ['burning'], target: 'target' }],
  poison_vine: [
    { op: 'marker', markers: ['poisoned'], target: 'target' },
    { op: 'slow', amount: 2, target: 'target' },
  ],
  slow_down: [{ op: 'slow', amount: 2, target: 'target' }],
  blindness: [{ op: 'status', status: 'blinded', target: 'target' }],
  thorn: [
    {
      op: 'godAttack',
      target: 'target',
      markerBefore: ['poisoned'],
      action: {
        name: 'Колючка',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        damageType: 'poison',
        pool: { attack: 2, agility: 0, mastery: 0 },
      },
    },
  ],
  despair: [
    {
      op: 'godAttack',
      target: 'target',
      panicAfter: true,
      action: {
        name: 'Отчаяние',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        pool: { attack: 5, agility: 0, mastery: 0 },
      },
    },
  ],
  hellfire: [
    {
      op: 'godAttack',
      target: 'target',
      action: {
        name: 'Адское Пламя',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 2,
        damageType: 'fire',
        area: 'region',
        pool: { attack: 4, agility: 0, mastery: 0 },
      },
    },
  ],
  sphere_of_fire: [
    {
      op: 'godAttack',
      target: 'target',
      action: {
        name: 'Сфера Огня',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 2,
        damageType: 'fire',
        area: 'area',
        pool: { attack: 3, agility: 0, mastery: 0 },
      },
    },
  ],
  chain_lightning: [
    {
      op: 'godAttack',
      target: 'target',
      action: {
        name: 'Цепная Молния',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 2,
        damageType: 'electric',
        chain: 'large',
        pool: { attack: 3, agility: 0, mastery: 0 },
      },
    },
  ],
  blackthorn_embrace: [
    {
      op: 'godAttack',
      target: 'target',
      action: {
        name: 'Объятия Терновника',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        lifeDrain: true,
        pool: { attack: 6, agility: 0, mastery: 0 },
      },
    },
  ],
  fire_rain: [
    {
      op: 'godAttack',
      target: 'allUnits',
      action: {
        name: 'Огненный Дождь',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        damageType: 'fire',
        area: 'field',
        pool: { attack: 6, agility: 0, mastery: 0 },
      },
    },
  ],
  inspiration: [
    {
      op: 'concentration',
      amount: 2,
      defense: 2,
      target: 'target',
    },
  ],
  battle_rage: [{ op: 'concentration', amount: 1, target: 'target' }],
  champion_of_death: [
    { op: 'concentration', amount: 1, target: 'target' },
  ],
  accuracy: [{ op: 'concentration', amount: 1, target: 'target' }],
  enchant_weapon: [
    { op: 'concentration', amount: 2, target: 'target' },
  ],
  flesh_into_light: [
    { op: 'immunity', sources: ['physical'], target: 'target' },
  ],
  shield_of_faith: [
    {
      op: 'immunity',
      sources: ['fire', 'cold', 'electric', 'poison'],
      target: 'target',
    },
  ],
  will_of_light: [
    {
      op: 'defenseVsType',
      sources: ['fire', 'cold', 'electric', 'poison'],
      amount: 2,
      target: 'target',
    },
  ],
  strengthen_the_armor: [
    {
      op: 'defenseVsType',
      sources: ['physical'],
      amount: 2,
      target: 'target',
    },
  ],
  break_the_armor: [{ op: 'noShieldDice', target: 'target' }],
  sun_mark: [{ op: 'rangedDamage', amount: 1, target: 'target' }],
  flight: [{ op: 'flight', target: 'target' }],
  blurred_appearance: [{ op: 'untargetableRanged', target: 'target' }],
  gift_of_life: [{ op: 'giftOfLife', target: 'target' }],
  thick_skin: [{ op: 'teamIgnoreArmor', keyword: 'Зурбаг' }],
  power_of_hooves: [{ op: 'powerOfHooves', target: 'target' }],
  agility: [{ op: 'defenseBonus', amount: 3, target: 'target' }],
  acceleration: [
    { op: 'movementBonus', small: 3, large: 1, target: 'target' },
  ],
  word_of_war: [{ op: 'attackBonusAll', melee: 2, ranged: 1 }],
  shackles_of_light: [{ op: 'exhaust', target: 'target' }],
  word_of_death: [
    {
      op: 'execute',
      sizes: ['infantry', 'big'],
      livingOnly: true,
      target: 'target',
    },
  ],
  breath_of_death: [
    {
      op: 'execute',
      sizes: ['infantry'],
      livingOnly: true,
      target: 'target',
    },
  ],
  approach_of_doom: [
    {
      op: 'execute',
      sizes: ['infantry'],
      livingOnly: true,
      halfHpOrLess: true,
      target: 'target',
    },
  ],
  extinction: [
    {
      op: 'damageByDiscard',
      base: 1,
      cardSlug: 'extinction',
      target: 'target',
    },
  ],
  dictates_of_life: [
    { op: 'maxHpAllLiving', small: 2, large: 3 },
  ],
  feast_of_zurbags: [
    { op: 'statusTeam', status: 'rampage', keyword: 'Зурбаг' },
  ],
  recover: [{ op: 'recoverGodCard' }],
  wave_of_fear: [{ op: 'panicAll' }],
  arist_hammer: [
    {
      op: 'grantAction',
      target: 'target',
      action: {
        name: 'Молот Ариста',
        kind: 'meleeAttack',
        timeCost: 1,
        range: 1,
        damage: 3,
        pool: { attack: 2, agility: 1, mastery: 2 },
        ether: true,
        description: 'Ближний бой · Эфирная атака · Урон 3 · 2⚔ 2✴ 1🌀',
      },
    },
  ],
  counterattack: [{ op: 'counterattackStage' }],
  interference: [{ op: 'rerollAttackDice', successful: true }],
  luck: [{ op: 'rerollAttackDice', successful: false }],
  vargat_gift: [
    {
      op: 'meleeModifier',
      attack: 1,
      mastery: 1,
      agility: 1,
      stepBonus: { sizes: ['infantry', 'largeInfantry'], amount: 1 },
      requiresStatus: 'hunger',
      onKill: 'rampage',
      target: 'target',
    },
  ],
  blackthorn_champion: [
    {
      op: 'meleeModifier',
      attack: 1,
      lifeDrain: true,
      deathConduitBonus: 1,
      requiresDeathConduit: true,
      target: 'target',
    },
  ],
  wrath_of_blackthorn: [{ op: 'blackthornWrath' }],
  seeds_of_death: [{ op: 'seedsOfDeath', target: 'target' }],
  strike_from_the_shadows: [
    { op: 'strikeFromShadows', target: 'target' },
  ],
  vengeance_of_thorns: [
    { op: 'vengeanceOfThorns', target: 'target' },
  ],
  woody_twin: [
    {
      op: 'summonTwin',
      variant: 'woody',
      target: 'target',
      placement: 'adjacent',
      requiresSize: ['infantry'],
      requiresKeyword: 'Древесный',
      upkeep: { domain: 'rouna', amount: 1 },
    },
  ],
  hungry_twin: [
    {
      op: 'summonTwin',
      variant: 'hungry',
      target: 'target',
      placement: 'withinHexes',
      maxHexDistance: 3,
      requiresStatus: 'hunger',
      requiresKeyword: 'Брумгар',
      attackNearest: true,
    },
  ],
  plant_a_seed: [
    { op: 'summonAlraun', target: 'target', limit: 2 },
  ],
  death_march: [
    { op: 'summonUntoten', target: 'target', count: 3 },
  ],
  word_of_power: [{ op: 'takeControl', target: 'target' }],
  madness: [{ op: 'forcedMeleeAttack', target: 'target' }],
  providence: [{ op: 'initiativeBonus', amount: 3 }],
  denial: [{ op: 'denyCard' }],
  quicksand: [{ op: 'openGodHexChoice', kind: 'quicksand' }],
  light_mirage: [{ op: 'openGodHexChoice', kind: 'lightMirage' }],
  rift: [{ op: 'openGodHexChoice', kind: 'rift' }],
  decay: [{ op: 'openGodHexChoice', kind: 'decay' }],
  dust_fist: [
    {
      op: 'godAttack',
      target: 'target',
      action: {
        name: 'Пылевой Кулак',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 2,
        area: 'region',
        pool: { attack: 3, agility: 0, mastery: 0 },
      },
    },
  ],
  call_of_the_aether: [{ op: 'openGodHexChoice', kind: 'callAether' }],
  ritual_of_pain: [{ op: 'openGodHexChoice', kind: 'ritualPain' }],
  tornado: [{ op: 'openGodHexChoice', kind: 'tornado' }],
  teleport: [{ op: 'openGodHexChoice', kind: 'teleport' }],
  belly_emptying: [{ op: 'openGodHexChoice', kind: 'bellyEmptying' }],
  ghost_gate: [{ op: 'openGodHexChoice', kind: 'ghostGate' }],
  back_to_nature: [{ op: 'backToNature', target: 'target' }],
  spoilage: [{ op: 'spoilage' }],
  foretell: [{ op: 'foretell' }],
  reconnaissance: [{ op: 'reconnaissance' }],
  current_of_chaos: [
    { op: 'randomMarkers', count: 2, target: 'target' },
  ],
  ray_of_chaos: [{ op: 'chaosRay', target: 'target' }],
  blades_of_flame: [
    {
      op: 'godAttack',
      target: 'target',
      markerBefore: ['burning'],
      action: {
        name: 'Клинки Пламени',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 1,
        damageType: 'fire',
        pool: { attack: 5, agility: 0, mastery: 0 },
      },
    },
  ],
  searing_beam: [
    {
      op: 'godAttack',
      target: 'target',
      blindNearby: 3,
      action: {
        name: 'Опаляющий Луч',
        kind: 'rangedAttack',
        timeCost: 0,
        range: 99,
        damage: 3,
        damageType: 'fire',
        armorPiercing: 1,
        pool: { attack: 2, agility: 0, mastery: 0 },
      },
    },
  ],
  roasting_ritual: [
    {
      op: 'godAttack',
      target: 'target',
      burningIfFlammable: true,
      action: {
        name: 'Обряд Жаровен',
        kind: 'meleeAttack',
        timeCost: 0,
        range: 1,
        damage: 1,
        pool: { attack: 3, agility: 0, mastery: 0 },
      },
    },
  ],
  punishment: [{ op: 'punishment' }],
  return: [{ op: 'returnUnit', target: 'target' }],
  restlessness: [{ op: 'restlessness', target: 'target' }],
  flaming_earth: [{ op: 'flamingEarth', target: 'target' }],
  revelry_breakthrough: [
    { op: 'revelryBreakthrough', target: 'target' },
  ],
  unlife: [{ op: 'unlifeWindow' }],
  sudden_attack: [
    { op: 'attackNearest', target: 'target', maxDistance: 3 },
  ],
  masters_word: [{ op: 'mastersWord', target: 'target' }],
  spur: [{ op: 'spur', target: 'target' }],
  feast: [{ op: 'feast', target: 'target' }],
  shield_of_fire: [{ op: 'shieldOfFire' }],
};
