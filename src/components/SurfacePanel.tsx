import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { hexKey } from '../lib/hex';
import type { HexCoord } from '../types/game';

const SurfacePicker = ({
  options,
  onPlace,
}: {
  options: HexCoord[];
  onPlace: (hex: HexCoord) => void;
}) => {
  const [selected, setSelected] = useState(() =>
    options[0] ? hexKey(options[0]) : '',
  );
  const selectedHex = options.find(option => hexKey(option) === selected) ?? null;

  return (
    <>
      <select
        value={selected}
        onChange={event => setSelected(event.target.value)}
        style={{
          width: '100%',
          padding: 7,
          marginBottom: 8,
          background: '#243243',
          color: '#fff',
          border: '1px solid #4a5b70',
          borderRadius: 5,
        }}
      >
        {options.map(option => {
          const key = hexKey(option);
          return (
            <option key={key} value={key}>
              {option.q},{option.r}
            </option>
          );
        })}
      </select>
      <button
        type="button"
        disabled={!selectedHex}
        onClick={() => {
          if (selectedHex) onPlace(selectedHex);
        }}
        style={{
          width: '100%',
          padding: '8px 10px',
          borderRadius: 5,
          border: '1px solid #7663a8',
          background: '#3b3158',
          color: '#fff',
          cursor: selectedHex ? 'pointer' : 'not-allowed',
          opacity: selectedHex ? 1 : 0.5,
        }}
      >
        Выйти на поверхность
      </button>
    </>
  );
};

const SurfacePanel = () => {
  const { pendingSurface, units, resolveSurfacePlacement } = useGameStore();

  if (!pendingSurface) return null;
  const unit = units.find(item => item.id === pendingSurface.unitId);

  return (
    <div
      style={{
        background: '#1d2a38',
        border: '1px solid #6b5bb5',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>Выйти на поверхность</b>
      <div style={{ opacity: 0.8, margin: '5px 0 9px' }}>
        «{unit?.name ?? 'Миниатюра'}»: выберите Гекс для выставления.
      </div>
      <SurfacePicker
        key={`${pendingSurface.unitId}:${pendingSurface.actionId}:${pendingSurface.options.length}`}
        options={pendingSurface.options}
        onPlace={resolveSurfacePlacement}
      />
    </div>
  );
};

export default SurfacePanel;
