import { EQUIPMENT_CATALOG } from '../src/lib/equipmentCatalog';
import {
  equipmentActionScore,
  equipmentAttackScore,
  equipmentDefenseScore,
  equipmentInvestigateScore,
  hasEquipmentProfile,
  recommendedConsumable,
} from '../src/agent/equipment';

for (const item of EQUIPMENT_CATALOG) {
  if (!hasEquipmentProfile(item.slug)) {
    throw new Error(`Нет профиля эвристики для снаряжения ${item.slug}`);
  }
}

if (equipmentInvestigateScore({ equipment: [{ slug: 'aether_compass' }] }) <= 0) {
  throw new Error('Эфирный Компас не повышает приоритет Исследования');
}
if (
  equipmentAttackScore({
    equipment: [{ slug: 'staff_fireheart' }],
    equipmentBonuses: { attackAgility: 1 },
  }) <= 0
) {
  throw new Error('Атакующее снаряжение не учитывается');
}
if (
  equipmentDefenseScore(
    {
      equipment: [{ slug: 'armor_opsor' }],
      equipmentBonuses: { defenseVsType: { fire: 1 } },
    },
    'fire',
  ) <= 0
) {
  throw new Error('Защитное снаряжение не учитывается');
}
if (
  equipmentActionScore(
    { equipment: [{ slug: 'chaos_grenade' }] },
    'equip:chaos_grenade',
  ) <= 0
) {
  throw new Error('Действие снаряжения не получает полезность');
}

const baseUnit = {
  id: 'u',
  hp: 10,
  maxHp: 10,
  stateMarkers: [] as string[],
  equipment: [] as Array<{ slug: string; discarded?: boolean }>,
};
if (
  recommendedConsumable({
    ...baseUnit,
    hp: 5,
    equipment: [{ slug: 'healing_potion' }],
  }) !== 'healing_potion'
) {
  throw new Error('Зелье исцеления не выбрано при потере Жизней');
}
if (
  recommendedConsumable({
    ...baseUnit,
    stateMarkers: ['poisoned'],
    equipment: [{ slug: 'antidote' }],
  }) !== 'antidote'
) {
  throw new Error('Противоядие не выбрано при Отравлении');
}
if (
  recommendedConsumable({
    ...baseUnit,
    stateMarkers: ['panic'],
    equipment: [{ slug: 'will_potion' }],
  }) !== 'will_potion'
) {
  throw new Error('Зелье Воли не выбрано при Панике');
}
if (
  recommendedConsumable({
    ...baseUnit,
    equipment: [{ slug: 'healing_potion' }],
  }) !== null
) {
  throw new Error('Зелье исцеления предлагается при полном здоровье');
}

console.log(`OK: профили эвристики покрывают ${EQUIPMENT_CATALOG.length} карт снаряжения`);
