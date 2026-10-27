import { useGameStore } from '../store/gameStore';

const DeathConduitPanel = () => {
  const { pendingDeathConduit, units, resolveDeathConduit } = useGameStore();
  if (!pendingDeathConduit) return null;

  const candidates = pendingDeathConduit.candidateIds
    .map(id => units.find(unit => unit.id === id))
    .filter((unit): unit is NonNullable<typeof unit> => Boolean(unit));

  const buttonStyle = {
    padding: '7px 9px',
    borderRadius: 5,
    border: '1px solid #8a5a5a',
    background: '#4a2424',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left' as const,
  };

  return (
    <div
      style={{
        background: '#2a1e1e',
        border: '1px solid #c06a6a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Проводник Смерти</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px' }}>
        «{pendingDeathConduit.sourceName}» наносит {pendingDeathConduit.level}{' '}
        урона по цепи Проводников. Выберите цель.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {candidates.map(candidate => (
          <button
            key={candidate.id}
            type="button"
            onClick={() => resolveDeathConduit(candidate.id)}
            style={buttonStyle}
          >
            «{candidate.name}» — {pendingDeathConduit.level} урона
          </button>
        ))}
        <button
          type="button"
          onClick={() => resolveDeathConduit('cancel')}
          style={{
            ...buttonStyle,
            border: '1px solid #55708a',
            background: '#33506d',
          }}
        >
          Не наносить
        </button>
      </div>
    </div>
  );
};

export default DeathConduitPanel;
