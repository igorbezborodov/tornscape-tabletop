/**
 * «Возвращение» возвращает Пехоту без снаряжения: после смерти предметы
 * сбрасываются, поэтому карточка возвращается к базовым параметрам.
 */
import { useGameStore } from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: ['Живой'],
  abilities: [],
  equipment: [],
});

const equipmentTile: ActionTile = {
  id: 'equip:seed_stock',
  name: 'Запас Семян',
  kind: 'equipment',
  timeCost: 1,
  range: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
};

useGameStore.getState().startGameWithRosters(
  [unit('return-hero')],
  [unit('return-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const dead = base.units.find(entry => entry.player === 'player1')!;
const zoneIndex = Math.max(
  0,
  base.deploymentZones.findIndex(entry => entry.player === 'player1'),
);
const zone = base.deploymentZones[zoneIndex];
if (!zone || zone.hexsons.length === 0) {
  throw new Error('Нет зоны расстановки Игрока 1');
}
const deploymentZones = base.deploymentZones.map((entry, index) =>
  index === zoneIndex ? { ...entry, player: 'player1' as const } : entry,
);
const hex = zone.hexsons[0]!;
const deadUnit = {
  ...dead,
  hp: 0,
  maxHp: 11,
  dead: true,
  diedTurn: base.turn,
  deployed: false,
  points: 52,
  equipment: [
    {
      slug: 'belt_strength',
      name: 'Пояс Силы',
      points: 2,
      discarded: false,
    },
  ],
  attackTiles: [equipmentTile],
  abilities: [{ name: 'Снаряжение: Пояс Силы', text: '+1 Жизнь.' }],
  equipmentBonuses: { concentrationAgility: 1 },
};
useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  deploymentZones,
  units: base.units.map(entry =>
    entry.id === dead.id ? deadUnit : entry,
  ),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
useGameStore.getState().openSelection({
  kind: 'hex',
  title: 'Возвращение',
  required: true,
  options: [{ id: hexKey(hex), label: 'Зона' }],
  payload: {
    purpose: 'returnHex',
    unitId: deadUnit.id,
    player: 'player1',
  },
});
if (!useGameStore.getState().placeReturnedUnit(hex)) {
  throw new Error('Не удалось выставить возвращённую миниатюру');
}
const returned = useGameStore
  .getState()
  .units.find(entry => entry.id === dead.id)!;
if (
  returned.dead ||
  returned.hp !== 1 ||
  returned.maxHp !== 10 ||
  returned.points !== 50 ||
  returned.equipment?.length !== 0 ||
  returned.attackTiles.some(tile => tile.id.startsWith('equip:')) ||
  returned.abilities.some(ability => ability.name.startsWith('Снаряжение:')) ||
  returned.equipmentBonuses
) {
  throw new Error(
    `«Возвращение» оставило снаряжение или бонусы: ${JSON.stringify({
      hp: returned.hp,
      maxHp: returned.maxHp,
      points: returned.points,
      equipment: returned.equipment,
      actions: returned.attackTiles.map(tile => tile.id),
      abilities: returned.abilities,
      bonuses: returned.equipmentBonuses,
    })}`,
  );
}
console.log('return-without-equipment-smoke: ok');
