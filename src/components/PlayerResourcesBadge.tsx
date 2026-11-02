import { useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { playerTitle, useGameStore } from '../store/gameStore';
import { useAgentConfigStore } from '../agent/configStore';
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
  const { faithByDomain, crystals, convertEtherToFaith } = useGameStore();
  const controller = useAgentConfigStore(
    state => state.controllers[player],
  );
  const [converting, setConverting] = useState(false);
  const [amount, setAmount] = useState(1);
  const [domain, setDomain] = useState<DomainSlug>('torgvar');
  const faith = faithByDomain[player];
  const ether = crystals[player] ?? 0;
  const horizontal = side === 'top' || side === 'bottom';
  const domains = Object.keys(DOMAIN_COLOR) as DomainSlug[];
  const canConvert = controller?.kind === 'human' && ether > 0;
  const selectedAmount = Math.min(ether, Math.max(1, amount));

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
        {domains.map(domainItem => (
          <span
            key={domainItem}
            title={DOMAIN_LABEL[domainItem]}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: DOMAIN_COLOR[domainItem],
                border: '1px solid rgba(255,255,255,0.45)',
                flexShrink: 0,
              }}
            />
            {faith?.[domainItem] ?? 0}
          </span>
        ))}
      </span>
      <span
        title="Кристаллы Эфира: обмен на Веру, перебросы кубиков и снаряжение"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
      >
        💎 {ether}
        {canConvert && (
          <button
            type="button"
            onClick={() => {
              setAmount(1);
              setConverting(true);
            }}
            title="Обменять Кристаллы Эфира на Маркеры Веры"
            aria-label={`Обменять Эфир на Веру: ${playerTitle(player)}`}
            style={{
              pointerEvents: 'auto',
              padding: '1px 5px',
              borderRadius: 4,
              border: '1px solid rgba(255,255,255,0.45)',
              background: 'rgba(0,0,0,0.25)',
              color: '#fff',
              cursor: 'pointer',
              fontSize: compact ? 10 : 11,
              lineHeight: 1.2,
            }}
          >
            ⇄ Вера
          </button>
        )}
      </span>

      {converting &&
        createPortal(
          <div
            role="presentation"
            onClick={() => setConverting(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            background: 'rgba(3, 7, 12, 0.78)',
            pointerEvents: 'auto',
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Обмен Эфира на Веру"
            onClick={event => event.stopPropagation()}
            style={{
              width: 'min(430px, 100%)',
              maxHeight: 'calc(100vh - 32px)',
              overflowY: 'auto',
              boxSizing: 'border-box',
              padding: 16,
              borderRadius: 10,
              border: `1px solid ${PLAYER_BORDER[player]}`,
              background: '#1d2a38',
              color: '#fff',
              boxShadow: '0 18px 50px rgba(0,0,0,0.6)',
              fontSize: 13,
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>
              Обмен Эфира на Веру
            </h3>
            <div style={{ opacity: 0.8 }}>
              {playerTitle(player)} · Эфир: <b>{ether}</b> · Вера:{' '}
              {domains
                .map(item => `${DOMAIN_LABEL[item]} ${faith?.[item] ?? 0}`)
                .join(' · ')}
            </div>

            <div style={{ marginTop: 12, fontWeight: 'bold' }}>
              Домен Веры
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {domains.map(item => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setDomain(item)}
                  style={{
                    padding: '6px 9px',
                    borderRadius: 6,
                    border:
                      domain === item
                        ? '1px solid #c9a227'
                        : '1px solid #55708a',
                    background: domain === item ? '#4a3f1f' : '#2f4560',
                    color: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: 9,
                      height: 9,
                      marginRight: 5,
                      borderRadius: '50%',
                      background: DOMAIN_COLOR[item],
                      border: '1px solid rgba(255,255,255,0.45)',
                    }}
                  />
                  {DOMAIN_LABEL[item]} ({faith?.[item] ?? 0})
                </button>
              ))}
            </div>

            <label style={{ display: 'block', marginTop: 12, fontWeight: 'bold' }}>
              Количество Эфира
            </label>
            <input
              type="number"
              min={1}
              max={ether}
              value={selectedAmount}
              onChange={event => {
                const next = Number(event.target.value);
                setAmount(
                  Number.isFinite(next)
                    ? Math.min(ether, Math.max(1, Math.floor(next)))
                    : 1,
                );
              }}
              style={{
                marginTop: 5,
                width: 90,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#0f1822',
                color: '#fff',
                fontSize: 14,
              }}
            />
            <div style={{ marginTop: 8, opacity: 0.8 }}>
              Получите {selectedAmount} Маркер(ов) Веры «
              {DOMAIN_LABEL[domain]}», останется {ether - selectedAmount}{' '}
              Эфира.
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                onClick={() => {
                  if (
                    convertEtherToFaith(
                      player,
                      domain,
                      selectedAmount,
                    )
                  ) {
                    setConverting(false);
                  }
                }}
                disabled={ether <= 0}
                style={{
                  padding: '8px 14px',
                  borderRadius: 7,
                  border: '1px solid #c9a227',
                  background: '#c9a227',
                  color: '#101820',
                  fontWeight: 'bold',
                  cursor: ether > 0 ? 'pointer' : 'not-allowed',
                  opacity: ether > 0 ? 1 : 0.5,
                }}
              >
                Обменять
              </button>
              <button
                type="button"
                onClick={() => setConverting(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 7,
                  border: '1px solid #55708a',
                  background: 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                Отмена
              </button>
            </div>
          </div>
        </div>,
        document.body,
        )}
    </div>
  );
};

export default PlayerResourcesBadge;
