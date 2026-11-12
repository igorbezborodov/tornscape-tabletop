/**
 * «В Объятия Смерти»: Эфирная Нежить имеет «Покров Теней» — дистанционная
 * атака может выбрать её только с 1 Гексона.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, ScenarioMarker } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Стрелок ${tag}`,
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
  { scenario: 'embraceOfDeath', hazard: 'none' },
);
const base = store.getState();
const shooterBase = base.units.find(unit => unit.player === 'player1')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const tile: ActionTile = {
  id: 'shadow-shot',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 1 },
};
const undead = (position: { q: number; r: number }): ScenarioMarker => ({
  id: 'scenario11-undead',
  kind: 'undead',
  position,
  owner: null,
  homeOwner: null,
  carrierUnitId: null,
  revealed: true,
  hp: 20,
  maxHp: 20,
  defense: 2,
  damageBy: { player1: 0, player2: 0 },
});
const hexAt = (distance: number) =>
  base.grid.find(hex => hexDistance(hex, center) === distance);
const near = hexAt(1);
const far = hexAt(2);
if (!near || !far) throw new Error('Нет Гексов на дистанции 1/2');
const setup = (markerPosition: { q: number; r: number }) => {
  store.setState({
    ...base,
    units: base.units.map(unit =>
      unit.id === shooterBase.id
        ? {
            ...unit,
            position: center,
            size: 'infantry',
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 2,
            stateMarkers: [],
            statuses: [],
            abilities: [],
            attackTiles: [tile],
            equipment: [],
          }
        : { ...unit, deployed: false, reserve: false, hp: 1 },
    ),
    terrain: new Map(),
    whirlwinds: [],
    scenarioMarkers: [undead(markerPosition)],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: shooterBase.id,
    activation: {
      unitId: shooterBase.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
    },
    selectionStack: [],
    pendingAbilityChoice: null,
    matchFinished: false,
  });
  store.getState().selectAction(tile.id);
  return store.getState().activation?.targetIds ?? [];
};
if (setup(far).includes('scenario11-undead')) {
  throw new Error('Покров Теней не ограничил дистанцию 2 Гексона');
}
if (!setup(near).includes('scenario11-undead')) {
  throw new Error('Покров Теней запретил атаку с 1 Гексона');
}
console.log('OK scenario 11 shadow cover');
