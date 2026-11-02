import type { CSSProperties } from 'react';
import { playerTitle, useGameStore } from '../store/gameStore';
import { DOMAIN_LABEL, type DomainSlug, type PlayerId } from '../types/game';

const DOMAIN_COLOR: Record<DomainSlug, string> = {
  torgvar: '#c9a227',
  otraaks: '#c0392b',
  rouna: '#4a9a55',
  noktiis: '#7a6a9a',
};

const PLAYER_BG: Record<PlayerId, string> = {
  player1: '#4a6a8a',
  player2: '#8a4a4a',
};

const PLAYER_BORDER: Record<PlayerId, string> = {
  player1: '#8fb4d8',
  player2: '#d89a9a',
};

export type BoardSide = 'top' | 'bottom' | 'left' | 'right';

type Props = {
  player: PlayerId;
  side: BoardSide;
  compact: boolean;
};

const positionStyle = (
  side: BoardSide,
  compact: boolean,
): CSSProperties => {
  if (side === 'top') {
    return {
      top: 4,
      left: '50%',
      transform: 'translateX(-50%)',
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: 'calc(100% - 16px)',
    };
  }
  if (side === 'bottom') {
    return {
      bottom: 4,
      left: '50%',
      transform: 'translateX(-50%)',
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: 'calc(100% - 16px)',
    };
  }
  return {
    top: '50%',
    transform: 'translateY(-50%)',
    flexDirection: 'column',
    alignItems: 'flex-start',
    width: compact ? 104 : 128,
    ...(side === 'left' ? { left: 4 } : { right: 4 }),
  };
};

const PlayerResourcesBadge = ({ player, side, compact }: Props) => {
  const { faithByDomain, crystals, blackCrystals } = useGameStore();
  const faith = faithByDomain[player];
  const horizontal = side === 'top' || side === 'bottom';
  const domains = Object.keys(DOMAIN_COLOR) as DomainSlug[];

  return (
    <div
      style={{
        position: 'absolute',
        zIndex: 5,
        display: 'flex',
        gap: horizontal ? 8 : 4,
        padding: horizontal ? '5px 11px' : '7px 9px',
        borderRadius: 8,
        border: `1px solid ${PLAYER_BORDER[player]}`,
        background: PLAYER_BG[player],
        color: '#fff',
        boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
        fontSize: compact ? 11 : 12,
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        ...positionStyle(side, compact),
      }}
    >
      <b style={{ fontSize: compact ? 11 : 12 }}>{playerTitle(player)}</b>
      <span style={{ opacity: 0.85 }}>Вера:</span>
      <span style={{ display: 'flex', gap: horizontal ? 7 : 5, flexWrap: 'wrap' }}>
        {domains.map(domain => (
          <span
            key={domain}
            title={DOMAIN_LABEL[domain]}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: DOMAIN_COLOR[domain],
                border: '1px solid rgba(255,255,255,0.45)',
                flexShrink: 0,
              }}
            />
            {faith?.[domain] ?? 0}
          </span>
        ))}
      </span>
      <span title="Кристаллы Эфира: перебросы и снаряжение">
        💎 {crystals[player] ?? 0}
      </span>
      {(blackCrystals?.[player] ?? 0) > 0 && (
        <span title="Чёрные Кристаллы Эфира">
          🖤 {blackCrystals[player] ?? 0}
        </span>
      )}
    </div>
  );
};

export default PlayerResourcesBadge;
