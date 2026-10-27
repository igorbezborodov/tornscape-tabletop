// Карточка миниатюры в бою: лицевая сторона карты с возможностью
// перевернуть на рубашку (текст умений). Если карта не размечена,
// показывается портрет из каталога, а затем подпись из первых букв.
//
// Используется в панели выбранной миниатюры (слева) и панели цели
// атаки (справа), поэтому переворот каждой карточки — локальный
// стейт, сбрасываемый при смене юнита через key у владельца.

import { useState } from 'react';
import type { Unit } from '../types/game';

type UnitBattleCardProps = {
  unit: Unit;
  /** Максимальная ширина карточки. */
  maxWidth?: number;
};

const UnitBattleCard = ({ unit, maxWidth = 300 }: UnitBattleCardProps) => {
  const [side, setSide] = useState<'front' | 'back'>('front');
  const hasBack = Boolean(unit.cardBackImageUrl);
  const card =
    side === 'back' && hasBack ? unit.cardBackImageUrl : unit.cardImageUrl || unit.imageUrl;

  const flip = () => {
    if (!hasBack) return;
    setSide(current => (current === 'front' ? 'back' : 'front'));
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        width: '100%',
      }}
    >
      {card ? (
        <img
          src={card}
          alt={`${unit.name} — ${side === 'back' ? 'обратная сторона' : 'лицевая сторона'}`}
          style={{
            width: '100%',
            maxWidth,
            maxHeight: 340,
            objectFit: 'contain',
            borderRadius: 10,
            background: '#1a2634',
            display: 'block',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)',
          }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            maxWidth,
            minHeight: 120,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 10,
            background: '#1a2634',
            fontSize: 26,
            fontWeight: 'bold',
            opacity: 0.75,
          }}
        >
          {unit.name.slice(0, 2).toUpperCase()}
        </div>
      )}

      {hasBack && (
        <button
          type="button"
          onClick={flip}
          style={{
            padding: '5px 14px',
            fontSize: 12,
            borderRadius: 8,
            border: '1px solid #55708a',
            background: '#3a4a5d',
            color: '#fff',
            cursor: 'pointer',
          }}
        >
          {side === 'back' ? 'Лицевая сторона' : 'Рубашка карты'}
        </button>
      )}
    </div>
  );
};

export default UnitBattleCard;
