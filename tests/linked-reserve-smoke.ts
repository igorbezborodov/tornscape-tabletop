/**
 * Связка при расстановке: если Лидер уже выставлен, а спутнику не хватило
 * места, участник связки может отправить всю группу в Резерв. Раньше это
 * делал только Лидер, поэтому расстановка зависала на требовании выставить
 * спутника, которого некуда поставить.
 */
import { hexDistance } from '../src/lib/hex';
import { zoneHexKeys } from '../src/lib/setup';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'linked-reserve-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  name: string,
  linkRole?: 'leader' | 'member',
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'linked-reserve-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 50,
  isLeader: linkRole === 'leader',
  ...(linkRole
    ? { linkGroupId: 'linked-reserve-group', linkRole }
    : {}),
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('p1-leader', 'Лидер связки', 'leader'),
    unit('p1-member', 'Гомункул Помощник', 'member'),
    unit('p1-other', 'Остальная армия'),
  ],
  [unit('p2-soldier', 'Боец врага')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
let base = store.getState();
if (base.setupStage === 'initiative') store.getState().rollSetupInitiative();
base = store.getState();
if (base.setupStage === 'attacker') store.getState().chooseAttacker('player1');
base = store.getState();
if (base.setupStage === 'zone') store.getState().chooseDeploymentZone('north');
base = store.getState();
if (!base.deploymentZones.some(item => item.player === 'player1')) {
  store.setState(current => ({
    deploymentZones: current.deploymentZones.map((item, index) =>
      index === 0 ? { ...item, player: 'player1' } : item,
    ),
    deployingPlayer: 'player1',
  }));
  base = store.getState();
}

const leaderId = base.units.find(item => item.name === 'Лидер связки')!.id;
const memberId = base.units.find(item => item.name === 'Гомункул Помощник')!.id;
const zone = base.deploymentZones.find(item => item.player === 'player1');
if (!zone) throw new Error('Нет зоны расстановки');
const zoneHexes = [...zoneHexKeys(zone)].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const pair = zoneHexes.flatMap(a =>
  zoneHexes
    .filter(b => hexDistance(a, b) === 1)
    .map(b => [a, b] as const),
)[0];
if (!pair) throw new Error('В зоне нет двух соседних гексонов');

store.setState({
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  selectionStack: [],
  terrain: new Map(),
  whirlwinds: [],
  pendingTakeItem: null,
  pendingWhirlwindDomain: null,
});

if (!store.getState().deployUnit(leaderId, pair[0])) {
  throw new Error('Лидер связки не выставился');
}
if (store.getState().units.find(item => item.id === memberId)?.deployed) {
  throw new Error('Спутник выставлен автоматически вместо выбора гекса');
}
if (store.getState().deployingPlayer !== 'player1') {
  throw new Error('Расстановка передана сопернику до выбора спутника');
}

store.getState().deployToReserve(memberId);
const state = store.getState();
const leader = state.units.find(item => item.id === leaderId)!;
const member = state.units.find(item => item.id === memberId)!;
if (!leader.reserve || leader.deployed) {
  throw new Error('Лидер связки не ушёл в Резерв вместе со спутником');
}
if (!member.reserve || member.deployed) {
  throw new Error('Спутник не ушёл в Резерв');
}
if (state.deployingPlayer === 'player1') {
  throw new Error('После отправки связки в Резерв ход не перешёл дальше');
}
if (!state.logs.some(entry => entry.text.includes('Резерв целиком'))) {
  throw new Error('Нет записи журнала об отправке связки в Резерв целиком');
}

console.log('linked-reserve-smoke: ok');
