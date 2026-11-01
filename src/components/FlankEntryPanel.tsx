import { hasAbility } from '../lib/abilities';
import { playerTitle, useGameStore } from '../store/gameStore';

const FlankEntryPanel = () => {
  const { phase, units, openFlankEntry, openAmbushEntry } = useGameStore();
  if (phase !== 'endOfTurn') return null;
  const ready = units.filter(
    unit => unit.flankReady && !unit.dead && unit.hp > 0,
  );
  const ambush = units.filter(
    unit =>
      !unit.dead &&
      unit.hp > 0 &&
      (unit.ambushReady ||
        (unit.reserve &&
          (hasAbility(unit, 'ЗАСАДА') || hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА')))),
  );
  if (ready.length === 0 && ambush.length === 0) return null;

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
      <b style={{ fontSize: 16 }}>Атака с Фланга</b>
      <div style={{ opacity: 0.8, margin: '5px 0 9px' }}>
        В конце Хода можно вывести миниатюры с фланга на край поля. Это
        необязательно.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {ready.map(unit => (
          <button
            key={unit.id}
            type="button"
            onClick={() => openFlankEntry(unit.id)}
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
            {playerTitle(unit.player)} · «{unit.name}» — выйти с фланга
          </button>
        ))}
      </div>
      {ambush.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <b style={{ fontSize: 16 }}>Засада</b>
          <div style={{ opacity: 0.8, margin: '5px 0 9px' }}>
            Выход рядом с Объёмным Ландшафтом
            {ambush.some(unit => unit.forestAmbush)
              ? ' или Великим Аэнтом-Стражем'
              : ''}
            . Это необязательно.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {ambush.map(unit => (
              <button
                key={unit.id}
                type="button"
                onClick={() => openAmbushEntry(unit.id)}
                style={{
                  padding: '7px 9px',
                  borderRadius: 5,
                  border: '1px solid #4f7d62',
                  background: '#20362a',
                  color: '#d8f0df',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {playerTitle(unit.player)} · «{unit.name}» — выйти из засады
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default FlankEntryPanel;
