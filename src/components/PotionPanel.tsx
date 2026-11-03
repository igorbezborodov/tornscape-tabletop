import { useGameStore } from '../store/gameStore';
import { STATE_MARKER_LABEL } from '../types/game';
import { StateMarkerIcon } from './StatusIcon';

const PotionPanel = () => {
  const { pendingPotion, confirmPotionUse, cancelPotionUse } = useGameStore();
  if (!pendingPotion) return null;

  const buttonStyle = {
    padding: '7px 9px',
    borderRadius: 5,
    border: '1px solid #8a6a3a',
    background: '#4a3f1f',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left' as const,
  };

  return (
    <div
      style={{
        background: '#2f2a1e',
        border: '1px solid #c9a227',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>{pendingPotion.name}</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px' }}>
        Подтвердить применение зелья на «{pendingPotion.unitName}»?
        {pendingPotion.slug === 'potion_of_purity' &&
        pendingPotion.markers.length > 1
          ? ' Выберите, какой Маркер Состояния снять.'
          : ''}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingPotion.slug === 'potion_of_purity' ? (
          pendingPotion.markers.map(marker => (
            <button
              key={marker}
              type="button"
              onClick={() => confirmPotionUse(marker)}
              style={buttonStyle}
            >
              <StateMarkerIcon marker={marker} size={18} /> Снять «
              {STATE_MARKER_LABEL[marker]}»
            </button>
          ))
        ) : (
          <button
            type="button"
            onClick={() => confirmPotionUse()}
            style={buttonStyle}
          >
            Подтвердить применение
          </button>
        )}
        <button
          type="button"
          onClick={cancelPotionUse}
          style={{
            ...buttonStyle,
            border: '1px solid #55708a',
            background: '#33506d',
          }}
        >
          Отмена
        </button>
      </div>
    </div>
  );
};

export default PotionPanel;
