import { useGameStore } from '../store/gameStore';
import { hexChoiceKey } from '../lib/hexChoice';

/**
 * Общее окно выбора для необязательных способностей:
 * Дыхание Бездны, Хадир-айн, Срочная доставка, Мастер Прорыва.
 */
const AbilityChoicePanel = () => {
  const { pendingAbilityChoice, resolveAbilityChoice } = useGameStore();
  if (!pendingAbilityChoice) return null;

  const { title, description, options } = pendingAbilityChoice;
  const hexOptions = options.filter(option => hexChoiceKey(option.id));
  const otherOptions = options.filter(option => !hexChoiceKey(option.id));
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
      {hexOptions.length > 0 && (
        <div
          style={{
            padding: '8px 10px',
            marginBottom: 7,
            borderRadius: 6,
            background: '#243243',
            color: '#cfe3f7',
          }}
        >
          Доступные Гексы подсвечены на поле — кликните нужный.
        </div>
      )}
      {otherOptions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {otherOptions.map(option => (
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
      )}
    </div>
  );
};

export default AbilityChoicePanel;
