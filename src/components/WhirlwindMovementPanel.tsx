import { describeDice } from '../lib/dice';
import {
  playerTitle,
  useGameStore,
} from '../store/gameStore';

const secondaryStyle = {
  padding: '9px 10px',
  borderRadius: 6,
  border: '1px solid #55708a',
  background: '#243243',
  color: '#fff',
  cursor: 'pointer',
  fontSize: 13,
} as const;

const phaseButtonStyle = {
  width: '100%',
  padding: '14px',
  fontSize: 17,
  fontWeight: 'bold' as const,
  background: '#c9a227',
  color: '#101820',
  border: 'none',
  borderRadius: 8,
  cursor: 'pointer',
};

const WhirlwindMovementPanel = () => {
  const {
    phase,
    whirlwinds,
    whirlwindMovement,
    startWhirlwindMovement,
    selectWhirlwindForMovement,
    rollWhirlwindMovement,
    rotateWhirlwindAfterMove,
  } = useGameStore();

  if (phase !== 'whirlwindMovement') return null;

  if (!whirlwindMovement) {
    return (
      <button
        type="button"
        onClick={startWhirlwindMovement}
        style={phaseButtonStyle}
      >
        Фаза V: начать движение Вихрей
      </button>
    );
  }

  const pending = whirlwindMovement.pending;
  const selectedWhirlwind = whirlwindMovement.selectedId
    ? whirlwinds.find(item => item.id === whirlwindMovement.selectedId)
    : undefined;
  const remainingWhirlwinds = whirlwindMovement.remainingIds.flatMap(id => {
    const whirlwind = whirlwinds.find(item => item.id === id);
    return whirlwind ? [whirlwind] : [];
  });
  const blockLabel = pending?.blockedBy
    ? {
        bounds: 'за краем поля',
        cover: 'Объёмный Ландшафт',
        whirlwind: 'другой Эфирный Вихрь',
        marker: 'Маркер Сценария',
        skip: 'Кулон Эфирного Стасиса',
        hunter: 'Вихрь без Кристаллов Эфира',
      }[pending.blockedBy]
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div
        style={{
          padding: 10,
          borderRadius: 8,
          background: '#1f2d3d',
          border: '1px solid #55708a',
        }}
      >
        <b>Фаза V: Движение Эфирных Вихрей</b>
        <div style={{ fontSize: 13, opacity: 0.85, marginTop: 3 }}>
          Ходит: {playerTitle(whirlwindMovement.activePlayer)}
        </div>
      </div>

      {!pending && (
        <>
          <div style={{ fontSize: 13, opacity: 0.8 }}>
            Кликните Вихрь на поле или выберите его ниже, затем бросьте 2 Кубика
            Атаки.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {remainingWhirlwinds.map((whirlwind, index) => {
              const totalMoves = whirlwindMovement.remainingIds.filter(
                id => id === whirlwind.id,
              ).length;
              const moveNumber = whirlwindMovement.remainingIds
                .slice(0, index + 1)
                .filter(id => id === whirlwind.id).length;
              const selected = whirlwindMovement.selectedId === whirlwind.id;
              return (
                <button
                  key={`${whirlwind.id}-${index}`}
                  type="button"
                  onClick={() => selectWhirlwindForMovement(whirlwind.id)}
                  style={{
                    ...secondaryStyle,
                    textAlign: 'left',
                    border: selected
                      ? '2px solid #ffd166'
                      : '1px solid #55708a',
                    background: selected ? '#3d3520' : '#243243',
                  }}
                >
                  {whirlwind.isMaelstrom
                    ? `Эфирный Смерч · движение ${moveNumber}/${totalMoves}`
                    : `Вихрь ${index + 1} · движение ${moveNumber}/${totalMoves} · Эфир ${whirlwind.etherCrystals}`}
                </button>
              );
            })}
            {remainingWhirlwinds.length === 0 && (
              <div style={{ fontSize: 13 }}>Все Вихри уже двигались.</div>
            )}
          </div>
          <button
            type="button"
            disabled={!selectedWhirlwind}
            onClick={rollWhirlwindMovement}
            style={{
              ...phaseButtonStyle,
              opacity: selectedWhirlwind ? 1 : 0.5,
              cursor: selectedWhirlwind ? 'pointer' : 'not-allowed',
            }}
          >
            Бросить 2 Кубика Атаки
          </button>
        </>
      )}

      {pending && (
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            background: '#1f2d3d',
            border: '1px solid #c9a227',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          <div>
            <b>Бросок:</b> {describeDice(pending.dice)}
          </div>
          <div>
            <b>Сторона:</b> {pending.pair.label}
          </div>
          <div
            style={{
              fontSize: 13,
              color: pending.blockedBy ? '#ffb4a2' : '#9ecbff',
            }}
          >
            {pending.blockedBy
              ? `Вихрь остаётся на месте: ${blockLabel}.`
              : 'Вихрь перемещён на 1 Гексон.'}
          </div>
          <div style={{ marginTop: 5, fontWeight: 'bold' }}>
            Поверните Вихрь
          </div>
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            Стрелка должна смотреть в угол Гексона.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {[1, 2, 3, 4, 5, 0].map(orientation => {
              const corner = (orientation + 5) % 6;
              const screenAngle = -10 + corner * 60;
              return (
                <button
                  key={orientation}
                  type="button"
                  title="Повернуть стрелку в эту сторону"
                  onClick={() => rotateWhirlwindAfterMove(orientation)}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 6,
                    border: '1px solid #55708a',
                    background: '#243243',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 20,
                  }}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      transform: `rotate(${screenAngle}deg)`,
                    }}
                  >
                    ➜
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() =>
                rotateWhirlwindAfterMove(selectedWhirlwind?.orientation ?? 2)
              }
              style={{ ...secondaryStyle, alignSelf: 'center' }}
            >
              Оставить
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WhirlwindMovementPanel;
