import { playerTitle, useGameStore } from '../store/gameStore';

/** Ручной выбор цели «Метки Охотника» после Расстановки. */
const HunterMarkPanel = () => {
  const { pendingHunterMark, chooseHunterMark } = useGameStore();
  if (!pendingHunterMark) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 16,
        top: 16,
        zIndex: 950,
        width: 370,
        padding: 14,
        borderRadius: 8,
        border: '2px solid #6abf8a',
        background: 'rgba(31, 42, 56, 0.98)',
        color: '#fff',
        fontSize: 14,
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
      }}
    >
      <div style={{ fontSize: 13, opacity: 0.75 }}>
        {playerTitle(pendingHunterMark.player)} · Метка Охотника
      </div>
      <div style={{ marginTop: 6, marginBottom: 10, lineHeight: 1.4 }}>
        «{pendingHunterMark.unitName}» выбирает вражескую Миниатюру на поле
        стоимостью не менее {pendingHunterMark.minPoints}. Награда — только
        этому Охотнику за убийство цели.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingHunterMark.candidates.map(candidate => (
          <button
            key={candidate.id}
            type="button"
            onClick={() => chooseHunterMark(candidate.id)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #4d8a64',
              background: '#244a34',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
            }}
          >
            {candidate.name}{' '}
            <span style={{ opacity: 0.7 }}>({candidate.points} очк.)</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => chooseHunterMark('none')}
          style={{
            padding: '8px 10px',
            borderRadius: 6,
            border: '1px solid #55708a',
            background: '#33506d',
            color: '#fff',
            cursor: 'pointer',
            textAlign: 'left',
            fontSize: 13,
          }}
        >
          Не отмечать
        </button>
      </div>
      {pendingHunterMark.remaining.length > 0 && (
        <div style={{ marginTop: 8, fontSize: 12, opacity: 0.65 }}>
          После этого — ещё {pendingHunterMark.remaining.length}{' '}
          {pendingHunterMark.remaining.length === 1 ? 'выбор' : 'выбора'}.
        </div>
      )}
    </div>
  );
};

export default HunterMarkPanel;
