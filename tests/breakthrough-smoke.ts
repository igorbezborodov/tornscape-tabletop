/**
 * Сценарий 18 «Прорыв»: ПО за союзника в Зоне Расстановки противника.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import assert from 'node:assert/strict';
import { hexKey, hexesOfHexson, hexsonNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Бегун ${tag}`,
    points: 60,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'breakthrough', hazard: 'none' },
);
const base = store.getState();
const runner = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const [zoneA, zoneB] = base.deploymentZones;
if (!zoneA || !zoneB) throw new Error('Нет зон расстановки');
const zones = base.deploymentZones.map(zone =>
  zone.id === zoneA.id ? { ...zone, player: 'player1' as const } : { ...zone, player: 'player2' as const },
);
const enemyZone = zones.find(zone => zone.player === 'player2')!;
const ownZone = zones.find(zone => zone.player === 'player1')!;
const runnerHex = enemyZone.hexsons[0]!;
const enemyHex = ownZone.hexsons[0]!;
store.setState({
  deploymentZones: zones,
  units: base.units.map(unit =>
    unit.id === runner.id
      ? {
          ...unit,
          position: runnerHex,
          size: 'infantry',
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          dead: false,
          stateMarkers: [],
          statuses: [],
        }
      : unit.id === enemy.id
        ? {
            ...unit,
            position: enemyHex,
            size: 'infantry',
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            dead: false,
            stateMarkers: [],
            statuses: [],
          }
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  setupStage: 'complete',
  phase: 'endOfTurn',
  turn: 6,
  activeUnitId: null,
  activation: null,
  matchFinished: false,
});
if (!store.getState().grid.some(hex => hexKey(hex) === hexKey(runnerHex))) {
  throw new Error('Зона противника вне поля');
}
const beforeScore = store.getState();
store.getState().finishMatch();
const after = store.getState();
if (after.stats.player1.breakthroughLevel !== 3) {
  throw new Error(`Уровень прорыва ${after.stats.player1.breakthroughLevel}, ожидался 3`);
}
if ((after.score?.player1 ?? 0) < 3) {
  throw new Error(`Не начислены ПО за прорыв: ${JSON.stringify(after.score)}`);
}
const zoneKeys = new Set(enemyZone.hexsons.map(hexKey));
const adjacent = enemyZone.hexsons.flatMap(hexsonNeighbors)
  .find(cell => base.hexsonCenters.has(hexKey(cell)) && !zoneKeys.has(hexKey(cell)));
assert.ok(adjacent);
for (const position of hexesOfHexson(adjacent)) {
  store.setState({
    ...beforeScore,
    units: beforeScore.units.map(unit => unit.id === runner.id ? { ...unit, position } : unit),
  });
  store.getState().finishMatch();
  assert.equal(store.getState().stats.player1.breakthroughLevel, 2, hexKey(position));
}
console.log('OK breakthrough');
