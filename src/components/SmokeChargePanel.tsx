import { useGameStore } from '../store/gameStore';

const SmokeChargePanel = () => {
  const { pendingSmokeCharge } = useGameStore();
  if (!pendingSmokeCharge) return null;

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
      <div style={{ opacity: 0.85, marginTop: 7 }}>
        Допустимые Гексоны подсвечены на поле — кликните любой Гекс внутри
        нужного, чтобы накрыть облаком весь Гексон.
      </div>
    </div>
  );
};

export default SmokeChargePanel;
