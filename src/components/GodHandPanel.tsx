import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  canReturnUnit,
  godCardTargetAllowed,
  playerTitle,
  useGameStore,
} from '../store/gameStore';
import { useAgentConfigStore } from '../agent/configStore';
import { hasAbility } from '../lib/abilities';
import { DOMAIN_LABEL } from '../types/game';
import type { DomainSlug, GodCardInput } from '../types/game';
import { useNetworkUi } from '../network/status';

const DOMAIN_COLOR: Record<DomainSlug, string> = {
  torgvar: '#c9a227',
  otraaks: '#c0392b',
  rouna: '#4a9a55',
  noktiis: '#7a6a9a',
};

/** Домены armybuilder → подписи боевых доменов. */
const DOMAIN_COST_LABEL: Record<string, string> = {
  creation: 'Торгвар',
  destruction: 'Отраакс',
  life: 'Роуна',
  death: 'Ноктиис',
};

const NO_TARGET = new Set([
  'growth_of_faith', 'foretell', 'recover', 'wave_of_life', 'fire_rain',
  'punishment', 'spoilage', 'counterattack', 'shield_of_fire',
  'interference', 'luck', 'reconnaissance',
  'quicksand', 'light_mirage', 'rift', 'decay',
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
      .map(
        ([domain, amount]) =>
          `${DOMAIN_LABEL[domain as DomainSlug] ?? DOMAIN_COST_LABEL[domain] ?? domain} ${amount}`,
      )
      .join(' + ');
  }
  return 'X';
};

/** Подсказка к записи очереди: карта и положение над строкой списка. */
type GodQueuePreview = {
  card: GodCardInput;
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
};

/**
 * Панель Карт Богов: выводится в нижней части экрана на всю ширину.
 * Рядом с рукой показаны ресурсы действующего игрока — Маркеры Веры
 * по приверженностям и Кристаллы Эфира.
 */
const GodHandPanel = () => {
  const {
    godHand,
    godDeck,
    faithByDomain,
    crystals,
    currentPlayer,
    turn,
    units,
    scenario,
    scenarioMarkers,
    pendingGodCard,
    pendingGodCardPlayer,
    resolvingGodCardPlayer,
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
    godReactionWindow,
    passGodReactionWindow,
    godPasses,
    passGodPriority,
    setupStage,
    matchFinished,
    prepareGodCard,
    godCardStatus,
    playGodCard,
    cancelGodCard,
  } = useGameStore();
  const [queuePreview, setQueuePreview] = useState<GodQueuePreview | null>(null);
  // Подсказка открывается над строкой очереди: панель стоит у нижнего края,
  // поэтому место есть только сверху. Портал не даёт обрезать её панелью.
  const showQueuePreview = (card: GodCardInput, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(300, Math.max(200, window.innerWidth - 16));
    setQueuePreview({
      card,
      width,
      bottom: window.innerHeight - rect.top + 8,
      maxHeight: Math.max(
        160,
        Math.min(Math.round(window.innerHeight * 0.7), rect.top - 16),
      ),
      left: Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      ),
    });
  };
  const hideQueuePreview = () => setQueuePreview(null);
  const controllers = useAgentConfigStore(state => state.controllers);
  const network = useNetworkUi();
  const networkSeat = network.status === 'joined' ? network.seat : null;
  // Пока карта ждёт цель или разрешается, панель принадлежит её владельцу,
  // а не игроку с приоритетом ответа.
  const actor =
    resolvingGodCardPlayer ??
    pendingGodCardPlayer ??
    godPriority ??
    currentPlayer;
  const observerMode =
    controllers.player1.kind === 'bot' &&
    controllers.player2.kind === 'bot';
  const humanPlayers = (['player1', 'player2'] as const).filter(
    player => controllers[player]?.kind === 'human',
  );
  // В игре «человек против бота» панель всегда показывает ресурсы и руку
  // человека, даже когда очередь принадлежит боту. За столом на двоих —
  // ресурсы и рука активного игрока. В сети каждый видит только свою руку;
  // сервер уже вырезал карты противника из снимка.
  const resourcePlayer =
    networkSeat ?? (humanPlayers.length === 1 ? humanPlayers[0] : actor);
  const hand = godHand[resourcePlayer];
  // Владелец выбранной карты: именно он выбирает её цель. Во время
  // разрешения карты это resolvingGodCardPlayer, а не текущий игрок.
  const cardOwner =
    pendingGodCardPlayer ?? resolvingGodCardPlayer ?? actor;
  // В «человек против бота» рука бота скрыта. В режиме наблюдателя
  // (оба игрока — боты) обе руки открыты для разбора партии.
  const hideHand =
    !networkSeat &&
    !observerMode &&
    controllers[resourcePlayer]?.kind === 'bot';
  const canUseHand =
    observerMode ||
    resourcePlayer === actor ||
    godReactionWindow?.player === resourcePlayer;
  const windowOwnerIsHuman =
    !godReactionWindow ||
    observerMode ||
    controllers[godReactionWindow.player]?.kind === 'human';
  const targets = useMemo(() => {
    if (!pendingGodCard) return [];
    const ally =
      /Союзн/i.test(
        `${pendingGodCard.conditionText ?? ''} ${pendingGodCard.effectText ?? ''}`,
      ) ||
      ['sun_mark', 'will_of_light', 'strengthen_the_armor', 'gift_of_life', 'unlife'].includes(
        pendingGodCard.slug,
      );
    const unitTargets = units
      .filter(unit => {
        const dyingTarget =
          (pendingGodCard.slug === 'restlessness' ||
            pendingGodCard.slug === 'vengeance_of_thorns') &&
          Boolean(pendingStep11?.dyingIds.includes(unit.id));
        const returnTarget =
          pendingGodCard.slug === 'return' &&
          canReturnUnit(unit, cardOwner, turn);
        const reserveAmbush =
          pendingGodCard.slug === 'strike_from_the_shadows' &&
          unit.reserve &&
          hasAbility(unit, 'ЛЕСНАЯ ЗАСАДА');
        if (
          !dyingTarget &&
          !returnTarget &&
          !reserveAmbush &&
          (unit.hp <= 0 || unit.dead || !unit.deployed)
        ) {
          return false;
        }
        if (ally ? unit.player !== cardOwner : unit.player === cardOwner) {
          return false;
        }
        return godCardTargetAllowed(
          useGameStore.getState(),
          pendingGodCard,
          unit,
          cardOwner,
        );
      })
      .map(unit => ({
        id: unit.id,
        label: `${unit.name} (${unit.hp}/${unit.maxHp})`,
      }));
    // «Жатва Отраакса»: союзные Связанные Маркеры можно выбирать целью
    // собственных Карт Богов.
    const markerTargets =
      ally && scenario === 'otraaksHarvest'
        ? scenarioMarkers
            .filter(
              marker =>
                marker.kind === 'bound' &&
                marker.homeOwner === cardOwner,
            )
            .map(marker => ({
              id: `marker:${marker.id}`,
              label: `Маркер Торна (${marker.hp ?? 0}/${marker.maxHp ?? marker.hp ?? 0})`,
            }))
        : [];
    return [...unitTargets, ...markerTargets];
  }, [
    pendingGodCard,
    pendingStep11,
    turn,
    units,
    scenario,
    scenarioMarkers,
    cardOwner,
  ]);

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
    // Цель Карты Бога выбирает её владелец. Для бота окно выбора создаёт
    // промпт агента; не открываем общий selectionStack от имени человека.
    if (controllers[cardOwner]?.kind !== 'human') {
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
      options: targets,
      payload: {
        source: 'godCard',
        cardSlug: pendingGodCard.slug,
        player: cardOwner,
      },
    });
  }, [
    activeSelection?.id,
    activeSelection?.payload?.cardSlug,
    activeSelection?.payload?.source,
    cardOwner,
    closeSelection,
    controllers,
    matchFinished,
    openSelection,
    pendingGodCard,
    setupStage,
    targets,
  ]);

  if (setupStage !== 'complete' || matchFinished) return null;

  const requestBlockStyle = {
    padding: 10,
    borderRadius: 6,
    background: '#2f2a1e',
    border: '1px solid #c9a227',
    flex: '1 1 220px',
    minWidth: 220,
  } as const;

  const requestButtonStyle = {
    padding: '6px 8px',
    borderRadius: 5,
    border: '1px solid #8a6a3a',
    background: '#4a3f1f',
    color: '#fff',
    cursor: 'pointer',
    textAlign: 'left' as const,
  } as const;

  return (
    <div
      onScroll={hideQueuePreview}
      style={{
        position: 'relative',
        zIndex: 900,
        flexShrink: 0,
        background: 'rgba(29, 42, 56, 0.98)',
        borderTop: '1px solid #3a5068',
        borderRadius: '10px 10px 0 0',
        padding: '12px 20px 14px',
        fontSize: 13,
        marginTop: 'auto',
        marginLeft: -14,
        marginRight: -14,
        marginBottom: 0,
        maxHeight: '24vh',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        boxShadow: '0 -10px 30px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 17 }}>Карты Богов</b>
          <span style={{ opacity: 0.65, fontSize: 12 }}>
            {godStack.length > 0 ? `ответ: ${playerTitle(actor)}` : `ход: ${playerTitle(actor)}`} ·
            {hideHand
              ? ' рука бота скрыта'
              : observerMode
                ? ' руки обоих ботов открыты'
                : ` рука ${playerTitle(resourcePlayer)}: ${hand.length}`} · колода{' '}
            {godDeck[resourcePlayer].length}
          </span>
        </div>
        {godReactionWindow && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              padding: '6px 9px',
              borderRadius: 6,
              border: '1px solid #c9a227',
              background: '#3a3421',
              fontSize: 12,
            }}
          >
            <b>{godReactionWindow.title}</b>
            {godStack.length ? null : windowOwnerIsHuman ? (
              <button
                type="button"
                onClick={passGodReactionWindow}
                style={{
                  padding: '5px 9px',
                  borderRadius: 5,
                  border: '1px solid #8a6a3a',
                  background: '#4a3f1f',
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                Пропустить окно
              </button>
            ) : (
              <span style={{ opacity: 0.7 }}>
                Решение принимает бот…
              </span>
            )}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
          <span style={{ opacity: 0.7 }}>Вера {playerTitle(resourcePlayer)}:</span>
          {(Object.keys(DOMAIN_COLOR) as DomainSlug[]).map(domain => (
            <span
              key={domain}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 9px',
                borderRadius: 999,
                background: '#26384a',
                border: '1px solid #3a5068',
              }}
              title={`Маркеры Веры: ${DOMAIN_LABEL[domain] ?? domain}`}
            >
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: DOMAIN_COLOR[domain],
                  border: '1px solid rgba(255,255,255,0.35)',
                  flexShrink: 0,
                }}
              />
              {DOMAIN_LABEL[domain] ?? domain} <b>{faithByDomain[resourcePlayer][domain] ?? 0}</b>
            </span>
          ))}
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              background: '#26384a',
              border: '1px solid #3a5068',
            }}
            title="Кристаллы Эфира: обмен на Веру, перебросы кубиков и снаряжение"
          >
            💎 Эфир: <b>{crystals[resourcePlayer] ?? 0}</b>
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* Срочные запросы: стек ответов и выбор целей карт */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            flex: '1 1 240px',
            minWidth: 240,
          }}
        >
          {godStack.length > 0 && (
            <div style={{ ...requestBlockStyle, flex: 'none' }}>
              <div style={{ fontWeight: 'bold', marginBottom: 4 }}>Ожидают срабатывания</div>
              {godStack.map((entry, index) => (
                <div
                  key={entry.id}
                  tabIndex={0}
                  onMouseEnter={event =>
                    showQueuePreview(entry.card, event.currentTarget)
                  }
                  onMouseLeave={hideQueuePreview}
                  onFocus={event =>
                    showQueuePreview(entry.card, event.currentTarget)
                  }
                  onBlur={hideQueuePreview}
                  style={{
                    fontSize: 12,
                    opacity: index === godStack.length - 1 ? 1 : 0.65,
                    cursor: 'help',
                    borderRadius: 4,
                  }}
                >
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
            <div style={requestBlockStyle}>
              <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
                {denialRequest.title}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {denialRequest.options.map(option => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => chooseDenialTarget(option.id)}
                    style={requestButtonStyle}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {madnessRequest && (
            <div style={requestBlockStyle}>
              <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
                {madnessRequest.title}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {madnessRequest.options.map(option => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => chooseForcedActionTarget(option.id)}
                    style={requestButtonStyle}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {godChoiceRequest && (
            <div style={requestBlockStyle}>
              <div style={{ fontWeight: 'bold', marginBottom: 4 }}>
                {godChoiceRequest.title}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {godChoiceRequest.options.map(option => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => chooseGodChoice(option.id)}
                    style={requestButtonStyle}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {pendingGodCard &&
            controllers[cardOwner]?.kind === 'human' && (
            <div style={{ ...requestBlockStyle, flex: 'none' }}>
              <b>{pendingGodCard.name}</b>
              <div style={{ fontSize: 12, opacity: 0.8, margin: '4px 0 8px' }}>
                {pendingGodCard.effectText}
              </div>
              {needsTarget(pendingGodCard) ? (
                activeSelection?.kind === 'hex' ? (
                  <div
                    style={{
                      padding: '7px 9px',
                      marginBottom: 8,
                      borderRadius: 4,
                      background: '#243243',
                      color: '#cfe3f7',
                    }}
                  >
                    Доступные Гексы подсвечены на поле — кликните нужный.
                  </div>
                ) : (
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
                )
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

          {godStack.length === 0 && !denialRequest && !madnessRequest && !godChoiceRequest && !pendingGodCard && (
            <div style={{ opacity: 0.5, fontSize: 12, padding: '4px 0' }}>
              Нет карт, ожидающих срабатывания.
            </div>
          )}
        </div>

        {/* Рука действующего игрока. В режиме наблюдателя открыты обе руки. */}
        {observerMode ? (
          <div
            style={{
              flex: '3 1 560px',
              display: 'grid',
              gap: 12,
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            }}
          >
            {(['player1', 'player2'] as const).map(player => (
              <div
                key={player}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: 8,
                  borderRadius: 8,
                  border: '1px solid #3a5068',
                  background: 'rgba(20, 32, 45, 0.6)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <b>{playerTitle(player)}</b>
                  <span style={{ opacity: 0.65, fontSize: 12 }}>
                    рука {godHand[player].length} · колода {godDeck[player].length}
                  </span>
                </div>
                {godHand[player].length === 0 && (
                  <div style={{ opacity: 0.6, fontSize: 12 }}>Рука пуста.</div>
                )}
                {godHand[player].map(card => (
                  <div
                    key={`${player}:${card.slug}`}
                    style={{
                      padding: 8,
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
                    <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }}>
                      {card.effectText}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              flex: '3 1 560px',
              display: 'grid',
              gap: 8,
              gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              maxHeight: '18vh',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              paddingRight: 6,
              alignContent: 'start',
            }}
          >
            {hideHand && (
              <div style={{ opacity: 0.65, gridColumn: '1 / -1' }}>
                Карты Богов на руке бота скрыты.
              </div>
            )}
            {!hideHand && hand.length === 0 && (
              <div style={{ opacity: 0.65 }}>Рука пуста.</div>
            )}

            {!hideHand && !pendingGodCard && hand.map(card => {
              const status = godCardStatus(card.slug);
              const disabledReason = !canUseHand
                ? 'Сейчас ход другого игрока — карту можно только просмотреть.'
                : !status.allowed
                  ? status.reason
                  : null;
              return (
              <div
                key={card.slug}
                style={{
                  padding: 8,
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
                  disabled={!canUseHand || !status.allowed}
                  style={{
                    marginTop: 6,
                    padding: '5px 10px',
                    borderRadius: 5,
                    border: '1px solid #55708a',
                    background: '#33506d',
                    color: '#fff',
                    cursor:
                      canUseHand && status.allowed
                        ? 'pointer'
                        : 'not-allowed',
                    opacity:
                      canUseHand && status.allowed ? 1 : 0.5,
                  }}
                >
                  Разыграть
                </button>
                {disabledReason && (
                  <div style={{ marginTop: 4, fontSize: 11, color: '#e0a0a0' }}>
                    {disabledReason}
                  </div>
                )}
              </div>
            );})}
          </div>
        )}
      </div>

      {queuePreview &&
        createPortal(
          <div
            role="tooltip"
            aria-label={`Карта «${queuePreview.card.name}»`}
            style={{
              position: 'fixed',
              bottom: queuePreview.bottom,
              left: queuePreview.left,
              width: queuePreview.width,
              maxHeight: queuePreview.maxHeight,
              overflowY: 'auto',
              zIndex: 1100,
              pointerEvents: 'none',
              padding: 10,
              borderRadius: 10,
              border: '1px solid #c9a227',
              background: 'rgba(18, 27, 38, 0.98)',
              color: '#fff',
              fontSize: 12,
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.6)',
            }}
          >
            {queuePreview.card.imageUrl ? (
              <img
                key={queuePreview.card.imageUrl}
                src={queuePreview.card.imageUrl}
                alt={`Карта: ${queuePreview.card.name}`}
                onError={event => {
                  event.currentTarget.style.display = 'none';
                }}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  borderRadius: 8,
                  marginBottom: 8,
                  background: '#1a2634',
                }}
              />
            ) : (
              <div
                style={{
                  marginBottom: 8,
                  padding: '18px 8px',
                  borderRadius: 8,
                  border: '1px dashed #4a5a6d',
                  background: '#1a2634',
                  textAlign: 'center',
                  opacity: 0.65,
                }}
              >
                Изображение недоступно
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 8,
              }}
            >
              <b style={{ fontSize: 14 }}>{queuePreview.card.name}</b>
              <span style={{ color: '#c9a227' }}>
                {costLabel(queuePreview.card)}
              </span>
            </div>
            {queuePreview.card.conditionText && (
              <div style={{ marginTop: 4, color: '#e8b0a8', lineHeight: 1.4 }}>
                <b>Условие: </b>
                {queuePreview.card.conditionText}
              </div>
            )}
            {queuePreview.card.effectText && (
              <div
                style={{
                  marginTop: 6,
                  opacity: 0.92,
                  lineHeight: 1.45,
                  whiteSpace: 'pre-line',
                }}
              >
                {queuePreview.card.effectText}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
};

export default GodHandPanel;
