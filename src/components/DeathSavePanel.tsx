import {
  canPayGodCard,
  godCardCost,
  useGameStore,
} from '../store/gameStore';
import { describeDice } from '../lib/dice';

const buttonStyle = {
  padding: '7px 10px',
  borderRadius: 5,
  border: '1px solid #8a5a5a',
  background: '#4a2f33',
  color: '#fff',
  cursor: 'pointer',
  fontSize: 13,
} as const;

const DeathSavePanel = () => {
  const { units, godHand, faithByDomain, resolvePendingDeathSave } =
    useGameStore();
  const pending = units.filter(unit => unit.pendingDeathSave && !unit.dead);

  if (pending.length === 0) return null;

  return (
    <div
      style={{
        background: '#2b1f22',
        border: '1px solid #a35d5d',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Спасение от смерти</b>
      {pending.map(unit => {
        const save = unit.pendingDeathSave;
        if (!save) return null;
        const abilityName =
          save.ability === 'zombie' ? 'Зомби' : 'Сыворотка Не-Жизни';
        const unlife = godHand[unit.player].find(
          card => card.slug === 'unlife',
        );
        const canUnlife = Boolean(
          unlife && canPayGodCard(unit.player, unlife, faithByDomain),
        );
        const canSerum =
          save.ability === 'serum' &&
          Boolean(
            unit.equipment?.some(
              item => item.slug === 'improved_serum' && !item.discarded,
            ),
          );
        return (
          <div
            key={unit.id}
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTop: '1px solid #5a3f43',
            }}
          >
            <div>
              «{unit.name}» · {abilityName}: {describeDice(save.roll)} — провал.
            </div>
            <div style={{ opacity: 0.8, margin: '4px 0 8px' }}>
              Бросок спасения можно сделать успешным. Иначе миниатюра погибнет.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                disabled={!canUnlife}
                onClick={() => resolvePendingDeathSave(unit.id, 'unlife')}
                style={{
                  ...buttonStyle,
                  cursor: canUnlife ? 'pointer' : 'not-allowed',
                  opacity: canUnlife ? 1 : 0.5,
                }}
              >
                Разыграть «Не-Жизнь»
                {unlife ? ` (${godCardCost(unlife)} Веры)` : ' — нет в руке'}
              </button>
              {canSerum && (
                <button
                  type="button"
                  onClick={() => resolvePendingDeathSave(unit.id, 'serum')}
                  style={buttonStyle}
                >
                  Сбросить «Усиленную Сыворотку»
                </button>
              )}
              <button
                type="button"
                onClick={() => resolvePendingDeathSave(unit.id, 'death')}
                style={{
                  ...buttonStyle,
                  background: '#2f3438',
                  borderColor: '#5b656c',
                }}
              >
                Принять смерть
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default DeathSavePanel;
