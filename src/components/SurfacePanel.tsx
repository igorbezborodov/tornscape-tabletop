import { useGameStore } from '../store/gameStore';

const SurfacePanel = () => {
  const { pendingSurface, units } = useGameStore();

  if (!pendingSurface) return null;
  const unit = units.find(item => item.id === pendingSurface.unitId);

  return (
    <div
      style={{
        background: '#1d2a38',
        border: '1px solid #6b5bb5',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Выйти на поверхность</b>
      <div style={{ opacity: 0.85, margin: '5px 0 0' }}>
        «{unit?.name ?? 'Миниатюра'}»: доступные Гексы подсвечены на поле —
        кликните нужный.
      </div>
    </div>
  );
};

export default SurfacePanel;
