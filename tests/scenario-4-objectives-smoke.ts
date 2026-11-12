/**
 * «Кровь и Пламя»: если подходящей Миниатюры на роль нет, Лейтенант и
 * Сержант считаются потерянными и приносят ПО оппоненту.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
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
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'bloodAndFlame', hazard: 'none' },
);
const base = store.getState();
const center = base.grid[Math.floor(base.grid.length / 2)]!;
store.setState({
  units: base.units.map((unit, index) => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    dead: false,
    scenarioRole: undefined,
    position: index === 0 ? center : { ...center },
    timeMarkers: 2,
    stateMarkers: [],
    statuses: [],
  })),
  setupStage: 'complete',
  phase: 'endOfTurn',
  turn: 6,
  activeUnitId: null,
  activation: null,
  stats: {
    player1: {
      lossesPoints: 0, leaderAlive: true, faithEtherMarkers: 0, crystals: 0,
      controlledMarkers: 0, capturedPrisoners: 0, prisonersLost: 0,
      prisonersKilled: 0, alliedPrisonersAlive: 0, prisonersInDeployment: 0,
      godCardsPlayed: 0, whirlwindsCaptured: 0, whirlwindsRemoved: 0,
      etherNodesCaptured: 0, artifacts: 0, prisonersInEnemyZone: 0,
      artifactPlacement: 0, lieutenantKills: 0, sergeantKills: 0,
      etherUndeadKills: 0, targetKills: 0, firstTargetKills: 0,
      secondTargetKills: 0, firstTargetAssigned: false,
      secondTargetAssigned: false, possessionUndeadKills: 0,
      breakthroughLevel: 0, wellCrystalsDeposited: 0, portalMarkersLost: 0,
      portalOccupants: 0, faithMarkers: 0, huntTargetAssigned: false,
      enemyMarkersDestroyed: 0, dominationPoints: 0, hasSurvivors: true,
    },
    player2: {
      lossesPoints: 0, leaderAlive: true, faithEtherMarkers: 0, crystals: 0,
      controlledMarkers: 0, capturedPrisoners: 0, prisonersLost: 0,
      prisonersKilled: 0, alliedPrisonersAlive: 0, prisonersInDeployment: 0,
      godCardsPlayed: 0, whirlwindsCaptured: 0, whirlwindsRemoved: 0,
      etherNodesCaptured: 0, artifacts: 0, prisonersInEnemyZone: 0,
      artifactPlacement: 0, lieutenantKills: 0, sergeantKills: 0,
      etherUndeadKills: 0, targetKills: 0, firstTargetKills: 0,
      secondTargetKills: 0, firstTargetAssigned: false,
      secondTargetAssigned: false, possessionUndeadKills: 0,
      breakthroughLevel: 0, wellCrystalsDeposited: 0, portalMarkersLost: 0,
      portalOccupants: 0, faithMarkers: 0, huntTargetAssigned: false,
      enemyMarkersDestroyed: 0, dominationPoints: 0, hasSurvivors: true,
    },
  },
  matchFinished: false,
});
store.getState().finishMatch();
const after = store.getState();
if (!after.matchFinished) throw new Error('Партия не завершилась');
if (after.stats.player1.lieutenantKills !== 1) {
  throw new Error('Отсутствующий Лейтенант не засчитан как потерянный');
}
if (after.stats.player1.sergeantKills !== 1) {
  throw new Error('Отсутствующий Сержант не засчитан как потерянный');
}
if (after.score?.player1 !== 3 || after.score?.player2 !== 3) {
  throw new Error(`Неверный счёт сценария 4: ${JSON.stringify(after.score)}`);
}
console.log('OK scenario 4 missing objectives');
