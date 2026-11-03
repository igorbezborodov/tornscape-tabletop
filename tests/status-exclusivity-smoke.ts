/**
 * «Разгул» и «Голод» не могут быть на миниатюре одновременно:
 * получение одного снимает другой.
 */
import { gainStatus } from '../src/lib/stateMarkers';
import type { Unit } from '../src/types/game';

const unit: Unit = {
  id: 'status-unit',
  name: 'Брумгар',
  player: 'player1',
  faction: 'test',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой', 'Брумгар'],
  hp: 5,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: ['hunger'],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
};

// Голод → Разгул: Голод снимается, Разгул даёт +2 Жизни.
const fromHunger = gainStatus({ ...unit, statuses: ['hunger'] }, 'rampage');
if (
  !fromHunger.unit.statuses.includes('rampage') ||
  fromHunger.unit.statuses.includes('hunger')
) {
  throw new Error(
    `После Разгула остались статусы: ${fromHunger.unit.statuses.join(', ')}`,
  );
}
if (fromHunger.unit.hp !== 7) {
  throw new Error(`Разгул не дал +2 Жизни: hp=${fromHunger.unit.hp}`);
}

// Разгул → Голод: Разгул снимается, Жизни не меняются.
const fromRampage = gainStatus(
  { ...unit, statuses: ['rampage'], hp: 7 },
  'hunger',
);
if (
  !fromRampage.unit.statuses.includes('hunger') ||
  fromRampage.unit.statuses.includes('rampage')
) {
  throw new Error(
    `После Голода остались статусы: ${fromRampage.unit.statuses.join(', ')}`,
  );
}
if (fromRampage.unit.hp !== 7) {
  throw new Error(`Голод изменил Жизни: hp=${fromRampage.unit.hp}`);
}

// Старое/повреждённое состояние с обоими статусами нормализуется.
const cleaned = gainStatus(
  { ...unit, statuses: ['rampage', 'hunger'] },
  'rampage',
);
if (
  !cleaned.unit.statuses.includes('rampage') ||
  cleaned.unit.statuses.includes('hunger')
) {
  throw new Error(
    `Оба статуса сохранились: ${cleaned.unit.statuses.join(', ')}`,
  );
}

console.log('OK: Разгул и Голод взаимоисключающие');
