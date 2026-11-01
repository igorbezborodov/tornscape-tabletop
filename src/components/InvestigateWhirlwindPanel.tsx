import { useGameStore } from '../store/gameStore';

const InvestigateWhirlwindPanel = () => {
  const { selectionStack } = useGameStore();
  const request = [...selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'investigateWhirlwind');

  if (!request) return null;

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
    </div>
  );
};

export default InvestigateWhirlwindPanel;
