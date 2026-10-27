import { useMemo, useState } from 'react';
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
    pendingGodChoice,
    chooseGodChoice,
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
  const [targetId, setTargetId] = useState('');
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

      {pendingGodChoice && (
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
            {pendingGodChoice.cardName}: выбор эффекта
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {pendingGodChoice.options.map(option => (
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
              value={targetId}
              onChange={event => setTargetId(event.target.value)}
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
              {targets.map(unit => (
                <option key={unit.id} value={unit.id}>
                  {unit.name} ({unit.hp}/{unit.maxHp})
                </option>
              ))}
            </select>
          ) : null}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                playGodCard(needsTarget(pendingGodCard) ? targetId || undefined : undefined);
                setTargetId('');
              }}
              disabled={needsTarget(pendingGodCard) && !targetId}
              style={{
                flex: 1,
                padding: 7,
                borderRadius: 5,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: needsTarget(pendingGodCard) && !targetId ? 'not-allowed' : 'pointer',
                opacity: needsTarget(pendingGodCard) && !targetId ? 0.5 : 1,
              }}
            >
              Применить
            </button>
            <button
              type="button"
              onClick={() => {
                cancelGodCard();
                setTargetId('');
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
