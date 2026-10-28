import { DIE_META } from '../lib/dice';
import type { DieType } from '../types/game';

type DicePoolProps = {
  pool: Partial<Record<DieType, number>>;
  size?: number;
};

const ORDER: DieType[] = ['attack', 'agility', 'mastery', 'defense'];

/**
 * Пул кубиков цветными квадратиками: красный — Атака, зелёный — Ловкость,
 * чёрный — Мастерство, белый — Защита. Каждый квадрат соответствует одному
 * кубику, поэтому «2 красных» читается без дополнительных символов.
 */
const DicePool = ({ pool, size = 14 }: DicePoolProps) => {
  const entries = ORDER.filter(type => (pool[type] ?? 0) > 0);
  if (entries.length === 0) {
    return <span style={{ opacity: 0.55 }}>—</span>;
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        verticalAlign: 'middle',
      }}
    >
      {entries.map(type => {
        const count = pool[type] ?? 0;
        const meta = DIE_META[type];
        return (
          <span
            key={type}
            title={`${meta.label}: ${count}`}
            aria-label={`${meta.label}: ${count}`}
            style={{ display: 'inline-flex', gap: 2 }}
          >
            {Array.from({ length: count }, (_, index) => (
              <span
                key={index}
                style={{
                  width: size,
                  height: size,
                  borderRadius: 2,
                  display: 'inline-block',
                  background: meta.color,
                  border:
                    type === 'defense'
                      ? '1px solid #7f8c8d'
                      : '1px solid rgba(0, 0, 0, 0.45)',
                  boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.08)',
                }}
              />
            ))}
          </span>
        );
      })}
    </span>
  );
};

export default DicePool;
