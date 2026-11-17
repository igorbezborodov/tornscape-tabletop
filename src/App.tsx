import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import HexGrid from './components/HexGrid';
import SetupPanel from './components/SetupPanel';
import ScenarioRolePanel from './components/ScenarioRolePanel';
import HunterMarkPanel from './components/HunterMarkPanel';
import type { RosterMap } from './components/ArmyBuilder';

const ArmyBuilder = lazy(() => import('./components/ArmyBuilder'));
import GodHandPanel from './components/GodHandPanel';
import FaithChoicePanel from './components/FaithChoicePanel';
import EtherealPanel from './components/EtherealPanel';
import EtherealCopyAttackPanel from './components/EtherealCopyAttackPanel';
import ExternalDamagePanel from './components/ExternalDamagePanel';
import SealCancellationPanel from './components/SealCancellationPanel';
import SurfacePanel from './components/SurfacePanel';
import StrikeShadowPanel from './components/StrikeShadowPanel';
import DeathSavePanel from './components/DeathSavePanel';
import InvestigateWhirlwindPanel from './components/InvestigateWhirlwindPanel';
import EquipmentChoicePanel from './components/EquipmentChoicePanel';
import PotionPanel from './components/PotionPanel';
import FlankEntryPanel from './components/FlankEntryPanel';
import LifeConduitPanel from './components/LifeConduitPanel';
import DeathConduitPanel from './components/DeathConduitPanel';
import SmokeChargePanel from './components/SmokeChargePanel';
import ForetellPanel from './components/ForetellPanel';
import SpoilagePanel from './components/SpoilagePanel';
import FeastPanel from './components/FeastPanel';
import TakeItemPanel from './components/TakeItemPanel';
import RampageCancelPanel from './components/RampageCancelPanel';
import BellyEmptyingPanel from './components/BellyEmptyingPanel';
import WhirlwindMovementPanel from './components/WhirlwindMovementPanel';
import OfficerActivationPanel from './components/OfficerActivationPanel';
import MulLinkPanel from './components/MulLinkPanel';
import AbilityChoicePanel from './components/AbilityChoicePanel';
import AgentObserverPanel from './components/AgentObserverPanel';
import { promptFor } from './agent/prompts';
import { useAgentConfigStore } from './agent/configStore';
import UnitBattleCard from './components/UnitBattleCard';
import BattleReviewPanel from './components/BattleReviewPanel';
import ActionCard from './components/ActionCard';
import ActionRollPanel from './components/ActionRollPanel';
import PortalPanel from './components/PortalPanel';
import AreaTargetPanel from './components/AreaTargetPanel';
import PlayerResourcesBadge, {
  type BoardSide,
} from './components/PlayerResourcesBadge';
import CombatDock from './components/CombatDock';
import { MiniStatusIcon, StateMarkerIcon } from './components/StatusIcon';
import { activeActions, attackForecastFor, playerTitle, reactionChoicesFor, secondaryTargetCandidates, sealSacrificeCandidatesFor, useGameStore } from './store/gameStore';
import { checkActionLegality } from './lib/actions';
import { regionAttackOrientation, unitFootprint } from './lib/footprint';
import { hungerReminder } from './lib/stateMarkers';
import { ACTION_GROUP_LABEL, actionGroupFor, formatDicePoolDetailed } from './lib/actionPresentation';
import { scenarioById, scoreMatch } from './lib/scenarios';
import {
  DOMAIN_LABEL,
  SCENARIO_MARKER_ICON,
  SCENARIO_MARKER_LABEL,
  SETUP_STAGE_LABEL,
  STATE_MARKER_LABEL,
  TERRAIN_LABEL,
  TURN_PHASE_LABEL,
} from './types/game';
import { hexKey } from './lib/hex';
import { DIE_META, FACE_LABEL, describeDice } from './lib/dice';
import {
  clearGameSave,
  loadGameSave,
  restoreGameSave,
  savedGameSummary,
  startAutoSave,
} from './lib/persistence';
import {
  saveBattleJournalToServer,
} from './lib/battleLogClient';

const formatSaveTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const panelStyle = {
  padding: 16,
  background: '#2a3a4d',
  borderRadius: 8,
  fontSize: 16,
} as const;

const actionButtonStyle = (enabled: boolean) => ({
  width: '100%',
  textAlign: 'left' as const,
  padding: '10px 12px',
  fontSize: 15,
  borderRadius: 6,
  border: '1px solid #55708a',
  background: enabled ? '#33506d' : '#243141',
  color: enabled ? '#fff' : '#7a8a9a',
  cursor: enabled ? 'pointer' : 'not-allowed',
  opacity: enabled ? 1 : 0.7,
});

const phaseButtonStyle = {
  width: '100%',
  padding: '14px',
  fontSize: 17,
  fontWeight: 'bold' as const,
  background: '#c9a227',
  color: '#101820',
  border: 'none',
  borderRadius: 8,
  cursor: 'pointer',
};

const saveButtonStyle = {
  padding: '5px 10px',
  fontSize: 12,
  borderRadius: 6,
  border: '1px solid #55708a',
  background: '#33506d',
  color: '#fff',
  cursor: 'pointer',
} as const;

const SIDE_OPPOSITE: Record<BoardSide, BoardSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

const sideForDeploymentZone = (
  zone: { id: string; label?: string } | undefined,
): BoardSide | null => {
  if (!zone) return null;
  const label = zone.label ?? '';
  if (/верх/i.test(label)) return 'top';
  if (/низ|ниж/i.test(label)) return 'bottom';
  if (/запад|лев/i.test(label)) return 'left';
  if (/вост|прав/i.test(label)) return 'right';
  if (zone.id === 'west') return 'left';
  if (zone.id === 'east') return 'right';
  return null;
};

function App() {
  const [isGameStarted, setIsGameStarted] = useState(false);
  // Ростеры держим в App, чтобы при возврате на экран сборки выбор не терялся.
  const [rosters, setRosters] = useState<RosterMap | undefined>(undefined);
  // Журнал и легенда открываются popup-ами над панелью Карт Богов.
  const [logOpen, setLogOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  // На узких экранах боковые панели превращаются в выдвижные.
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1440 : window.innerWidth,
  );
  const [drawer, setDrawer] = useState<'left' | 'right' | null>(null);
  const compact = viewportWidth < 1200;
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [savedGame, setSavedGame] = useState(loadGameSave);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(
    savedGame?.savedAt ?? null,
  );
  const [logSaveStatus, setLogSaveStatus] = useState(
    'Итоговый лог сохранится в logs/battle-journal при завершении партии',
  );
  const [secondaryDefense, setSecondaryDefense] = useState<
    Record<string, 'defend' | 'evasion'>
  >({});
  const [secondaryStep, setSecondaryStep] = useState(0);
  const logScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isGameStarted) return;
    return startAutoSave(setLastSavedAt);
  }, [isGameStarted]);

  const state = useGameStore();
  const controllers = useAgentConfigStore(s => s.controllers);
  const agentPrompt = promptFor(state);
  // Управлять партией может только человек. Если окно ввода принадлежит
  // боту, все игровые панели блокируются оверлеем ниже.
  const humanCanAct =
    !agentPrompt || controllers[agentPrompt.player]?.kind === 'human';
  const {
    units,
    terrain,
    setupStage,
    activeUnitId,
    activation,
    pendingAttack,
    pendingAreaTargets,
    pendingDisplacement,
    attemptDisplacementEvasion,
    acceptDisplacement,
    pendingFreeAttackPlan,
    pendingFreeAttackSequence,
    pendingGroupAttack,
    pendingGodAttack,
    setFreeAttackDecision,
    setFreeAttackTile,
    moveFreeAttackInOrder,
    setFreeAttackEvasion,
    resolveFreeAttackPlan,
    pendingAttackStage,
    pendingCounterPlan,
    pendingStep11,
    phase,
    turn,
    pendingActivationGroupId,
    currentPlayer,
    deploymentZones,
    initiativeWinner,
    initiativeRolls,
    pendingInitiativeChoice,
    chooseInitiativeDie,
    confirmInitiativeChoice,
    scenario,
    stats,
    faithByDomain,
    crystals,
    score,
    matchFinished,
    logs,
    battleJournal,
    advancePhase,
    rollInitiative,
    selectAction,
    cancelActionSelection,
    toggleOverload,
    confirmAttack,
    rotateRegionAttack,
    confirmRegionAttack,
    selectAreaAttackHexson,
    toggleMultiTarget,
    continueAttack,
    rerollStagedAgility,
    finishStep11,
    spendEtherCrystalReroll,
    setDefenseCriticalStrategy,
    chooseSealSacrifice,
    setCounterDefenseChoice,
    setPushFreeAttackChoice,
    setProtectorFreeAttackChoice,
    prisonerGuardPolicy,
    setPrisonerGuardPolicy,
    declareReaction,
    finishActivation,
    endTurn,
    passActivation,
    finishMatch,
    discardEquipment,
    rotateUnit,
    resetGame,
  } = state;

  // Выбор кубиков для переброса относится к текущему этапу боя:
  // объект этапа создаётся заново при каждом переходе, поэтому выбор
  // начинается с пустого списка без эффекта-сброса.
  const rerollStage = pendingAttackStage;
  const [rerollSelection, setRerollSelection] = useState<{
    stage: typeof pendingAttackStage;
    ids: string[];
  }>({ stage: rerollStage, ids: [] });
  const selectedRerollIds =
    rerollSelection.stage === rerollStage ? rerollSelection.ids : [];
  const setSelectedRerollIds = (
    next: string[] | ((current: string[]) => string[]),
  ) => {
    setRerollSelection(previous => {
      const current = previous.stage === rerollStage ? previous.ids : [];
      return {
        stage: rerollStage,
        ids: typeof next === 'function' ? next(current) : next,
      };
    });
  };

  // «Карты Судьбы» в окне атаки: владелец сам отмечает Кубики Атаки.
  const [fateSelection, setFateSelection] = useState<{
    stage: typeof pendingAttackStage;
    ids: string[];
  }>({ stage: rerollStage, ids: [] });
  const selectedFateIds =
    fateSelection.stage === rerollStage ? fateSelection.ids : [];
  const setSelectedFateIds = (ids: string[]) =>
    setFateSelection({ stage: rerollStage, ids });

  // Итоговый лог отправляется на сервер только при завершении партии.
  useEffect(() => {
    if (!battleJournal.finishedAt) return;
    let cancelled = false;
    const journal = useGameStore.getState().battleJournal;
    void (async () => {
      try {
        const saved = await saveBattleJournalToServer(journal);
        if (cancelled) return;
        setLogSaveStatus(`Итоговый лог сохранён: ${saved.folder}/${saved.base}.json`);
      } catch (error) {
        if (cancelled) return;
        setLogSaveStatus(
          error instanceof Error
            ? `Итоговый лог не сохранён: ${error.message}`
            : 'Итоговый лог не сохранён',
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [battleJournal.finishedAt]);

  useEffect(() => {
    if (!logOpen) return;
    const frame = requestAnimationFrame(() => {
      const element = logScrollRef.current;
      if (element) element.scrollTop = element.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [logOpen, logs]);

  const active = units.find(u => u.id === activeUnitId);
  // Реакции (Защита, Встречная Атака) заявляются в ход оппонента,
  // поэтому в списке Действий активной миниатюры не показываются.
  const tiles = activeActions(state).filter(tile => !tile.reaction);
  const selectedTarget = activation?.selectedTargetId
    ? units.find(unit => unit.id === activation.selectedTargetId)
    : undefined;
  const pendingTargetId = activation?.selectedTargetId ?? null;
  const targetConfirmed = activation?.targetConfirmed ?? false;
  const attackForecast = attackForecastFor(state);
  const reactionChoices = reactionChoicesFor(state);
  const selectedAttackTile = activation?.selectedActionId
    ? tiles.find(tile => tile.id === activation.selectedActionId)
    : undefined;
  const secondaryCandidates =
    active && selectedTarget && selectedAttackTile
      ? secondaryTargetCandidates(
          state,
          active,
          selectedTarget,
          selectedAttackTile,
        )
      : { area: [], chain: [], multi: [] };
  const regionSelection =
    selectedAttackTile?.area === 'region' &&
    active &&
    selectedTarget &&
    activation
      ? {
          orientation:
            activation.regionOrientation ??
            regionAttackOrientation(selectedTarget, active),
          confirmed:
            activation.regionConfirmed === true ||
            activation.targetConfirmed === true,
          secondaryCount: secondaryCandidates.area.length,
        }
      : undefined;
  const areaHexsonSelection =
    selectedAttackTile?.area === 'area' && selectedTarget && activation
      ? (() => {
          const hexsons = unitFootprint(
            selectedTarget,
            state.hexsonCenters,
          ).hexsons;
          if (hexsons.length <= 1) return undefined;
          return {
            options: hexsons,
            selected:
              activation.areaHexson ??
              hexsons.find(
                hexson =>
                  hexson.q === selectedTarget.position.q &&
                  hexson.r === selectedTarget.position.r,
              ) ??
              hexsons[0],
            confirmed:
              activation.areaHexsonConfirmed === true ||
              activation.targetConfirmed === true,
          };
        })()
      : undefined;
  const multiLimit = Math.max(
    0,
    (selectedAttackTile?.multi ?? 1) - 1,
  );
  const defaultMultiTargetIds = secondaryCandidates.multi
    .slice(0, multiLimit)
    .map(unit => unit.id);
  const selectedMultiTargetIds =
    activation?.multiTargetIds ?? defaultMultiTargetIds;
  const selectedMultiTargetSet = new Set(selectedMultiTargetIds);
  const secondaryTargets = [
    ...secondaryCandidates.area,
    ...secondaryCandidates.chain,
    ...secondaryCandidates.multi.filter(unit =>
      selectedMultiTargetSet.has(unit.id),
    ),
  ].filter(
    (unit, index, all) =>
      all.findIndex(candidate => candidate.id === unit.id) === index,
  );
  const secondaryStepIndex = Math.min(
    secondaryStep,
    Math.max(0, secondaryTargets.length - 1),
  );
  const secondaryPlanTarget = secondaryTargets[secondaryStepIndex];

  const resolveCurrentAttack = () => {
    if (!pendingTargetId) return;
    if (targetConfirmed) {
      confirmAttack(pendingTargetId, {
        skipReactions: true,
        evasion: state.defenseChoice === 'evasion',
        secondaryDefense,
        secondaryAreaTargets: secondaryCandidates.area.map(unit => unit.id),
        secondaryChainTargets: secondaryCandidates.chain.map(unit => unit.id),
        secondaryMultiTargets: selectedMultiTargetIds,
      });
      return;
    }
    confirmAttack(pendingTargetId);
  };

  // Реакции и Встречные Атаки в окне цели показывает только сама цель.
  const targetCounterOptions = pendingTargetId
    ? (activation?.counterOptions ?? []).filter(
        option => option.unitId === pendingTargetId,
      )
    : [];
  const targetReactionChoices = pendingTargetId
    ? reactionChoices.filter(choice => choice.unitId === pendingTargetId)
    : [];
  const targetDefenderIsBot = selectedTarget
    ? controllers[selectedTarget.player]?.kind === 'bot'
    : false;
  const pendingCounterIds = new Set(
    (activation?.pendingCounters ?? []).map(counter => counter.unitId),
  );

  const currentScore = score ?? scoreMatch(scenario, stats);
  const pendingGroupUnits = pendingActivationGroupId
    ? units.filter(
        unit =>
          (unit.linkGroupId === pendingActivationGroupId ||
            unit.coActivationGroupId === pendingActivationGroupId ||
            unit.temporaryActivationGroupId === pendingActivationGroupId) &&
          unit.deployed &&
          unit.hp > 0 &&
          !unit.dead &&
          !unit.activated,
      )
    : [];
  const pendingGroupLabel =
    pendingGroupUnits.some(
      unit => unit.coActivationGroupId || unit.temporaryActivationGroupId,
    )
      ? 'Совместная Активация'
      : 'Связанная группа';

  const backToBuilder = () => {
    resetGame();
    clearGameSave();
    setSavedGame(null);
    setLastSavedAt(null);
    setIsGameStarted(false);
  };

  const resumeSavedGame = () => {
    if (!savedGame || !restoreGameSave(savedGame)) return;
    setLastSavedAt(savedGame.savedAt);
    setSavedGame(null);
    setIsGameStarted(true);
  };

  const discardSavedGame = () => {
    clearGameSave();
    setSavedGame(null);
    setLastSavedAt(null);
  };

  const savedSummary = savedGame ? savedGameSummary(savedGame) : null;

  // Основная кнопка фазы: каждое действие строго соответствует шагу правил.
  const renderPhaseControls = () => {
    if (matchFinished) {
      return (
        <button type="button" onClick={backToBuilder} style={phaseButtonStyle}>
          Партия завершена — к ростеру
        </button>
      );
    }

    // Пока идут Шаги 1–3 (инициатива, атакующий, зоны, расстановка),
    // управление ходом недоступно: вместо него показывается экран подготовки.
    if (setupStage !== 'complete') {
      return <SetupPanel />;
    }

    switch (phase) {
      case 'startOfTurn':
        return (
          <button type="button" onClick={advancePhase} style={phaseButtonStyle}>
            Фаза I: начать ход (обновить Маркеры Времени)
          </button>
        );
      case 'drawGodCard':
        return (
          <button type="button" onClick={advancePhase} style={phaseButtonStyle}>
            Фаза II: взять карту Богов
          </button>
        );
      case 'initiative':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!initiativeWinner &&
              !pendingInitiativeChoice &&
              initiativeRolls.length === 0 && (
                <button type="button" onClick={rollInitiative} style={phaseButtonStyle}>
                  Фаза III: бросить инициативу (3 Кубика Атаки)
                </button>
              )}
            {pendingInitiativeChoice && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 8,
                  background: '#2f2a1e',
                  border: '1px solid #c9a227',
                }}
              >
                <b>Провидение: выберите 3 кубика</b>
                <div style={{ fontSize: 12, opacity: 0.8, margin: '4px 0 8px' }}>
                  Выбрано: {pendingInitiativeChoice.selected.length}/3
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {pendingInitiativeChoice.dice.map((die, index) => {
                    const selected = pendingInitiativeChoice.selected.includes(index);
                    return (
                      <button
                        key={`${die.type}-${die.face}-${index}`}
                        type="button"
                        onClick={() => chooseInitiativeDie(index)}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 6,
                          border: selected ? '2px solid #c9a227' : '1px solid #55708a',
                          background: selected ? '#4a3f1f' : '#243243',
                          color: '#fff',
                          fontSize: 16,
                          cursor: 'pointer',
                        }}
                      >
                        {describeDice([die])}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={confirmInitiativeChoice}
                  disabled={pendingInitiativeChoice.selected.length !== 3}
                  style={{
                    ...phaseButtonStyle,
                    marginTop: 8,
                    padding: '8px',
                    fontSize: 14,
                    opacity: pendingInitiativeChoice.selected.length === 3 ? 1 : 0.5,
                  }}
                >
                  Подтвердить выбор
                </button>
              </div>
            )}
            {initiativeWinner && (
              <button
                type="button"
                onClick={advancePhase}
                style={{ ...phaseButtonStyle, background: '#4a8ad0', color: '#fff' }}
              >
                Перейти к Фазе IV — первым активируется {playerTitle(initiativeWinner)}
              </button>
            )}
          </div>
        );
      case 'activation':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 15, opacity: 0.8 }}>
              {activation
                ? 'Выполняйте Действия, затем завершите Активацию (Шаг 8).'
                : pendingGroupUnits.length > 0
                  ? `${pendingGroupLabel}: активируйте «${pendingGroupUnits.map(unit => unit.name).join('», «')}» без передачи хода оппоненту.`
                  : 'Кликните по своей миниатюре, чтобы начать Активацию.'}
            </div>
            {activation && (
              <button
                type="button"
                onClick={finishActivation}
                style={{ ...phaseButtonStyle, background: '#4a8ad0', color: '#fff' }}
              >
                Шаг 8: завершить Активацию
              </button>
            )}
            {(!active || active.dead || active.hp <= 0) && (
              <button
                type="button"
                onClick={() => {
                  if (activation) finishActivation();
                  else passActivation();
                }}
                style={{
                  ...phaseButtonStyle,
                  background: '#8a4a4a',
                  color: '#fff',
                  fontSize: 15,
                }}
              >
                {activation
                  ? 'Завершить Активацию погибшей миниатюры'
                  : 'Передать ход'}
              </button>
            )}
            <button
              type="button"
              onClick={() => endTurn()}
              style={{ ...phaseButtonStyle, background: '#55708a', color: '#fff', fontSize: 15 }}
            >
              Завершить Фазу IV досрочно
            </button>
          </div>
        );
      case 'whirlwindMovement':
        return <WhirlwindMovementPanel />;
      case 'endOfTurn':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" onClick={advancePhase} style={phaseButtonStyle}>
              {turn >= 6 ? 'Фаза VI: завершить партию' : 'Фаза VI: закончить ход'}
            </button>
            <button
              type="button"
              onClick={finishMatch}
              style={{ ...phaseButtonStyle, background: '#8a4a4a', color: '#fff', fontSize: 15 }}
            >
              Подсчитать Победные Очки сейчас
            </button>
          </div>
        );
      default:
        return null;
    }
  };

  // Информация о миниатюре: здоровья, защита, маркеры и ландшафт.
  const renderUnitStateInfo = (unit: NonNullable<typeof active>) => {
    const hunger = hungerReminder(unit);
    return (
      <div style={{ fontSize: 15, lineHeight: 1.55 }}>
        <div><b>{unit.name}</b> {unit.isLeader ? '· Лидер' : ''}</div>
        <div>Жизни: {unit.hp}/{unit.maxHp} · Движение: {unit.movement}</div>
        <div>
          Защита:{' '}
          {formatDicePoolDetailed({
            defense: unit.defensePool.defense,
            agility: unit.defensePool.agility,
          }) || 'нет кубиков'}
          {unit.id === activeUnitId && unit.defenseBonus > 0 ? ` (+${unit.defenseBonus} от Реакции)` : ''}
        </div>
        <div>
          Маркеры Времени: {'◆'.repeat(unit.timeMarkers) || '—'} ({unit.timeMarkers}/3)
        </div>
        {unit.carriedCrystals && unit.carriedCrystals > 0 ? (
          <div>Кристаллы Эфира при себе: {unit.carriedCrystals}</div>
        ) : null}
        {unit.scenarioRole ? (
          <div>
            Роль сценария:{' '}
            {unit.scenarioRole === 'lieutenant'
              ? 'Лейтенант'
              : unit.scenarioRole === 'sergeant'
                ? 'Сержант'
                : unit.scenarioRole === 'huntTarget'
                  ? 'Цель Охоты'
                  : unit.scenarioRole === 'firstTarget'
                    ? 'Первая Цель'
                    : 'Вторая Цель'}
          </div>
        ) : null}
        {unit.stateMarkers.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' }}>
            <span>Маркеры Состояний:</span>
            {unit.stateMarkers.map(marker => (
              <span
                key={marker}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <StateMarkerIcon marker={marker} size={18} />
                {STATE_MARKER_LABEL[marker]}
              </span>
            ))}
          </div>
        )}
        {unit.statuses.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' }}>
            <span>Статусы:</span>
            {unit.statuses.map(status => (
              <MiniStatusIcon
                key={status}
                status={status}
                size={18}
                showLabel
              />
            ))}
          </div>
        )}
        {hunger && (
          <div style={{ color: '#e0b050' }}>{hunger}</div>
        )}
        {terrain.get(hexKey(unit.position)) && (
          <div style={{ opacity: 0.8 }}>
            Ландшафт: {TERRAIN_LABEL[terrain.get(hexKey(unit.position))!.type]}
          </div>
        )}
      </div>
    );
  };

  // Панель активной миниатюры: карточка с переворотом, состояние и Действия.
  const renderActiveUnitPanel = () => {
    if (setupStage !== 'complete') return null;
    const canRotateActive = Boolean(
      active &&
        (active.defenseArcs ||
          ((active.size === 'largeInfantry' || active.size === 'huge') &&
            phase === 'activation' &&
            activation?.unitId === active.id)),
    );

    return (
      <div
        style={{
          width: 330,
          maxWidth: '100%',
          flexShrink: 0,
          minHeight: 0,
          height: '100%',
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehavior: 'contain',
          paddingRight: 2,
        }}
      >
        <div style={panelStyle}>
          <h3 style={{ marginTop: 0, fontSize: 20 }}>Активная миниатюра</h3>
          {active &&
            activation &&
            activation.usage.actionIds.length === 0 &&
            !activation.selectedActionId && (
              <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>
                Пока не совершено ни одного Действия, клик по другой своей
                миниатюре переключает Активацию.
              </div>
            )}
          {active ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <UnitBattleCard key={active.id} unit={active} maxWidth={280} />

              {activation?.selectedActionId &&
                !pendingAttackStage &&
                !pendingStep11 &&
                controllers[active.player]?.kind !== 'bot' && (
                  <button
                    type="button"
                    onClick={cancelActionSelection}
                    style={{
                      padding: '7px 10px',
                      borderRadius: 6,
                      border: '1px solid #8a4a4a',
                      background: '#4a2a2e',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: 13,
                    }}
                  >
                    Отменить действие
                    {selectedAttackTile ? ` «${selectedAttackTile.name}»` : ''}
                  </button>
                )}

              {renderUnitStateInfo(active)}

              {canRotateActive && active && (
                <button
                  type="button"
                  onClick={() => rotateUnit(active.id)}
                  title={
                    active.defenseArcs
                      ? 'Повернуть арки Техники'
                      : 'Поворот тратит 1 от дистанции движения; доступен до выбора маршрута или после перемещения.'
                  }
                  style={{
                    padding: '5px 9px',
                    borderRadius: 5,
                    border: '1px solid #55708a',
                    background: '#33506d',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  {active.defenseArcs
                    ? `Повернуть: арка ${(active.orientation ?? 0) + 1}/6`
                    : `Повернуть след (−1): ${(active.orientation ?? 0) + 1}/6`}
                </button>
              )}

              {(active.equipment ?? []).some(item => !item.discarded) &&
                controllers[active.player]?.kind !== 'bot' && (
                <div>
                  <div style={{ opacity: 0.8 }}>Снаряжение:</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {(active.equipment ?? [])
                      .filter(item => !item.discarded)
                      .map(item => (
                        <div
                          key={item.slug}
                          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}
                        >
                          <span style={{ flex: 1 }}>{item.name}</span>
                          {item.slug === 'fate_cards' ? (
                            <span style={{ opacity: 0.6, fontSize: 10 }}>
                              выбор кубиков в окне броска
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => discardEquipment(active.id, item.slug)}
                              style={{
                                padding: '3px 8px',
                                borderRadius: 4,
                                border: '1px solid #8a6a3a',
                                background: '#3a2e1e',
                                color: '#f0d9a0',
                                cursor: 'pointer',
                                fontSize: 11,
                              }}
                            >
                              Сбросить
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {active.abilities?.some(ability => /ПЕРЕГРУЗ/i.test(ability.name)) && (
                <button
                  type="button"
                  onClick={toggleOverload}
                  style={{
                    ...actionButtonStyle(true),
                    borderColor: activation?.overload ? '#c9a227' : '#55708a',
                    background: activation?.overload ? '#5a4a1f' : '#33506d',
                  }}
                >
                  {activation?.overload
                    ? 'Перегрузка объявлена — отменить'
                    : 'Объявить Перегрузку'}
                </button>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(['attack', 'movement', 'support', 'item'] as const).map(group => {
                  const groupTiles = tiles.filter(
                    tile => actionGroupFor(tile) === group,
                  );
                  if (groupTiles.length === 0) return null;
                  return (
                    <div
                      key={group}
                      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          letterSpacing: 0.8,
                          textTransform: 'uppercase',
                          opacity: 0.7,
                        }}
                      >
                        {ACTION_GROUP_LABEL[group]}
                      </div>
                      {groupTiles.map(tile => {
                        const isSelected =
                          activation?.selectedActionId === tile.id ||
                          state.pendingAbilityChoice?.payload?.actionId ===
                            tile.id;
                        const faithAffordable =
                          !tile.faithCost ||
                          (faithByDomain[currentPlayer]?.[tile.faithCost.domain] ??
                            0) >= tile.faithCost.amount;
                        const legality = activation
                          ? checkActionLegality(active, tile, activation.usage)
                          : {
                              allowed: false,
                              reason: 'Сначала начните Активацию.',
                            };
                        const affordable = legality.allowed && faithAffordable;
                        const disabledReason = !faithAffordable
                          ? `Недостаточно Веры: нужно ${tile.faithCost?.amount} ${tile.faithCost ? DOMAIN_LABEL[tile.faithCost.domain] : ''}`
                          : !legality.allowed
                            ? legality.reason
                            : undefined;
                        return (
                          <ActionCard
                            key={tile.id}
                            tile={tile}
                            unit={active}
                            enabled={affordable || isSelected}
                            selected={isSelected}
                            disabledReason={disabledReason}
                            onSelect={() =>
                              isSelected
                                ? cancelActionSelection()
                                : selectAction(tile.id)
                            }
                          />
                        );
                      })}
                    </div>
                  );
                })}
                {tiles.length === 0 && <div style={{ opacity: 0.6 }}>Нет доступных Действий</div>}
              </div>

              {activation && activation.targetIds.length > 0 && (
                <div style={{ fontSize: 14, color: '#ffb4a2' }}>
                  Выберите цель на поле: клик по подсвеченной вражеской миниатюре разрешает атаку.
                </div>
              )}
              {activation && activation.reachable.length > 0 && (
                <div style={{ fontSize: 14, color: '#9ecbff' }}>
                  Клик по синему гексу перемещает миниатюру ({activation.reachable.length} вариантов).
                </div>
              )}
            </div>
          ) : (
            <div style={{ opacity: 0.6 }}>Миниатюра не выбрана</div>
          )}
        </div>
      </div>
    );
  };

  if (!isGameStarted) {
    return (
      <>
        {savedSummary && (
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 20,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 20px',
              background: '#1f2c3a',
              borderBottom: '1px solid #c9a227',
              fontSize: 14,
            }}
          >
            <div>
              <b>Найдена сохранённая партия</b>
              <div style={{ fontSize: 13, opacity: 0.8 }}>
                {scenarioById(savedSummary.scenario).name} ·{' '}
                {savedSummary.setupStage === 'complete'
                  ? `Ход ${savedSummary.turn}/6 · ${TURN_PHASE_LABEL[savedSummary.phase]}`
                  : `Подготовка · ${SETUP_STAGE_LABEL[savedSummary.setupStage]}`}{' '}
                · сохранено {formatSaveTime(savedSummary.savedAt)}
              </div>
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
                Цены и состав сохранены на момент партии; новая партия
                собирается по текущему каталогу.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={resumeSavedGame} style={saveButtonStyle}>
                Продолжить
              </button>
              <button
                type="button"
                onClick={discardSavedGame}
                style={{ ...saveButtonStyle, background: 'transparent' }}
              >
                Удалить
              </button>
            </div>
          </div>
        )}
        <Suspense
          fallback={
            <div style={panelStyle}>Загрузка коллекции и конструктора армии…</div>
          }
        >
          <ArmyBuilder
            initialRosters={rosters}
            initialScenario={scenario}
            onStart={selectedRosters => {
              // Старое автосохранение не должно пережить старт новой партии.
              clearGameSave();
              setSavedGame(null);
              setLastSavedAt(null);
              setRosters(selectedRosters);
              setIsGameStarted(true);
            }}
          />
        </Suspense>
      </>
    );
  }

  const scenarioInfo = scenarioById(scenario);
  const combatPanelOpen = Boolean(
    pendingAttack ||
      (pendingTargetId && selectedTarget && selectedAttackTile),
  );
  // Вторичные цели разрешаются по одной в том же месте, где шло окно
  // основной атаки: применили урон — открылось окно следующей цели.
  const areaTargetWindowOpen =
    pendingAreaTargets.length > 0 && !pendingAttackStage;
  const compactChipStyle: React.CSSProperties = {
    width: 'auto',
    flex: '0 0 auto',
    padding: '5px 10px',
    fontSize: 13,
    borderRadius: 6,
    border: '1px solid #55708a',
    background: '#3a4a5d',
    color: '#fff',
    cursor: 'pointer',
  };
  const drawerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 72,
    bottom: 132,
    right: 8,
    zIndex: 950,
    width: 'min(92vw, 380px)',
    background: '#0a1220',
    border: '1px solid #3a4a5d',
    borderRadius: 12,
    padding: 10,
    overflowY: 'auto',
    boxShadow: '0 18px 50px rgba(0, 0, 0, 0.6)',
  };

  const resourceSideFor = (player: 'player1' | 'player2'): BoardSide =>
    sideForDeploymentZone(
      deploymentZones.find(zone => zone.player === player),
    ) ?? (player === 'player1' ? 'left' : 'right');
  const playerOneSide = resourceSideFor('player1');
  const otherSide = resourceSideFor('player2');
  const playerTwoSide =
    otherSide === playerOneSide ? SIDE_OPPOSITE[playerOneSide] : otherSide;
  const resourceSides = new Set<BoardSide>([
    playerOneSide,
    playerTwoSide,
  ]);
  const sideRail = compact ? 104 : 128;
  const horizontalRail = compact ? 32 : 36;
  const resourceRailPadding: React.CSSProperties = {
    paddingTop: resourceSides.has('top') ? horizontalRail : 0,
    paddingBottom: resourceSides.has('bottom') ? horizontalRail : 0,
    paddingLeft: resourceSides.has('left') ? sideRail + 8 : 0,
    paddingRight: resourceSides.has('right') ? sideRail + 8 : 0,
  };

  return (
    <div style={{ boxSizing: 'border-box', height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: '10px 14px 0', fontFamily: 'sans-serif', fontSize: 17, background: '#0a1220', color: '#fff' }}>
      <h1 style={{ marginTop: 0, marginBottom: 0, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 16, fontSize: 28, flexWrap: 'wrap' }}>
        Tornscape — Прототип
        <span style={{ fontSize: '20px', background: currentPlayer === 'player1' ? '#4a6a8a' : '#8a4a4a', padding: '6px 16px', borderRadius: '22px' }}>
          Ход {turn}/6 · {playerTitle(currentPlayer)}
        </span>
        <span style={{ fontSize: 16, opacity: 0.85 }}>
          {setupStage === 'complete'
            ? TURN_PHASE_LABEL[phase]
            : `Подготовка · ${SETUP_STAGE_LABEL[setupStage]}`}
        </span>
        <button
          type="button"
          onClick={() => setScenarioOpen(true)}
          title="Открыть условия победы и текущий счёт"
          style={{
            padding: '6px 12px',
            borderRadius: 8,
            border: '1px solid #55708a',
            background: '#24384d',
            color: '#fff',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          Сценарий {scenarioInfo.number}: {scenarioInfo.name}
        </button>
      </h1>

      <div style={{ flex: '1 1 0%', minHeight: 0, width: '100%', display: 'flex', gap: 12, flexWrap: 'nowrap', marginTop: 8, alignItems: 'stretch', overflow: 'hidden' }}>
        {/* Левая колонка: активная миниатюра */}
        {(!compact || drawer === 'left') && (
          <div
            style={
              compact
                ? { ...drawerStyle, left: 8, right: 'auto' }
                : undefined
            }
          >
            {renderActiveUnitPanel()}
          </div>
        )}

        <div
          style={{
            flex: '1 1 0%',
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'relative',
              flex: '1 1 0%',
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              boxSizing: 'border-box',
              ...resourceRailPadding,
            }}
          >
            <HexGrid />
            <PlayerResourcesBadge
              player="player1"
              side={playerOneSide}
              compact={compact}
            />
            <PlayerResourcesBadge
              player="player2"
              side={playerTwoSide}
              compact={compact}
            />
          </div>
          {compact && (
            <div
              style={{
                display: 'flex',
                gap: 6,
                flexShrink: 0,
                padding: '4px 4px 0',
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                onClick={() =>
                  setDrawer(current => (current === 'left' ? null : 'left'))
                }
                style={compactChipStyle}
              >
                Миниатюра
              </button>
              <button
                type="button"
                onClick={() =>
                  setDrawer(current => (current === 'right' ? null : 'right'))
                }
                style={compactChipStyle}
              >
                Цель атаки
              </button>
              {drawer && (
                <button
                  type="button"
                  onClick={() => setDrawer(null)}
                  style={{ ...compactChipStyle, background: '#4a3f1f' }}
                >
                  Закрыть панель
                </button>
              )}
            </div>
          )}
          {!pendingAttack && !areaTargetWindowOpen && pendingTargetId && selectedTarget && selectedAttackTile && (
            <CombatDock
              tile={selectedAttackTile}
              attacker={active}
              target={selectedTarget}
              targetConfirmed={targetConfirmed}
              regionSelection={regionSelection}
              areaHexsonSelection={areaHexsonSelection}
              onSelectAreaHexson={selectAreaAttackHexson}
              forecast={attackForecast}
              defenseChoice={state.defenseChoice}
              defenderIsBot={targetDefenderIsBot}
              secondaryCount={secondaryTargets.length}
              onDefenseChoice={choice => state.setDefenseChoice(choice)}
              onRotateRegion={delta => rotateRegionAttack(delta)}
              onConfirmRegion={confirmRegionAttack}
              onConfirm={resolveCurrentAttack}
              onOpenLog={() => {
                setLogOpen(open => !open);
                setLegendOpen(false);
              }}
            />
          )}
          {areaTargetWindowOpen && (
            <div
              style={{
                flexShrink: 0,
                maxHeight: '44vh',
                overflowY: 'auto',
                marginTop: 8,
              }}
            >
              <AreaTargetPanel
                key={`${pendingAreaTargets[0]?.targetId ?? 'none'}:${pendingAreaTargets.length}`}
                onOpenLog={() => {
                  setLogOpen(open => !open);
                  setLegendOpen(false);
                }}
              />
            </div>
          )}
          {/* Результат атаки: 11 шагов */}
          {pendingAttack && !areaTargetWindowOpen && (
            <div
              style={{
                ...panelStyle,
                flexShrink: 0,
                maxHeight: '44vh',
                overflowY: 'auto',
                border: '1px solid #c9a227',
                marginTop: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 19 }}>
                  {pendingAttackStage?.role === 'counter'
                    ? `Встречная Атака ${(pendingAttackStage.counterIndex ?? 0) + 1}/${pendingCounterPlan?.entries.length ?? 1}`
                    : 'Атака'}
                  : {pendingAttack.attackerName} → {pendingAttack.targetName}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setLogOpen(open => !open);
                    setLegendOpen(false);
                  }}
                  title="Открыть журнал партии"
                  style={{
                    flexShrink: 0,
                    padding: '3px 9px',
                    borderRadius: 6,
                    border: '1px solid #55708a',
                    background: '#2a3a4d',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 11,
                  }}
                >
                  📜 Журнал
                </button>
              </div>
              <div style={{ fontSize: 14, opacity: 0.85, marginBottom: 8 }}>
                {pendingAttackStage?.role === 'counter'
                  ? 'Встречная Атака проходит свои этапы; после неё начнётся основная атака.'
                  : pendingAttack.result.summary}
              </div>
              <ol
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  paddingRight: 4,
                  fontSize: 13,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  maxHeight: 92,
                  overflowY: 'auto',
                }}
              >
                {pendingAttack.result.steps.map(step => (
                  <li key={`${step.step}-${step.title}`}>
                    <b>{step.title}</b>
                    <span style={{ opacity: 0.55, marginLeft: 6, fontSize: 11 }}>
                      Шаг {step.step}
                    </span>
                    <div style={{ opacity: 0.8 }}>{step.detail}</div>
                  </li>
                ))}
              </ol>
              {pendingAttackStage && (() => {
                const actorId =
                  pendingAttackStage.phase === 'defenderDefenseReroll'
                    ? pendingAttackStage.targetId
                    : pendingAttackStage.attackerId;
                const actor = units.find(unit => unit.id === actorId);
                const actorCrystals = actor ? (crystals[actor.player] ?? 0) : 0;
                const canSpendCrystal =
                  ((pendingAttackStage.phase === 'attackerReroll' &&
                    !pendingAttackStage.staged.attackCrystalUsed) ||
                    (pendingAttackStage.phase === 'defenderDefenseReroll' &&
                      !pendingAttackStage.staged.defenseCrystalUsed)) &&
                  actorCrystals > 0;
                const stageInfo: Record<
                  string,
                  { title: string; hint: string; action: string; rule: string }
                > = {
                  attackAgility: {
                    title: 'Ловкость атакующего',
                    hint: 'Каждый успех Ловкости перебрасывает один кубик Атаки или Мастерства; несколько успехов можно потратить на один кубик.',
                    action: 'Перебросить Ловкость',
                    rule: 'Шаг 3',
                  },
                  attackerReroll: {
                    title: 'Перебросы атакующего',
                    hint: 'Можно применить способности и Кристаллы Эфира, затем подтвердить результат. Для переброса доступны красные и чёрные кубики.',
                    action: 'Завершить перебросы и продолжить',
                    rule: 'Шаг 4',
                  },
                  defenderReroll: {
                    title: 'Перебросы защищающегося',
                    hint: 'Защитник может перебросить кубики Атаки за способности и эффекты. Доступны красные и чёрные кубики.',
                    action: 'Завершить перебросы защитника',
                    rule: 'Шаг 5',
                  },
                  defenseRoll: {
                    title: 'Бросок Защиты',
                    hint: 'Защитник бросает белые кубики Защиты; зелёные кубики Ловкости дают перебросы.',
                    action: 'Бросить защиту',
                    rule: 'Шаг 6',
                  },
                  defenseAgility: {
                    title: 'Ловкость защищающегося',
                    hint: 'Каждый успех Ловкости перебрасывает один кубик Защиты; несколько успехов можно потратить на один кубик.',
                    action: 'Перебросить Ловкость защитника',
                    rule: 'Шаг 7',
                  },
                  defenderDefenseReroll: {
                    title: 'Перебросы защищающегося',
                    hint: 'Защитник может использовать способности, эффекты и Кристаллы Эфира.',
                    action: 'Завершить перебросы защитника',
                    rule: 'Шаг 8',
                  },
                  attackerDefenseReroll: {
                    title: 'Перебросы атакующего',
                    hint: 'Атакующий может перебросить успехи Защиты способностями или Кристаллами Эфира.',
                    action: 'Завершить перебросы атакующего',
                    rule: 'Шаг 9',
                  },
                  comparison: {
                    title: 'Сравнение кубиков',
                    hint: 'Криты атаки гасят криты Защиты, обычные успехи — оставшиеся криты; непогашенные криты Защиты бьют в ответ.',
                    action: 'Рассчитать урон',
                    rule: 'Шаги 10–11',
                  },
                  damage: {
                    title: 'Нанесение урона',
                    hint: 'Проверьте урон, смерти и эффекты «в момент смерти», затем завершите атаку.',
                    action: 'Применить урон и завершить атаку',
                    rule: 'Шаг 11',
                  },
                };
                const stage = stageInfo[pendingAttackStage.phase];
                const fateOwner = units.find(
                  unit => unit.id === pendingAttackStage.attackerId,
                );
                const fateCard = fateOwner?.equipment?.find(
                  item => item.slug === 'fate_cards' && !item.discarded,
                );
                const fateAttackDice = pendingAttackStage.attackDice.filter(
                  die => die.type === 'attack',
                );
                const fatePhase =
                  pendingAttackStage.phase === 'attackAgility' ||
                  pendingAttackStage.phase === 'attackerReroll';
                const canUseFate = Boolean(
                  fatePhase &&
                    fateOwner &&
                    fateCard &&
                    fateAttackDice.length > 0 &&
                    controllers[fateOwner.player]?.kind === 'human',
                );
                const sealCandidates =
                  pendingAttackStage.phase === 'comparison'
                    ? sealSacrificeCandidatesFor(
                        useGameStore.getState(),
                        pendingAttackStage.targetId,
                      )
                    : [];
                const agilityPhase =
                  pendingAttackStage.phase === 'attackAgility' ||
                  pendingAttackStage.phase === 'defenseAgility';
                const agilityDice =
                  pendingAttackStage.phase === 'attackAgility'
                    ? pendingAttackStage.attackDice
                    : pendingAttackStage.defenseDice ?? [];
                const agilityTypes =
                  pendingAttackStage.phase === 'attackAgility'
                    ? ['attack', 'mastery']
                    : pendingAttackStage.ctx.evasion
                      ? []
                      : ['defense'];
                const agilityBudget = Math.max(
                  0,
                  agilityDice.filter(
                    die => die.type === 'agility' && die.face === 'success',
                  ).length -
                    (pendingAttackStage.phase === 'attackAgility'
                      ? (pendingAttackStage.staged.attackAgilityUsed ?? 0)
                      : (pendingAttackStage.staged.defenseAgilityUsed ?? 0)),
                );
                const crystalPhase =
                  pendingAttackStage.phase === 'attackerReroll' ||
                  pendingAttackStage.phase === 'defenderDefenseReroll';
                const crystalDice =
                  pendingAttackStage.phase === 'attackerReroll'
                    ? pendingAttackStage.attackDice
                    : pendingAttackStage.defenseDice ?? [];
                const crystalTypes =
                  pendingAttackStage.phase === 'attackerReroll'
                    ? ['attack', 'mastery', 'agility']
                    : ['defense', 'agility'];
                const crystalUsed =
                  pendingAttackStage.phase === 'attackerReroll'
                    ? pendingAttackStage.staged.attackCrystalUsed
                    : pendingAttackStage.staged.defenseCrystalUsed;
                const crystalBudget =
                  crystalPhase && canSpendCrystal && !crystalUsed
                    ? actorCrystals
                    : 0;
                const abilityPhase =
                  pendingAttackStage.phase === 'attackerReroll' ||
                  pendingAttackStage.phase === 'defenderReroll' ||
                  pendingAttackStage.phase === 'defenderDefenseReroll' ||
                  pendingAttackStage.phase === 'attackerDefenseReroll';
                const abilityDice =
                  pendingAttackStage.phase === 'attackerReroll' ||
                  pendingAttackStage.phase === 'defenderReroll'
                    ? pendingAttackStage.attackDice
                    : pendingAttackStage.defenseDice ?? [];
                const abilityTypes =
                  pendingAttackStage.phase === 'attackerReroll' ||
                  pendingAttackStage.phase === 'defenderReroll'
                    ? ['attack', 'mastery']
                    : ['defense'];
                const abilityBudget = !abilityPhase
                  ? 0
                  : pendingAttackStage.phase === 'attackerReroll'
                    ? pendingAttackStage.staged.attackCrystalUsed
                      ? 0
                      : pendingAttackStage.staged.attackerStep4
                    : pendingAttackStage.phase === 'defenderReroll'
                      ? pendingAttackStage.staged.defenderStep5
                      : pendingAttackStage.phase === 'defenderDefenseReroll'
                        ? pendingAttackStage.staged.defenseCrystalUsed
                          ? 0
                          : pendingAttackStage.staged.defenderStep8
                        : pendingAttackStage.staged.attackerStep9;
                const abilitySelectableDice = abilityDice.filter(
                  die => abilityTypes.includes(die.type),
                );
                const selectableRerollDice = agilityPhase
                  ? agilityDice.filter(die => agilityTypes.includes(die.type))
                  : crystalPhase && crystalBudget > 0
                    ? crystalDice.filter(die => crystalTypes.includes(die.type))
                    : [];
                const toggleRerollDie = (id: string, budget: number) => {
                  setSelectedRerollIds(current => {
                    if (current.includes(id)) {
                      return current.filter(value => value !== id);
                    }
                    if (current.length >= budget) return current;
                    return [...current, id];
                  });
                };
                return (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: 6,
                      background: '#1f2d3d',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <b>{stage?.title ?? 'Ход боя'}</b>
                      {pendingFreeAttackSequence && (
                        <span style={{ fontSize: 11, color: '#ffd166' }}>
                          Свободная Атака{' '}
                          {pendingFreeAttackSequence.index + 1}/
                          {pendingFreeAttackSequence.entries.length}
                          {pendingAttack
                            ? `: «${pendingAttack.attackerName}» → «${pendingAttack.targetName}»`
                            : ''}
                        </span>
                      )}
                      {pendingGroupAttack && (
                        <span style={{ fontSize: 11, color: '#ffb36b' }}>
                          Групповая Атака
                          {pendingAttack
                            ? `: «${pendingAttack.attackerName}» → «${pendingAttack.targetName}»`
                            : ''}
                        </span>
                      )}
                      {pendingGodAttack && (
                        <span style={{ fontSize: 11, color: '#d7a6ff' }}>
                          Атака Карты Бога «{pendingGodAttack.cardName}»
                          {pendingAttack
                            ? `: «${pendingAttack.attackerName}» → «${pendingAttack.targetName}»`
                            : ''}
                        </span>
                      )}
                      {stage && (
                        <span style={{ fontSize: 11, opacity: 0.6 }}>
                          Правила: {stage.rule}
                        </span>
                      )}
                    </div>
                    {stage && (
                      <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.4 }}>
                        {stage.hint}
                      </div>
                    )}
                    <div style={{ fontSize: 13 }}>
                      Атака: {describeDice(pendingAttackStage.attackDice)}
                    </div>
                    {pendingAttackStage.defenseDice &&
                      pendingAttackStage.defenseDice.length > 0 && (
                        <div style={{ fontSize: 13 }}>
                          Защита: {describeDice(pendingAttackStage.defenseDice)}
                        </div>
                      )}
                    {canUseFate && fateOwner && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          padding: 8,
                          borderRadius: 6,
                          background: '#1a2634',
                          fontSize: 12,
                        }}
                      >
                        <div style={{ opacity: 0.85 }}>
                          «Карты Судьбы»: отметьте Кубики Атаки для переброса.
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          {fateAttackDice.map(die => {
                            const selected = selectedFateIds.includes(die.id);
                            const meta = DIE_META[die.type];
                            return (
                              <button
                                key={die.id}
                                type="button"
                                onClick={() =>
                                  setSelectedFateIds(
                                    selected
                                      ? selectedFateIds.filter(id => id !== die.id)
                                      : [...selectedFateIds, die.id],
                                  )
                                }
                                style={{
                                  padding: '5px 7px',
                                  borderRadius: 6,
                                  border: selected
                                    ? '2px solid #c9a227'
                                    : '1px solid #55708a',
                                  background: selected ? '#5a4a1f' : '#33506d',
                                  color: '#fff',
                                  cursor: 'pointer',
                                  fontSize: 12,
                                }}
                              >
                                {selected ? '✓ ' : ''}
                                {meta.glyph} {FACE_LABEL[die.face]}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          disabled={selectedFateIds.length === 0}
                          onClick={() => {
                            const ids = selectedFateIds;
                            setSelectedFateIds([]);
                            discardEquipment(fateOwner.id, 'fate_cards', {
                              fateDieIds: ids,
                            });
                          }}
                          style={{
                            padding: '7px 9px',
                            borderRadius: 6,
                            border: 'none',
                            background: '#8a6a3a',
                            color: '#fff',
                            cursor:
                              selectedFateIds.length === 0
                                ? 'not-allowed'
                                : 'pointer',
                            opacity: selectedFateIds.length === 0 ? 0.5 : 1,
                            fontSize: 13,
                          }}
                        >
                          Сбросить «Карты Судьбы» и перебросить выбранные (
                          {selectedFateIds.length})
                        </button>
                      </div>
                    )}
                    {agilityPhase && (
                      <div style={{ fontSize: 12, opacity: 0.9 }}>
                        {agilityBudget > 0
                          ? `Успехов Ловкости: ${agilityBudget}. Отметьте кубики для одного переброса, затем посмотрите результат и решите, тратить ли следующий успех.`
                          : 'Успехов Ловкости нет — переброс недоступен.'}
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                          {selectableRerollDice.map(die => {
                            const selected = selectedRerollIds.includes(die.id);
                            const meta = DIE_META[die.type];
                            return (
                              <button
                                key={die.id}
                                type="button"
                                onClick={() => toggleRerollDie(die.id, agilityBudget)}
                                disabled={!selected && selectedRerollIds.length >= agilityBudget}
                                style={{
                                  padding: '7px 9px',
                                  borderRadius: 6,
                                  border: selected ? '2px solid #c9a227' : '1px solid #4b647d',
                                  background: selected ? '#4a5a2f' : meta.color,
                                  color: die.type === 'defense' ? '#101820' : '#fff',
                                  cursor:
                                    !selected && selectedRerollIds.length >= agilityBudget
                                      ? 'not-allowed'
                                      : 'pointer',
                                  opacity:
                                    !selected && selectedRerollIds.length >= agilityBudget
                                      ? 0.55
                                      : 1,
                                  fontSize: 12,
                                }}
                              >
                                {meta.glyph} {FACE_LABEL[die.face]}
                              </button>
                            );
                          })}
                        </div>
                        {selectedRerollIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedRerollIds([])}
                            style={{
                              marginTop: 6,
                              padding: '4px 8px',
                              borderRadius: 5,
                              border: '1px solid #55708a',
                              background: '#3a4a5d',
                              color: '#fff',
                              cursor: 'pointer',
                              fontSize: 11,
                            }}
                          >
                            Сбросить выбор
                          </button>
                        )}
                      </div>
                    )}
                    {crystalPhase && (
                      <div style={{ fontSize: 12, opacity: 0.9 }}>
                        {crystalBudget > 0
                          ? `Можно потратить до ${crystalBudget} Кристалл(ов) Эфира. Отметьте кубики для переброса.`
                          : 'Кристалл Эфира для этого броска недоступен или уже использован.'}
                        {selectableRerollDice.length > 0 && (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                            {selectableRerollDice.map(die => {
                              const meta = DIE_META[die.type];
                              const selected = selectedRerollIds.includes(die.id);
                              return (
                                <button
                                  key={die.id}
                                  type="button"
                                  onClick={() => toggleRerollDie(die.id, crystalBudget)}
                                  disabled={
                                    !selected &&
                                    selectedRerollIds.length >= crystalBudget
                                  }
                                  style={{
                                    padding: '7px 9px',
                                    borderRadius: 6,
                                    border: selected
                                      ? '2px solid #c9a227'
                                      : '1px solid #4b647d',
                                    background: selected ? '#4a5a2f' : meta.color,
                                    color: die.type === 'defense' ? '#101820' : '#fff',
                                    cursor:
                                      !selected &&
                                      selectedRerollIds.length >= crystalBudget
                                        ? 'not-allowed'
                                        : 'pointer',
                                    opacity:
                                      !selected &&
                                      selectedRerollIds.length >= crystalBudget
                                        ? 0.55
                                        : 1,
                                    fontSize: 12,
                                  }}
                                >
                                  {meta.glyph} {FACE_LABEL[die.face]}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    {abilityPhase && abilityBudget > 0 && (
                      <div style={{ fontSize: 12, opacity: 0.9 }}>
                        Перебросы за способности/эффекты: {abilityBudget}. Отметьте
                        кубики или продолжите без переброса.
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                          {abilitySelectableDice.map(die => {
                            const meta = DIE_META[die.type];
                            const selected = selectedRerollIds.includes(die.id);
                            return (
                              <button
                                key={die.id}
                                type="button"
                                onClick={() => toggleRerollDie(die.id, abilityBudget)}
                                disabled={
                                  !selected &&
                                  selectedRerollIds.length >= abilityBudget
                                }
                                style={{
                                  padding: '7px 9px',
                                  borderRadius: 6,
                                  border: selected
                                    ? '2px solid #c9a227'
                                    : '1px solid #4b647d',
                                  background: selected ? '#4a5a2f' : meta.color,
                                  color: die.type === 'defense' ? '#101820' : '#fff',
                                  cursor:
                                    !selected &&
                                    selectedRerollIds.length >= abilityBudget
                                      ? 'not-allowed'
                                      : 'pointer',
                                  opacity:
                                    !selected &&
                                    selectedRerollIds.length >= abilityBudget
                                      ? 0.55
                                      : 1,
                                  fontSize: 12,
                                }}
                              >
                                {meta.glyph} {FACE_LABEL[die.face]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {pendingAttackStage.phase === 'comparison' &&
                      pendingAttackStage.ctx.kind === 'melee' && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 6,
                            flexDirection: 'column',
                            fontSize: 13,
                          }}
                        >
                          <span>Критические Успехи Защиты:</span>
                          <button
                            type="button"
                            onClick={() => setDefenseCriticalStrategy('cancelCritical')}
                            style={{
                              ...phaseButtonStyle,
                              fontSize: 13,
                              padding: '7px',
                              background:
                                (pendingAttackStage.ctx.defenseCriticalStrategy ??
                                  'cancelCritical') === 'cancelCritical'
                                  ? '#3f6b4f'
                                  : '#3a4a5d',
                              color: '#fff',
                            }}
                          >
                            Отменять критическую атаку
                          </button>
                          <button
                            type="button"
                            onClick={() => setDefenseCriticalStrategy('counter')}
                            style={{
                              ...phaseButtonStyle,
                              fontSize: 13,
                              padding: '7px',
                              background:
                                pendingAttackStage.ctx.defenseCriticalStrategy ===
                                'counter'
                                  ? '#8a4a4a'
                                  : '#3a4a5d',
                              color: '#fff',
                            }}
                          >
                            Наносить ответный урон
                          </button>
                        </div>
                      )}
                    {pendingAttackStage.phase === 'comparison' &&
                      sealCandidates.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 6,
                            flexDirection: 'column',
                            fontSize: 13,
                          }}
                        >
                          <span>Печать Запретного Имени:</span>
                          {sealCandidates.map(seal => (
                            <button
                              key={seal.id}
                              type="button"
                              onClick={() => chooseSealSacrifice(seal.id)}
                              style={{
                                ...phaseButtonStyle,
                                fontSize: 13,
                                padding: '7px',
                                background:
                                  pendingAttackStage.sealSacrificeId === seal.id
                                    ? '#5a4a2a'
                                    : '#3a4a5d',
                                color: '#fff',
                              }}
                            >
                              Пожертвовать «{seal.name}»
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => chooseSealSacrifice(null)}
                            style={{
                              ...phaseButtonStyle,
                              fontSize: 13,
                              padding: '7px',
                              background:
                                pendingAttackStage.sealSacrificeId === null
                                  ? '#3f6b4f'
                                  : '#3a4a5d',
                              color: '#fff',
                            }}
                          >
                            Не жертвовать Печать
                          </button>
                        </div>
                      )}
                    {crystalPhase && crystalBudget > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const ids = selectedRerollIds;
                          setSelectedRerollIds([]);
                          spendEtherCrystalReroll(ids);
                        }}
                        disabled={selectedRerollIds.length === 0}
                        style={{
                          ...phaseButtonStyle,
                          fontSize: 15,
                          padding: '10px',
                          background: '#6b5bb5',
                          opacity: selectedRerollIds.length === 0 ? 0.5 : 1,
                          cursor:
                            selectedRerollIds.length === 0 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Перебросить выбранные ({selectedRerollIds.length} за{' '}
                        {selectedRerollIds.length} эфира)
                      </button>
                    )}
                    {agilityPhase ? (
                      <button
                        type="button"
                        onClick={() => {
                          const ids = selectedRerollIds;
                          setSelectedRerollIds([]);
                          rerollStagedAgility(ids);
                        }}
                        disabled={selectedRerollIds.length === 0}
                        style={{
                          ...phaseButtonStyle,
                          fontSize: 15,
                          padding: '10px',
                          opacity: selectedRerollIds.length === 0 ? 0.5 : 1,
                          cursor:
                            selectedRerollIds.length === 0 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Перебросить выбранные ({selectedRerollIds.length}/{agilityBudget})
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const ids = selectedRerollIds;
                          setSelectedRerollIds([]);
                          continueAttack(
                            false,
                            undefined,
                            abilityPhase ? ids : undefined,
                          );
                        }}
                        style={{ ...phaseButtonStyle, fontSize: 15, padding: '10px' }}
                      >
                        {abilityPhase && selectedRerollIds.length > 0
                          ? `Перебросить выбранные (${selectedRerollIds.length}/${abilityBudget})`
                          : stage?.action ?? 'Продолжить'}
                      </button>
                    )}
                    {(pendingAttackStage.phase === 'attackAgility' ||
                      pendingAttackStage.phase === 'defenseAgility') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRerollIds([]);
                          continueAttack(true);
                        }}
                        style={{
                          ...phaseButtonStyle,
                          fontSize: 14,
                          padding: '8px',
                          background: '#3a4a5d',
                          color: '#fff',
                        }}
                      >
                        Завершить Ловкость
                      </button>
                    )}
                  </div>
                );
              })()}
              <div style={{ marginTop: 8, fontSize: 14 }}>
                Урон по цели: <b>{pendingAttack.result.damageToDefender}</b>
                {pendingAttack.result.damageToAttacker > 0 && (
                  <> · ответный урон: <b>{pendingAttack.result.damageToAttacker}</b></>
                )}
                {pendingAttack.result.mustEvade && ' · цель обязана была уклоняться'}
              </div>
            </div>
          )}

        </div>

        <div
          style={{
            display: compact && drawer !== 'right' ? 'none' : 'flex',
            flexDirection: 'column',
            gap: 10,
            width: 320,
            flexShrink: 0,
            minHeight: 0,
            height: '100%',
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            paddingRight: 2,
            ...(compact ? drawerStyle : {}),
          }}
        >
          <div style={{ fontSize: 11, opacity: 0.65, textAlign: 'right', lineHeight: 1.35 }}>
            💾 {lastSavedAt ? `Сохранено ${formatSaveTime(lastSavedAt)}` : 'Автосохранение включено'}
          </div>

          {renderPhaseControls()}

          {pendingFreeAttackPlan && (
            <div style={{ ...panelStyle, border: '2px solid #b8593e' }}>
              <div style={{ fontSize: 13, opacity: 0.75 }}>
                {pendingFreeAttackPlan.kind === 'panic'
                  ? 'Шаг 4 · Паника'
                  : pendingFreeAttackPlan.kind === 'ethereal'
                    ? 'Эфирные Явления'
                    : 'Шаг 6 · Свободные Атаки'}
              </div>
              <div style={{ marginTop: 6, fontSize: 14, lineHeight: 1.4 }}>
                {playerTitle(pendingFreeAttackPlan.player)} решает, какие Свободные
                Атаки объявить. Отказ по каждому случаю.
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  marginTop: 8,
                }}
              >
                {pendingFreeAttackPlan.opportunities
                  .slice()
                  .sort((a, b) => {
                    const order =
                      pendingFreeAttackPlan.order ??
                      pendingFreeAttackPlan.opportunities.map(item => item.key);
                    return (
                      order.indexOf(a.key) - order.indexOf(b.key)
                    );
                  })
                  .map(item => {
                  const allow =
                    pendingFreeAttackPlan.decisions[item.key] !== false;
                  const selectedTile =
                    pendingFreeAttackPlan.tileChoices?.[item.key] ??
                    item.tiles?.[0]?.id;
                  return (
                    <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => setFreeAttackDecision(item.key, !allow)}
                        style={{
                          padding: '7px 8px',
                          borderRadius: 6,
                          border: allow
                            ? '1px solid #b06a4a'
                            : '1px solid #4b647d',
                          background: allow ? '#5a3a32' : '#2f3f50',
                          color: '#fff',
                          cursor: 'pointer',
                          fontSize: 12,
                          textAlign: 'left',
                        }}
                      >
                        {allow ? '⚔️ Атаковать' : '⛔ Отказаться'}: «
                        {item.attackerName}» → «{item.targetName}»{' '}
                        <span style={{ opacity: 0.7 }}>({item.reason})</span>
                      </button>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', paddingLeft: 8 }}>
                        <button
                          type="button"
                          onClick={() => moveFreeAttackInOrder(item.key, -1)}
                          style={{ padding: '2px 6px', fontSize: 11 }}
                          title="Выше в порядке"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveFreeAttackInOrder(item.key, 1)}
                          style={{ padding: '2px 6px', fontSize: 11 }}
                          title="Ниже в порядке"
                        >
                          ↓
                        </button>
                        <span style={{ fontSize: 10, opacity: 0.6 }}>порядок</span>
                      </div>
                      {allow && (item.tiles?.length ?? 0) > 1 && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', paddingLeft: 8 }}>
                          {item.tiles.map(tile => (
                            <button
                              key={tile.id}
                              type="button"
                              onClick={() => setFreeAttackTile(item.key, tile.id)}
                              style={{
                                padding: '4px 6px',
                                borderRadius: 5,
                                border:
                                  selectedTile === tile.id
                                    ? '2px solid #c9a227'
                                    : '1px solid #55708a',
                                background:
                                  selectedTile === tile.id ? '#4a5a2f' : '#2f4560',
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 11,
                              }}
                            >
                              {tile.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 8,
                  fontSize: 12,
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(pendingFreeAttackPlan.defenderEvasion)}
                  onChange={event =>
                    setFreeAttackEvasion(event.target.checked)
                  }
                />
                Защищающийся от Свободных Атак уклоняется
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                <button
                  type="button"
                  onClick={() => resolveFreeAttackPlan('all')}
                  style={{
                    flex: 1,
                    minWidth: 130,
                    padding: '9px',
                    borderRadius: 6,
                    border: '1px solid #b06a4a',
                    background: '#7a3f2f',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  Провести все
                </button>
                <button
                  type="button"
                  onClick={() => resolveFreeAttackPlan('none')}
                  style={{
                    flex: 1,
                    minWidth: 130,
                    padding: '9px',
                    borderRadius: 6,
                    border: '1px solid #4b647d',
                    background: '#34465a',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  Отказаться от всех
                </button>
              </div>
              <button
                type="button"
                onClick={() => resolveFreeAttackPlan()}
                style={{
                  width: '100%',
                  marginTop: 6,
                  padding: '9px',
                  borderRadius: 6,
                  border: '1px solid #55708a',
                  background: '#3f6b4f',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                Применить выбор
              </button>
            </div>
          )}

          <div style={{ ...panelStyle, border: '1px solid #3f5a6a' }}>
            <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 6 }}>
              Урон по союзному Пленнику
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['player1', 'player2'] as const).map(player => {
                const decline =
                  prisonerGuardPolicy?.[player] === 'decline';
                return (
                  <button
                    key={`prisoner-${player}`}
                    type="button"
                    onClick={() =>
                      setPrisonerGuardPolicy(
                        player,
                        decline ? 'auto' : 'decline',
                      )
                    }
                    style={{
                      padding: '5px 7px',
                      borderRadius: 6,
                      border: '1px solid #55708a',
                      background: decline ? '#5a4a4a' : '#33506d',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: 11,
                    }}
                  >
                    {playerTitle(player)}: {decline ? 'на Пленника' : 'на защитника'}
                  </button>
                );
              })}
            </div>
          </div>

          {pendingDisplacement && (
            <div style={{ ...panelStyle, border: '1px solid #b08a3e' }}>
              <div style={{ fontSize: 13, opacity: 0.75 }}>Шаг 11 · Смещение</div>
              <div style={{ marginTop: 6, fontSize: 14 }}>
                «
                {units.find(unit => unit.id === pendingDisplacement.targetId)?.name ??
                  'Цель'}
                » смещается на {pendingDisplacement.distance}{' '}
                {pendingDisplacement.candidates.length === 1 ? 'Гекс' : 'Гекса/Гексона'}.
              </div>
              {pendingDisplacement.phase === 'choice' ? (
                <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={attemptDisplacementEvasion}
                    style={{
                      padding: '7px 9px',
                      borderRadius: 6,
                      border: '1px solid #55708a',
                      background: '#33506d',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                  >
                    Уклониться и выбрать Гекс
                  </button>
                  <button
                    type="button"
                    onClick={acceptDisplacement}
                    style={{
                      padding: '7px 9px',
                      borderRadius: 6,
                      border: '1px solid #55708a',
                      background: '#3a4a5d',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                  >
                    Принять смещение
                  </button>
                </div>
              ) : (
                <div style={{ marginTop: 6, fontSize: 13, opacity: 0.8 }}>
                  Уклонение успешно: выберите подсвеченный Гекс на поле.
                  Свободные Атаки при Смещении не провоцируются.
                </div>
              )}
            </div>
          )}

          {/* Шаг 6: цель атаки — карточка, состояние и заявление Встречных Атак */}
          {pendingTargetId && selectedTarget && (
            <div style={{ ...panelStyle, border: '1px solid #c9a227', maxHeight: '80vh', overflowY: 'auto' }}>
              <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 6 }}>
                Шаг 6 · Цель атаки
              </div>
              <UnitBattleCard key={selectedTarget.id} unit={selectedTarget} maxWidth={220} />
              <div style={{ marginTop: 10 }}>
                {renderUnitStateInfo(selectedTarget)}
              </div>
              {!targetConfirmed && (
                <div style={{ fontSize: 14, opacity: 0.85, marginTop: 8 }}>
                  Цель Ближней Атаки: <b>«{selectedTarget.name}»</b>. Цель можно изменить, кликнув
                  другую миниатюру. Для начала атаки подтвердите цель.
                </div>
              )}
              {!targetConfirmed &&
                multiLimit > 0 &&
                secondaryCandidates.multi.length > 0 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: 6,
                      background: '#203244',
                      border: '1px solid #55708a',
                    }}
                  >
                    <div style={{ fontSize: 13, opacity: 0.9, marginBottom: 7 }}>
                      Мультиатака: выберите до {multiLimit}{' '}
                      {multiLimit === 1 ? 'дополнительной цели' : 'дополнительных целей'}.
                      Уже выбрано: {selectedMultiTargetIds.length}/{multiLimit}.
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {secondaryCandidates.multi.map(unit => {
                        const selected = selectedMultiTargetSet.has(unit.id);
                        return (
                          <button
                            key={unit.id}
                            type="button"
                            disabled={
                              !selected &&
                              selectedMultiTargetIds.length >= multiLimit
                            }
                            onClick={() => toggleMultiTarget(unit.id)}
                            style={{
                              padding: '6px 8px',
                              borderRadius: 6,
                              border: selected
                                ? '2px solid #c9a227'
                                : '1px solid #55708a',
                              background: selected ? '#5a4a1f' : '#33506d',
                              color: '#fff',
                              cursor: 'pointer',
                              fontSize: 13,
                            }}
                          >
                            {selected ? '✓ ' : ''}
                            «{unit.name}» ({unit.hp}/{unit.maxHp})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              {targetConfirmed && (
                <>
                  {targetCounterOptions.length === 0 ? (
                    <div style={{ fontSize: 14, opacity: 0.8, marginTop: 8 }}>
                      Встречную Атаку заявить некому.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                      {targetCounterOptions.map(option => (
                        <div key={option.unitId} style={{ fontSize: 14 }}>
                          <div style={{ opacity: 0.9, marginBottom: 4 }}>«{option.name}»:</div>
                          {pendingCounterIds.has(option.unitId) ? (
                            <div style={{ color: '#c9a227' }}>Встречная Атака заявлена</div>
                          ) : (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {option.tiles.map(tile => (
                                <button
                                  key={tile.id}
                                  type="button"
                                  onClick={() =>
                                    declareReaction(option.unitId, 'counterAttack', tile.id)
                                  }
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: 6,
                                    border: '1px solid #55708a',
                                    background: '#33506d',
                                    color: '#fff',
                                    cursor: 'pointer',
                                    fontSize: 13,
                                  }}
                                >
                                  {tile.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {pendingCounterIds.size > 0 && (
                    <div style={{ marginTop: 10, fontSize: 13 }}>
                      <div style={{ opacity: 0.85, marginBottom: 5 }}>
                        Ответ атакующего на Встречные Атаки:
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setCounterDefenseChoice('defend')}
                          style={{
                            padding: '6px 8px',
                            borderRadius: 6,
                            border: '1px solid #55708a',
                            background:
                              (activation?.counterDefenseChoice ?? 'defend') ===
                              'defend'
                                ? '#3f6b4f'
                                : '#3a4a5d',
                            color: '#fff',
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          Защита
                        </button>
                        <button
                          type="button"
                          onClick={() => setCounterDefenseChoice('evasion')}
                          style={{
                            padding: '6px 8px',
                            borderRadius: 6,
                            border: '1px solid #55708a',
                            background:
                              activation?.counterDefenseChoice === 'evasion'
                                ? '#8a4a4a'
                                : '#3a4a5d',
                            color: '#fff',
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          Уклонение
                        </button>
                      </div>
                    </div>
                  )}
                  {(selectedAttackTile?.push ||
                    (selectedTarget &&
                      /ЧАЗЗ|АБГОРР/i.test(selectedTarget.name))) && (
                    <div style={{ marginTop: 10, fontSize: 12 }}>
                      {selectedAttackTile?.push && (
                        <div style={{ marginBottom: 6 }}>
                          <div style={{ opacity: 0.85, marginBottom: 4 }}>
                            Свободная Атака от Толчка:
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => setPushFreeAttackChoice('allow')}
                              style={{
                                padding: '6px 8px',
                                borderRadius: 6,
                                border: '1px solid #55708a',
                                background:
                                  (activation?.pushFreeAttackChoice ??
                                    'allow') === 'allow'
                                    ? '#3f6b4f'
                                    : '#3a4a5d',
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 12,
                              }}
                            >
                              Проводить
                            </button>
                            <button
                              type="button"
                              onClick={() => setPushFreeAttackChoice('decline')}
                              style={{
                                padding: '6px 8px',
                                borderRadius: 6,
                                border: '1px solid #55708a',
                                background:
                                  activation?.pushFreeAttackChoice === 'decline'
                                    ? '#8a4a4a'
                                    : '#3a4a5d',
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 12,
                              }}
                            >
                              Отказ
                            </button>
                          </div>
                        </div>
                      )}
                      {selectedTarget &&
                        /ЧАЗЗ|АБГОРР/i.test(selectedTarget.name) && (
                          <div>
                            <div style={{ opacity: 0.85, marginBottom: 4 }}>
                              Защитник союзника:
                            </div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setProtectorFreeAttackChoice('allow')
                                }
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: 6,
                                  border: '1px solid #55708a',
                                  background:
                                    (activation?.protectorFreeAttackChoice ??
                                      'allow') === 'allow'
                                      ? '#3f6b4f'
                                      : '#3a4a5d',
                                  color: '#fff',
                                  cursor: 'pointer',
                                  fontSize: 12,
                                }}
                              >
                                Атаковать
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setProtectorFreeAttackChoice('decline')
                                }
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: 6,
                                  border: '1px solid #55708a',
                                  background:
                                    activation?.protectorFreeAttackChoice ===
                                    'decline'
                                      ? '#8a4a4a'
                                      : '#3a4a5d',
                                  color: '#fff',
                                  cursor: 'pointer',
                                  fontSize: 12,
                                }}
                              >
                                Отказ
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                  {targetReactionChoices.length > 0 ? (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 5 }}>
                        Реакция цели:
                      </div>
                      {targetReactionChoices.map(choice => (
                        <div key={choice.unitId} style={{ marginBottom: 7 }}>
                          <div style={{ fontSize: 13, opacity: 0.9, marginBottom: 4 }}>
                            «{choice.name}» · {playerTitle(choice.player)}:
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {choice.tiles.map(tile => (
                              <button
                                key={`${choice.unitId}-${tile.id}`}
                                type="button"
                                onClick={() =>
                                  declareReaction(choice.unitId, 'action', tile.id)
                                }
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: 6,
                                  border: '1px solid #6f8ab0',
                                  background: '#2f4560',
                                  color: '#fff',
                                  cursor: 'pointer',
                                  fontSize: 13,
                                }}
                                title={tile.description}
                              >
                                {tile.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, opacity: 0.7, marginTop: 8 }}>
                      Других Реакций нет.
                    </div>
                  )}
                </>
              )}
              {targetConfirmed && secondaryTargets.length > 0 && (
                <div
                  style={{
                    marginTop: 12,
                    padding: 10,
                    borderRadius: 6,
                    background: '#1f2d3d',
                    border: '1px solid #55708a',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 13, opacity: 0.85 }}>
                    Вторичные цели определяются до броска. Для каждой человеческой
                    цели можно заранее выбрать способ Защиты и Реакцию.
                  </div>
                  {secondaryPlanTarget && (() => {
                    const unit = secondaryPlanTarget;
                    const defenderIsBot =
                      controllers[unit.player]?.kind === 'bot';
                    const plan = secondaryDefense[unit.id] ?? 'defend';
                    const reactions = reactionChoices.filter(
                      choice => choice.unitId === unit.id,
                    );
                    return (
                      <div
                        key={unit.id}
                        style={{
                          padding: 8,
                          borderRadius: 5,
                          background: '#26384a',
                          border: '1px solid #3a5068',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            fontWeight: 'bold',
                          }}
                        >
                          <span>
                            Цель {secondaryStepIndex + 1}/{secondaryTargets.length}: «
                            {unit.name}» · {playerTitle(unit.player)}
                          </span>
                          <span style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              disabled={secondaryStepIndex === 0}
                              onClick={() =>
                                setSecondaryStep(Math.max(0, secondaryStepIndex - 1))
                              }
                              style={{ padding: '2px 7px', borderRadius: 4, cursor: 'pointer' }}
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              disabled={
                                secondaryStepIndex >= secondaryTargets.length - 1
                              }
                              onClick={() =>
                                setSecondaryStep(
                                  Math.min(
                                    secondaryTargets.length - 1,
                                    secondaryStepIndex + 1,
                                  ),
                                )
                              }
                              style={{ padding: '2px 7px', borderRadius: 4, cursor: 'pointer' }}
                            >
                              →
                            </button>
                          </span>
                        </div>
                        {defenderIsBot ? (
                          <div style={{ fontSize: 12, opacity: 0.7 }}>
                            Способ Защиты выберет бот.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
                            {(['defend', 'evasion'] as const).map(choice => (
                              <button
                                key={choice}
                                type="button"
                                onClick={() =>
                                  setSecondaryDefense(current => ({
                                    ...current,
                                    [unit.id]: choice,
                                  }))
                                }
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: 4,
                                  fontSize: 12,
                                  cursor: 'pointer',
                                  border:
                                    plan === choice
                                      ? '1px solid #c9a227'
                                      : '1px solid #55708a',
                                  background:
                                    plan === choice ? '#4a5a2f' : '#33506d',
                                  color: '#fff',
                                }}
                              >
                                {choice === 'defend' ? 'Защита' : 'Уклонение'}
                              </button>
                            ))}
                          </div>
                        )}
                        {!defenderIsBot && reactions.length > 0 && (
                          <div
                            style={{
                              display: 'flex',
                              gap: 5,
                              flexWrap: 'wrap',
                              marginTop: 5,
                            }}
                          >
                            {reactions.flatMap(choice =>
                              choice.tiles.map(tile => (
                                <button
                                  key={`${choice.unitId}-${tile.id}`}
                                  type="button"
                                  onClick={() =>
                                    declareReaction(
                                      choice.unitId,
                                      'action',
                                      tile.id,
                                    )
                                  }
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: 4,
                                    fontSize: 12,
                                    cursor: 'pointer',
                                    border: '1px solid #6f8ab0',
                                    background: '#2f4560',
                                    color: '#fff',
                                  }}
                                  title={tile.description}
                                >
                                  {tile.name}
                                </button>
                              )),
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
              <div
                style={{
                  marginTop: 10,
                  padding: '7px 9px',
                  borderRadius: 6,
                  background: '#1f2d3d',
                  fontSize: 12,
                  opacity: 0.85,
                }}
              >
                Подтверждение цели и Защита — в нижней панели атаки.
              </div>
            </div>
          )}

          <EtherealCopyAttackPanel />
          <ExternalDamagePanel />
          <AgentObserverPanel />
          <MulLinkPanel />
          <OfficerActivationPanel />
          <AbilityChoicePanel />
          <FaithChoicePanel />
          <SealCancellationPanel />
          <EquipmentChoicePanel />
          <PotionPanel />
          <LifeConduitPanel />
          <DeathConduitPanel />
          <SmokeChargePanel />
          <ForetellPanel />
          <SpoilagePanel />
          <FeastPanel />
          <TakeItemPanel />
          <RampageCancelPanel />
          <BellyEmptyingPanel />
          <FlankEntryPanel />
          <SurfacePanel />
          <StrikeShadowPanel />
          <DeathSavePanel />
          <InvestigateWhirlwindPanel />
          <EtherealPanel />

          {/* Инициатива */}
          {setupStage === 'complete' && initiativeRolls.length > 0 && (
            <div style={{ ...panelStyle, fontSize: 14 }}>
              <b>Бросок инициативы</b>
              {initiativeRolls.map(roll => (
                <div key={roll.player} style={{ opacity: 0.85 }}>
                  {playerTitle(roll.player)}: {roll.successes} успехов, {roll.criticals} критов
                </div>
              ))}
            </div>
          )}

          <ActionRollPanel />
          <PortalPanel />

          {pendingStep11 && (
            <div
              style={{
                ...panelStyle,
                border: '2px solid #c9a227',
                background: '#3a3421',
              }}
            >
              <h3 style={{ marginTop: 0, fontSize: 18 }}>Шаг 11: окно смерти</h3>
              <div style={{ fontSize: 14, marginBottom: 8 }}>
                Урон уже применён. Погибающие миниатюры:{' '}
                {pendingStep11.dyingIds
                  .map(id => units.find(unit => unit.id === id)?.name ?? id)
                  .join(', ')}
                . Разыграйте Карты Богов «в момент смерти» или завершите Шаг 11.
              </div>
              <button
                type="button"
                onClick={finishStep11}
                style={{ ...phaseButtonStyle, fontSize: 15, padding: '10px' }}
              >
                Обработать смерти и завершить Шаг 11
              </button>
            </div>
          )}
        </div>
      </div>

      <ScenarioRolePanel />
      <HunterMarkPanel />

      {/* Карты Богов — нижняя часть экрана, на всю ширину */}
      <GodHandPanel />

      {!humanCanAct && agentPrompt && !matchFinished && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 940,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            paddingTop: 90,
            background: 'rgba(5, 9, 14, 0.18)',
            cursor: 'wait',
          }}
          title="Сейчас ходит бот"
        >
          <div
            style={{
              padding: '8px 16px',
              borderRadius: 999,
              border: '1px solid #55708a',
              background: 'rgba(34, 50, 68, 0.96)',
              fontSize: 14,
              fontWeight: 'bold',
              pointerEvents: 'none',
            }}
          >
            Ходит бот: {playerTitle(agentPrompt.player)}
          </div>
        </div>
      )}

      {/* Плавающая панель кнопок над Картами Богов. Во время боя её
          заменяет кнопка журнала внутри боевой панели. */}
      {!combatPanelOpen && (
      <div
        style={{
          position: 'fixed',
          right: 346,
          bottom: 'calc(24vh + 16px)',
          zIndex: 950,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          alignItems: 'flex-end',
        }}
      >
        <button
          type="button"
          onClick={() => {
            setLegendOpen(open => !open);
            setLogOpen(false);
          }}
          title="Легенда обозначений"
          style={{
            padding: '9px 14px',
            borderRadius: 10,
            border: '1px solid #55708a',
            background: '#2a3a4d',
            color: '#fff',
            fontSize: 13,
            cursor: 'pointer',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
          }}
        >
          🗺️ Легенда
        </button>
        <button
          type="button"
          onClick={() => {
            setLogOpen(open => !open);
            setLegendOpen(false);
          }}
          title="Журнал партии"
          style={{
            padding: '10px 16px',
            borderRadius: 10,
            border: '1px solid #55708a',
            background: '#2a3a4d',
            color: '#fff',
            fontSize: 14,
            cursor: 'pointer',
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
          }}
        >
          📜 Журнал партии{logs.length > 0 ? ` · ${logs.length}` : ''}
        </button>
        {matchFinished && (
          <button
            type="button"
            onClick={() => {
              setReviewOpen(true);
              setLogOpen(false);
              setLegendOpen(false);
            }}
            title="Пост-игровой разбор и экспорт отчёта"
            style={{
              padding: '10px 16px',
              borderRadius: 10,
              border: '1px solid #8a6a3a',
              background: '#3a2f1f',
              color: '#f5e6b8',
              fontSize: 14,
              fontWeight: 'bold',
              cursor: 'pointer',
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
          >
            📊 Разбор партии
          </button>
        )}
      </div>
      )}

      {legendOpen && (
        <div
          style={{
            position: 'fixed',
            right: 20,
            bottom: 'calc(30vh + 106px)',
            zIndex: 960,
            width: 'min(360px, calc(100vw - 40px))',
            maxHeight: '55vh',
            overflowY: 'auto',
            padding: 14,
            background: '#2a3a4d',
            border: '1px solid #55708a',
            borderRadius: 10,
            boxShadow: '0 12px 34px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 17 }}>Легенда обозначений</h3>
            <button
              type="button"
              onClick={() => setLegendOpen(false)}
              aria-label="Закрыть легенду"
              style={{
                width: 28,
                height: 28,
                border: 'none',
                borderRadius: 6,
                background: '#3a4a5d',
                color: '#fff',
                fontSize: 16,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              ×
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
            <div>{SCENARIO_MARKER_ICON.portable} {SCENARIO_MARKER_LABEL.portable} — несёт миниатюра</div>
            <div>{SCENARIO_MARKER_ICON.bound} {SCENARIO_MARKER_LABEL.bound} — снимается по условию</div>
            <div>{SCENARIO_MARKER_ICON.prisoner} {SCENARIO_MARKER_LABEL.prisoner}</div>
            <div>{SCENARIO_MARKER_ICON.common} {SCENARIO_MARKER_LABEL.common} — открывается по сценарию</div>
            <div>Эфирный Вихрь — число в центре: запас Эфира</div>
            <div>Цветной кружок у Вихря — Приверженность: 🟡 Торгвар · 🔴 Отраакс · 🟢 Роуна · ⚫ Ноктиис</div>
            <div>Красная стрелка — сторона «Успех + Успех»</div>
            <div>◆ золотой ромб — Маркер Времени</div>
            <div>Серый пунктир вокруг миниатюры — уже активирована</div>
            <div>Синяя подсветка Гексов — миниатюры Игрока 1, красная — Игрока 2</div>
          </div>
        </div>
      )}

      {logOpen && (
        <div
          style={{
            position: 'fixed',
            top: 80,
            right: 20,
            bottom: 'calc(30vh + 106px)',
            zIndex: 960,
            width: 'min(480px, calc(100vw - 40px))',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            padding: 14,
            background: '#2a3a4d',
            border: '1px solid #55708a',
            borderRadius: 10,
            boxShadow: '0 12px 34px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 17 }}>
              Журнал партии
              {battleJournal.entries.length > 0
                ? ` · ${battleJournal.entries.length}`
                : ''}
              {battleJournal.events.length > 0
                ? ` · событий ${battleJournal.events.length}`
                : ''}
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setLogOpen(false)}
                aria-label="Закрыть журнал"
                style={{
                  width: 28,
                  height: 28,
                  border: 'none',
                  borderRadius: 6,
                  background: '#3a4a5d',
                  color: '#fff',
                  fontSize: 16,
                  lineHeight: 1,
                  cursor: 'pointer',
                }}
              >
                ×
              </button>
            </div>
          </div>
          <div style={{ fontSize: 12, opacity: 0.72, marginBottom: 6 }}>
            {logSaveStatus}
          </div>
          <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 6 }}>
            Порядок: старые записи сверху → новые снизу.
          </div>
          {battleJournal.entries.length > logs.length && (
            <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 6 }}>
              В окне — последние {logs.length} записей; полный лог сохраняется
              на сервере при завершении партии.
            </div>
          )}
          <div
            ref={logScrollRef}
            style={{ overflowY: 'auto', fontSize: 14, display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            {logs.slice().reverse().map(entry => (
              <div key={entry.id} style={{ borderBottom: '1px solid #3a4a5d', paddingBottom: 4 }}>
                {entry.step && (
                  <span
                    style={{
                      display: 'inline-block',
                      marginRight: 6,
                      padding: '1px 6px',
                      borderRadius: 4,
                      background: '#3a5a80',
                      fontSize: 12,
                    }}
                  >
                    {entry.step}
                  </span>
                )}
                <span style={{ opacity: 0.9 }}>{entry.text}</span>
              </div>
            ))}
            {logs.length === 0 && <div style={{ opacity: 0.6 }}>Журнал пуст</div>}
          </div>
        </div>
      )}

      {scenarioOpen && (
        <div
          role="presentation"
          onClick={() => setScenarioOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            background: 'rgba(6, 12, 20, 0.78)',
            overflowY: 'auto',
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Сценарий ${scenarioInfo.number}: ${scenarioInfo.name}`}
            onClick={event => event.stopPropagation()}
            style={{
              width: 'min(560px, calc(100vw - 40px))',
              padding: 18,
              borderRadius: 12,
              border: '1px solid #55708a',
              background: '#1a2634',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.6)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 12,
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 20 }}>
                Сценарий {scenarioInfo.number}: {scenarioInfo.name}
              </h3>
              <button
                type="button"
                onClick={() => setScenarioOpen(false)}
                aria-label="Закрыть информацию о сценарии"
                style={{
                  width: 30,
                  height: 30,
                  border: 'none',
                  borderRadius: 6,
                  background: '#3a4a5d',
                  color: '#fff',
                  fontSize: 17,
                  lineHeight: 1,
                  cursor: 'pointer',
                }}
              >
                ×
              </button>
            </div>
            <div style={{ fontSize: 14, opacity: 0.8, marginBottom: 6 }}>
              Условия победы:
            </div>
            <ul
              style={{
                margin: '0 0 14px 0',
                paddingLeft: 20,
                fontSize: 14,
                lineHeight: 1.5,
                opacity: 0.9,
              }}
            >
              {scenarioInfo.conditions.map(condition => (
                <li key={condition}>{condition}</li>
              ))}
            </ul>
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                padding: '10px 12px',
                borderRadius: 8,
                background: '#24384d',
                fontSize: 15,
              }}
            >
              <span>
                Игрок 1: <b>{currentScore.player1}</b> ПО
              </span>
              <span>
                Игрок 2: <b>{currentScore.player2}</b> ПО
              </span>
            </div>
            <div style={{ marginTop: 10, fontSize: 11, opacity: 0.65 }}>
              💾 {lastSavedAt ? `Сохранено ${formatSaveTime(lastSavedAt)}` : 'Автосохранение включено'}
            </div>
          </div>
        </div>
      )}

      {reviewOpen && (
        <BattleReviewPanel
          journal={battleJournal}
          onClose={() => setReviewOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
