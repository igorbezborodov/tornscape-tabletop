import { useGameStore } from '../store/gameStore';

const InvestigateWhirlwindPanel = () => {
  const { selectionStack, chooseInvestigateWhirlwind } = useGameStore();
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
      <div style={{ opacity: 0.8, margin: '5px 0 9px' }}>
        От выбранного Вихря зависит его запас Эфира и эффекты взаимодействия.
        Доступные Вихри подсвечены на поле — кликните по Вихрю или выберите
        кнопкой ниже.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {request.options.map(option => (
          <button
            key={option.id}
            type="button"
            onClick={() => chooseInvestigateWhirlwind(option.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #7663a8',
              background: '#3b3158',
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

export default InvestigateWhirlwindPanel;
