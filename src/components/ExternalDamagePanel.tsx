import { DIE_META, FACE_LABEL } from '../lib/dice';
import {
  sealSacrificeCandidatesFor,
  useGameStore,
} from '../store/gameStore';
import { DAMAGE_TYPE_LABEL } from '../types/game';

const diceChip = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 7px',
  borderRadius: 5,
  border: '1px solid #4b647d',
  fontSize: 12,
} as const;

const ExternalDamagePanel = () => {
  const { pendingExternalDamage, resolveExternalDamage } = useGameStore();
  if (!pendingExternalDamage) return null;

  const sealCandidates = sealSacrificeCandidatesFor(
    useGameStore.getState(),
    pendingExternalDamage.targetId,
  );
  const damageType = pendingExternalDamage.damageType;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(5, 10, 18, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: 'min(560px, calc(100vw - 40px))',
          maxHeight: 'calc(100vh - 40px)',
          overflowY: 'auto',
          background: '#1f2a38',
          border: '1px solid #8a6a3a',
          borderRadius: 12,
          padding: 18,
          boxShadow: '0 18px 50px rgba(0, 0, 0, 0.6)',
          fontSize: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 20 }}>
          {pendingExternalDamage.sourceName}
        </h3>
        <div style={{ marginTop: 4, opacity: 0.85 }}>
          Цель: «{pendingExternalDamage.targetName}» · Урон:{' '}
          <b>{pendingExternalDamage.amount}</b>
          {damageType ? ` · ${DAMAGE_TYPE_LABEL[damageType]}` : ''}
        </div>

        {pendingExternalDamage.attackDice.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 'bold', marginBottom: 5 }}>Кубики Атаки</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {pendingExternalDamage.attackDice.map(die => {
                const meta = DIE_META[die.type];
                return (
                  <span
                    key={die.id}
                    style={{
                      ...diceChip,
                      background: meta.color,
                      color: die.type === 'defense' ? '#101820' : '#fff',
                    }}
                  >
                    {meta.glyph} {FACE_LABEL[die.face]}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {pendingExternalDamage.defenseDice.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 'bold', marginBottom: 5 }}>
              Кубики Защиты
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {pendingExternalDamage.defenseDice.map(die => {
                const meta = DIE_META[die.type];
                return (
                  <span
                    key={die.id}
                    style={{
                      ...diceChip,
                      background: meta.color,
                      color: die.type === 'defense' ? '#101820' : '#fff',
                    }}
                  >
                    {meta.glyph} {FACE_LABEL[die.face]}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          {sealCandidates.map(seal => (
            <button
              key={seal.id}
              type="button"
              onClick={() => resolveExternalDamage(seal.id)}
              style={{
                padding: '10px 12px',
                borderRadius: 7,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 13,
              }}
            >
              Пожертвовать «{seal.name}» и игнорировать урон
            </button>
          ))}
          <button
            type="button"
            onClick={() => resolveExternalDamage(null)}
            style={{
              padding: '10px 12px',
              borderRadius: 7,
              border: '1px solid #55708a',
              background: '#3a4a5d',
              color: '#fff',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {sealCandidates.length > 0
              ? 'Получить урон без Печати'
              : 'Применить урон'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ExternalDamagePanel;
