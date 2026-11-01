import { useGameStore } from '../store/gameStore';
import { ETHEREAL_PHENOMENA } from '../lib/etherealPhenomena';

const SOURCE_LABEL: Record<string, string> = {
  researchSuccess: 'Успешное Исследование',
  researchFailure: 'Неуспешное Исследование',
  vortexHit: 'Попадание в Вихрь',
};

const HEX_OPTION_ID = /^-?\d+,-?\d+$/;

const EtherealPanel = () => {
  const {
    ethereal,
    selectionStack,
    units,
    whirlwinds,
    setupStage,
    matchFinished,
    chooseEtherealOption,
  } = useGameStore();

  if (setupStage !== 'complete' || matchFinished) return null;
  if (!ethereal.context && ethereal.draws.length === 0) return null;

  const request = [...selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'ethereal');
  const draw = ethereal.draws[0];
  const card = draw ? ETHEREAL_PHENOMENA[draw.card] : null;
  const unit = ethereal.context
    ? units.find(item => item.id === ethereal.context?.unitId)
    : undefined;
  const whirlwind = ethereal.context
    ? whirlwinds.find(item => item.id === ethereal.context?.whirlwindId)
    : undefined;
  const opponentChooses = Boolean(request?.payload?.chosenByOpponent);
  const optionButton = (option: {
    id: string;
    label: string;
    disabled?: boolean;
    detail?: string;
    imageUrl?: string | null;
  }) => (
    <button
      key={option.id}
      type="button"
      onClick={() => chooseEtherealOption(option.id)}
      disabled={option.disabled}
      title={option.detail ?? option.label}
      style={{
        display: 'flex',
        gap: 8,
        alignItems: 'flex-start',
        padding: '7px 9px',
        borderRadius: 5,
        border: '1px solid #7663a8',
        background: '#3b3158',
        color: '#fff',
        cursor: option.disabled ? 'not-allowed' : 'pointer',
        textAlign: 'left',
        opacity: option.disabled ? 0.5 : 1,
      }}
    >
      {option.imageUrl ? (
        <img
          src={option.imageUrl}
          alt=""
          style={{
            width: 54,
            height: 76,
            objectFit: 'cover',
            borderRadius: 4,
            flexShrink: 0,
          }}
        />
      ) : null}
      <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span>{option.label}</span>
        {option.detail ? (
          <span style={{ fontSize: 11, opacity: 0.75, lineHeight: 1.35 }}>
            {option.detail}
          </span>
        ) : null}
      </span>
    </button>
  );
  const specialHexOptions = (request?.options ?? []).filter(
    option =>
      !HEX_OPTION_ID.test(option.id) && !option.id.startsWith('whirlwind:'),
  );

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
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <b style={{ fontSize: 17 }}>Карты Эфирных Явлений</b>
        <span style={{ opacity: 0.65, fontSize: 12 }}>
          колода {ethereal.deck.length} · в пачке {ethereal.draws.length}
        </span>
      </div>

      {ethereal.context && (
        <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>
          {SOURCE_LABEL[ethereal.context.source] ?? ethereal.context.source}
          {unit ? ` · ${unit.name}` : ''}
          {whirlwind ? ` · Вихрь ${whirlwind.position.q},${whirlwind.position.r}` : ''}
        </div>
      )}

      {card && draw && (
        <div
          style={{
            borderRadius: 7,
            overflow: 'hidden',
            border: '1px solid #4a5b70',
            marginBottom: 10,
          }}
        >
          <div
            style={{
              padding: '8px 10px',
              background: draw.side === 'positive' ? '#e9e4d3' : '#171b20',
              color: draw.side === 'positive' ? '#201a12' : '#e6e0d2',
              fontWeight: 'bold',
              fontSize: 15,
            }}
          >
            {card.name}
            <span
              style={{
                float: 'right',
                fontSize: 11,
                fontWeight: 'normal',
                opacity: 0.8,
              }}
            >
              {draw.side === 'positive' ? 'положительный' : 'отрицательный'}
            </span>
          </div>
          <div
            style={{
              padding: '9px 10px',
              background: draw.side === 'positive' ? '#c9c1a6' : '#0b0f13',
              color: draw.side === 'positive' ? '#201a12' : '#d8d2c4',
              lineHeight: 1.4,
            }}
          >
            {card[draw.side]}
          </div>
        </div>
      )}

      {request ? (
        <div>
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>
            {request.title}
          </div>
          {opponentChooses && (
            <div style={{ marginBottom: 6, fontSize: 12, color: '#e0b0a0' }}>
              Выбор делает противник.
            </div>
          )}
          {request.kind === 'hex' ? (
            <div>
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: '#243243',
                  color: '#cfe3f7',
                }}
              >
                На поле подсвечены доступные Гексы/Гексоны. Кликните нужное место.
              </div>
              {specialHexOptions.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    marginTop: 6,
                  }}
                >
                  {specialHexOptions.map(optionButton)}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {request.options.map(optionButton)}
            </div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 12, opacity: 0.7 }}>
          Разыгрывается эффект карты…
        </div>
      )}
    </div>
  );
};

export default EtherealPanel;
