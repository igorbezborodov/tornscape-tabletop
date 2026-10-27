import { playerTitle, useGameStore } from '../store/gameStore';
import { DOMAIN_LABEL, type DomainSlug } from '../types/game';

const FaithChoicePanel = () => {
  const {
    pendingFaithChoices,
    pendingSealFaith,
    pendingWhirlwindDomain,
    resolveFaithChoice,
    chooseSealFaithDomain,
    chooseWhirlwindDomain,
  } = useGameStore();

  if (
    pendingFaithChoices.length === 0 &&
    !pendingSealFaith &&
    !pendingWhirlwindDomain
  ) {
    return null;
  }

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
      {pendingSealFaith && (
        <div
          style={{
            marginBottom:
              pendingFaithChoices.length > 0 || pendingWhirlwindDomain ? 12 : 0,
          }}
        >
          <b>Печать Истовой Веры</b>
          <div style={{ opacity: 0.8, margin: '4px 0 8px' }}>
            «{pendingSealFaith.unitName}» тратит 1 Маркер Времени. Выберите
            домен для полученного Маркера Веры.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(Object.keys(DOMAIN_LABEL) as DomainSlug[]).map(domain => (
              <button
                key={domain}
                type="button"
                onClick={() => chooseSealFaithDomain(domain)}
                style={buttonStyle}
              >
                {DOMAIN_LABEL[domain]}
              </button>
            ))}
          </div>
        </div>
      )}

      {pendingWhirlwindDomain && (
        <div style={{ marginBottom: pendingFaithChoices.length > 0 ? 12 : 0 }}>
          <b>Приверженность для взаимодействия с Вихрем</b>
          <div style={{ opacity: 0.8, margin: '4px 0 8px' }}>
            «{pendingWhirlwindDomain.unitName}»: выберите домен до взаимодействия. Он
            определит Приверженность Вихря и цвет Веры за критические успехи.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {pendingWhirlwindDomain.domains.map(domain => (
              <button
                key={domain}
                type="button"
                onClick={() => chooseWhirlwindDomain(domain)}
                style={buttonStyle}
              >
                {DOMAIN_LABEL[domain]}
              </button>
            ))}
          </div>
        </div>
      )}

      {pendingFaithChoices.map(choice => (
        <div key={choice.id} style={{ marginBottom: 10 }}>
          <b>Выбор Веры за критические успехи</b>
          <div style={{ opacity: 0.8, margin: '4px 0 8px' }}>
            {playerTitle(choice.player)} · «{choice.unitName}» · +{choice.amount} Веры
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {choice.domains.map(domain => (
              <button
                key={domain}
                type="button"
                onClick={() => resolveFaithChoice(choice.id, domain)}
                style={buttonStyle}
              >
                {DOMAIN_LABEL[domain]}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

export default FaithChoicePanel;
