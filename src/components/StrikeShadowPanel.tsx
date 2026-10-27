import { useGameStore } from '../store/gameStore';

const StrikeShadowPanel = () => {
  const { selectionStack, units, resolveStrikeShadowTarget } = useGameStore();
  const request = [...selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'strikeShadowTarget');

  if (!request) return null;
  const ambusherId = request.payload?.unitId as string | undefined;
  const ambusher = units.find(unit => unit.id === ambusherId);

  return (
    <div
      style={{
        background: '#1f2a24',
        border: '1px solid #6f9a6a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Удар из Тени</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        «{ambusher?.name ?? 'Засадник'}» вышел из Лесной Засады. Выберите цель
        Атаки Ближнего Боя.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {request.options.map(option => (
          <button
            key={option.id}
            type="button"
            onClick={() => resolveStrikeShadowTarget(option.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #6f9a6a',
              background: '#33503a',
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

export default StrikeShadowPanel;
