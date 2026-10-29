import { useState } from 'react';
import { hexKey } from '../lib/hex';
import { useGameStore } from '../store/gameStore';

const SmokeChargePanel = () => {
  const { pendingSmokeCharge, resolveSmokeCharge } = useGameStore();
  const [selected, setSelected] = useState('');
  if (!pendingSmokeCharge) return null;

  const options = [...pendingSmokeCharge.candidateHexes].sort(
    (a, b) => hexKey(a).localeCompare(hexKey(b)),
  );
  const current = selected || hexKey(options[0] ?? { q: 0, r: 0 });

  return (
    <div
      style={{
        background: '#202a24',
        border: '1px solid #6a8a6a',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Дымовой заряд</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px' }}>
        Выберите любой Гекс в пределах дальности атаки.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select
          value={current}
          onChange={event => setSelected(event.target.value)}
          style={{
            flex: '1 1 180px',
            minWidth: 160,
            padding: '7px 8px',
            borderRadius: 5,
            border: '1px solid #6a8a6a',
            background: '#2a3a2e',
            color: '#fff',
          }}
        >
          {options.map(hex => (
            <option key={hexKey(hex)} value={hexKey(hex)}>
              {hex.q},{hex.r}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            const [q, r] = current.split(',').map(Number);
            if (Number.isFinite(q) && Number.isFinite(r)) {
              resolveSmokeCharge({ q, r });
            }
          }}
          style={{
            padding: '7px 14px',
            borderRadius: 5,
            border: '1px solid #6a8a6a',
            background: '#33503a',
            color: '#fff',
            cursor: 'pointer',
          }}
        >
          Поставить жетон
        </button>
      </div>
    </div>
  );
};

export default SmokeChargePanel;
