import { createEmptySelection, expandUnitsForBattle, specialAttackTilesFor } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';

const build = (tag: string) => {
  const s = createEmptySelection(300);
  for (let i = 0; i < 2; i += 1) {
    s.units.push({
      unitId: `${tag}-${i}`, slug: `${tag}-${i}`, name: `${tag}-${i}`,
      points: 50, limit: 1, weight: i, uniqKey: null, imageUrl: null,
      cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1,
      optionId: `option-${tag}-${i}`,
    });
  }
  s.heroName = `Лидер ${tag}`;
  return s;
};
const store = useGameStore;
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const attacker = base.units.find(u => u.player === 'player1')!;
const defender = base.units.find(u => u.player === 'player2')!;
const center = base.whirlwinds[0]!.position;
const withCounter = {
  ...defender,
  abilities: [{ name: 'КОНТРАТАКА', text: '' }],
  specialAttackTiles: specialAttackTilesFor('taorgas_blades', [{ name: 'КОНТРАТАКА' }]),
  position: center,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
};
const attackerUnit = {
  ...attacker,
  position: center,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
};
store.setState({
  units: [attackerUnit, withCounter],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingStep11: {
    attackerId: attackerUnit.id,
    targetId: withCounter.id,
    kind: 'melee',
    damageType: 'physical',
    attackSuccesses: 0,
    dyingIds: [],
  },
  selectionStack: [],
  terrain: new Map(),
  whirlwinds: [],
});
const oldRandom = Math.random;
Math.random = () => 0.5;
store.getState().finishStep11();
Math.random = oldRandom;
let logs = store.getState().logs.map(log => log.text);
if (!logs.some(text => text.includes('Контратака'))) {
  throw new Error('Контратака не сработала');
}

const attackerWithFists = {
  ...attackerUnit,
  abilities: [{ name: 'КУЛАКИ МОЛНИЙ', text: '' }],
  specialAttackTiles: specialAttackTilesFor('siege_golem', [{ name: 'КУЛАКИ МОЛНИЙ' }]),
  hp: 20,
  maxHp: 20,
};
const target = { ...withCounter, abilities: [], specialAttackTiles: [], hp: 20, maxHp: 20 };
store.setState({
  units: [attackerWithFists, target],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingStep11: {
    attackerId: attackerWithFists.id,
    targetId: target.id,
    kind: 'melee',
    damageType: 'physical',
    attackSuccesses: 1,
    dyingIds: [],
  },
  selectionStack: [],
  terrain: new Map(),
  whirlwinds: [],
});
Math.random = () => 0.5;
store.getState().finishStep11();
Math.random = oldRandom;
logs = store.getState().logs.map(log => log.text);
if (!logs.some(text => text.includes('Кулаки Молний'))) {
  throw new Error('Кулаки Молний не сработали');
}
console.log('OK: Контратака и Кулаки Молний разрешаются');
