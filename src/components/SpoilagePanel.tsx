import { useGameStore, playerTitle } from '../store/gameStore';

const SpoilagePanel = () => {
  const { pendingSpoilage, resolveSpoilage } = useGameStore();
  if (!pendingSpoilage) return null;

  return (
    <div
      style={{
        background: '#2b1f24',
        border: '1px solid #a4596d',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Порча</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        Выберите карту из руки {playerTitle(pendingSpoilage.opponent)} для
        сброса.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingSpoilage.cards.map((card, index) => (
          <button
            key={`${card.slug}-${index}`}
            type="button"
            onClick={() => resolveSpoilage(index)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #a4596d',
              background: '#4a2f38',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            {card.name}
          </button>
        ))}
      </div>
    </div>
  );
};

export default SpoilagePanel;
