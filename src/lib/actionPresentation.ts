import { isAttackAction } from './actions';
import type { ActionKind, ActionTile, DamageType } from '../types/game';

/** Короткая пиктограмма вида Действия для карточек и боевой панели. */
export const ACTION_KIND_ICON: Record<ActionKind, string> = {
  step: '👣',
  run: '🏃',
  concentrate: '🎯',
  defend: '🛡',
  investigate: '🔍',
  takeItem: '✋',
  meleeAttack: '🗡',
  rangedAttack: '🏹',
  healWounds: '🩹',
  counterAttack: '↩',
  reaction: '⚡',
  equipment: '⚙',
  itemAction: '📦',
  burrow: '⬇',
  surface: '⬆',
  summon: '✨',
  dispel: '💨',
  rush: '💨',
  leap: '🦘',
  untangle: '🪢',
  special: '✦',
};

export const DAMAGE_TYPE_STYLE: Record<
  DamageType,
  { icon: string; color: string; background: string }
> = {
  physical: { icon: '⚔', color: '#f0d9a0', background: '#4a3f1f' },
  fire: { icon: '🔥', color: '#ffc1a6', background: '#4a2518' },
  cold: { icon: '❄', color: '#c9efff', background: '#1f3a4a' },
  electric: { icon: '⚡', color: '#fff0a6', background: '#46401a' },
  poison: { icon: '☠', color: '#c8f0b0', background: '#263f20' },
  mental: { icon: '🧠', color: '#e5c9ff', background: '#39264a' },
  ether: { icon: '✦', color: '#b8f0e5', background: '#1d3d39' },
};

/** Пул кубов текстом: Атака 3 · Ловк. 1 · Маст. 1. */
export const formatDicePool = (
  pool: Partial<Record<'attack' | 'agility' | 'mastery' | 'defense', number>> | undefined,
): string => {
  if (!pool) return '';
  const parts: string[] = [];
  if ((pool.attack ?? 0) > 0) parts.push(`Атака ${pool.attack}`);
  if ((pool.agility ?? 0) > 0) parts.push(`Ловк. ${pool.agility}`);
  if ((pool.mastery ?? 0) > 0) parts.push(`Маст. ${pool.mastery}`);
  if ((pool.defense ?? 0) > 0) parts.push(`Защ. ${pool.defense}`);
  return parts.join(' · ');
};

/** Правила Плитки, которые полезно видеть до выбора цели. */
export const actionTags = (tile: ActionTile): string[] => {
  const tags: string[] = [];
  if (tile.ether) tags.push('Эфирная');
  if (tile.fastAttack) tags.push('Быстрая');
  if (tile.assault) tags.push('Штурмовая');
  if (tile.armorPiercing) tags.push(`Бронебойность ${tile.armorPiercing}`);
  if (tile.breaching) tags.push('Пробивание');
  if (tile.cleave) tags.push('Рассечение');
  if (tile.entangle) tags.push(`Опутывание ${tile.entangle}`);
  if (tile.area === 'area') tags.push('По площади');
  if (tile.area === 'region') tags.push('По региону');
  if (tile.area === 'field') tags.push('По полю');
  if (tile.chain) tags.push('Цепная атака');
  if (tile.circular) tags.push('Круговая');
  if (tile.parry) tags.push('Парирование');
  if (tile.lifeDrain) tags.push('Вытягивание жизни');
  if (tile.firstStrike) tags.push('Первый удар');
  if (tile.push) tags.push(`Толчок ${tile.push}`);
  if (tile.pull) tags.push('Притянуть');
  if (tile.poisonCloud) tags.push('Ядовитое облако');
  if (tile.smokeCharge) tags.push('Дымовой заряд');
  if (tile.dispelClouds) tags.push('Рассеивает облака');
  if (tile.requiresRunAction) tags.push('После Бега');
  if (tile.kind === 'rush') tags.push('Движение + Атака');
  if (tile.kind === 'leap') tags.push('Через ландшафт и врагов');
  if (tile.reaction) tags.push('Реакция');
  return tags;
};

export type ActionGroupId = 'attack' | 'movement' | 'support' | 'item';

export const ACTION_GROUP_LABEL: Record<ActionGroupId, string> = {
  attack: 'Атаки',
  movement: 'Движение',
  support: 'Поддержка',
  item: 'Предметы и снаряжение',
};

export const actionGroupFor = (tile: ActionTile): ActionGroupId => {
  if (isAttackAction(tile)) return 'attack';
  if (
    tile.kind === 'step' ||
    tile.kind === 'run' ||
    tile.kind === 'rush' ||
    tile.kind === 'leap' ||
    tile.kind === 'burrow' ||
    tile.kind === 'surface'
  ) {
    return 'movement';
  }
  if (
    tile.kind === 'itemAction' ||
    tile.kind === 'takeItem' ||
    tile.kind === 'equipment'
  ) {
    return 'item';
  }
  return 'support';
};
