import assert from 'node:assert/strict';
/** Разбор ПО обязан складываться в тот же счёт, что и правила сценария. */
import {
  SCENARIOS,
  emptyStats,
  type PlayerScenarioStats,
  type ScenarioId,
} from '../src/lib/scenarios';
import { scenarioVpBreakdown } from '../src/lib/vpBreakdown';

const samples: PlayerScenarioStats[] = [
  {
    ...emptyStats(),
    lossesPoints: 55,
    leaderAlive: true,
    faithEtherMarkers: 4,
    crystals: 7,
    controlledMarkers: 2,
    capturedPrisoners: 2,
    prisonersLost: 1,
    prisonersKilled: 0,
    alliedPrisonersAlive: 2,
    prisonersInDeployment: 1,
    godCardsPlayed: 3,
    whirlwindsCaptured: 2,
    whirlwindsRemoved: 4,
    maelstromsRemoved: 1,
    etherNodesCaptured: 2,
    artifacts: 3,
    prisonersInEnemyZone: 1,
    artifactPlacement: 2,
    lieutenantKills: 1,
    sergeantKills: 2,
    etherUndeadKills: 1,
    targetKills: 1,
    huntTargetAssigned: true,
    enemyMarkersDestroyed: 2,
    dominationPoints: 4,
    hasSurvivors: true,
  },
  {
    ...emptyStats(),
    lossesPoints: 20,
    leaderAlive: false,
    faithEtherMarkers: 1,
    crystals: 2,
    controlledMarkers: 0,
    capturedPrisoners: 1,
    prisonersLost: 3,
    prisonersKilled: 1,
    alliedPrisonersAlive: 0,
    prisonersInDeployment: 0,
    godCardsPlayed: 1,
    whirlwindsCaptured: 0,
    whirlwindsRemoved: 2,
    maelstromsRemoved: 0,
    etherNodesCaptured: 1,
    artifacts: 1,
    prisonersInEnemyZone: 0,
    artifactPlacement: 1,
    lieutenantKills: 0,
    sergeantKills: 1,
    etherUndeadKills: 0,
    targetKills: 0,
    huntTargetAssigned: false,
    enemyMarkersDestroyed: 1,
    dominationPoints: 2,
    hasSurvivors: false,
  },
];

// Сырые ПО для двух позиций выше и для ничьей с пустой статистикой.
const expectedScores: Record<ScenarioId, [number, number, number]> = {
  meetingEngagement: [9, 0, 2],
  lostRelic: [9, 0, 1],
  rescue: [8, 0, 0],
  bloodAndFlame: [10, 1, 0],
  cursedArtifact: [8, 3, 2],
  otraaksHarvest: [12, 2, 0],
  wildHunt: [9, 0, 0],
  ancientStones: [9, 2, 0],
  exodus: [7, -2, 0],
  godsHearUs: [10, 2, 1],
  embraceOfDeath: [10, 1, 0],
  source: [10, 2, 0],
  domination: [5, 2, 0],
  sabotage: [9, 3, 0],
  whirlwindHunter: [8, 0, 2],
  etherealMaelstrom: [10, 0, 0],
  etherPossession: [5, 1, 1],
  breakthrough: [3, 0, 0],
  etherWells: [6, 2, 5],
  portals: [3, 1, 1],
};

for (const scenario of Object.keys(SCENARIOS) as ScenarioId[]) {
  const positions = [[samples[0], samples[1]], [samples[1], samples[0]], [emptyStats(), emptyStats()]];
  positions.forEach(([own, opp], index) => {
    const expected = expectedScores[scenario][index];
    const parts = scenarioVpBreakdown(scenario, own, opp);
    assert.equal(parts.reduce((sum, part) => sum + part.points, 0), expected, scenario);
    assert.equal(SCENARIOS[scenario].vp(own, opp), expected, scenario);
  });
}

for (const [crystals, expected] of [[0, 0], [2, 0], [3, 2], [4, 2], [5, 2], [6, 2]]) {
  const own = { ...emptyStats(), crystals };
  // Противник занимает портал, поэтому за прочие условия игрок получает 0.
  const opp = { ...emptyStats(), portalOccupants: 1 };
  assert.equal(SCENARIOS.portals.vp(own, opp), expected);
  const parts = scenarioVpBreakdown('portals', own, opp);
  assert.equal(parts.find(part => part.label === 'Кристаллы Эфира')?.points ?? 0, expected);
}
