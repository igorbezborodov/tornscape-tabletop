import { useEffect, useMemo } from 'react';
import { canReturnUnit, playerTitle, useGameStore } from '../store/gameStore';
import type { GodCardInput } from '../types/game';

const NO_TARGET = new Set([
  'growth_of_faith', 'foretell', 'recover', 'wave_of_life', 'fire_rain',
  'punishment', 'spoilage', 'counterattack', 'shield_of_fire',
  'interference', 'luck', 'reconnaissance',
  'quicksand', 'light_mirage', 'rift', 'decay', 'dust_fist',
  'call_of_the_aether', 'ritual_of_pain', 'providence', 'denial',
  'tornado', 'ghost_gate',
]);

const needsTarget = (card: GodCardInput): boolean =>
  !NO_TARGET.has(card.slug) &&
  !/все Миниатюры|все Союзники|все Пехотные|все Большие/i.test(card.effectText ?? '');

const costLabel = (card: GodCardInput): string => {
  if (typeof card.faithCost === 'number') return String(card.faithCost);
  if (card.faithCost && typeof card.faithCost === 'object') {
    return Object.entries(card.faithCost)
      .map(([domain, amount]) => `${domain} ${amount}`)
      .join(' + ');
  }
  return 'X';
};

const GodHandPanel = () => {
  const {
    godHand,
    godDeck,
    faithMarkers,
    faithByDomain,
    currentPlayer,
    turn,
    units,
    pendingGodCard,
    pendingStep11,
    chooseGodChoice,
    chooseForcedActionTarget,
    chooseDenialTarget,
    selectionStack,
    openSelection,
    selectSelectionOption,
    closeSelection,
    godStack,
    godPriority,
    godPasses,
    passGodPriority,
    setupStage,
    matchFinished,
    prepareGodCard,
    godCardStatus,
    playGodCard,
    cancelGodCard,
  } = useGameStore();
  const actor = godPriority ?? currentPlayer;
  const hand = godHand[actor];
  const targets = useMemo(() => {
    if (!pendingGodCard) return [];
    const ally =
      /Союзн/i.test(
        `${pendingGodCard.conditionText ?? ''} ${pendingGodCard.effectText ?? ''}`,
      ) ||
      ['sun_mark', 'will_of_light', 'strengthen_the_armor', 'gift_of_life', 'unlife'].includes(
        pendingGodCard.slug,
      );
    return units.filter(unit => {
      const dyingTarget =
        (pendingGodCard.slug === 'restlessness' ||
          pendingGodCard.slug === 'vengeance_of_thorns') &&
        Boolean(pendingStep11?.dyingIds.includes(unit.id));
      const returnTarget =
        pendingGodCard.slug === 'return' && canReturnUnit(unit, actor, turn);
      const reserveAmbush =
        pendingGodCard.slug === 'strike_from_the_shadows' && unit.reserve;
      if (
        !dyingTarget &&
        !returnTarget &&
        !reserveAmbush &&
        (unit.hp <= 0 || unit.dead || !unit.deployed)
      ) {
        return false;
      }
      return ally ? unit.player === actor : unit.player !== actor;
    });
  }, [pendingGodCard, pendingStep11, turn, units, actor]);

  const activeSelection = selectionStack[selectionStack.length - 1];
  const godChoiceRequest = [...selectionStack]
    .reverse()
    .find(request => request.payload?.purpose === 'godChoice');
  const madnessRequest = [...selectionStack]
    .reverse()
    .find(request => request.payload?.purpose === 'madnessTarget');
  const denialRequest = [...selectionStack]
    .reverse()
    .find(request => request.payload?.purpose === 'denialTarget');
  useEffect(() => {
    if (setupStage !== 'complete' || matchFinished) return;
    if (!pendingGodCard) {
      if (activeSelection?.payload?.source === 'godCard') closeSelection();
      return;
    }
    if (!needsTarget(pendingGodCard)) return;
    if (
      activeSelection?.payload?.source === 'godCard' &&
      activeSelection.payload.cardSlug === pendingGodCard.slug
    ) {
      return;
    }
    openSelection({
      kind: 'unit',
      title: `Цель карты «${pendingGodCard.name}»`,
      required: true,
      options: targets.map(unit => ({
        id: unit.id,
        label: `${unit.name} (${unit.hp}/${unit.maxHp})`,
      })),
      payload: { source: 'godCard', cardSlug: pendingGodCard.slug },
    });
  }, [
    activeSelection?.id,
    activeSelection?.payload?.cardSlug,
    activeSelection?.payload?.source,
    closeSelection,
    matchFinished,
    openSelection,
    pendingGodCard,
    setupStage,
    targets,
  ]);

  if (setupStage !== 'complete' || matchFinished) return null;

  return (
    <div
      style={{
        background: '#1d2a38',
        border: '1px solid #3a5068',
        borderRadius: 8,
        padding: 14,
        fontSize: 13,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <b style={{ fontSize: 17 }}>Карты Богов</b>
        <span style={{ opacity: 0.65, fontSize: 12 }}>
          {godStack.length > 0 ? `ответ: ${playerTitle(actor)}` : `ход: ${playerTitle(actor)}`} · рука {hand.length} · колода {godDeck[actor].length} · Вера{' '}
          {Object.entries(faithByDomain[actor])
            .filter(([, amount]) => amount > 0)
            .map(([domain, amount]) => `${domain} ${amount}`)
            .join(' · ') || faithMarkers[actor]}
        </span>
      </div>

      {godStack.length > 0 && (
        <div style={{ marginBottom: 8, padding: 8, borderRadius: 6, background: '#2f2a1e', border: '1px solid #c9a227' }}>
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>Ожидают срабатывания</div>
          {godStack.map((entry, index) => (
            <div key={entry.id} style={{ fontSize: 12, opacity: index === godStack.length - 1 ? 1 : 0.65 }}>
              {index === godStack.length - 1 ? '▸ ' : '· '}
              {entry.card.name} · {playerTitle(entry.player)}
            </div>
          ))}
          <button
            type="button"
            onClick={passGodPriority}
            style={{ marginTop: 6, padding: '5px 10px', borderRadius: 5, border: '1px solid #55708a', background: '#33506d', color: '#fff', cursor: 'pointer' }}
          >
            {godPasses === 0 ? 'Пропустить ответ' : 'Разрешить верхнюю карту'}
          </button>
        </div>
      )}

      {denialRequest && (
        <div
          style={{
            marginBottom: 8,
            padding: 10,
            borderRadius: 6,
            background: '#2f2a1e',
            border: '1px solid #c9a227',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
            {denialRequest.title}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {denialRequest.options.map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => chooseDenialTarget(option.id)}
                style={{
                  padding: '6px 8px',
                  borderRadius: 5,
                  border: '1px solid #8a6a3a',
                  background: '#4a3f1f',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {madnessRequest && (
        <div
          style={{
            marginBottom: 8,
            padding: 10,
            borderRadius: 6,
            background: '#2f2a1e',
            border: '1px solid #c9a227',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
            {madnessRequest.title}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {madnessRequest.options.map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => chooseForcedActionTarget(option.id)}
                style={{
                  padding: '6px 8px',
                  borderRadius: 5,
                  border: '1px solid #8a6a3a',
                  background: '#4a3f1f',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {godChoiceRequest && (
        <div
          style={{
            marginBottom: 8,
            padding: 10,
            borderRadius: 6,
            background: '#2f2a1e',
            border: '1px solid #c9a227',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
            {godChoiceRequest.title}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {godChoiceRequest.options.map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => chooseGodChoice(option.id)}
                style={{
                  padding: '6px 8px',
                  borderRadius: 5,
                  border: '1px solid #8a6a3a',
                  background: '#4a3f1f',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {hand.length === 0 && <div style={{ opacity: 0.65 }}>Рука пуста.</div>}

      {!pendingGodCard && hand.map(card => {
        const status = godCardStatus(card.slug);
        return (
        <div
          key={card.slug}
          style={{
            padding: 8,
            marginBottom: 6,
            borderRadius: 6,
            background: '#26384a',
            border: '1px solid #3a5068',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <b>{card.name}</b>
            <span style={{ color: '#c9a227' }}>{costLabel(card)}</span>
          </div>
          <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>
            {card.conditionText || 'Условие не указано'} · {card.tags.join(', ')}
          </div>
          <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }}>{card.effectText}</div>
          <button
            type="button"
            onClick={() => prepareGodCard(card.slug)}
            disabled={!status.allowed}
            style={{
              marginTop: 6,
              padding: '5px 10px',
              borderRadius: 5,
              border: '1px solid #55708a',
              background: '#33506d',
              color: '#fff',
              cursor: status.allowed ? 'pointer' : 'not-allowed',
              opacity: status.allowed ? 1 : 0.5,
            }}
          >
            Разыграть
          </button>
          {!status.allowed && status.reason && (
            <div style={{ marginTop: 4, fontSize: 11, color: '#e0a0a0' }}>{status.reason}</div>
          )}
        </div>
      );})}

      {pendingGodCard && (
        <div
          style={{
            padding: 10,
            borderRadius: 6,
            background: '#2f2a1e',
            border: '1px solid #c9a227',
          }}
        >
          <b>{pendingGodCard.name}</b>
          <div style={{ fontSize: 12, opacity: 0.8, margin: '4px 0 8px' }}>
            {pendingGodCard.effectText}
          </div>
          {needsTarget(pendingGodCard) ? (
            <select
              value={activeSelection?.selectedId ?? ''}
              onChange={event => selectSelectionOption(event.target.value)}
              style={{
                width: '100%',
                padding: 6,
                marginBottom: 8,
                background: '#243243',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
              }}
            >
              <option value="">— выберите цель —</option>
              {(activeSelection?.options ?? []).map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : null}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                playGodCard(
                  needsTarget(pendingGodCard)
                    ? activeSelection?.selectedId || undefined
                    : undefined,
                );
                closeSelection();
              }}
              disabled={needsTarget(pendingGodCard) && !activeSelection?.selectedId}
              style={{
                flex: 1,
                padding: 7,
                borderRadius: 5,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor:
                  needsTarget(pendingGodCard) && !activeSelection?.selectedId
                    ? 'not-allowed'
                    : 'pointer',
                opacity:
                  needsTarget(pendingGodCard) && !activeSelection?.selectedId ? 0.5 : 1,
              }}
            >
              Применить
            </button>
            <button
              type="button"
              onClick={() => {
                cancelGodCard();
                closeSelection();
              }}
              style={{
                flex: 1,
                padding: 7,
                borderRadius: 5,
                border: '1px solid #55708a',
                background: '#243243',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default GodHandPanel;
