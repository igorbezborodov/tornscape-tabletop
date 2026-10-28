import type { GameState } from '../store/gameStore';
import type { PlayerId } from '../types/game';
import type { AgentObservation } from './types';
import { promptFor, otherPlayer } from './prompts';

/**
 * Снимок состояния для агента.
 *
 * Важно: `godHand` противника не попадает в наблюдение. Рука самого игрока
 * копируется отдельно, чтобы политика не могла случайно прочитать состояние
 * противника через общий объект.
 */
export const observationFor = (
  state: GameState,
  player: PlayerId,
): AgentObservation => {
  const prompt = promptFor(state);
  const ownPrompt = prompt?.player === player ? prompt : null;
  const opponent = otherPlayer(player);

  return {
    player,
    turn: state.turn,
    phase: state.phase,
    setupStage: state.setupStage,
    currentPlayer: state.currentPlayer,
    activeUnitId: state.activeUnitId,
    units: state.units.map(unit => ({ ...unit })),
    grid: state.grid.map(hex => ({ q: hex.q, r: hex.r })),
    hexsonCenters: new Set(state.hexsonCenters),
    terrain: new Map(state.terrain),
    whirlwinds: state.whirlwinds.map(whirlwind => ({ ...whirlwind })),
    poisonClouds: state.poisonClouds.map(cloud => ({ ...cloud })),
    smokeCharges: state.smokeCharges.map(charge => ({ ...charge })),
    scenarioMarkers: state.scenarioMarkers.map(marker =>
      marker.revealed || marker.owner === player
        ? { ...marker }
        : { ...marker, artifactId: undefined },
    ),
    scenario: state.scenario,
    deploymentZones: state.deploymentZones.map(zone => ({
      ...zone,
      hexsons: [...zone.hexsons],
    })),
    ownHand: state.godHand[player].map(card => ({ ...card })),
    ownFaithByDomain: { ...state.faithByDomain[player] },
    ownCrystals: state.crystals[player] ?? 0,
    ownStats: { ...state.stats[player] },
    opponentStats: { ...state.stats[opponent] },
    score: state.score,
    godPriority: state.godPriority,
    prompt: ownPrompt,
  };
};
