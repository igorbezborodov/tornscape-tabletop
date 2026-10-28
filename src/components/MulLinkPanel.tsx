import { useGameStore } from '../store/gameStore';

/** «М.У.Л.» в конце расстановки выбирает союзного Персонажа для связки. */
const MulLinkPanel = () => {
  const { pendingMulLink, confirmMulLink } = useGameStore();
  if (!pendingMulLink) return null;

  const buttonStyle = {
    display: 'block',
    width: '100%',
    textAlign: 'left' as const,
    marginBottom: 6,
    padding: '8px 10px',
    borderRadius: 6,
    border: '1px solid #55708a',
    background: '#33506d',
    color: '#fff',
    cursor: 'pointer',
    fontSize: 13,
  } as const;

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
      <b>М.У.Л.: связанный Персонаж</b>
      <div style={{ opacity: 0.85, margin: '4px 0 8px', lineHeight: 1.45 }}>
        В конце расстановки «{pendingMulLink.unitName}» выбирает союзника с
        ключевым словом «Персонаж». Они будут активироваться вместе.
      </div>
      {pendingMulLink.candidates.map(candidate => (
        <button
          key={candidate.id}
          type="button"
          onClick={() => confirmMulLink(candidate.id)}
          style={buttonStyle}
        >
          {candidate.name}
        </button>
      ))}
    </div>
  );
};

export default MulLinkPanel;
