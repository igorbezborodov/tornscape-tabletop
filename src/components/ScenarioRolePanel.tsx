import { playerTitle, useGameStore } from '../store/gameStore';

/** Выбор Лейтенанта, Сержанта или Цели Охоты после расстановки. */
const ScenarioRolePanel = () => {
  const { pendingScenarioRole, chooseScenarioRole, setupStage } = useGameStore();
  if (!pendingScenarioRole || setupStage === 'complete') return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 16,
        top: 16,
        zIndex: 950,
        width: 360,
        padding: 14,
        borderRadius: 8,
        border: '2px solid #c9a227',
        background: 'rgba(31, 42, 56, 0.98)',
        color: '#fff',
        fontSize: 14,
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
      }}
    >
      <div style={{ fontSize: 13, opacity: 0.75 }}>
        {playerTitle(pendingScenarioRole.player)} · {pendingScenarioRole.label}
      </div>
      <div style={{ marginTop: 6, marginBottom: 10, lineHeight: 1.4 }}>
        Выберите Миниатюру для роли «{pendingScenarioRole.label}».
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {pendingScenarioRole.candidates.map(candidate => (
          <button
            key={candidate.id}
            type="button"
            onClick={() => chooseScenarioRole(candidate.id)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid #8a6a3a',
              background: '#4a3f1f',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 13,
            }}
          >
            {candidate.name}{' '}
            <span style={{ opacity: 0.7 }}>({candidate.points} очк.)</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export default ScenarioRolePanel;
