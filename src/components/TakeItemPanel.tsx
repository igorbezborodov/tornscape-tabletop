import { useGameStore } from '../store/gameStore';

const TakeItemPanel = () => {
  const {
    pendingTakeItem,
    selectTakeItemTarget,
    resolveTakeItem,
    cancelTakeItem,
  } = useGameStore();
  if (!pendingTakeItem) return null;

  const selected = pendingTakeItem.candidates.find(
    candidate => candidate.id === pendingTakeItem.selectedId,
  );

  return (
    <div
      style={{
        background: '#1f2a24',
        border: '1px solid #5a8a6a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Взять предмет</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        Подсвечены Гексы с объектами рядом с миниатюрой. Выберите объект и
        подтвердите действие или откажитесь.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingTakeItem.candidates.map(candidate => (
          <button
            key={candidate.id}
            type="button"
            onClick={() => selectTakeItemTarget(candidate.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border:
                candidate.id === pendingTakeItem.selectedId
                  ? '1px solid #a6d6a0'
                  : '1px solid #5a8a6a',
              background:
                candidate.id === pendingTakeItem.selectedId
                  ? '#3f6a4a'
                  : '#2f4a38',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            {candidate.label} · {candidate.hex.q},{candidate.hex.r}
          </button>
        ))}
      </div>
      {selected && (
        <div style={{ marginTop: 8, opacity: 0.9 }}>
          Выбрано: {selected.label}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button
          type="button"
          disabled={!selected}
          onClick={resolveTakeItem}
          style={{
            flex: 1,
            padding: '7px 8px',
            borderRadius: 6,
            border: '1px solid #6a9a4a',
            background: '#3f5a24',
            color: '#fff',
            cursor: selected ? 'pointer' : 'not-allowed',
            opacity: selected ? 1 : 0.5,
            fontSize: 12,
          }}
        >
          Подтвердить
        </button>
        <button
          type="button"
          onClick={cancelTakeItem}
          style={{
            flex: 1,
            padding: '7px 8px',
            borderRadius: 6,
            border: '1px solid #55708a',
            background: '#243243',
            color: '#fff',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          Отказаться
        </button>
      </div>
    </div>
  );
};

export default TakeItemPanel;
