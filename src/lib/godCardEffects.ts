import type {
  ActionTile,
  DamageType,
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
  | { op: 'panicAll' };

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
    { op: 'marker', markers: ['stunned'], target: 'target' },
    { op: 'damage', amount: 1, target: 'target' },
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
    { op: 'marker', markers: ['poisoned'], target: 'target' },
    { op: 'damage', amount: 1, target: 'target' },
  ],
  despair: [{ op: 'damage', amount: 5, target: 'target' }],
  hellfire: [{ op: 'damage', amount: 4, target: 'target' }],
  sphere_of_fire: [{ op: 'damage', amount: 3, target: 'target' }],
  chain_lightning: [{ op: 'damage', amount: 3, target: 'target' }],
  blackthorn_embrace: [{ op: 'damage', amount: 6, target: 'target' }],
  fire_rain: [{ op: 'damage', amount: 6, target: 'allUnits' }],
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
};
