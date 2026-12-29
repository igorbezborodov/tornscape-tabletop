import { scoreForecast } from '../src/agent/scoreForecast';
import type { GameState } from '../src/store/gameStore';
import type { PlayerId } from '../src/types/game';

function snapshot(s: GameState, final: boolean) {
  // Между партиями хранилище может содержать результат предыдущей игры.
  const score = (final && s.score) || scoreForecast(s).current;
  const control = new Map<string, PlayerId>();
  for (const m of s.scenarioMarkers) {
    const carrier = s.units.find(u => u.id === m.carrierUnitId && !u.dead);
    const owner = carrier?.player ?? m.owner;
    if (owner) control.set(m.id, owner);
  }
  return { score, control, leaders: s.units.filter(u => u.isLeader && !u.dead && u.hp > 0) };
}

// Сравнение на границах активаций. Фазовые эффекты учитываем отдельно.
export function turningPoints() {
  let last: ReturnType<typeof snapshot> | undefined;
  let previous = '';
  let context = { turn: 0, phase: '', actor: '' };
  const events: (typeof context & { player: PlayerId; reasons: string[]; before: number; after: number })[] = [];
  return (s: GameState, final = false) => {
    const actor = s.activation?.unitId ?? '';
    const key = [s.turn, s.phase, actor].join('/');
    if (!final && (previous === key || s.turn < 1)) return events;
    const now = snapshot(s, final);
    if (last) for (const player of ['player1', 'player2'] as const) {
      const other = player === 'player1' ? 'player2' : 'player1';
      const before = last.score[player] - last.score[other];
      const after = now.score[player] - now.score[other];
      const reasons: string[] = [];
      if (before > 0 && after <= 0) reasons.push('lead');
      if (before === 0 && after < 0) reasons.push('behind');
      if (last.leaders.some(u => u.player === player && s.units.some(v =>
        v.id === u.id && (v.dead || v.hp <= 0)))) reasons.push('leader');
      for (const [id, owner] of last.control)
        if (owner === player && now.control.get(id) !== owner) reasons.push('marker/' + id);
      if (reasons.length) events.push({ ...context, player, reasons, before, after });
    }
    context = { turn: s.turn, phase: s.phase, actor };
    previous = key;
    last = now;
    return events;
  };
}
