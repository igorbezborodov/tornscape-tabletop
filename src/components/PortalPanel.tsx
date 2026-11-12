import { actionById } from '../lib/actions';
import { terrainAt } from '../lib/boardHelpers';
import { unitFootprint } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { useGameStore } from '../store/gameStore';

const movementKinds = new Set(['step', 'run', 'rush', 'leap', 'raidMove']);

const PortalPanel = () => {
  const scenario = useGameStore(state => state.scenario);
  const units = useGameStore(state => state.units);
  const terrain = useGameStore(state => state.terrain);
  const hexsonCenters = useGameStore(state => state.hexsonCenters);
  const scenarioMarkers = useGameStore(state => state.scenarioMarkers);
  const activation = useGameStore(state => state.activation);
  const faithByDomain = useGameStore(state => state.faithByDomain);
  const activateTorgvarPortal = useGameStore(state => state.activateTorgvarPortal);

  if (scenario !== 'portals' || !activation) return null;
  const unit = units.find(item => item.id === activation.unitId);
  if (!unit || unit.dead || unit.hp <= 0 || unit.size === 'huge') return null;
  const onPortal = unitFootprint(unit, hexsonCenters).hexes.some(hex =>
    scenarioMarkers.some(
      marker => marker.isPortal && hexKey(marker.position) === hexKey(hex),
    ),
  );
  if (!onPortal) return null;
  const tile = activation.selectedActionId
    ? actionById(
        unit,
        activation.selectedActionId,
        terrainAt(terrain, unit.position),
      )
    : undefined;
  const movementSelected = Boolean(tile && movementKinds.has(tile.kind));
  const faith = Object.values(faithByDomain[unit.player]).reduce(
    (sum, value) => sum + value,
    0,
  );

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 8,
        border: '1px solid #7a6a9a',
        background: '#312a45',
        fontSize: 13,
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      <b style={{ fontSize: 15 }}>Портал Торгвара</b>
      <div style={{ opacity: 0.85 }}>
        «{unit.name}» стоит на Портале. Чтобы пройти через пару, нужно
        выбрать Действие движения и потратить 1 Маркер Веры.
      </div>
      <button
        type="button"
        disabled={!movementSelected || faith < 1}
        onClick={() => activateTorgvarPortal()}
        style={{
          padding: '8px 10px',
          borderRadius: 6,
          border: '1px solid #8a6aaa',
          background: movementSelected && faith > 0 ? '#4a3f6a' : '#3a3548',
          color: movementSelected && faith > 0 ? '#fff' : '#9a95a8',
          cursor:
            movementSelected && faith > 0 ? 'pointer' : 'not-allowed',
          fontSize: 13,
        }}
      >
        Пройти через Портал (−1 Вера)
      </button>
      <div style={{ fontSize: 11, opacity: 0.75 }}>
        {!movementSelected
          ? 'Сначала выберите Шаг, Бег или другое движение.'
          : faith < 1
            ? 'Нет доступных Маркеров Веры.'
            : 'Гексы Порталов считаются смежными для этого перемещения.'}
      </div>
    </div>
  );
};

export default PortalPanel;
