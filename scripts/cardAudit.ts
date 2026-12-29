import type { GameState } from '../src/store/gameStore';
import type { PlayerId } from '../src/types/game';

// Приоритет, подтверждение и фактическое разрешение карты — разные события.
export function cardAudit() {
  const events: { player: PlayerId; slug: string; turn: number; type: string; reason?: string }[] = [];
  const players = ['player1', 'player2'] as const;
  const observe = (now: GameState, before?: GameState) => {
    for (const player of players) {
      const turn = now.turn;
      const hand = now.godHand[player];
      const prior = before?.godHand[player] ?? [];
      if (hand !== prior) {
        const left = prior.map(c => c.slug);
        for (const { slug } of hand) {
          const index = left.indexOf(slug);
          if (index >= 0) left.splice(index, 1);
          else events.push({ player, slug, turn, type: 'draw' });
        }
      }
      if (!before) continue;
      if (now.godStack !== before.godStack) for (const entry of now.godStack) {
        if (entry.player === player && !before.godStack.some(old => old.id === entry.id))
          events.push({ player, turn, slug: entry.card.slug, type: 'stack' });
      }
      if (now.stats[player].godCardsPlayed > before.stats[player].godCardsPlayed) {
        const card = before.godStack.find(e => e.player === player &&
          !now.godStack.some(live => live.id === e.id))?.card ?? now.godDiscard[player].at(-1);
        events.push({ player, turn, slug: card?.slug ?? '?', type: 'resolved' });
      }
    }
  };
  const window = (s: GameState, player: PlayerId, kind: string, offered: string[]) => {
    if (kind === 'godCard') {
      for (const slug of offered) events.push({ player, turn: s.turn, slug, type: 'offered' });
    } else if (['startOfTurn', 'drawGodCard', 'endOfTurn'].includes(kind) ||
      (kind === 'actionSelect' && !s.activation?.usage.actionIds.length)) {
      if (s.pendingGodCard || s.godReactionWindow || s.godStack.length || s.currentPlayer !== player) return;
      for (const slug of new Set(s.godHand[player].map(c => c.slug))) {
        const status = s.godCardStatus(slug);
        events.push({ player, slug, turn: s.turn, type: status.allowed ? 'available' : 'blocked',
          reason: status.reason ?? undefined });
      }
    }
  };
  return { observe, window, events };
}
