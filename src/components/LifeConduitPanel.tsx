import { useGameStore } from '../store/gameStore';
import { unitDistance } from '../lib/footprint';

const hasLifeConduit = (unit: { abilities?: Array<{ name: string }>; keywords?: string[] }) =>
  [...(unit.abilities ?? []).map(ability => ability.name), ...(unit.keywords ?? [])]
    .some(text => /ПРОВОДНИК\s+ЖИЗНИ/i.test(text));

const LifeConduitPanel = () => {
  const {
    pendingLifeConduit,
    units,
    hexsonCenters,
    resolveLifeConduit,
  } = useGameStore();
  if (!pendingLifeConduit) return null;

  const source = units.find(unit => unit.id === pendingLifeConduit.unitId);
  const allies = source
    ? units.filter(
        unit =>
          unit.player === source.player &&
          unit.id !== source.id &&
          unit.hp > 0 &&
          !unit.dead &&
          hasLifeConduit(unit) &&
          unitDistance(unit, source, hexsonCenters) <= 1,
      )
    : [];

  const buttonStyle = {
    padding: '7px 9px',
    borderRadius: 5,
    border: '1px solid #4d8a64',
    background: '#244a34',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left' as const,
  };

  return (
    <div
      style={{
        background: '#1f2a1e',
        border: '1px solid #6abf8a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Проводник Жизни</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px' }}>
        «{pendingLifeConduit.unitName}»{' '}
        {pendingLifeConduit.kind === 'gain'
          ? 'получила Жизни'
          : 'потеряла Жизни'}
        . Передать до {pendingLifeConduit.amountMax} Жизней
        союзнику-Проводнику?
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {allies.flatMap(ally =>
          Array.from({ length: pendingLifeConduit.amountMax }, (_, index) => {
            const amount = index + 1;
            return (
              <button
                key={`${ally.id}:${amount}`}
                type="button"
                onClick={() => resolveLifeConduit(`${ally.id}:${amount}`)}
                style={buttonStyle}
              >
                «{ally.name}» — передать {amount} Жизни
              </button>
            );
          }),
        )}
        <button
          type="button"
          onClick={() => resolveLifeConduit('cancel')}
          style={{
            ...buttonStyle,
            border: '1px solid #55708a',
            background: '#33506d',
          }}
        >
          Не передавать
        </button>
      </div>
    </div>
  );
};

export default LifeConduitPanel;
