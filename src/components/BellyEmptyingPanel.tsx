import { useGameStore } from '../store/gameStore';

const BellyEmptyingPanel = () => {
  const { pendingBellyEmptying, resolveBellyEmptying } = useGameStore();
  if (!pendingBellyEmptying) return null;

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
      <b style={{ fontSize: 16 }}>Опустошение Брюха</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        «{pendingBellyEmptying.unitName}» может переместиться на 1 Гекс. При
        выходе из Ближнего Боя враги получат Свободные Атаки. Подсвеченные
        Гексы на поле доступны для клика.
      </div>
      <button
        type="button"
        onClick={() => resolveBellyEmptying(null)}
        style={{
          width: '100%',
          padding: '7px 9px',
          borderRadius: 5,
          border: '1px solid #55708a',
          background: '#243243',
          color: '#fff',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        Остаться на месте
      </button>
    </div>
  );
};

export default BellyEmptyingPanel;
