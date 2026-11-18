import { useGameStore } from '../store/gameStore';

const InvestigateWhirlwindPanel = () => {
  const { selectionStack, cancelActionSelection } = useGameStore();
  // Показываем только активное верхнее окно: устаревший запрос внизу
  // стека не должен висеть поверх игры после завершения Исследования.
  const request = selectionStack[selectionStack.length - 1];
  if (request?.payload?.purpose !== 'investigateWhirlwind') return null;

  return (
    <div
      style={{
        background: '#1f2a38',
        border: '1px solid #6b5bb5',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>{request.title}</b>
      <div style={{ opacity: 0.85, margin: '5px 0 0' }}>
        От выбранного Вихря зависит его запас Эфира и эффекты взаимодействия.
        Доступные Вихри подсвечены целиком — кликните по любому Гексу Вихря на
        поле.
      </div>
      <button
        type="button"
        onClick={cancelActionSelection}
        style={{
          marginTop: 9,
          padding: '6px 10px',
          borderRadius: 6,
          border: '1px solid #55708a',
          background: '#33404e',
          color: '#fff',
          cursor: 'pointer',
          fontSize: 12,
        }}
      >
        Закрыть окно
      </button>
    </div>
  );
};

export default InvestigateWhirlwindPanel;
