import { useGameStore } from '../store/gameStore';

/**
 * Общее окно выбора для необязательных способностей:
 * Дыхание Бездны, Хадир-айн, Срочная доставка, Мастер Прорыва.
 */
const AbilityChoicePanel = () => {
  const { pendingAbilityChoice, resolveAbilityChoice } = useGameStore();
  if (!pendingAbilityChoice) return null;

  const { title, description, options } = pendingAbilityChoice;
  const buttonStyle = {
    padding: '8px 10px',
    borderRadius: 5,
    border: '1px solid #55708a',
    background: '#33506d',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left' as const,
    fontSize: 13,
  };

  return (
    <div
      style={{
        background: '#1f2a38',
        border: '1px solid #6b5bb5',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <b style={{ fontSize: 16 }}>{title}</b>
      <div style={{ opacity: 0.85, margin: '5px 0 10px', lineHeight: 1.45 }}>
        {description}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            disabled={option.disabled}
            onClick={() => resolveAbilityChoice(option.id)}
            style={{
              ...buttonStyle,
              opacity: option.disabled ? 0.45 : 1,
              cursor: option.disabled ? 'not-allowed' : 'pointer',
              borderColor: option.disabled ? '#3a4a5a' : '#55708a',
            }}
          >
            <b>{option.label}</b>
            {option.detail ? (
              <span style={{ display: 'block', opacity: 0.75, marginTop: 3 }}>
                {option.detail}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
};

export default AbilityChoicePanel;
