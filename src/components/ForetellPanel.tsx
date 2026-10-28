import { useGameStore } from '../store/gameStore';
import { ETHEREAL_PHENOMENA } from '../lib/etherealPhenomena';

const ForetellPanel = () => {
  const { pendingForetell, resolveForetell } = useGameStore();
  if (!pendingForetell) return null;

  const godName = pendingForetell.godCard?.name;
  const etherealName = pendingForetell.etherealCard
    ? ETHEREAL_PHENOMENA[pendingForetell.etherealCard].name
    : undefined;
  const options: Array<{ id: 'keep' | 'god' | 'ether' | 'both'; label: string }> = [
    { id: 'keep', label: 'Оставить верхние карты на месте' },
  ];
  if (godName && etherealName) {
    options.push(
      { id: 'god', label: `«${godName}» — в низ колоды Богов` },
      {
        id: 'ether',
        label: `«${etherealName}» — в низ колоды Эфирных Явлений`,
      },
      { id: 'both', label: 'Обе карты — в низ колод' },
    );
  } else if (godName) {
    options.push({
      id: 'god',
      label: `«${godName}» — в низ колоды Богов`,
    });
  } else if (etherealName) {
    options.push({
      id: 'ether',
      label: `«${etherealName}» — в низ колоды Эфирных Явлений`,
    });
  }

  const detailFor = (id: string): string | undefined => {
    if (id === 'keep') return 'Обе верхние карты остаются на месте.';
    if (id === 'god') {
      return pendingForetell.godCard?.effectText ??
        pendingForetell.godCard?.conditionText ??
        undefined;
    }
    if (id === 'ether' && pendingForetell.etherealCard) {
      const phenomenon = ETHEREAL_PHENOMENA[pendingForetell.etherealCard];
      return `Положительный: ${phenomenon.positive} Отрицательный: ${phenomenon.negative}`;
    }
    if (id === 'both') return 'Обе карты уходят в низ соответствующих колод.';
    return undefined;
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
      <b style={{ fontSize: 16 }}>Предсказать</b>
      <div style={{ opacity: 0.85, margin: '5px 0 9px' }}>
        {godName ? `Верх колоды Богов: «${godName}». ` : ''}
        {etherealName ? `Верх колоды Эфирных Явлений: «${etherealName}». ` : ''}
        Можно отправить карты в низ колод.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            onClick={() => resolveForetell(option.id)}
            title={detailFor(option.id)}
            style={{
              padding: '7px 9px',
              borderRadius: 5,
              border: '1px solid #7663a8',
              background: '#3b3158',
              color: '#fff',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span>{option.label}</span>
            {detailFor(option.id) ? (
              <span
                style={{
                  display: 'block',
                  marginTop: 3,
                  fontSize: 11,
                  opacity: 0.72,
                  lineHeight: 1.35,
                }}
              >
                {detailFor(option.id)}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
};

export default ForetellPanel;
