import { areaRollOptions } from './areaRoll';
import {
  nextAmbusher,
  flankEntryHexes,
  canPlayUnlife,
  canUseImprovedSerum,
  godCardNeedsTarget,
  godCardTargetCandidates,
  lifeConduitAlliesFor,
  lifeConduitTransferableAmount,
  sealSacrificeCandidatesFor,
  type GameState,
} from '../store/gameStore';
import {
  DOMAIN_LABEL,
  STATE_MARKER_LABEL,
  type DomainSlug,
  type PlayerId,
} from '../types/game';
import { currentSelection } from '../lib/selection';
import { actionById } from '../lib/actions';
import { regionAttackOrientation } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import type { AgentOption, AgentPrompt } from './types';

const otherPlayer = (player: PlayerId): PlayerId =>
  player === 'player1' ? 'player2' : 'player1';

const playerLabel = (player: PlayerId): string =>
  player === 'player1' ? 'Игрок 1' : 'Игрок 2';

const promptId = (
  state: GameState,
  kind: AgentPrompt['kind'],
  player: PlayerId,
  suffix = '',
): string =>
  `agent:${kind}:${state.turn}:${state.phase}:${player}${suffix ? `:${suffix}` : ''}`;

const makePrompt = (
  state: GameState,
  args: Omit<AgentPrompt, 'id'> & { suffix?: string },
): AgentPrompt => {
  const { suffix, ...rest } = args;
  return {
    ...rest,
    id: promptId(state, rest.kind, rest.player, suffix),
  };
};

const domainOptions = (domains: DomainSlug[]): AgentOption[] =>
  domains.map(domain => ({
    id: domain,
    label: DOMAIN_LABEL[domain],
  }));

/** Окно выбора ориентации региона после выбора первичной цели. */
const regionAttackPrompt = (
  state: GameState,
  player: PlayerId,
  targetId: string,
): AgentPrompt | null => {
  const activation = state.activation;
  if (
    !activation ||
    activation.selectedTargetId !== targetId ||
    activation.targetConfirmed ||
    activation.regionConfirmed ||
    !activation.selectedActionId
  ) {
    return null;
  }
  const active = state.units.find(unit => unit.id === activation.unitId);
  const target = state.units.find(unit => unit.id === targetId);
  if (!active || !target) return null;
  const tile = actionById(
    active,
    activation.selectedActionId,
    state.terrain.get(hexKey(active.position)),
  );
  if (tile?.area !== 'region') return null;
  const orientation =
    activation.regionOrientation ??
    regionAttackOrientation(target, active, state.hexsonCenters);
  return makePrompt(state, {
    kind: 'regionAttack',
    player,
    title: 'Атака по Региону: поверните и подтвердите зону',
    required: true,
    options: [
      ...Array.from({ length: 6 }, (_, index) => ({
        id: `orientation:${index}`,
        label: `Ориентация ${index + 1}`,
        detail:
          index === orientation
            ? 'Текущее положение региона'
            : 'Повернуть регион в это положение',
      })),
      { id: 'confirm', label: 'Подтвердить регион' },
    ],
    payload: {
      targetId,
      actionId: activation.selectedActionId,
      unitId: activation.unitId,
      orientation,
    },
    suffix: `${targetId}:${orientation}`,
  });
};

const deathSavePrompt = (state: GameState): AgentPrompt | null => {
  const deathSave = state.units.find(unit => unit.pendingDeathSave && !unit.dead);
  if (deathSave) {
    // Не предлагаем недоступные варианты: иначе бот выбирает «Не-Жизнь»
    // без карты или «Сыворотку» без жетона, окно не закрывается и партия
    // зависает на повторяющемся вводе.
    return makePrompt(state, {
      kind: 'deathSave',
      player: deathSave.player,
      title: `«${deathSave.name}»: спасение от смерти`,
      required: true,
      options: [
        ...(canPlayUnlife(state, deathSave)
          ? [{ id: 'unlife', label: 'Разыграть «Не-Жизнь»' }]
          : []),
        ...(canUseImprovedSerum(deathSave)
          ? [{ id: 'serum', label: 'Сбросить «Усиленную Сыворотку»' }]
          : []),
        { id: 'death', label: 'Принять смерть' },
      ],
      payload: {
        unitId: deathSave.id,
        ability: deathSave.pendingDeathSave?.ability ?? null,
      },
    });
  }
  return null;
};

/**
 * Ожидающая/разрешающаяся Карта Бога. Вынесено отдельно: во время окна
 * «в момент смерти» уже разыгранная карта должна получить выбор цели или
 * ответ оппонента раньше, чем закроется Шаг 11.
 */
const godCardPromptFor = (state: GameState): AgentPrompt | null => {
  if (state.godStack.length === 0 && !state.pendingGodCard) return null;
  const player =
    state.resolvingGodCardPlayer ??
    state.pendingGodCardPlayer ??
    state.godPriority ??
    state.currentPlayer;
  const pending = state.pendingGodCard;
  if (pending && godCardNeedsTarget(pending)) {
    const targets = godCardTargetCandidates(state, pending, player);
    return makePrompt(state, {
      kind: 'godCard',
      player,
      title: `Карта «${pending.name}»: выберите цель`,
      required: true,
      options: [
        ...targets.map(unit => ({
          id: `target:${unit.id}`,
          label: `${unit.name} (${unit.hp}/${unit.maxHp})`,
        })),
        { id: 'cancelGodCard', label: 'Отменить карту' },
      ],
      payload: {
        stage: 'chooseTarget',
        stackSize: state.godStack.length,
        pendingSlug: pending.slug,
        priority: state.godPriority,
      },
    });
  }
  if (pending) {
    return makePrompt(state, {
      kind: 'godCard',
      player,
      title: `Карта «${pending.name}»: подтвердите применение`,
      required: true,
      options: [
        { id: 'confirmGodCard', label: 'Применить' },
        { id: 'cancelGodCard', label: 'Отменить карту' },
        { id: 'pass', label: 'Передать приоритет' },
      ],
      payload: {
        stage: 'confirm',
        stackSize: state.godStack.length,
        pendingSlug: pending.slug,
        priority: state.godPriority,
      },
    });
  }
  return makePrompt(state, {
    kind: 'godCard',
    player,
    title: 'Окно Карт Богов: сыграть карту или передать приоритет',
    required: false,
    options: [
      ...state.godHand[player]
        .filter(card => state.godCardStatus(card.slug).allowed)
        .map(card => ({
          id: `card:${card.slug}`,
          label: card.name,
          detail: card.effectText ?? card.conditionText ?? undefined,
        })),
      { id: 'pass', label: 'Передать приоритет' },
    ],
    payload: {
      stackSize: state.godStack.length,
      pendingSlug: null,
      priority: state.godPriority,
    },
  });
};

/**
 * Определяет, какой ввод сейчас ждёт движок и кому он принадлежит.
 *
 * Порядок важен: сначала окна, которые блокируют остальные действия, затем
 * общий стек выборов, затем фазы подготовки и Активации.
 */
export const promptFor = (state: GameState): AgentPrompt | null => {
  if (state.matchFinished) return null;
  const externalDamage = state.pendingExternalDamage;
  if (externalDamage) {
    const target = state.units.find(unit => unit.id === externalDamage.targetId);
    const seals = target ? sealSacrificeCandidatesFor(state, target.id) : [];
    return makePrompt(state, {
      kind: 'externalDamage',
      player: target?.player ?? state.currentPlayer,
      title: `${externalDamage.sourceName}: урон по «${externalDamage.targetName}»`,
      required: true,
      options: [
        ...seals.map(seal => ({
          id: `applySeal:${seal.id}`,
          label: `Пожертвовать «${seal.name}» и игнорировать урон`,
        })),
        {
          id: 'applyDamage',
          label: seals.length > 0
            ? 'Получить урон без Печати'
            : 'Применить урон',
        },
      ],
      payload: {
        targetId: externalDamage.targetId,
        amount: externalDamage.amount,
        damageType: externalDamage.damageType ?? null,
        kind: externalDamage.kind,
        attackDice: externalDamage.attackDice,
        defenseDice: externalDamage.defenseDice,
      },
    });
  }
  const initiative = state.pendingInitiativeChoice;
  if (initiative) {
    return makePrompt(state, {
      kind: 'initiativeChoice',
      player: initiative.player,
      title: '«Провидение»: выберите три кубика инициативы',
      required: true,
      selectedIds: initiative.selected.map(index => `die:${index}`),
      options: [
        ...initiative.dice.map((die, index) => ({
          id: `die:${index}`,
          label: `${index + 1}: ${die.face === 'critical' ? 'крит' : die.face === 'success' ? 'успех' : 'ничего'}`,
        })),
        ...(initiative.selected.length >= 3
          ? [{ id: 'confirm', label: 'Подтвердить выбор' }]
          : []),
      ],
      payload: {
        selected: initiative.selected,
        dice: initiative.dice,
        opponentDice: initiative.opponentDice,
      },
    });
  }

  const selectionPrompt = (
    selection: NonNullable<ReturnType<typeof currentSelection>>,
  ): AgentPrompt => {
    const payload = selection.payload ?? {};
    const payloadPlayer =
      payload.player === 'player1' || payload.player === 'player2'
        ? payload.player
        : null;
    const unitId =
      typeof payload.unitId === 'string' ? payload.unitId : null;
    const unit = unitId
      ? state.units.find(item => item.id === unitId)
      : undefined;
    const player =
      payloadPlayer ?? unit?.player ?? state.currentPlayer;
    if (payload.purpose === 'attackTarget' && selection.selectedId) {
      const regionPrompt = regionAttackPrompt(
        state,
        player,
        selection.selectedId,
      );
      if (regionPrompt) return regionPrompt;
      return makePrompt(state, {
        kind: 'attackConfirm',
        player,
        title: 'Подтвердите выбранную цель атаки',
        required: true,
        options: [{ id: 'confirm', label: 'Подтвердить атаку' }],
        payload: {
          targetId: selection.selectedId,
          actionId: state.activation?.selectedActionId,
          selectionId: selection.id,
        },
        suffix: selection.id,
      });
    }
    return makePrompt(state, {
      kind: 'selection',
      player,
      title: selection.title,
      required: selection.required ?? true,
      selectedIds: selection.selectedId ? [selection.selectedId] : [],
      options: selection.options.map(option => ({
        id: option.id,
        label: option.label,
        detail: option.detail,
        disabled: option.disabled,
      })),
      payload: {
        ...payload,
        selectionId: selection.id,
        selectionKind: selection.kind,
      },
      suffix: selection.id,
    });
  };

  // Обязательное размещение копии Кристального Двойника не должно
  // прятаться за необязательным окном Карт Богов: иначе Гексы подсвечены,
  // но клик по ним заблокирован чужим окном.
  const copySpawnSelection = currentSelection(state.selectionStack);
  if (
    copySpawnSelection &&
    (copySpawnSelection.payload?.stage === 'etherealCopySpawn' ||
      copySpawnSelection.payload?.purpose === 'etherealCopySpawn')
  ) {
    return selectionPrompt(copySpawnSelection);
  }

  // Во время атаки Карты Бога внешнее окно не должно перекрывать её этапы,
  // но боевое окно защищающегося (созданное этой атакой) — наоборот.
  const windowDuringGodAttack =
    Boolean(state.pendingGodAttack) &&
    state.godReactionWindow?.timing === 'combat';
  const cardResolving =
    Boolean(state.resolvingGodCardPlayer) && !state.pendingGodAttack;
  if (
    state.godReactionWindow &&
    // Карта, которая уже разрешается (в т.ч. атака Карты Бога), не должна
    // скрывать окно ответа противника. Окно ждёт только тогда, когда
    // владелец ещё выбирает цель/подтверждает розыгрыш.
    (!state.pendingGodCard || windowDuringGodAttack || cardResolving) &&
    state.godStack.length === 0
  ) {
    const window = state.godReactionWindow;
    return makePrompt(state, {
      kind: 'godCard',
      player: window.player,
      title: window.title,
      required: false,
      options: [
        ...state.godHand[window.player]
          .filter(card => state.godCardStatus(card.slug).allowed)
          .map(card => ({
            id: `card:${card.slug}`,
            label: card.name,
            detail: card.effectText ?? card.conditionText ?? undefined,
          })),
        { id: 'pass', label: 'Пропустить окно' },
      ],
      payload: {
        stage: 'reactionWindow',
        pendingSlug: null,
        priority: window.player,
      },
      suffix: window.key,
    });
  }

  const stage = state.pendingAttackStage;
  // Атака Карты Бога, начатая из окна, сама является текущим окном:
  // её этапы нужно показывать, даже пока карта ждёт окончательного
  // применения. Иначе защиту вынужден отыгрывать владелец карты.
  if (
    stage &&
    (!state.pendingGodCard || stage.role === 'god') &&
    state.godStack.length === 0
  ) {
    // «Огненный Дождь» в окне атаки может открыть спасение другой миниатюры.
    // Движок блокирует продолжение исходной атаки до выбора её владельца.
    const save = deathSavePrompt(state);
    if (save) return save;
    const attacker = state.units.find(unit => unit.id === stage.attackerId);
    const target = state.units.find(unit => unit.id === stage.targetId);
    const defenderOwns =
      stage.phase === 'comparison' ||
      stage.phase === 'defenderReroll' ||
      stage.phase === 'defenseRoll' ||
      stage.phase === 'defenseAgility' ||
      stage.phase === 'defenderDefenseReroll';
    const owner = defenderOwns ? (target?.player ?? state.currentPlayer) : (attacker?.player ?? state.currentPlayer);
    const defenseCriticalOptions =
      stage.phase === 'comparison' &&
      stage.ctx.kind === 'melee' &&
      !stage.ctx.defenseCriticalStrategy
        ? [
            {
              id: 'defenseCritical:cancelCritical',
              label: 'Отменить критическую атаку',
            },
            {
              id: 'defenseCritical:counter',
              label: 'Наносить ответный урон',
            },
          ]
        : [];
    const sealCandidates =
      stage.phase === 'comparison'
        ? sealSacrificeCandidatesFor(state, stage.targetId)
        : [];
    const sealOptions =
      sealCandidates.length > 0 && stage.sealSacrificeId === undefined
        ? [
            ...sealCandidates.map(seal => ({
              id: `sealSacrifice:${seal.id}`,
              label: `Пожертвовать «${seal.name}»`,
            })),
            { id: 'sealSacrifice:none', label: 'Не жертвовать Печать' },
          ]
        : [];
    const selectedSeal =
      stage.sealSacrificeId === null
        ? ['sealSacrifice:none']
        : stage.sealSacrificeId
          ? [`sealSacrifice:${stage.sealSacrificeId}`]
          : undefined;
    return makePrompt(state, {
      kind: 'attackStage',
      player: owner,
      title:
        stage.role === 'counter'
          ? `Встречная Атака: этап «${stage.phase}»`
          : `Атака: этап «${stage.phase}»`,
      required: true,
      selectedIds: selectedSeal,
      options: [
        ...defenseCriticalOptions,
        ...sealOptions,
        {
          id: 'continue',
          label:
            stage.phase === 'comparison'
              ? 'Рассчитать урон'
              : 'Продолжить атаку',
        },
        { id: 'skipAgility', label: 'Отказаться от Ловкости' },
      ],
      payload: {
        attackerId: stage.attackerId,
        targetId: stage.targetId,
        phase: stage.phase,
        attackDice: stage.attackDice,
        defenseDice: stage.defenseDice,
      },
      // ID должен меняться на каждом этапе: иначе headless-раннер считает
      // длинную серию фаз одной и той же атаки «зависанием».
      suffix: [
        stage.phase,
        stage.attackDice.map(die => die.face).join(''),
        (stage.defenseDice ?? []).map(die => die.face).join(''),
        stage.sealSacrificeId ?? '',
      ].join(':'),
    });
  }

  if (state.pendingStep11) {
    const pending = state.pendingStep11;
    // Уже разыгранная карта смерти важнее закрытия Шага 11: сначала её
    // цель/ответ оппонента, и только потом окно смерти.
    const activeGodPrompt = godCardPromptFor(state);
    if (activeGodPrompt) return activeGodPrompt;
    // Окно «в момент смерти» принадлежит игроку с приоритетом, а не
    // текущему игроку. Иначе бот-атакующий сразу закрывает окно, и
    // защищающийся человек не успевает разыграть «Неупокоение».
    // Старые сохранения могли открыть окно без godPlayer: приоритет
    // восстанавливаем из godPriority, чтобы человек не потерял карту.
    const deathPlayer = pending.godPlayer ?? state.godPriority ?? undefined;
    if (deathPlayer && !pending.godPassed) {
      const deathCards = state.godHand[deathPlayer].filter(
        card =>
          /в момент смерти|в конце Шага 11/i.test(card.conditionText ?? '') &&
          state.godCardStatus(card.slug).allowed,
      );
      if (deathCards.length > 0) {
        return makePrompt(state, {
          kind: 'godCard',
          player: deathPlayer,
          title: `Шаг 11: ${playerLabel(deathPlayer)} — Карты Богов «в момент смерти»`,
          required: false,
          options: [
            ...deathCards.map(card => ({
              id: `card:${card.slug}`,
              label: card.name,
              detail: card.effectText ?? card.conditionText ?? undefined,
            })),
            { id: 'pass', label: 'Завершить Шаг 11 без карты' },
          ],
          payload: {
            stage: 'deathWindow',
            dyingIds: pending.dyingIds,
            godPlayer: deathPlayer,
            priority: state.godPriority,
          },
          suffix: `death:${pending.dyingIds.join(',')}:${deathCards
            .map(card => card.slug)
            .join(',')}`,
        });
      }
    }
    return makePrompt(state, {
      kind: 'step11',
      player: state.currentPlayer,
      title: 'Шаг 11: подтвердите смерти и завершите атаку',
      required: true,
      options: [{ id: 'finish', label: 'Завершить Шаг 11' }],
      payload: {
        attackerId: pending.attackerId,
        targetId: pending.targetId,
        dyingIds: pending.dyingIds,
      },
      suffix: `${pending.attackerId}:${pending.targetId}:${pending.dyingIds.join(',')}`,
    });
  }

  const areaTarget = state.pendingAreaTargets[0];
  if (areaTarget) {
    // Карта из окна «Перед получением урона» должна выбрать цель до
    // продолжения атаки по площади, иначе её урон остаётся заблокирован.
    const response = godCardPromptFor(state);
    if (response) return response;
    const target = state.units.find(unit => unit.id === areaTarget.targetId);
    return makePrompt(state, {
      kind: 'areaTarget',
      player: target?.player ?? state.currentPlayer,
      title: `${areaTarget.areaLabel}: защита «${areaTarget.targetName}»`,
      required: true,
      options: areaRollOptions(state),
      payload: {
        attackerId: areaTarget.attackerId,
        targetId: areaTarget.targetId,
        attackDice: areaTarget.attackDice,
        defenseDice: areaTarget.defenseDice,
      },
    });
  }

  const freeAttackPlan = state.pendingFreeAttackPlan;
  if (freeAttackPlan) {
    return makePrompt(state, {
      kind: 'freeAttackPlan',
      player: freeAttackPlan.player,
      title: 'Свободные Атаки: провести или отказаться',
      required: true,
      options: [
        { id: 'all', label: 'Провести все Свободные Атаки' },
        { id: 'none', label: 'Отказаться от всех' },
      ],
      payload: {
        kind: freeAttackPlan.kind,
        opportunities: freeAttackPlan.opportunities.map(item => ({
          key: item.key,
          attackerName: item.attackerName,
          targetName: item.targetName,
          reason: item.reason,
        })),
      },
    });
  }

  const copyAttack = state.ethereal.pendingAttack;
  if (copyAttack) {
    const target = state.units.find(unit => unit.id === copyAttack.targetId);
    return makePrompt(state, {
      kind: 'etherealCopyAttack',
      player: target?.player ?? state.ethereal.context?.player ?? state.currentPlayer,
      title: copyAttack.selfAttack
        ? 'Кристальный Двойник: Исследователь атакует себя'
        : 'Кристальный Двойник: способ Защиты цели',
      required: true,
      options: [
        { id: 'defend', label: 'Защита' },
        { id: 'evasion', label: 'Уклонение' },
      ],
      payload: {
        attackerId: copyAttack.copy.id,
        targetId: copyAttack.targetId,
        cardName: copyAttack.cardName,
        selfAttack: Boolean(copyAttack.selfAttack),
      },
    });
  }

  // Незакрытые Карты Эфирных Явлений блокируют остальные действия,
  // но не перекрывают собственный выбор Гекса/цели.
  if (
    state.ethereal.context &&
    !state.ethereal.copyActivation &&
    !state.selectionStack.some(
      request => request.payload?.purpose === 'ethereal',
    )
  ) {
    return makePrompt(state, {
      kind: 'ethereal',
      player: state.ethereal.context.player,
      title: 'Карты Эфирных Явлений: разрешите следующую карту',
      required: true,
      options: [{ id: 'next', label: 'Разыграть следующую карту' }],
      payload: {
        whirlwindId: state.ethereal.context.whirlwindId,
        remaining: state.ethereal.draws.length,
      },
    });
  }

  const actionRoll = state.pendingActionRoll;
  if (actionRoll) {
    const unit = state.units.find(item => item.id === actionRoll.unitId);
    return makePrompt(state, {
      kind: 'actionRoll',
      player: unit?.player ?? state.currentPlayer,
      title: 'Бросок действия: продолжите после броска',
      required: true,
      options: [{ id: 'continue', label: 'Продолжить действие' }],
      payload: {
        unitId: actionRoll.unitId,
        actionId: actionRoll.actionId,
        dice: actionRoll.dice,
      },
    });
  }

  const ability = state.pendingAbilityChoice;
  if (ability) {
    return makePrompt(state, {
      kind: 'abilityChoice',
      player: ability.player,
      title: ability.title,
      required: true,
      options: ability.options.map(option => ({
        id: option.id,
        label: option.label,
        detail: option.detail,
        disabled: option.disabled,
      })),
      payload: {
        abilityId: ability.id,
        unitId: ability.unitId,
        description: ability.description,
        specialPayload: ability.payload,
      },
    });
  }

  const officer = state.pendingOfficerActivation;
  if (officer) {
    return makePrompt(state, {
      kind: 'officer',
      player: officer.player,
      title: officer.sild ? 'Сила Сильдов — один союзник за 2 Веры Жизни' : '«Офицер»: выберите союзников для совместной Активации',
      required: true,
      selectedIds: officer.selectedIds.map(id => `unit:${id}`),
      options: [
        ...officer.candidates.map(candidate => ({
          id: `unit:${candidate.id}`,
          label: candidate.name,
        })),
        { id: 'confirm', label: 'Начать совместную Активацию' },
        { id: 'cancel', label: 'Отказаться' },
      ],
      payload: {
        unitId: officer.unitId,
        unitName: officer.unitName,
        keywords: officer.keywords,
        selectedIds: officer.selectedIds,
      },
    });
  }

  const mulLink = state.pendingMulLink;
  if (mulLink) {
    return makePrompt(state, {
      kind: 'mulLink',
      player: mulLink.player,
      title: '«М.У.Л.»: выберите связанного Персонажа',
      required: true,
      options: mulLink.candidates.map(candidate => ({
        id: candidate.id,
        label: candidate.name,
      })),
      payload: { unitId: mulLink.unitId, unitName: mulLink.unitName },
    });
  }

  const scenarioRole = state.pendingScenarioRole;
  if (scenarioRole) {
    return makePrompt(state, {
      kind: 'scenarioRole',
      player: scenarioRole.player,
      title: `Выберите роль «${scenarioRole.label}»`,
      required: true,
      options: scenarioRole.candidates.map(candidate => ({
        id: candidate.id,
        label: candidate.name,
        detail: `${candidate.points} очков`,
      })),
      payload: {
        role: scenarioRole.role,
        remaining: scenarioRole.remaining.map(item => item.role),
      },
    });
  }

  const hunterMark = state.pendingHunterMark;
  if (hunterMark) {
    return makePrompt(state, {
      kind: 'hunterMark',
      player: hunterMark.player,
      title: `«${hunterMark.unitName}»: выберите цель «Метки Охотника»`,
      required: true,
      options: [
        ...hunterMark.candidates.map(candidate => ({
          id: candidate.id,
          label: candidate.name,
          detail: `${candidate.points} очков`,
        })),
        { id: 'none', label: 'Не отмечать' },
      ],
      payload: {
        unitId: hunterMark.unitId,
        minPoints: hunterMark.minPoints,
        remaining: hunterMark.remaining.length,
      },
    });
  }

  const whirlwindDomain = state.pendingWhirlwindDomain;
  if (whirlwindDomain) {
    const unit = state.units.find(item => item.id === whirlwindDomain.unitId);
    return makePrompt(state, {
      kind: 'whirlwindDomain',
      player: unit?.player ?? state.currentPlayer,
      title: `${whirlwindDomain.unitName}: выберите Приверженность`,
      required: true,
      options: domainOptions(whirlwindDomain.domains),
      payload: {
        unitId: whirlwindDomain.unitId,
        domains: whirlwindDomain.domains,
        resume: whirlwindDomain.resume ?? null,
      },
    });
  }

  const faithAction = state.pendingFaithAction;
  if (faithAction) {
    // Печать принадлежит противнику действующей миниатюры: именно он решает,
    // тратить её или пропустить действие. `faithAction.player` — владелец
    // действия, поэтому для окна берём владельца носителя печати.
    const sealOwner =
      state.units.find(unit => unit.id === faithAction.bearerIds[0])?.player ??
      faithAction.player;
    return makePrompt(state, {
      kind: 'faithAction',
      player: sealOwner,
      title: `«${faithAction.actionName}» за Веру: можно отменить Печатью`,
      required: true,
      options: [
        ...faithAction.bearerIds.map(id => ({
          id: id,
          label: `Сбросить Печать: ${state.units.find(unit => unit.id === id)?.name ?? id}`,
        })),
        { id: 'decline', label: 'Не отменять действие' },
      ],
      payload: {
        unitId: faithAction.unitId,
        actionId: faithAction.actionId,
        actionName: faithAction.actionName,
      },
    });
  }

  const sealFaith = state.pendingSealFaith;
  if (sealFaith) {
    return makePrompt(state, {
      kind: 'sealFaith',
      player: sealFaith.player,
      title: `«${sealFaith.unitName}»: выберите домен Маркера Веры`,
      required: true,
      options: domainOptions(
        Object.keys(DOMAIN_LABEL) as DomainSlug[],
      ),
      payload: { unitId: sealFaith.unitId, unitName: sealFaith.unitName },
    });
  }

  const potion = state.pendingPotion;
  if (potion) {
    return makePrompt(state, {
      kind: 'potion',
      player: potion.player,
      title: `${potion.name}: подтвердите применение`,
      required: true,
      options: [
        ...(potion.slug === 'potion_of_purity'
          ? potion.markers.map(marker => ({
              id: `marker:${marker}`,
              label: `Снять «${STATE_MARKER_LABEL[marker]}»`,
            }))
          : [{ id: 'confirm', label: 'Применить' }]),
        { id: 'cancel', label: 'Отменить' },
      ],
      payload: {
        unitId: potion.unitId,
        slug: potion.slug,
        markers: potion.markers,
      },
    });
  }

  const lifeConduit = state.pendingLifeConduit;
  if (lifeConduit) {
    const source = state.units.find(
      unit => unit.id === lifeConduit.unitId,
    );
    const allies = source ? lifeConduitAlliesFor(state, source) : [];
    return makePrompt(state, {
      kind: 'lifeConduit',
      player: lifeConduit.player,
      title: `«${lifeConduit.unitName}»: передайте Жизни`,
      required: true,
      options: [
        ...allies.flatMap(ally =>
          Array.from(
            {
              length: source
                ? lifeConduitTransferableAmount(
                    lifeConduit,
                    source,
                    ally,
                  )
                : 0,
            },
            (_, index) => {
              const amount = index + 1;
              return {
                id: `${ally.id}:${amount}`,
                label: `${ally.name}: ${amount} Жизн.`,
              };
            },
          ),
        ),
        { id: 'cancel', label: 'Не передавать' },
      ],
      payload: {
        unitId: lifeConduit.unitId,
        kind: lifeConduit.kind,
        amountMax: lifeConduit.amountMax,
      },
    });
  }

  const smokeCharge = state.pendingSmokeCharge;
  if (smokeCharge) {
    return makePrompt(state, {
      kind: 'smokeCharge',
      player: smokeCharge.player,
      title: '«Дымовой заряд»: выберите Гексон в пределах дальности',
      required: true,
      options: smokeCharge.candidateHexes.map(hex => ({
        id: `${hex.q},${hex.r}`,
        label: `Гексон ${hex.q},${hex.r}`,
      })),
    });
  }

  const deathConduit = state.pendingDeathConduit;
  if (deathConduit) {
    const candidates = deathConduit.candidateIds
      .map(id => state.units.find(unit => unit.id === id))
      .filter(
        (unit): unit is NonNullable<typeof unit> =>
          Boolean(
            unit &&
              unit.hp > 0 &&
              !unit.dead &&
              unit.deployed &&
              !unit.reserve,
          ),
      );
    return makePrompt(state, {
      kind: 'deathConduit',
      player: deathConduit.player,
      title: `«${deathConduit.sourceName}»: выберите цель ответного урона`,
      required: true,
      options: [
        ...candidates.map(candidate => ({
          id: candidate.id,
          label: candidate.name,
        })),
        { id: 'cancel', label: 'Не наносить урон' },
      ],
      payload: {
        sourceUnitId: deathConduit.sourceUnitId,
        level: deathConduit.level,
      },
    });
  }

  const foretell = state.pendingForetell;
  if (foretell) {
    return makePrompt(state, {
      kind: 'foretell',
      player: foretell.player,
      title: '«Предсказать»: оставьте карты сверху или отправьте вниз',
      required: true,
      options: [
        { id: 'keep', label: 'Оставить всё' },
        ...(foretell.godCard
          ? [{ id: 'god', label: `Карта Бога «${foretell.godCard.name}» вниз` }]
          : []),
        ...(foretell.etherealCard
          ? [{ id: 'ether', label: 'Карта Эфира вниз' }]
          : []),
        ...(foretell.godCard && foretell.etherealCard
          ? [{ id: 'both', label: 'Обе карты вниз' }]
          : []),
      ],
      payload: {
        godCard: foretell.godCard?.slug ?? null,
        etherealCard: foretell.etherealCard ?? null,
      },
    });
  }

  const spoilage = state.pendingSpoilage;
  if (spoilage) {
    return makePrompt(state, {
      kind: 'spoilage',
      player: spoilage.player,
      title: '«Порча»: выберите карту противника для сброса',
      required: true,
      options: spoilage.cards.map((card, index) => ({
        id: String(index),
        label: card.name,
      })),
      payload: { opponent: spoilage.opponent },
    });
  }

  const feast = state.pendingFeast;
  if (feast) {
    return makePrompt(state, {
      kind: 'feast',
      player: feast.player,
      title: `«Пир»: перенесите Маркер с «${feast.sourceName}»`,
      required: true,
      options: [
        ...feast.markers.flatMap(marker =>
          feast.allies.map(ally => ({
            id: `${marker}:${ally.id}`,
            label: `«${STATE_MARKER_LABEL[marker]}» → ${ally.name}`,
          })),
        ),
        { id: 'skip', label: 'Не переносить' },
      ],
      payload: {
        sourceUnitId: feast.sourceUnitId,
        markers: feast.markers,
        allies: feast.allies,
      },
    });
  }

  const takeItem = state.pendingTakeItem;
  if (takeItem) {
    return makePrompt(state, {
      kind: 'takeItem',
      player: takeItem.player,
      title: '«Взять предмет»: выберите объект',
      required: true,
      selectedIds: takeItem.selectedId ? [takeItem.selectedId] : [],
      options: [
        ...takeItem.candidates.map(candidate => ({
          id: candidate.id,
          label: candidate.label,
        })),
        { id: 'resolve', label: 'Подтвердить' },
        { id: 'cancel', label: 'Отменить' },
      ],
      payload: {
        unitId: takeItem.unitId,
        actionId: takeItem.actionId,
        selectedId: takeItem.selectedId,
      },
    });
  }

  const rampage = state.pendingRampageCancel?.[0];
  if (rampage) {
    return makePrompt(state, {
      kind: 'rampageCancel',
      player: state.units.find(unit => unit.id === rampage.unitId)?.player ?? state.currentPlayer,
      title: `«Разгул»: отменить «${STATE_MARKER_LABEL[rampage.marker]}»?`,
      required: true,
      options: [
        { id: `cancel:${rampage.id}`, label: 'Отменить Маркер и потерять статус' },
        { id: `keep:${rampage.id}`, label: 'Оставить Маркер' },
      ],
      payload: { entryId: rampage.id, unitId: rampage.unitId },
    });
  }

  const belly = state.pendingBellyEmptying;
  if (belly) {
    return makePrompt(state, {
      kind: 'bellyEmptying',
      player: belly.player,
      title: `«Опустошение Брюха»: «${belly.unitName}» может сместиться`,
      required: true,
      options: [
        ...belly.options.map(hex => ({
          id: hexKey(hex),
          label: `Гекс ${hex.q},${hex.r}`,
        })),
        { id: 'skip', label: 'Остаться на месте' },
      ],
      payload: { unitId: belly.unitId, remainingIds: belly.remainingIds },
    });
  }

  const surface = state.pendingSurface;
  if (surface) {
    const unit = state.units.find(item => item.id === surface.unitId);
    return makePrompt(state, {
      kind: 'surface',
      player: unit?.player ?? state.currentPlayer,
      title: `«Выйти на поверхность»: выберите Гекс`,
      required: true,
      options: surface.options.map(hex => ({
        id: hexKey(hex),
        label: `Гекс ${hex.q},${hex.r}`,
      })),
      payload: { unitId: surface.unitId, actionId: surface.actionId },
    });
  }

  const faithChoice = state.pendingFaithChoices?.[0];
  if (faithChoice) {
    return makePrompt(state, {
      kind: 'selection',
      player: faithChoice.player,
      title: 'Критический успех: выберите цвет Веры',
      required: true,
      options: domainOptions(faithChoice.domains),
      payload: {
        purpose: 'faithChoice',
        choiceId: faithChoice.id,
        unitId: faithChoice.unitId,
      },
    });
  }

  const save = deathSavePrompt(state);
  if (save) return save;

  const reactionPending = state.activation?.humanReactionPending;
  const reactionTargetId = state.activation?.selectedTargetId;
  if (
    reactionPending &&
    reactionTargetId &&
    !state.pendingAttackStage &&
    !state.pendingStep11
  ) {
    const reactionTarget = state.units.find(
      unit => unit.id === reactionTargetId,
    );
    return makePrompt(state, {
      kind: 'selection',
      player: reactionPending,
      title: `Шаг 6: «${reactionTarget?.name ?? 'цель'}» может объявить Встречную Атаку или Реакцию`,
      required: true,
      options: [
        { id: 'continue', label: 'Продолжить атаку без Встречной Атаки' },
      ],
      payload: {
        purpose: 'humanReaction',
        targetId: reactionTargetId,
      },
    });
  }

  const selection = currentSelection(state.selectionStack);
  const selectionPurpose = selection?.payload?.purpose;
  // «Воздуховорот» может ждать перемещения при открытии окна начала активации.
  // Сначала завершаем розыгрыш карты, иначе повторный выбор Гекса заново
  // провоцирует свободную атаку под тем же окном.
  if (selectionPurpose === 'ethereal' &&
      (selection?.payload?.stage === 'move' || selection?.payload?.stage === 'portalMove') &&
      (state.godReactionWindow?.timing === 'activationStart' || state.godStack.length > 0 ||
       state.pendingGodCard || state.resolvingGodCardPlayer) && !state.pendingGodAttack) {
    const card = godCardPromptFor(state);
    if (card) return card;
  }
  const godCardPending =
    Boolean(state.pendingGodCard) || state.godStack.length > 0;
  // Выбор цели/Гекса самой Активации не должен перекрывать ожидающую
  // Карту Бога: иначе её цель не выбрать, а ход по выбранному Действию
  // заблокирован открытым окном — бот зацикливается.
  if (
    selection &&
    !(
      godCardPending &&
      (selectionPurpose === 'moveDestination' ||
        selectionPurpose === 'attackTarget')
    )
  ) {
    return selectionPrompt(selection);
  }

  if (state.ethereal.context && !state.ethereal.copyActivation) {
    return makePrompt(state, {
      kind: 'ethereal',
      player: state.ethereal.context.player,
      title: 'Карты Эфирных Явлений: разрешите следующую карту',
      required: true,
      options: [{ id: 'next', label: 'Разыграть следующую карту' }],
      payload: {
        whirlwindId: state.ethereal.context.whirlwindId,
        remaining: state.ethereal.draws.length,
      },
    });
  }

  {
    const godPrompt = godCardPromptFor(state);
    if (godPrompt) return godPrompt;
  }

  if (state.setupStage === 'initiative') {
    return makePrompt(state, {
      kind: 'setupInitiative',
      player: state.currentPlayer,
      title: 'Шаг 2: бросьте инициативу',
      required: true,
      options: [{ id: 'roll', label: 'Бросить инициативу' }],
    });
  }
  if (state.setupStage === 'attacker') {
    return makePrompt(state, {
      kind: 'setupAttacker',
      player: state.setupInitiativeWinner ?? state.currentPlayer,
      title: 'Выберите Атакующего Игрока',
      required: true,
      options: [
        { id: 'player1', label: 'Игрок 1' },
        { id: 'player2', label: 'Игрок 2' },
      ],
      payload: { initiativeWinner: state.setupInitiativeWinner },
    });
  }
  if (state.setupStage === 'zone') {
    return makePrompt(state, {
      kind: 'setupZone',
      player: state.attacker ?? state.currentPlayer,
      title: 'Атакующий выбирает Зону Расстановки',
      required: true,
      options: state.deploymentZones.map(zone => ({
        id: zone.id,
        label: zone.id === 'west' ? 'Западная зона' : 'Восточная зона',
      })),
    });
  }
  if (state.setupStage === 'deployment') {
    const player = state.deployingPlayer ?? state.currentPlayer;
    const pendingUnits = state.units
      .filter(unit => unit.player === player && !unit.deployed && !unit.reserve && !unit.isItem)
      .map(unit => unit.id);
    return makePrompt(state, {
      kind: 'deployment',
      player,
      // Когда соперник уже закончил, один игрок может выставить подряд всю армию.
      suffix: String(pendingUnits.length),
      title: 'Расстановка: выставьте миниатюру или отправьте в Резерв',
      required: true,
      options: [],
      payload: { pendingUnits },
    });
  }

  if (state.phase === 'startOfTurn') {
    return makePrompt(state, {
      kind: 'startOfTurn',
      player: state.currentPlayer,
      title: `Ход ${state.turn}: начало хода`,
      required: true,
      options: [{ id: 'advance', label: 'Перейти к Фазе II' }],
    });
  }
  if (state.phase === 'drawGodCard') {
    return makePrompt(state, {
      kind: 'drawGodCard',
      player: state.currentPlayer,
      title: 'Фаза II: взятие карты Богов',
      required: true,
      options: [{ id: 'advance', label: 'Продолжить' }],
    });
  }
  if (state.phase === 'initiative') {
    if (state.initiativeWinner) {
      return makePrompt(state, {
        kind: 'initiativeAdvance',
        player: state.currentPlayer,
        title: 'Фаза III завершена: перейдите к Активации',
        required: true,
        options: [{ id: 'advance', label: 'Перейти к Фазе IV' }],
        payload: { winner: state.initiativeWinner },
      });
    }
    return makePrompt(state, {
      kind: 'initiativeRoll',
      player: state.currentPlayer,
      title: 'Фаза III: бросьте инициативу',
      required: true,
      options: [{ id: 'roll', label: 'Бросить инициативу' }],
      payload: { winner: state.initiativeWinner },
    });
  }

  if (state.phase === 'activation') {
    if (!state.activation) {
      return makePrompt(state, {
        kind: 'activationSelect',
        player: state.currentPlayer,
        title: `Фаза IV: ${playerLabel(state.currentPlayer)} выбирает миниатюру`,
        required: true,
        options: [],
        payload: {
          availableUnitIds: state.units
            .filter(
              unit =>
                unit.player === state.currentPlayer &&
                (unit.deployed || unit.airborne) &&
                !unit.reserve &&
                !unit.dead &&
                unit.hp > 0 &&
                !unit.isItem &&
                !unit.activated,
            )
            .map(unit => unit.id),
        },
      });
    }
    const activeUnit = state.units.find(
      unit => unit.id === state.activation?.unitId,
    );
    const owner =
      state.activation.controller ??
      state.activation.owner ??
      activeUnit?.player ??
      state.currentPlayer;
    if (
      state.activation.selectedTargetId &&
      !state.pendingAttackStage &&
      !state.pendingStep11
    ) {
      // Подтверждение атаки двухфазное: первый confirm запоминает цель,
      // второй запускает броски. Пока атака не началась, окно должно
      // оставаться тем же — иначе бот снова выбирает цель, сбрасывает
      // подтверждение и зацикливается.
      const regionPrompt = state.activation.targetConfirmed
        ? null
        : regionAttackPrompt(
            state,
            owner,
            state.activation.selectedTargetId,
          );
      if (regionPrompt) return regionPrompt;
      return makePrompt(state, {
        kind: 'attackConfirm',
        player: owner,
        title: state.activation.targetConfirmed
          ? 'Разрешите атаку'
          : 'Подтвердите цель и разрешите атаку',
        required: true,
        options: [{ id: 'confirm', label: 'Подтвердить атаку' }],
        payload: {
          targetId: state.activation.selectedTargetId,
          actionId: state.activation.selectedActionId,
        },
      });
    }
    if (state.activation.selectedActionId) {
      const activeUnit = state.units.find(
        unit => unit.id === state.activation?.unitId,
      );
      const tile = activeUnit
        ? actionById(
            activeUnit,
            state.activation.selectedActionId,
            state.terrain.get(hexKey(activeUnit.position)),
          )
        : undefined;
      if (tile?.kind === 'step' || tile?.kind === 'run') {
        return makePrompt(state, {
          kind: 'movement',
          player: owner,
          title: 'Шаг 7: выберите Гекс или маршрут',
          required: true,
          options: state.activation.reachable.map(hex => ({
            id: hexKey(hex),
            label: `Гекс ${hex.q},${hex.r}`,
          })),
          payload: { actionId: tile.id, unitId: state.activation.unitId },
        });
      }
      if (state.activation.targetIds.length > 0) {
        return makePrompt(state, {
          kind: 'attackTarget',
          player: owner,
          title: 'Выберите цель атаки',
          required: true,
          options: state.activation.targetIds.map(id => ({
            id,
            label:
              state.units.find(unit => unit.id === id)?.name ?? id,
          })),
          payload: {
            actionId: state.activation.selectedActionId,
            unitId: state.activation.unitId,
          },
        });
      }
    }
    return makePrompt(state, {
      kind: 'actionSelect',
      player: owner,
      title: 'Выберите Действие активной миниатюры',
      required: true,
      options: [],
      payload: {
        unitId: state.activation.unitId,
        selectedActionId: state.activation.selectedActionId,
      },
    });
  }

  if (state.phase === 'whirlwindMovement') {
    if (!state.whirlwindMovement) {
      return makePrompt(state, {
        kind: 'whirlwindMovement',
        player: state.currentPlayer,
        title: 'Фаза V: начните движение Вихрей',
        required: true,
        options: [{ id: 'start', label: 'Начать движение Вихрей' }],
        payload: { stage: 'start' },
      });
    }
    const movement = state.whirlwindMovement;
    if (movement.pending) {
      return makePrompt(state, {
        kind: 'whirlwindMovement',
        player: movement.activePlayer,
        title: 'Фаза V: поверните Вихрь',
        required: true,
        options: Array.from({ length: 6 }, (_, orientation) => ({
          id: `rotate:${orientation}`,
          label: `Поворот ${orientation + 1}`,
        })),
        payload: {
          stage: 'rotate',
          pending: movement.pending,
        },
      });
    }
    if (!movement.selectedId) {
      return makePrompt(state, {
        kind: 'whirlwindMovement',
        player: movement.activePlayer,
        title: 'Фаза V: выберите Вихрь для движения',
        required: true,
        options: movement.remainingIds.map(id => {
          const whirlwind = state.whirlwinds.find(item => item.id === id);
          return {
            id,
            label: whirlwind
              ? `Вихрь ${whirlwind.position.q},${whirlwind.position.r}`
              : id,
          };
        }),
        payload: { stage: 'select' },
      });
    }
    return makePrompt(state, {
      kind: 'whirlwindMovement',
      player: movement.activePlayer,
      title: 'Фаза V: бросьте движение Вихря',
      required: true,
      options: [{ id: 'roll', label: 'Бросить движение' }],
      payload: { stage: 'roll', whirlwindId: movement.selectedId },
    });
  }

  if (state.phase === 'endOfTurn') {
    if (state.pendingGhostGate?.unitIds.length) {
      return makePrompt(state, {
        kind: 'ghostGate',
        player: state.pendingGhostGate.nextPlayer ?? state.currentPlayer,
        title: '«Призрачные Врата»: выставьте убранные миниатюры',
        required: true,
        options: [{ id: 'open', label: 'Открыть выбор Гекса' }],
        payload: { unitIds: state.pendingGhostGate.unitIds },
      });
    }
    const flank = state.units.find(
      unit =>
        unit.player === state.currentPlayer &&
        unit.flankReady && !unit.deployed && unit.hp > 0 && !unit.dead &&
        !(state.scenario === 'breakthrough' && state.turn > 4) && flankEntryHexes(state, unit).length > 0,
    );
    if (flank) {
      return makePrompt(state, {
        kind: 'flankEntry',
        player: state.currentPlayer,
        title: `«${flank.name}»: выход с фланга`,
        required: true,
        options: [{ id: 'open', label: 'Открыть выбор Гекса' }],
        payload: { unitId: flank.id },
      });
    }
    const ambush = nextAmbusher(state);
    if (ambush) {
      return makePrompt(state, {
        kind: 'ambushEntry',
        player: ambush.player,
        suffix: ambush.id,
        title: `«${ambush.name}»: выход из Засады`,
        required: true,
        options: [{ id: 'open', label: 'Выбрать Гекс' }, { id: 'wait', label: 'Пропустить выход' }],
        payload: { unitId: ambush.id },
      });
    }
    return makePrompt(state, {
      kind: 'endOfTurn',
      player: state.currentPlayer,
      title: 'Фаза VI: завершите ход',
      required: true,
      options: [{ id: 'advance', label: 'Завершить ход' }],
      payload: {
        ghostGate: state.pendingGhostGate?.unitIds.length ?? 0,
      },
    });
  }

  return null;
};

/** Кому принадлежит ввод; `null` — окна нет. */
export const promptPlayer = (state: GameState): PlayerId | null =>
  promptFor(state)?.player ?? null;

/** Проверка, что сейчас ходит именно этот игрок (или ждёт его выбор). */
export const isAgentTurn = (
  state: GameState,
  player: PlayerId,
): boolean => promptPlayer(state) === player;

export { otherPlayer };
