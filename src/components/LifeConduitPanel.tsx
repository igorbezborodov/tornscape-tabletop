import {
  lifeConduitAlliesFor,
  lifeConduitTransferableAmount,
  useGameStore,
} from '../store/gameStore';

const LifeConduitPanel = () => {
  const state = useGameStore();
  const { pendingLifeConduit, resolveLifeConduit } = state;
  if (!pendingLifeConduit) return null;

  const source = state.units.find(
    unit => unit.id === pendingLifeConduit.unitId,
  );
  const allies = source ? lifeConduitAlliesFor(state, source) : [];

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
        {source &&
          allies.flatMap(ally => {
            const max = lifeConduitTransferableAmount(
              pendingLifeConduit,
              source,
              ally,
            );
            return Array.from({ length: max }, (_, index) => {
              const amount = index + 1;
              return (
                <button
                  key={`${ally.id}:${amount}`}
                  type="button"
                  onClick={() => resolveLifeConduit(`${ally.id}:${amount}`)}
                  style={buttonStyle}
                >
                  «{ally.name}» — передать {amount}{' '}
                  {amount === 1 ? 'Жизнь' : 'Жизни'}
                </button>
              );
            });
          })}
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
      {(state.pendingLifeConduitQueue?.length ?? 0) > 0 && (
        <div style={{ marginTop: 8, fontSize: 12, opacity: 0.65 }}>
          После этого — ещё {state.pendingLifeConduitQueue.length}{' '}
          {state.pendingLifeConduitQueue.length === 1
            ? 'срабатывание'
            : 'срабатывания'}.
        </div>
      )}
    </div>
  );
};

export default LifeConduitPanel;
