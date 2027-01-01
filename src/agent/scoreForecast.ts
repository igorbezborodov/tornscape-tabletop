import { MAX_TURNS, tallyBattle, updateDominationMarkers, type GameState } from '../store/gameStore';
import { deathFogRadiusForTurn, isUnitInDeathFog } from '../lib/deathFog';
import { scoreMatch } from '../lib/scenarios';
import { hexKey, hexsonOf } from '../lib/hex';
import type { HexCoord, PlayerId } from '../types/game';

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

// Контроль сохраняется до конца партии. Для Доминации считаем
// только ещё не начисленные чётные ходы, включая текущий.
export function finalMargin(state: GameState, player: PlayerId) {
  let board = state;
  if (state.scenario === 'domination') {
    const markers = updateDominationMarkers(state.scenarioMarkers, state.units, state.hexsonCenters);
    const stats = { ...state.stats };
    const rounds = Math.floor(MAX_TURNS / 2) - Math.floor((state.turn - 1) / 2);
    for (const p of ['player1', 'player2'] as const) {
      const owned = markers.filter(m => m.kind === 'common' && m.owner === p).length;
      stats[p] = { ...stats[p], dominationPoints: stats[p].dominationPoints + rounds * owned };
    }
    board = { ...state, scenarioMarkers: markers, stats };
  }
  if (state.scenario === 'portals' || state.scenario === 'sabotage') {
    const stats = { ...state.stats };
    const field = state.scenario === 'portals' ? 'portalMarkersLost' : 'enemyMarkersDestroyed';
    const sector = (hex: HexCoord) => hexKey(hexsonOf(hex, state.hexsonCenters));
    const charges = new Set<string>();
    for (const marker of state.scenarioMarkers) {
      if (!marker.isCharge) continue;
      const carrier = state.units.find(u => u.id === marker.carrierUnitId);
      charges.add(sector(carrier?.position ?? marker.position));
    }
    for (const marker of state.scenarioMarkers) {
      if (marker.kind !== 'common' || marker.isPortal || !marker.homeOwner ||
          !charges.delete(sector(marker.position))) continue;
      const p = marker.homeOwner === 'player1' ? 'player2' : 'player1';
      stats[p] = { ...stats[p], [field]: stats[p][field] + 1 };
    }
    board = { ...state, stats };
  }
  const score = tallyBattle(board).finalScore;
  return score[player] - score[player === 'player1' ? 'player2' : 'player1'];
}

export const scoreForecast = (state: GameState) => {
  const prior = cache.get(state);
  if (prior) return prior;
  const value = calculate(state);
  cache.set(state, value);
  return value;
};
