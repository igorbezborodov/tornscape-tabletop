import { useGameStore } from '../store/gameStore';

/**
 * «Офицер»: перед началом Активации можно заявить совместную Активацию
 * с одним или двумя подходящими союзниками в пределах 1 Гексона.
 */
const OfficerActivationPanel = () => {
  const {
    pendingOfficerActivation,
    toggleOfficerAlly,
    confirmOfficerActivation,
    cancelOfficerActivation,
  } = useGameStore();

  if (!pendingOfficerActivation) return null;

  const { unitName, keywords, candidates, selectedIds } =
    pendingOfficerActivation;
  const limit = pendingOfficerActivation.sild ? 1 : 2;
  const atLimit = selectedIds.length >= limit;

  const buttonStyle = {
    padding: '6px 10px',
    borderRadius: 5,
    border: '1px solid #55708a',
    background: '#33506d',
    color: '#fff',
    cursor: 'pointer',
    fontSize: 13,
  } as const;

  return (
    <div
      style={{
        background: '#2f2a1e',
        border: '1px solid #c9a227',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b>{pendingOfficerActivation.sild ? 'Сила Сильдов' : 'Офицер'}: совместная Активация</b>
      <div style={{ opacity: 0.85, margin: '4px 0 8px', lineHeight: 1.45 }}>
        {pendingOfficerActivation.sild ? 'Один Древесный союзник в пределах 2 Гексонов за 2 Веры Жизни. +1 красный кубик и +1 урон в ближнем бою до конца активации.' : <>«{unitName}» может заявить совместную Активацию с одним или двумя
        союзниками в пределах 1 Гексона. Нужны ключевые слова:{' '}
        <b>{keywords.join(' + ')}</b>.</>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {candidates.map(candidate => {
          const selected = selectedIds.includes(candidate.id);
          const disabled = !selected && atLimit;
          return (
            <button
              key={candidate.id}
              type="button"
              onClick={() => toggleOfficerAlly(candidate.id)}
              disabled={disabled}
              style={{
                ...buttonStyle,
                textAlign: 'left',
                border: selected ? '2px solid #c9a227' : '1px solid #55708a',
                background: selected ? '#4a3f1f' : disabled ? '#243141' : '#33506d',
                opacity: disabled ? 0.5 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer',
              }}
            >
              {selected ? '✓ ' : ''}
              {candidate.name}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 12, opacity: 0.7, margin: '8px 0' }}>
        Выбрано: {selectedIds.length} / {limit}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          onClick={confirmOfficerActivation}
          style={{ ...buttonStyle, background: '#4a8ad0' }}
        >
          {selectedIds.length === 0
            ? 'Начать без союзников'
            : `Начать Активацию (${selectedIds.length})`}
        </button>
        <button
          type="button"
          onClick={cancelOfficerActivation}
          style={{ ...buttonStyle, background: 'transparent' }}
        >
          Отмена
        </button>
      </div>
    </div>
  );
};

export default OfficerActivationPanel;
