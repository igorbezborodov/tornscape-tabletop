import { promptFor } from '../agent/prompts';
import { nextAmbusher, playerTitle, useGameStore } from '../store/gameStore';

const FlankEntryPanel = () => {
  const state = useGameStore();
  const { phase, units, openFlankEntry, openAmbushEntry, deferAmbush } = state;
  if (phase !== 'endOfTurn') return null;
  const ready = units.filter(
    unit => unit.flankReady && !unit.dead && unit.hp > 0,
  );
  const next = promptFor(state)?.kind === 'ambushEntry' ? nextAmbusher(state) : undefined;
  if (!ready.length && !next) return null;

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
      {ready.length > 0 && !next && <>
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
      </>}
      {next && (
        <div style={{ marginTop: 12 }}>
          <b style={{ fontSize: 16 }}>Засада</b>
          <div style={{ opacity: 0.8, margin: '5px 0 9px' }}>
            Выход рядом с Объёмным Ландшафтом
            {next.forestAmbush
              ? ' или Великим Аэнтом-Стражем'
              : ''}
            . Это необязательно.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                onClick={() => openAmbushEntry(next.id)}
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
                {playerTitle(next.player)} · «{next.name}» — выйти из засады
              </button>
            <button type="button" onClick={() => deferAmbush(next.id)}
              style={{ padding: 8, cursor: 'pointer' }}>
              Пропустить выход в этом ходу
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default FlankEntryPanel;
