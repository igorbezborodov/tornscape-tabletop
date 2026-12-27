import { MAX_TURNS, tallyBattle, updateDominationMarkers, type GameState } from '../store/gameStore';
import { deathFogRadiusForTurn, isUnitInDeathFog } from '../lib/deathFog';
import { scoreMatch } from '../lib/scenarios';
import type { PlayerId } from '../types/game';

const cache = new WeakMap<GameState, ReturnType<typeof calculate>>();

// Если стороны сохранят позиции, какие ПО они получат к концу следующего хода?
// Не считаем неразыгранные атаки победами и не списываем живой резерв до конца партии.
function calculate(state: GameState) {
  // При расчёте отдельных разменов планировщик передаёт фрагмент поля без лидеров.
  // Их отсутствие в этой выборке не означает поражение обеих сторон.
  if (!state.units.some(u => u.isLeader)) {
    const current = scoreMatch(state.scenario, state.stats);
    return { current, next: current };
  }
  const end = Math.min(MAX_TURNS, state.turn + 1);
  let board = state;
  const scores = [];
  for (let turn = state.turn; turn <= end; turn++) {
    if (state.scenario === 'domination') {
      const markers = updateDominationMarkers(board.scenarioMarkers, board.units, board.hexsonCenters);
      const stats = { ...board.stats };
      if (turn % 2 === 0) {
        for (const p of ['player1', 'player2'] as const) {
          const points = markers.filter(m => m.kind === 'common' && m.owner === p).length;
          stats[p] = { ...stats[p], dominationPoints: stats[p].dominationPoints + points };
        }
      }
      board = { ...board, scenarioMarkers: markers, stats };
    }
    if (state.scenario === 'embraceOfDeath' && turn >= 2) {
      const stats = { ...board.stats };
      const units = board.units.map(u => {
        if (!u.deployed || u.reserve || u.underground || u.dead || u.hp <= 0 ||
            !isUnitInDeathFog(u, board.deploymentZones, deathFogRadiusForTurn(turn), board.hexsonCenters)) return u;
        if (u.hp > 2) return { ...u, hp: u.hp - 2 };
        const foe: PlayerId = u.player === 'player1' ? 'player2' : 'player1';
        stats[foe] = { ...stats[foe], lossesPoints: stats[foe].lossesPoints + u.points };
        return { ...u, hp: 0, dead: true };
      });
      board = { ...board, units, stats };
    }
    scores.push(tallyBattle(board, turn < MAX_TURNS).finalScore);
    if (state.scenario !== 'domination' && state.scenario !== 'embraceOfDeath' &&
        end < MAX_TURNS) break;
  }
  const current = scores[0] ?? scoreMatch(state.scenario, state.stats);
  return { current, next: scores[1] ?? current };
}

export const scoreForecast = (state: GameState) => {
  const prior = cache.get(state);
  if (prior) return prior;
  const value = calculate(state);
  cache.set(state, value);
  return value;
};
