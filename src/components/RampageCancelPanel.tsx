import { STATE_MARKER_LABEL } from '../types/game';
import { useGameStore } from '../store/gameStore';

const RampageCancelPanel = () => {
  const { pendingRampageCancel, resolveRampageCancel } = useGameStore();
  if (!pendingRampageCancel || pendingRampageCancel.length === 0) return null;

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
      <b style={{ fontSize: 16 }}>Разгул и Маркер Состояния</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        Миниатюра в «Разгуле» может отменить получение одного Маркера
        Состояния, но тогда сразу теряет «Разгул».
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {pendingRampageCancel.map(entry => (
          <div
            key={entry.id}
            style={{
              border: '1px solid #6a5a3a',
              borderRadius: 6,
              padding: 9,
              background: '#3a2f1f',
            }}
          >
            <div style={{ marginBottom: 6 }}>
              «{entry.unitName}» получает Маркер «
              {STATE_MARKER_LABEL[entry.marker]}».
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => resolveRampageCancel(entry.id, true)}
                style={{
                  flex: 1,
                  padding: '6px 8px',
                  borderRadius: 5,
                  border: '1px solid #a06a4a',
                  background: '#5a3424',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Отменить Маркер и потерять Разгул
              </button>
              <button
                type="button"
                onClick={() => resolveRampageCancel(entry.id, false)}
                style={{
                  flex: 1,
                  padding: '6px 8px',
                  borderRadius: 5,
                  border: '1px solid #6a8a5a',
                  background: '#3f5a34',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Оставить Маркер
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RampageCancelPanel;
