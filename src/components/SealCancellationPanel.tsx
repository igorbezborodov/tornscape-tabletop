import { useGameStore } from '../store/gameStore';

const SealCancellationPanel = () => {
  const { pendingFaithAction, units, resolveFaithActionCancellation } =
    useGameStore();

  if (!pendingFaithAction) return null;

  const bearers = pendingFaithAction.bearerIds
    .map(id => units.find(unit => unit.id === id))
    .filter((unit): unit is NonNullable<typeof unit> => Boolean(unit));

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
      <b style={{ fontSize: 16 }}>Печать Искоренения Ереси</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px' }}>
        «{pendingFaithAction.unitName}» совершает действие за Веру
        «{pendingFaithAction.actionName}». Можно сбросить печать и отменить
        эффект действия. Стоимость действия всё равно будет оплачена.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {bearers.map(bearer => (
          <button
            key={bearer.id}
            type="button"
            onClick={() => resolveFaithActionCancellation(bearer.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #8a6a3a',
              background: '#4a3f1f',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            «{bearer.name}» — сбросить печать и отменить эффект
          </button>
        ))}
        <button
          type="button"
          onClick={() => resolveFaithActionCancellation('decline')}
          style={{
            padding: '7px 9px',
            borderRadius: 5,
            border: '1px solid #55708a',
            background: '#33506d',
            color: '#fff',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          Не отменять
        </button>
      </div>
    </div>
  );
};

export default SealCancellationPanel;
