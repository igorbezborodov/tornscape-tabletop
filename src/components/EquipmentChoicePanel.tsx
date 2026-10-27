import { useGameStore } from '../store/gameStore';

const EquipmentChoicePanel = () => {
  const { selectionStack, chooseEquipmentChoice } = useGameStore();
  const request = [...selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'equipmentChoice');

  if (!request) return null;

  return (
    <div
      style={{
        background: '#1f2a38',
        border: '1px solid #8a6a3a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>{request.title}</b>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 9 }}>
        {request.options.map(option => (
          <button
            key={option.id}
            type="button"
            onClick={() => chooseEquipmentChoice(option.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #8a6a3a',
              background: '#3a2e1e',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default EquipmentChoicePanel;
