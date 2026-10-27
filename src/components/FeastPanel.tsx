import { STATE_MARKER_LABEL } from '../types/game';
import { useGameStore } from '../store/gameStore';

const FeastPanel = () => {
  const { pendingFeast, resolveFeastTransfer } = useGameStore();
  if (!pendingFeast) return null;

  return (
    <div
      style={{
        background: '#2b2419',
        border: '1px solid #a48459',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Пир</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        Можно переместить один Маркер Состояния с «{pendingFeast.sourceName}» на
        союзника в пределах 3 Гексов.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingFeast.markers.flatMap(marker =>
          pendingFeast.allies.map(ally => (
            <button
              key={`${marker}-${ally.id}`}
              type="button"
              onClick={() => resolveFeastTransfer(marker, ally.id)}
              style={{
                padding: '7px 9px',
                borderRadius: 5,
                border: '1px solid #a48459',
                background: '#4a3b24',
                color: '#fff',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              «{STATE_MARKER_LABEL[marker]}» → «{ally.name}»
            </button>
          )),
        )}
        <button
          type="button"
          onClick={() => resolveFeastTransfer(null, null)}
          style={{
            padding: '7px 9px',
            borderRadius: 5,
            border: '1px solid #55708a',
            background: '#243243',
            color: '#fff',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          Не перемещать Маркер
        </button>
      </div>
    </div>
  );
};

export default FeastPanel;
