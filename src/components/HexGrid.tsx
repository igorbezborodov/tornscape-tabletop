import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { ARTIFACT_NAME, attackForecastFor, attackForecastForTarget, autoMovePathFor, canSeeInState, movePathOptionsFor, pendingLinkedDeploymentIds, hugeMustDeploy, reservePlacementOptions, useGameStore } from '../store/gameStore';
import { MachineArcs } from './MachineArcs';
import { machineFrontAngle } from '../lib/technique';
import { hasAbility } from '../lib/abilities';
import { promptFor } from '../agent/prompts';
import { deploymentPlacements } from '../agent/legal';
import { useAgentConfigStore } from '../agent/configStore';
import { HEX_SIZE, HEXSON_DIRS, areaHexesForLevel, hexesOfHexson, hexKey, hexPath, hexToPixel, hexsonOf, getHexsonOutlinePaths, getInscribedCircleForHexes } from '../lib/hex';
import {
  footprintAt,
  isHexsonMover,
  minHexDistanceBetween,
  orientationCount,
  regionAttackHexesForOrientation,
  regionAttackOrientation,
  unitFootprint,
} from '../lib/footprint';
import { actionById } from '../lib/actions';
import { zoneHexKeys } from '../lib/setup';
import { deathFogHexKeysFor, deathFogRadiusForTurn } from '../lib/deathFog';
import { hexChoiceKey } from '../lib/hexChoice';
import { formatDicePoolDetailed } from '../lib/actionPresentation';
import { MINI_STATUS_IMAGE, STATE_MARKER_IMAGE } from '../lib/statusIcons';
import {
  SCENARIO_MARKER_ICON,
  SCENARIO_MARKER_LABEL,
  STATE_MARKER_ICON,
  DAMAGE_TYPE_LABEL,
  DOMAIN_LABEL,
  isCoverTerrain,
  isHazardTerrain,
  type DomainSlug,
  type HexCoord,
  type PlayerId,
  type TerrainData,
  type TerrainType,
  type Unit,
} from '../types/game';

type ViewBox = { x: number; y: number; w: number; h: number };

const BORDER_BACKDROP = '#0a1220';
const BORDER_COLOR = '#88bbee';
/** Поле повёрнуто на -40°, иконки и подписи возвращаем в вертикаль. */
const ICON_COUNTER_ROTATION = 40;

/** Камни Древних: на поле — своя картинка на весь Гекс, у носителя — её уменьшенная копия. */
const STONE_ARTIFACT_IMAGE: Record<string, string> = {
  stoneTorgvar: '/scenario/stone-torgvar.png',
  stoneOtraaks: '/scenario/stone-otraaks.png',
  stoneRouna: '/scenario/stone-rouna.png',
  stoneNoktiis: '/scenario/stone-noktiis.png',
};

const STONE_ARTIFACT_NAME: Record<string, string> = {
  stoneTorgvar: 'Камень Торгвара',
  stoneOtraaks: 'Камень Отраакса',
  stoneRouna: 'Камень Роуны',
  stoneNoktiis: 'Камень Ноктиис',
};

const MIN_ZOOM = 0.7;
const MAX_ZOOM = 8;
const INITIAL_ZOOM = 2;

// Все размеры элементов привязаны к размеру гекса, поэтому поле масштабируется целиком
const GRID_STROKE = HEX_SIZE * 0.022;
const HEX_INSET = HEX_SIZE * 0.017;
const BORDER_BACKDROP_WIDTH = HEX_SIZE * 0.18;
const BORDER_WIDTH = HEX_SIZE * 0.06;
const UNIT_RADIUS = HEX_SIZE * 0.62;
const UNIT_NAME_FONT = HEX_SIZE * 0.28;
const UNIT_HP_FONT = HEX_SIZE * 0.22;

/** PNG-подложки видов Опасного Ландшафта из правил. */
const HAZARD_IMAGES: Partial<Record<TerrainType, string>> = {
  flame: '/terrain/flame.png',
  swamp: '/terrain/swamp.png',
  quicksand: '/terrain/quicksand.png',
};

/** Точные размеры Гексона (7 pointy-top гексов) для PNG-подложек. */
const HEXSON_IMAGE_WIDTH = 3 * Math.sqrt(3) * HEX_SIZE;
const HEXSON_IMAGE_HEIGHT = 5 * HEX_SIZE;
const MARKER_FONT = HEX_SIZE * 0.45;

/** Цвета Приверженности — как жетоны Веры на карточках миниатюр. */
const DOMAIN_COLOR: Record<DomainSlug, string> = {
  torgvar: '#c9a227',
  otraaks: '#c0392b',
  rouna: '#4a9a55',
  noktiis: '#7a6a9a',
};

/** Подсветка занятых Гексов — по цвету игрока, как жетоны сторон. */
const PLAYER_FOOTPRINT_COLOR: Record<PlayerId, string> = {
  player1: '#4d8fd6',
  player2: '#d95757',
};

// Зум относительно точки (px, py) в координатах viewBox
const zoomAbout = (view: ViewBox, baseW: number, px: number, py: number, factor: number): ViewBox => {
  const minW = baseW / MAX_ZOOM;
  const maxW = baseW / MIN_ZOOM;
  const nextW = Math.min(maxW, Math.max(minW, view.w / factor));
  const ratio = nextW / view.w;
  const nextH = view.h * ratio;

  return {
    x: px - (px - view.x) * ratio,
    y: py - (py - view.y) * ratio,
    w: nextW,
    h: nextH,
  };
};

// Не даём утащить поле за пределы экрана: центр вида остаётся внутри поля
const clampPan = (view: ViewBox, base: ViewBox): ViewBox => {
  const cx = Math.min(base.x + base.w, Math.max(base.x, view.x + view.w / 2));
  const cy = Math.min(base.y + base.h, Math.max(base.y, view.y + view.h / 2));
  return { ...view, x: cx - view.w / 2, y: cy - view.h / 2 };
};

const buttonStyle: CSSProperties = {
  width: 40,
  height: 40,
  fontSize: 20,
  fontWeight: 'bold',
  color: '#dbeafe',
  background: 'rgba(42, 58, 77, 0.92)',
  border: '1px solid #4a6a8a',
  borderRadius: 8,
  cursor: 'pointer',
  lineHeight: 1,
};

const HexGrid = () => {
  const gameState = useGameStore();
  const {
    scenario,
    grid,
    hexsonCenters,
    terrain,
    units,
    whirlwinds,
    poisonClouds,
    smokeCharges,
    scenarioMarkers,
    baneOfEvil,
    turn,
    activeUnitId,
    activation,
    lastMove,
    phase,
    whirlwindMovement,
    reachable,
    currentPlayer,
    setupStage,
    deploymentZones,
    deployingPlayer,
    placeReturnedUnit,
    placeGhostGateUnit,
    selectionStack,
    selectSelectionOption,
    openSelection,
    closeSelection,
    chooseGodHex,
    chooseEtherealOption,
    chooseInvestigateWhirlwind,
    pendingTakeItem,
    pendingAbilityChoice,
    resolveAbilityChoice,
    pendingDisplacement,
    pendingFreeAttackPlan,
    pendingSurface,
    resolveSurfacePlacement,
    pendingBellyEmptying,
    resolveBellyEmptying,
    pendingSmokeCharge,
    resolveSmokeCharge,
    resolveDisplacement,
    chooseEquipmentChoice,
    selectTakeItemTarget,
    deployUnit,
    deployToReserve,
    deployToFlank,
    placeFlankUnit,
    deployToAmbush,
    placeAmbushUnit,
    finishDeployment,
    rotateUnit,
    activateFromReserve,
    skipReserveDeployment,
    beginActivation,
    moveActiveUnit,
    selectAttackTarget,
    selectWhirlwindForMovement,
  } = gameState;

  const deathFogRadius =
    scenario === 'embraceOfDeath' ? deathFogRadiusForTurn(turn) : 0;
  const deathFogHexKeys = useMemo(
    () =>
      deathFogRadius > 0
        ? deathFogHexKeysFor(
            grid,
            deploymentZones,
            deathFogRadius,
            hexsonCenters,
          )
        : new Set<string>(),
    [deathFogRadius, deploymentZones, grid, hexsonCenters],
  );

  const [selectedDeployId, setSelectedDeployId] = useState<string | null>(null);
  const [pendingMovePath, setPendingMovePath] = useState<HexCoord[]>([]);
  const [moveAnimation, setMoveAnimation] = useState<{
    unitId: string;
    path: HexCoord[];
    progress: number;
  } | null>(null);
  const moveAnimationRef = useRef<{ unitId: string; path: HexCoord[] } | null>(null);
  const moveFrameRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    },
    [],
  );
  const moveAnimationPoint = useMemo(() => {
    if (!moveAnimation || moveAnimation.path.length < 2) return null;
    const segments = moveAnimation.path.length - 1;
    const scaled = Math.min(
      segments,
      Math.max(0, moveAnimation.progress * segments),
    );
    const segment = Math.min(segments - 1, Math.max(0, Math.floor(scaled)));
    const local = Math.min(1, Math.max(0, scaled - segment));
    const fromHex = moveAnimation.path[segment];
    const toHex = moveAnimation.path[segment + 1];
    if (
      !fromHex ||
      !toHex ||
      !Number.isFinite(fromHex.q) ||
      !Number.isFinite(fromHex.r) ||
      !Number.isFinite(toHex.q) ||
      !Number.isFinite(toHex.r)
    ) {
      return null;
    }
    const from = hexToPixel(fromHex);
    const to = hexToPixel(toHex);
    return {
      x: from.x + (to.x - from.x) * local,
      y: from.y + (to.y - from.y) * local,
    };
  }, [moveAnimation]);

  const skipStoreMoveAnimationRef = useRef(false);
  const lastStoreMoveIdRef = useRef<string | null>(
    lastMove?.animationId ?? null,
  );

  const playStoredMoveAnimation = (unitId: string, path: HexCoord[]) => {
    if (
      path.length < 2 ||
      path.some(
        hex => !hex || !Number.isFinite(hex.q) || !Number.isFinite(hex.r),
      )
    ) {
      return;
    }
    if (moveFrameRef.current !== null) {
      cancelAnimationFrame(moveFrameRef.current);
    }
    moveAnimationRef.current = { unitId, path };
    const duration = Math.min(1000, Math.max(240, (path.length - 1) * 140));
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(
        1,
        Math.max(0, (now - startedAt) / duration),
      );
      setMoveAnimation({ unitId, path, progress });
      if (progress < 1) {
        moveFrameRef.current = requestAnimationFrame(tick);
        return;
      }
      moveFrameRef.current = null;
      moveAnimationRef.current = null;
      setMoveAnimation(null);
    };
    moveFrameRef.current = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    if (!lastMove?.animationId || !lastMove.path || lastMove.path.length < 2) {
      return;
    }
    if (lastMove.animationId === lastStoreMoveIdRef.current) return;
    lastStoreMoveIdRef.current = lastMove.animationId;
    if (skipStoreMoveAnimationRef.current) {
      skipStoreMoveAnimationRef.current = false;
      return;
    }
    playStoredMoveAnimation(lastMove.unitId, lastMove.path);
  }, [lastMove]);

  const pendingMoveAnchor =
    pendingMovePath.length > 0
      ? pendingMovePath[pendingMovePath.length - 1]!
      : null;

  const displacementTarget = pendingDisplacement
    ? units.find(unit => unit.id === pendingDisplacement.targetId)
    : undefined;
  const displacementAnchorByHex = useMemo(() => {
    const map = new Map<string, HexCoord>();
    if (!pendingDisplacement || !displacementTarget) return map;
    for (const candidate of pendingDisplacement.candidates) {
      const footprint = footprintAt(
        displacementTarget,
        candidate,
        hexsonCenters,
        displacementTarget.orientation ?? 0,
      );
      for (const hex of footprint.hexes) map.set(hexKey(hex), candidate);
    }
    return map;
  }, [displacementTarget, hexsonCenters, pendingDisplacement]);
  const displacementOptionKeys = useMemo(
    () =>
      pendingDisplacement?.phase === 'hex'
        ? new Set(displacementAnchorByHex.keys())
        : new Set<string>(),
    [displacementAnchorByHex, pendingDisplacement?.phase],
  );

  const [pendingReturnHex, setPendingReturnHex] = useState<HexCoord | null>(null);
  const [pendingGodHexChoice, setPendingGodHexChoice] = useState<HexCoord | null>(null);
  const [pendingGodWhirlwindId, setPendingGodWhirlwindId] = useState<string | null>(null);
  const [pendingGhostGateHex, setPendingGhostGateHex] = useState<HexCoord | null>(null);

  const isDeployment = setupStage === 'deployment';

  /** Миниатюры текущего выставляющегося игрока, ещё не попавшие на поле. */
  const pendingDeploy = useMemo(() => {
    if (!isDeployment || !deployingPlayer) return [];
    // Пока ждут спутники выставленного Лидера, показываем только их:
    // остальная армия выставляется после связки.
    const linkedPending = pendingLinkedDeploymentIds(units, deployingPlayer);
    return units.filter(
      item =>
        item.player === deployingPlayer &&
        !item.isItem &&
        item.compositeRole !== 'tail' &&
        !item.deployed &&
        !item.reserve &&
        !item.ambushReady &&
        (linkedPending.size === 0 || linkedPending.has(item.id)) &&
        (item.linkRole !== 'member' ||
          Boolean(
            units.find(
              leader =>
                leader.linkGroupId === item.linkGroupId &&
                leader.linkRole === 'leader' &&
                leader.deployed,
            ),
          )),
    );
  }, [isDeployment, deployingPlayer, units]);

  // Если выбранная миниатюра ушла из очереди, берём первую доступную.
  const activeDeployId =
    selectedDeployId && pendingDeploy.some(item => item.id === selectedDeployId)
      ? selectedDeployId
      : pendingDeploy[0]?.id ?? null;
  const activeDeployUnit = pendingDeploy.find(item => item.id === activeDeployId);
  const deployRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'deployHex'),
    [selectionStack],
  );
  const reserveRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'reserveHex'),
    [selectionStack],
  );
  const reserveUnitId = reserveRequest?.payload?.unitId as string | undefined;
  const reserveUnit = reserveUnitId
    ? units.find(item => item.id === reserveUnitId)
    : undefined;
  const selectedDeployHex = deployRequest?.selectedId
    ? (() => {
        const [q, r] = deployRequest.selectedId.split(',').map(Number);
        return { q, r };
      })()
    : null;
  const zoneOptionsFor = useCallback(
    (unit: Unit) => {
      // Берём только реально допустимые места: свободные от миниатюр,
      // укрытий и вне поля. Иначе окно предлагает занятые Гексы,
      // подтверждение молча не срабатывает, а бот перебирает невалидные
      // варианты и расстановка зависает.
      const orientation = unit.orientation ?? 0;
      const seen = new Set<string>();
      const options: HexCoord[] = [];
      for (const placement of deploymentPlacements(gameState, unit)) {
        if (placement.orientation !== orientation) continue;
        const key = hexKey(placement.hex);
        if (seen.has(key)) continue;
        seen.add(key);
        options.push(placement.hex);
      }

      if (unit.linkRole === 'member') {
        const leader = units.find(
          item =>
            item.linkGroupId === unit.linkGroupId &&
            item.linkRole === 'leader' &&
            item.deployed,
        );
        if (!leader) return [];
        const leaderFootprint = footprintAt(
          leader,
          leader.position,
          hexsonCenters,
          leader.orientation,
        );
        return options.filter(anchor => {
          const footprint = footprintAt(
            unit,
            anchor,
            hexsonCenters,
            unit.orientation,
          );
          return minHexDistanceBetween(footprint, leaderFootprint) <= 1;
        });
      }

      return options;
    },
    [gameState, hexsonCenters, units],
  );

  useEffect(() => {
    if (!isDeployment || !activeDeployUnit) {
      if (deployRequest) closeSelection();
      return;
    }
    if (deployRequest?.payload?.unitId === activeDeployUnit.id) return;
    if (deployRequest) closeSelection();
    const options = zoneOptionsFor(activeDeployUnit);
    if (options.length === 0) return;
    openSelection({
      kind: 'hex',
      title: `Расстановка: «${activeDeployUnit.name}»`,
      required: true,
      options: options.map(hex => ({
        id: hexKey(hex),
        label: `${hex.q},${hex.r}`,
      })),
      payload: { purpose: 'deployHex', unitId: activeDeployUnit.id },
    });
  }, [
    activeDeployUnit,
    closeSelection,
    deployRequest,
    isDeployment,
    openSelection,
    zoneOptionsFor,
  ]);

  const returnRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'returnHex'),
    [selectionStack],
  );
  const returnUnitId = returnRequest?.payload?.unitId as string | undefined;
  const returnUnit = returnUnitId
    ? units.find(item => item.id === returnUnitId)
    : undefined;
  const returnOptions = useMemo(
    () =>
      (returnRequest?.options ?? []).map(option => {
        const [q, r] = option.id.split(',').map(Number);
        return { q, r };
      }),
    [returnRequest],
  );
  const ghostGateRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'ghostGateHex'),
    [selectionStack],
  );
  const ghostGateOptions = useMemo(
    () =>
      (ghostGateRequest?.options ?? []).map(option => {
        const [q, r] = option.id.split(',').map(Number);
        return { q, r };
      }),
    [ghostGateRequest],
  );
  const ghostGateOptionKeys = useMemo(
    () => new Set(ghostGateOptions.map(hexKey)),
    [ghostGateOptions],
  );

  useEffect(() => {
    setPendingReturnHex(null);
  }, [returnRequest?.id]);

  useEffect(() => {
    setPendingGhostGateHex(null);
  }, [ghostGateRequest?.id]);

  const returnZoneKeys = useMemo(
    () => new Set(returnOptions.map(hexKey)),
    [returnOptions],
  );

  const hexRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'godHex'),
    [selectionStack],
  );
  const hexKind = hexRequest?.payload?.hexKind as string | undefined;
  const hexOptions = useMemo(
    () =>
      (hexRequest?.options ?? [])
        .filter(option => !option.id.startsWith('whirlwind:'))
        .map(option => {
          const [q, r] = option.id.split(',').map(Number);
          return { q, r };
        }),
    [hexRequest],
  );

  const whirlwindOptions = useMemo(
    () =>
      (hexRequest?.options ?? [])
        .filter(option => option.id.startsWith('whirlwind:'))
        .flatMap(option => {
          const id = option.id.slice('whirlwind:'.length);
          const whirlwind = whirlwinds.find(item => item.id === id);
          return whirlwind ? [{ id, position: whirlwind.position }] : [];
        }),
    [hexRequest, whirlwinds],
  );

  const whirlwindOptionByHex = useMemo(() => {
    const map = new Map<string, string>();
    for (const option of whirlwindOptions) {
      // Вихрь занимает весь Гексон: клик по любому его Гексу должен
      // выбирать Вихрь, а не пустую клетку или ландшафт под ним.
      for (const hex of hexesOfHexson(option.position)) {
        map.set(hexKey(hex), option.id);
      }
    }
    return map;
  }, [whirlwindOptions]);

  useEffect(() => {
    setPendingGodHexChoice(null);
    setPendingGodWhirlwindId(null);
  }, [hexRequest?.id]);

  const takeItemCandidatesByHex = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const candidate of pendingTakeItem?.candidates ?? []) {
      const key = hexKey(candidate.hex);
      map.set(key, [...(map.get(key) ?? []), candidate.id]);
    }
    return map;
  }, [pendingTakeItem]);

  const selectedTakeItemHex = useMemo(() => {
    const selected = pendingTakeItem?.candidates.find(
      candidate => candidate.id === pendingTakeItem.selectedId,
    );
    return selected ? hexKey(selected.hex) : null;
  }, [pendingTakeItem]);

  const abilityHexOptionByHex = useMemo(() => {
    const map = new Map<string, string>();
    for (const option of pendingAbilityChoice?.options ?? []) {
      const key = hexChoiceKey(option.id);
      if (key) map.set(key, option.id);
    }
    return map;
  }, [pendingAbilityChoice]);
  const abilityHexKeys = useMemo(
    () => new Set(abilityHexOptionByHex.keys()),
    [abilityHexOptionByHex],
  );

  const godHexKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!hexRequest) return keys;
    const terrainChoice =
      hexKind === 'rift' || hexKind === 'decay' || hexKind === 'teleport';
    for (const option of hexOptions) {
      keys.add(
        terrainChoice
          ? hexKey(option)
          : hexKey(hexsonOf(option, hexsonCenters)),
      );
    }
    for (const option of whirlwindOptions) {
      for (const hex of hexesOfHexson(option.position)) {
        keys.add(hexKey(hex));
      }
    }
    return keys;
  }, [hexKind, hexOptions, hexRequest, hexsonCenters, whirlwindOptions]);

  const pendingGodHexKey = pendingGodHexChoice
    ? hexKey(pendingGodHexChoice)
    : null;
  const hasTerrainAtPendingHex = Boolean(
    pendingGodHexKey &&
      hexRequest?.options.some(option => option.id === pendingGodHexKey),
  );
  const hasWhirlwindAtPendingHex = Boolean(
    pendingGodHexKey && whirlwindOptionByHex.has(pendingGodHexKey),
  );

  const etherealHexRequest = useMemo(() => {
    // Подсвечиваем только реально активный выбор: если окно перекрыто
    // другим обязательным окном, клики по полю всё равно заблокированы.
    const request = selectionStack[selectionStack.length - 1];
    return request?.payload?.purpose === 'ethereal' && request.kind === 'hex'
      ? request
      : undefined;
  }, [selectionStack]);
  const etherealHexOptionByHex = useMemo(() => {
    const map = new Map<string, string>();
    const sourceId =
      typeof etherealHexRequest?.payload?.unitId === 'string'
        ? etherealHexRequest.payload.unitId
        : null;
    const source = sourceId
      ? units.find(unit => unit.id === sourceId)
      : undefined;
    const hexsonSpawn =
      etherealHexRequest?.payload?.stage === 'etherealCopySpawn' &&
      Boolean(source && isHexsonMover(source.size));
    for (const option of etherealHexRequest?.options ?? []) {
      if (option.id.startsWith('whirlwind:')) {
        const id = option.id.slice('whirlwind:'.length);
        const whirlwind = whirlwinds.find(item => item.id === id);
        if (!whirlwind) continue;
        for (const hex of hexesOfHexson(whirlwind.position)) {
          map.set(hexKey(hex), option.id);
        }
        continue;
      }
      const [qPart, rPart] = option.id.split(',');
      const q = Number(qPart);
      const r = Number(rPart);
      if (!Number.isFinite(q) || !Number.isFinite(r)) continue;
      const anchor = { q, r };
      const keys = hexsonSpawn
        ? hexesOfHexson(anchor).map(hexKey)
        : [hexKey(anchor)];
      for (const key of keys) map.set(key, option.id);
    }
    return map;
  }, [etherealHexRequest, units, whirlwinds]);
  const etherealHexKeys = useMemo(
    () => new Set(etherealHexOptionByHex.keys()),
    [etherealHexOptionByHex],
  );

  const investigateWhirlwindRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(
          request => request.payload?.purpose === 'investigateWhirlwind',
        ),
    [selectionStack],
  );
  const investigateWhirlwindByHex = useMemo(() => {
    const candidates = new Set(
      investigateWhirlwindRequest?.options.map(option => option.id) ?? [],
    );
    const map = new Map<string, string>();
    for (const whirlwind of whirlwinds) {
      if (!candidates.has(whirlwind.id)) continue;
      for (const hex of hexesOfHexson(whirlwind.position)) {
        map.set(hexKey(hex), whirlwind.id);
      }
    }
    return map;
  }, [investigateWhirlwindRequest, whirlwinds]);

  const flankHexRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(
          request =>
            request.payload?.purpose === 'flankEntry' &&
            request.kind === 'hex',
        ),
    [selectionStack],
  );
  const flankHexKeys = useMemo(
    () => new Set(flankHexRequest?.options.map(option => option.id) ?? []),
    [flankHexRequest],
  );
  const ambushHexRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(
          request =>
            request.payload?.purpose === 'ambushEntry' &&
            request.kind === 'hex',
        ),
    [selectionStack],
  );
  const ambushHexKeys = useMemo(
    () => new Set(ambushHexRequest?.options.map(option => option.id) ?? []),
    [ambushHexRequest],
  );

  const surfaceOptionKeys = useMemo(
    () => new Set(pendingSurface?.options.map(hexKey) ?? []),
    [pendingSurface],
  );
  const bellyOptionKeys = useMemo(
    () => new Set(pendingBellyEmptying?.options.map(hexKey) ?? []),
    [pendingBellyEmptying],
  );

  const equipmentChoiceRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(
          request =>
            request.payload?.purpose === 'equipmentChoice' &&
            request.kind === 'option',
        ),
    [selectionStack],
  );
  const equipmentHexOptionByHex = useMemo(() => {
    const map = new Map<string, string>();
    if (!equipmentChoiceRequest) return map;
    const kind = String(equipmentChoiceRequest.payload?.kind ?? '');
    for (const option of equipmentChoiceRequest.options) {
      if (kind === 'stasisPendant') {
        const whirlwind = whirlwinds.find(item => item.id === option.id);
        if (!whirlwind) continue;
        for (const hex of hexesOfHexson(whirlwind.position)) {
          map.set(hexKey(hex), option.id);
        }
        continue;
      }
      if (kind === 'wildForce' && /^-?\d+,-?\d+$/.test(option.id)) {
        const [q, r] = option.id.split(',').map(Number);
        const anchor = { q, r };
        const cell = terrain.get(option.id);
        const elementHexes =
          cell && (cell.type === 'ruins' || cell.type === 'etherCrystals')
            ? hexesOfHexson(hexsonOf(anchor, hexsonCenters)).filter(
                hex => terrain.get(hexKey(hex))?.type === cell.type,
              )
            : [anchor];
        for (const hex of elementHexes) map.set(hexKey(hex), option.id);
      }
    }
    return map;
  }, [equipmentChoiceRequest, hexsonCenters, terrain, whirlwinds]);
  const equipmentHexKeys = useMemo(
    () => new Set(equipmentHexOptionByHex.keys()),
    [equipmentHexOptionByHex],
  );
  const smokeChargeCenterByHex = useMemo(() => {
    const map = new Map<string, HexCoord>();
    for (const candidate of pendingSmokeCharge?.candidateHexes ?? []) {
      const center = hexsonOf(candidate, hexsonCenters);
      for (const hex of hexesOfHexson(center)) map.set(hexKey(hex), center);
    }
    return map;
  }, [hexsonCenters, pendingSmokeCharge]);
  const smokeChargeKeys = useMemo(
    () => new Set(smokeChargeCenterByHex.keys()),
    [smokeChargeCenterByHex],
  );

  useEffect(() => {
    setPendingMovePath([]);
  }, [activation?.unitId, activation?.selectedActionId]);

  /** Резерв игрока, чья сейчас Активация: вводится в игру с −1 Маркером Времени. */
  const reserveUnits = useMemo(
    () =>
      phase === 'activation' && setupStage === 'complete' && !activeUnitId
        ? units.filter(
            item =>
              item.reserve &&
              !item.dead &&
              item.hp > 0 &&
              !item.activated &&
              item.player === currentPlayer &&
              (item.linkRole !== 'member' ||
                !units.some(
                  leader =>
                    leader.linkGroupId === item.linkGroupId &&
                    leader.linkRole === 'leader' &&
                    leader.hp > 0 &&
                    !leader.dead,
                )),
          )
        : [],
    [phase, setupStage, activeUnitId, currentPlayer, units],
  );

  const airborneUnits = useMemo(
    () =>
      phase === 'activation' && setupStage === 'complete' && !activeUnitId
        ? units.filter(
            item =>
              item.airborne &&
              !item.dead &&
              item.hp > 0 &&
              !item.activated &&
              item.player === currentPlayer,
          )
        : [],
    [phase, setupStage, activeUnitId, currentPlayer, units],
  );

  /** Миниатюры под землёй не видны на поле, поэтому выбираются панелью. */
  const undergroundUnits = useMemo(
    () =>
      phase === 'activation' && setupStage === 'complete' && !activeUnitId
        ? units.filter(
            item =>
              item.underground &&
              !item.dead &&
              item.hp > 0 &&
              !item.activated &&
              item.player === currentPlayer &&
              !item.isItem,
          )
        : [],
    [phase, setupStage, activeUnitId, currentPlayer, units],
  );

  /** Гексы зон расстановки: подсвечиваются до завершения Шага 3. */
  const zoneOwnerByHex = useMemo(() => {
    const map = new Map<string, Unit['player'] | null>();
    if (setupStage === 'complete') return map;
    for (const zone of deploymentZones) {
      for (const key of zoneHexKeys(zone)) map.set(key, zone.player);
    }
    return map;
  }, [deploymentZones, setupStage]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const [inspectedUnitId, setInspectedUnitId] = useState<string | null>(null);
  const attackForecast = useMemo(() => attackForecastFor(gameState), [gameState]);
  const targetPreviewForecast = useMemo(() => {
    if (!hoveredUnitId || !activation?.selectedActionId) return null;
    if (hoveredUnitId === activation.unitId) return attackForecast;
    if (!activation.targetIds.includes(hoveredUnitId)) return null;
    return attackForecastForTarget(gameState, hoveredUnitId);
  }, [activation, attackForecast, gameState, hoveredUnitId]);

  const unitsByHex = useMemo(() => {
    const m = new Map<string, Unit>();
    // Не выставленные миниатюры (Шаг 3) и Резерв на поле не показываются.
    for (const u of units) {
      if (u.hp <= 0 || !u.deployed || u.underground) continue;
      for (const hex of unitFootprint(u, hexsonCenters).hexes) m.set(hexKey(hex), u);
    }
    return m;
  }, [units, hexsonCenters]);

  /** Цвета Гексов, занятых миниатюрами: цвет игрока. */
  const unitFootprintTints = useMemo(() => {
    const m = new Map<string, string>();
    for (const unit of units) {
      if (unit.hp <= 0 || !unit.deployed || unit.underground) {
        continue;
      }
      const color = PLAYER_FOOTPRINT_COLOR[unit.player];
      for (const hex of unitFootprint(unit, hexsonCenters).hexes) {
        m.set(hexKey(hex), color);
      }
    }
    return m;
  }, [units, hexsonCenters]);

  /** Клик по любому Гексу следа ведёт к якорю выбранного перемещения. */
  const reachableAnchorByHex = useMemo(() => {
    const m = new Map<string, HexCoord>();
    const active = units.find(unit => unit.id === activation?.unitId);
    if (!active || reachable.length === 0) return m;
    for (const anchor of reachable) {
      const footprint = footprintAt(active, anchor, hexsonCenters);
      for (const hex of footprint.hexes) m.set(hexKey(hex), footprint.anchor);
    }
    return m;
  }, [activation?.unitId, hexsonCenters, reachable, units]);

  const reachableSet = useMemo(
    () => new Set(reachableAnchorByHex.keys()),
    [reachableAnchorByHex],
  );

  const pendingFootprintKeys = useMemo(() => {
    const keys = new Set<string>();
    const active = units.find(unit => unit.id === activation?.unitId);
    if (active && pendingMoveAnchor) {
      for (const hex of footprintAt(active, pendingMoveAnchor, hexsonCenters).hexes) {
        keys.add(hexKey(hex));
      }
    }
    if (activeDeployUnit && selectedDeployHex) {
      for (const hex of footprintAt(activeDeployUnit, selectedDeployHex, hexsonCenters).hexes) {
        keys.add(hexKey(hex));
      }
    }
    if (returnUnit && pendingReturnHex) {
      for (const hex of footprintAt(returnUnit, pendingReturnHex, hexsonCenters).hexes) {
        keys.add(hexKey(hex));
      }
    }
    return keys;
  }, [
    activation?.unitId,
    activeDeployUnit,
    hexsonCenters,
    selectedDeployHex,
    pendingMoveAnchor,
    pendingReturnHex,
    returnUnit,
    units,
  ]);

  const activeMoveUnit = useMemo(
    () => units.find(unit => unit.id === activation?.unitId),
    [activation?.unitId, units],
  );

  // После загрузки маршрут хранится только выбранным Гексом в selectionStack:
  // локальный pendingMovePath пуст, поэтому кнопка «Пройти по маршруту»
  // не появлялась. Восстанавливаем кратчайший путь к сохранённой цели.
  const savedMoveSelection = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(
          request =>
            request.payload?.purpose === 'moveDestination' &&
            Boolean(request.selectedId),
        ),
    [selectionStack],
  );
  useEffect(() => {
    if (
      pendingMovePath.length > 0 ||
      !activation?.selectedActionId ||
      !activeMoveUnit ||
      !savedMoveSelection?.selectedId
    ) {
      return;
    }
    const [q, r] = savedMoveSelection.selectedId.split(',').map(Number);
    if (!Number.isFinite(q) || !Number.isFinite(r)) return;
    const path = autoMovePathFor(gameState, { q: q!, r: r! });
    if (path) setPendingMovePath(path);
  }, [
    activation?.selectedActionId,
    activeMoveUnit,
    gameState,
    pendingMovePath.length,
    savedMoveSelection,
  ]);

  /** Соседние якоря, доступные как следующий шаг ручного маршрута. */
  const movePathOptions = useMemo(
    () =>
      activation?.selectedActionId
        ? movePathOptionsFor(gameState, pendingMovePath)
        : [],
    [activation?.selectedActionId, gameState, pendingMovePath],
  );

  const movePathOptionAnchorByHex = useMemo(() => {
    const map = new Map<string, HexCoord>();
    if (!activeMoveUnit || movePathOptions.length === 0) return map;
    for (const anchor of movePathOptions) {
      const footprint = footprintAt(activeMoveUnit, anchor, hexsonCenters);
      for (const hex of footprint.hexes) map.set(hexKey(hex), footprint.anchor);
    }
    return map;
  }, [activeMoveUnit, hexsonCenters, movePathOptions]);

  const movePathOptionKeys = useMemo(
    () => new Set(movePathOptionAnchorByHex.keys()),
    [movePathOptionAnchorByHex],
  );

  const moveRouteAnchorByHex = useMemo(() => {
    const map = new Map<string, HexCoord>();
    if (!activeMoveUnit || pendingMovePath.length === 0) return map;
    for (const anchor of pendingMovePath) {
      const footprint = footprintAt(activeMoveUnit, anchor, hexsonCenters);
      for (const hex of footprint.hexes) map.set(hexKey(hex), anchor);
    }
    return map;
  }, [activeMoveUnit, hexsonCenters, pendingMovePath]);

  const moveRouteKeys = useMemo(
    () => new Set(moveRouteAnchorByHex.keys()),
    [moveRouteAnchorByHex],
  );

  const moveRoutePoints = useMemo(
    () =>
      pendingMovePath
        .map(hex => {
          const { x, y } = hexToPixel(hex);
          return `${x},${y}`;
        })
        .join(' '),
    [pendingMovePath],
  );

  const canConfirmMove =
    pendingMovePath.length > 1 &&
    Boolean(pendingMoveAnchor) &&
    reachableSet.has(hexKey(pendingMoveAnchor!));

  // Контуры гексонов: непрерывная внешняя граница цветка из 7 гексов
  const hexsonOutlines = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    const isInGrid = (h: HexCoord) => present.has(hexKey(h));

    const paths: string[] = [];
    hexsonCenters.forEach(centerKey => {
      const [q, r] = centerKey.split(',').map(Number);
      // Точный размер: у соседних гексонов общие рёбра, поэтому их границы
      // должны совпадать и давать одну общую линию по стыку
      paths.push(...getHexsonOutlinePaths({ q, r }, isInGrid, HEX_SIZE));
    });
    return paths;
  }, [grid, hexsonCenters]);
  // Один составной path на слой: меньше SVG-узлов без потери контуров.
  const hexsonOutlinePath = useMemo(
    () => hexsonOutlines.join(' '),
    [hexsonOutlines],
  );

  const hazardHexsons = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    const isInGrid = (h: HexCoord) => present.has(hexKey(h));
    const result: Array<{
      id: string;
      path: string;
      image: string;
      x: number;
      y: number;
    }> = [];
    let index = 0;
    hexsonCenters.forEach(centerKey => {
      const [q, r] = centerKey.split(',').map(Number);
      const center = { q, r };
      const cells = hexesOfHexson(center).filter(isInGrid);
      const type = cells
        .map(hex => terrain.get(hexKey(hex))?.type)
        .find(cellType => Boolean(cellType && HAZARD_IMAGES[cellType]));
      if (!type || !HAZARD_IMAGES[type]) return;
      const { x, y } = hexToPixel(center);
      result.push({
        id: `hazard-hexson-${index}`,
        path: getHexsonOutlinePaths(center, isInGrid, HEX_SIZE).join(' '),
        image: HAZARD_IMAGES[type]!,
        x,
        y,
      });
      index += 1;
    });
    return result;
  }, [grid, hexsonCenters, terrain]);

  const poisonCloudCells = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    return poisonClouds.flatMap(cloud =>
      hexesOfHexson(cloud.position)
        .filter(hex => present.has(hexKey(hex)))
        .map(hex => {
          const { x, y } = hexToPixel(hex);
          return {
            key: `${cloud.id}:${hexKey(hex)}`,
            x,
            y,
            level: cloud.level,
          };
        }),
    );
  }, [grid, poisonClouds]);

  const smokeChargeCells = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    return smokeCharges.flatMap(charge => {
      const center = hexsonOf(charge.position, hexsonCenters);
      return hexesOfHexson(center)
        .filter(hex => present.has(hexKey(hex)))
        .map(hex => {
          const { x, y } = hexToPixel(hex);
          return { key: `${charge.id}:${hexKey(hex)}`, x, y };
        });
    });
  }, [grid, hexsonCenters, smokeCharges]);

  const coverHexsons = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    const isInGrid = (h: HexCoord) => present.has(hexKey(h));
    const result: Array<{ id: string; path: string; x: number; y: number }> = [];
    let index = 0;
    hexsonCenters.forEach(centerKey => {
      const [q, r] = centerKey.split(',').map(Number);
      const center = { q, r };
      const cells = hexesOfHexson(center).filter(isInGrid);
      const isCover = cells.some(hex => {
        const type = terrain.get(hexKey(hex))?.type;
        return type === 'ruins' || type === 'etherCrystals';
      });
      if (!isCover) return;
      const { x, y } = hexToPixel(center);
      result.push({
        id: `cover-hexson-${index}`,
        path: getHexsonOutlinePaths(center, isInGrid, HEX_SIZE).join(' '),
        x,
        y,
      });
      index += 1;
    });
    return result;
  }, [grid, hexsonCenters, terrain]);

  const whirlwindHexsons = useMemo(() => {
    const present = new Set(grid.map(hexKey));
    const isInGrid = (h: HexCoord) => present.has(hexKey(h));
    return whirlwinds.map(whirlwind => {
      const { x, y } = hexToPixel(whirlwind.position);
      const orientation =
        (((whirlwind.orientation ?? 2) % HEXSON_DIRS.length) +
          HEXSON_DIRS.length) %
        HEXSON_DIRS.length;
      // Стрелка на плитке смотрит в угол Гексона — на стык трёх гексов,
      // а не в центр соседнего Гексона. Угол смещён на полшага (30°).
      const angle = 60 + orientation * 60;
      return {
        id: `whirlwind-hexson-${whirlwind.id}`,
        whirlwindId: whirlwind.id,
        path: getHexsonOutlinePaths(
          whirlwind.position,
          isInGrid,
          HEX_SIZE,
        ).join(' '),
        x,
        y,
        angle,
      };
    });
  }, [grid, whirlwinds]);

  // Базовый (вписанный в контейнер) вид поля и его центр для поворота
  const { baseView, centerX, centerY } = useMemo(() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const hw = HEX_SIZE * Math.sqrt(3) / 2;
    const hh = HEX_SIZE;

    grid.forEach(hex => {
      const { x, y } = hexToPixel(hex);
      minX = Math.min(minX, x - hw);
      maxX = Math.max(maxX, x + hw);
      minY = Math.min(minY, y - hh);
      maxY = Math.max(maxY, y + hh);
    });

    const pad = HEX_SIZE * 1.5;
    return {
      baseView: {
        x: minX - pad,
        y: minY - pad,
        w: maxX - minX + pad * 2,
        h: maxY - minY + pad * 2,
      },
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
    };
  }, [grid]);

  const defaultView = (): ViewBox => {
    const cx = baseView.x + baseView.w / 2;
    const cy = baseView.y + baseView.h / 2;
    return zoomAbout(baseView, baseView.w, cx, cy, INITIAL_ZOOM);
  };

  const [view, setView] = useState<ViewBox>(defaultView);

  // Сброс вида при изменении поля
  useEffect(() => {
    setView(defaultView());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseView]);

  // Зум колесом мыши относительно курсора
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const ctm = svg.getScreenCTM();
      if (!ctm) return;

      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const factor = Math.exp(-e.deltaY * 0.0015);
      setView(v => clampPan(zoomAbout(v, baseView.w, pt.x, pt.y, factor), baseView));
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [baseView]);

  const zoomAtCenter = (factor: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    const rect = svg.getBoundingClientRect();
    const pt = new DOMPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      .matrixTransform(ctm.inverse());
    setView(v => clampPan(zoomAbout(v, baseView.w, pt.x, pt.y, factor), baseView));
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;

    // Если после прошлого драга браузер не прислал click, флаг мог остаться
    // выставленным — снимаем его, чтобы не «съесть» текущий клик
    suppressClickRef.current = false;

    // Захват указателя ставим только при реальном перетаскивании, иначе он
    // перехватывает клик и выбор гекса перестаёт работать
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !svg) return;

    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
      drag.moved = true;
      setIsPanning(true);
      svg.setPointerCapture(e.pointerId);
    }
    if (!drag.moved) return;

    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    const inv = ctm.inverse();
    const prev = new DOMPoint(drag.lastX, drag.lastY).matrixTransform(inv);
    const cur = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv);
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;

    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    setView(v => clampPan({ ...v, x: v.x - dx, y: v.y - dy }, baseView));
  };

  const endDrag = (e: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (drag.moved) suppressClickRef.current = true;

    const svg = svgRef.current;
    if (svg?.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);

    dragRef.current = null;
    setIsPanning(false);
  };

  // Подсветка легальных целей текущего Действия Атаки.
  const attackTargetRequest = useMemo(
    () =>
      [...selectionStack]
        .reverse()
        .find(request => request.payload?.purpose === 'attackTarget'),
    [selectionStack],
  );
  const targetSet = useMemo(
    () =>
      new Set(
        attackTargetRequest
          ? attackTargetRequest.options.map(option => option.id)
          : (activation?.targetIds ?? []),
      ),
    [activation?.targetIds, attackTargetRequest],
  );
  const isAttackPending = targetSet.size > 0;

  // Регион Атаки по Региону: треугольник из трёх Гексов с центром в
  // выбранной цели. Подсвечиваем его, пока атака не разрешена.
  const regionAttackKeys = useMemo(() => {
    const selectedTargetId = activation?.selectedTargetId;
    if (!selectedTargetId || !activation?.selectedActionId) {
      return new Set<string>();
    }
    const attacker = units.find(unit => unit.id === activation.unitId);
    const primary = units.find(unit => unit.id === selectedTargetId);
    if (!attacker || !primary) return new Set<string>();
    const tile = actionById(
      attacker,
      activation.selectedActionId,
      terrain.get(hexKey(attacker.position)),
    );
    if (tile?.area !== 'region') return new Set<string>();
    const orientation =
      activation.regionOrientation ??
      regionAttackOrientation(primary, attacker, hexsonCenters);
    return new Set(
      regionAttackHexesForOrientation(primary, orientation, hexsonCenters).map(hexKey),
    );
  }, [
    activation?.selectedTargetId,
    activation?.selectedActionId,
    activation?.regionOrientation,
    activation?.unitId,
    units,
    terrain,
    hexsonCenters,
  ]);

  // Выбранный в меню Гексон Атаки по Площади: подсвечиваем его отдельно.
  const selectedAreaHexKeys = useMemo(() => {
    const selectedTargetId = activation?.selectedTargetId;
    if (!selectedTargetId || !activation?.selectedActionId) {
      return new Set<string>();
    }
    const attacker = units.find(unit => unit.id === activation.unitId);
    const primary = units.find(unit => unit.id === selectedTargetId);
    if (!attacker || !primary) return new Set<string>();
    const tile = actionById(
      attacker,
      activation.selectedActionId,
      terrain.get(hexKey(attacker.position)),
    );
    if (tile?.area !== 'area') return new Set<string>();
    const hexsons = unitFootprint(primary, hexsonCenters).hexsons;
    if (hexsons.length <= 1 && (tile.areaLevel ?? 1) < 2) {
      return new Set<string>();
    }
    const selected =
      activation.areaHexson ??
      hexsons.find(
        center =>
          center.q === primary.position.q &&
          center.r === primary.position.r,
      ) ??
      hexsons[0];
    return selected
      ? new Set(
          areaHexesForLevel(selected, tile.areaLevel).map(hexKey),
        )
      : new Set<string>();
  }, [
    activation?.areaHexson,
    activation?.selectedTargetId,
    activation?.selectedActionId,
    activation?.unitId,
    units,
    terrain,
    hexsonCenters,
  ]);

  // «Атака по Площади» по цели, занимающей несколько Гексонов: подсвечиваем
  // оба возможных Гексона до выбора.
  const areaAttackKeys = useMemo(() => {
    const selectedTargetId = activation?.selectedTargetId;
    if (!selectedTargetId || !activation?.selectedActionId) {
      return new Set<string>();
    }
    const attacker = units.find(unit => unit.id === activation.unitId);
    const primary = units.find(unit => unit.id === selectedTargetId);
    if (!attacker || !primary) return new Set<string>();
    const tile = actionById(
      attacker,
      activation.selectedActionId,
      terrain.get(hexKey(attacker.position)),
    );
    if (tile?.area !== 'area') return new Set<string>();
    const hexsons = unitFootprint(primary, hexsonCenters).hexsons;
    if (hexsons.length <= 1) return new Set<string>();
    return new Set(
      hexsons
        .flatMap(center => areaHexesForLevel(center, tile.areaLevel))
        .map(hexKey),
    );
  }, [
    activation?.selectedTargetId,
    activation?.selectedActionId,
    activation?.unitId,
    units,
    terrain,
    hexsonCenters,
  ]);

  const controllers = useAgentConfigStore(state => state.controllers);
  const agentPrompt = promptFor(gameState);
  const humanCanAct =
    !agentPrompt || controllers[agentPrompt.player]?.kind === 'human';

  const handleClick = (hex: HexCoord) => {
    if (!humanCanAct) return;
    if (moveAnimationRef.current) return;
    if (pendingFreeAttackPlan) return;
    const key = hexKey(hex);
    if (pendingAbilityChoice) {
      const optionId = abilityHexOptionByHex.get(key);
      if (optionId) resolveAbilityChoice(optionId);
      return;
    }
    // Обязательный выбор Гекса из Эфирного Явления — активное верхнее окно.
    // Обрабатываем его раньше запросов прошлых действий: иначе оставшийся
    // в стеке «Исследовать Вихрь» (и подобные) перехватывает клик, хотя
    // подсвеченные Гексы относятся уже к Эфирному Явлению.
    if (etherealHexRequest) {
      const optionId = etherealHexOptionByHex.get(key);
      if (optionId) chooseEtherealOption(optionId);
      return;
    }
    const unitAt = unitsByHex.get(key);
    setInspectedUnitId(
      unitAt && unitAt.player !== currentPlayer ? unitAt.id : null,
    );

    // 0. Фаза V: клик по Гексону выбирает Вихрь для движения.
    if (phase === 'whirlwindMovement') {
      if (whirlwindMovement && !whirlwindMovement.pending) {
        const centerKey = hexKey(hexsonOf(hex, hexsonCenters));
        const target = whirlwinds.find(
          whirlwind =>
            hexKey(whirlwind.position) === centerKey &&
            whirlwindMovement.remainingIds.includes(whirlwind.id),
        );
        if (target) selectWhirlwindForMovement(target.id);
      }
      return;
    }

    // 0а. Шаг 3 «Расстановка»: клик по гексу своей зоны выставляет миниатюру.
    if (isDeployment) {
      if (!activeDeployId || !deployRequest) return;
      if (deployRequest.options.some(option => option.id === key)) {
        selectSelectionOption(key);
      }
      return;
    }

    // 0в. «Возвращение»: клик по гексу выбирает место выставления.
    if (returnRequest) {
      if (returnZoneKeys.has(key)) setPendingReturnHex(hex);
      return;
    }
    if (ghostGateRequest) {
      if (ghostGateOptionKeys.has(key)) setPendingGhostGateHex(hex);
      return;
    }

    // 0г. «Атака с Фланга»: клик по краю поля выставляет миниатюру.
    if (flankHexRequest) {
      if (flankHexKeys.has(key)) placeFlankUnit(hex);
      return;
    }

    // 0д. «Засада»: клик по подсвеченному Гексу выставляет миниатюру.
    if (ambushHexRequest) {
      if (ambushHexKeys.has(key)) placeAmbushUnit(hex);
      return;
    }

    // 0д. «Выйти на поверхность»: клик по подсвеченному Гексу.
    if (pendingSurface) {
      if (surfaceOptionKeys.has(key)) resolveSurfacePlacement(hex);
      return;
    }

    // 0д. Снаряжение с выбором Вихря/ландшафта на поле.
    if (equipmentChoiceRequest) {
      const optionId = equipmentHexOptionByHex.get(key);
      if (optionId) chooseEquipmentChoice(optionId);
      return;
    }

    // 0д. «Опустошение Брюха»: клик по подсвеченному Гексу.
    if (pendingBellyEmptying) {
      if (bellyOptionKeys.has(key)) resolveBellyEmptying(hex);
      return;
    }

    // 0д. «Дымовой заряд»: клик по любому Гексу подсвеченного Гексона
    // ставит облако на весь этот Гексон.
    if (pendingSmokeCharge) {
      const center = smokeChargeCenterByHex.get(key);
      if (center) resolveSmokeCharge(center);
      return;
    }

    // 0в. «Смещение»: выберите подсвеченный Гекс/Гексон.
    if (pendingDisplacement) {
      if (pendingDisplacement.phase !== 'hex') return;
      const anchor = displacementAnchorByHex.get(key);
      if (anchor) resolveDisplacement(anchor);
      return;
    }

    // 0г. «Взять предмет»: выбор объекта на подсвеченном Гексе.
    if (pendingTakeItem) {
      const candidateIds = takeItemCandidatesByHex.get(key);
      if (candidateIds && candidateIds.length > 0) {
        const currentIndex = pendingTakeItem.selectedId
          ? candidateIds.indexOf(pendingTakeItem.selectedId)
          : -1;
        const nextId = candidateIds[(currentIndex + 1) % candidateIds.length];
        selectTakeItemTarget(nextId);
      }
      return;
    }

    // 0д. Выбор Эфирного Вихря для действия «Исследовать».
    if (investigateWhirlwindRequest) {
      const whirlwindId = investigateWhirlwindByHex.get(key);
      if (whirlwindId) chooseInvestigateWhirlwind(whirlwindId);
      return;
    }

    // 0д. Карта Бога с выбором Гекса/Гексона.
    if (hexRequest) {
      const choiceKey =
        hexKind === 'rift' || hexKind === 'decay' || hexKind === 'teleport'
          ? key
          : hexKey(hexsonOf(hex, hexsonCenters));
      if (godHexKeys.has(choiceKey)) {
        setPendingGodHexChoice(hex);
        setPendingGodWhirlwindId(whirlwindOptionByHex.get(choiceKey) ?? null);
      }
      return;
    }

    // 0б. Резерв: клик по гексу своей зоны вводит миниатюру из Резерва.
    if (reserveUnitId) {
      activateFromReserve(reserveUnitId, hex);
      return;
    }

    // 1. Заявлено Действие Атаки — клик по легальной цели резолвит атаку.
    if (isAttackPending) {
      if (unitAt && targetSet.has(unitAt.id)) {
        selectAttackTarget(unitAt.id);
        return;
      }
      const markerAt = scenarioMarkers.find(
        marker =>
          hexKey(marker.position) === key &&
          !(marker.kind === 'portable' && marker.carrierUnitId),
      );
      if (markerAt && targetSet.has(markerAt.id)) {
        selectAttackTarget(markerAt.id);
        return;
      }
      return;
    }

    // 2. Заявлено перемещение — строим маршрут по кликам.
    if (activation?.selectedActionId && activeMoveUnit) {
      // Клик по уже выбранному маршруту сокращает его до этого шага:
      // клик по старту очищает маршрут.
      const routeAnchor = moveRouteAnchorByHex.get(key);
      if (routeAnchor) {
        const routeIndex = pendingMovePath.findIndex(
          cell => hexKey(cell) === hexKey(routeAnchor),
        );
        if (routeIndex >= 0) {
          setPendingMovePath(
            routeIndex === 0 ? [] : pendingMovePath.slice(0, routeIndex + 1),
          );
          return;
        }
      }

      // Соседний Гекс/Гексон — следующий шаг маршрута.
      const nextAnchor = movePathOptionAnchorByHex.get(key);
      if (nextAnchor) {
        setPendingMovePath(current =>
          current.length === 0
            ? [activeMoveUnit.position, nextAnchor]
            : [...current, nextAnchor],
        );
        if (reachableSet.has(key)) {
          selectSelectionOption(hexKey(nextAnchor));
        }
        return;
      }

      // Клик по дальней доступной цели подставляет кратчайший маршрут,
      // который затем можно скорректировать пошагово.
      const moveAnchor = reachableAnchorByHex.get(key);
      if (moveAnchor) {
        const autoPath = autoMovePathFor(gameState, moveAnchor);
        if (autoPath) {
          setPendingMovePath(autoPath);
          selectSelectionOption(hexKey(moveAnchor));
        }
        return;
      }
    }

    // 3. Иначе клик по своей неактивированной миниатюре начинает Активацию.
    // Клик по врагу не активирует его, а открывает карточку наблюдения.
    if (phase === 'activation' && unitAt) {
      if (unitAt.player !== currentPlayer) return;
      beginActivation(unitAt.id);
    }
  };

  /**
   * Плавно проводит миниатюру по маршруту и только затем применяет перемещение,
   * чтобы Свободные Атаки и другие реакции сработали в конечной точке.
   */
  const playMoveAnimation = (
    unitId: string,
    path: HexCoord[],
    target: HexCoord,
  ) => {
    if (moveAnimationRef.current || path.length < 2) return;
    if (
      path.some(
        hex =>
          !hex ||
          !Number.isFinite(hex.q) ||
          !Number.isFinite(hex.r),
      )
    ) {
      return;
    }
    moveAnimationRef.current = { unitId, path };
    const duration = Math.min(1000, Math.max(240, (path.length - 1) * 140));
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(
        1,
        Math.max(0, (now - startedAt) / duration),
      );
      setMoveAnimation({ unitId, path, progress });
      if (progress < 1) {
        moveFrameRef.current = requestAnimationFrame(tick);
        return;
      }
      moveFrameRef.current = null;
      moveAnimationRef.current = null;
      skipStoreMoveAnimationRef.current = true;
      const moved = moveActiveUnit(target, path);
      if (!moved) skipStoreMoveAnimationRef.current = false;
      setMoveAnimation(null);
      if (moved) setPendingMovePath([]);
    };
    moveFrameRef.current = requestAnimationFrame(tick);
  };

  const hexFill = (key: string, unit: Unit | undefined, terrainAt: TerrainData | undefined) => {
    const isActive = unit?.id === activeUnitId;
    const isTarget = !!unit && targetSet.has(unit.id);
    const isReachable = reachableSet.has(key);

    // Зона расстановки: подсветка до завершения Шага 3 (цвет игрока).
    // Ландшафт внутри зоны не перекрывает подсветку — он виден иконкой.
    const zoneOwner = zoneOwnerByHex.get(key);
    const zoneTint =
      zoneOwner === 'player1'
        ? '#26405e'
        : zoneOwner === 'player2'
          ? '#4a2a2e'
          : zoneOwnerByHex.has(key)
            ? '#3a3f52'
            : null;

    let fill = zoneTint ?? '#2a3a4d';
    if (!zoneTint) {
      if (terrainAt && isHazardTerrain(terrainAt.type)) fill = 'transparent';
      else if (terrainAt && isCoverTerrain(terrainAt.type)) fill = '#2a4a2a';
    }
    // «В Объятия Смерти»: ряды у длинных краёв накрывает Смертоносный Туман.
    if (deathFogHexKeys.has(key)) fill = '#4a1d24';
    if (returnZoneKeys.has(key)) fill = '#2f5a45';
    if (godHexKeys.has(key)) fill = '#4a3f6a';
    if (ghostGateOptionKeys.has(key)) fill = '#3f5a6a';
    if (pendingGhostGateHex && hexKey(pendingGhostGateHex) === key) fill = '#5a7a8a';
    if (pendingGodHexChoice && hexKey(pendingGodHexChoice) === key) fill = '#6a4f8a';
    if (isReachable) fill = '#3a5a80';
    if (movePathOptionKeys.has(key)) fill = '#3f7a5a';
    if (moveRouteKeys.has(key)) fill = '#7a6a35';
    if (pendingFootprintKeys.has(key)) fill = '#4f7a4f';
    if (surfaceOptionKeys.has(key)) fill = '#3f6a5a';
    if (bellyOptionKeys.has(key)) fill = '#7a5a2f';
    if (equipmentHexKeys.has(key)) fill = '#6a4f8a';
    if (smokeChargeKeys.has(key)) fill = '#5a6a78';
    if (abilityHexKeys.has(key)) fill = '#4a6fa8';
    if (regionAttackKeys.has(key)) fill = '#5a3f6a';
    if (areaAttackKeys.has(key)) fill = '#3f5a6a';
    if (isTarget) fill = '#7a2a2a';
    if (selectedAreaHexKeys.has(key)) fill = '#a06a2a';
    // «Смещение»: все Гексы, куда цель может уйти.
    if (displacementOptionKeys.has(key)) fill = '#8a6a2f';
    if (isActive) fill = '#c9a227';
    // Обязательный выбор Гекса по Карте Эфирного Явления важнее прочих подсветок.
    if (etherealHexKeys.has(key)) fill = '#3f6a5a';
    // Выбор Вихря для Исследования подсвечивает весь занимаемый им Гексон.
    if (investigateWhirlwindByHex.has(key)) fill = '#6a4f8a';
    // «Взять предмет»: подсветка объектов рядом с миниатюрой.
    if (takeItemCandidatesByHex.has(key)) fill = '#3f6a4a';
    if (selectedTakeItemHex === key) fill = '#6a8f5a';
    // Выход с фланга: доступные Гексы на краю поля.
    if (flankHexKeys.has(key)) fill = '#4a6f9a';
    if (ambushHexKeys.has(key)) fill = '#3f7a58';
    return fill;
  };

  const attackTooltip = (() => {
    if (!hoveredUnitId || inspectedUnitId) return null;
    const targetPreview = hoveredUnitId !== activation?.unitId;
    const previewForecast = targetPreview
      ? targetPreviewForecast
      : attackForecast;
    if (!previewForecast) return null;
    const hovered = units.find(unit => unit.id === hoveredUnitId);
    if (!hovered) return null;
    const footprint =
      hovered.size === 'big' ||
      hovered.size === 'largeInfantry' ||
      hovered.size === 'huge'
        ? unitFootprint(hovered, hexsonCenters)
        : null;
    const circle = footprint
      ? getInscribedCircleForHexes(footprint.hexes, HEX_SIZE)
      : null;
    const anchor = circle
      ? circle.center
      : hexToPixel(hovered.position);
    const iconRadius = circle?.radius ?? UNIT_RADIUS;
    const lines = [
      `Кубики атакующего: ${formatDicePoolDetailed(previewForecast.attack)}`,
      `Урон: ${previewForecast.damage} · ${
        previewForecast.kind === 'melee' ? 'Ближний бой' : 'Дистанционная'
      } · ${DAMAGE_TYPE_LABEL[previewForecast.damageType]}` +
        (previewForecast.appliedPiercing > 0
          ? ` · Бронебойность −${previewForecast.appliedPiercing}`
          : '') +
        (previewForecast.breaching ? ' · Пробивание' : ''),
      previewForecast.mustEvade
        ? 'Защита цели: недоступна (Сокрушительный Урон)'
        : `Защита цели: ${formatDicePoolDetailed({
            defense: previewForecast.defense,
            agility: previewForecast.agility,
          })}`,
      `Уклонение: ${formatDicePoolDetailed({
        agility: previewForecast.evasionAgility,
      })}` + (previewForecast.mustEvade ? ' (обязательно)' : ''),
    ];
    if (targetPreview) {
      lines.push(
        activation?.selectedTargetId === hoveredUnitId
          ? 'Цель уже выбрана — подтвердите атаку над полем.'
          : 'Клик — выбрать эту цель.',
      );
    }
    // Миниатюра лежит в группе, повёрнутой на -40°. Тултип позиционируем
    // в координатах поля, а рисуем HTML-слоем поверх SVG, чтобы текст
    // не уменьшался вместе с масштабом карты.
    const mapRad = (-ICON_COUNTER_ROTATION * Math.PI) / 180;
    const relX = anchor.x - centerX;
    const relY = anchor.y - centerY;
    const screenX =
      centerX + relX * Math.cos(mapRad) - relY * Math.sin(mapRad);
    const screenY =
      centerY + relX * Math.sin(mapRad) + relY * Math.cos(mapRad);
    return {
      x: screenX,
      y: screenY,
      radius: iconRadius,
      lines,
      header: targetPreview
        ? `По «${hovered.name}»: «${previewForecast.actionName}»`
        : `Атака: «${previewForecast.actionName}»`,
    };
  })();

  const attackTooltipOverlay = (() => {
    if (!attackTooltip) return null;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const scaleX = rect.width / view.w;
    const scaleY = rect.height / view.h;
    const anchorX = (attackTooltip.x - view.x) * scaleX;
    const anchorY = (attackTooltip.y - view.y) * scaleY;
    const width = Math.min(520, Math.max(320, rect.width * 0.56));
    const estimatedHeight = 54 + attackTooltip.lines.length * 18;
    const above =
      anchorY - attackTooltip.radius * scaleY - 10 - estimatedHeight;
    const top = Math.max(
      8,
      above >= 8
        ? above
        : Math.min(
            rect.height - estimatedHeight - 8,
            anchorY + attackTooltip.radius * scaleY + 10,
          ),
    );
    const left = Math.max(
      8,
      Math.min(rect.width - width - 8, anchorX - width / 2),
    );
    return { left, top, width };
  })();

  const inspectedUnit = inspectedUnitId
    ? units.find(unit => unit.id === inspectedUnitId)
    : undefined;
  const inspectedArtifacts = (() => {
    if (!inspectedUnit) return [] as string[];
    const names = new Set<string>();
    if (inspectedUnit.scenarioArtifact) {
      names.add(ARTIFACT_NAME[inspectedUnit.scenarioArtifact]);
    }
    for (const marker of scenarioMarkers) {
      if (
        marker.carrierUnitId === inspectedUnit.id &&
        marker.artifactId
      ) {
        names.add(ARTIFACT_NAME[marker.artifactId]);
      }
    }
    return [...names];
  })();
  const inspectedEquipment = (inspectedUnit?.equipment ?? [])
    .filter(item => !item.discarded)
    .map(item => item.name);
  const inspectedTargetNote = (() => {
    if (!inspectedUnit || !activation?.selectedActionId) return null;
    const active = units.find(item => item.id === activation.unitId);
    if (!active || active.player === inspectedUnit.player) return null;
    const tile = active.attackTiles.find(
      item => item.id === activation.selectedActionId,
    );
    if (
      !tile ||
      (tile.kind !== 'rangedAttack' &&
        tile.kind !== 'meleeAttack' &&
        tile.kind !== 'counterAttack')
    ) {
      return null;
    }
    if (activation.targetIds.includes(inspectedUnit.id)) {
      return 'Доступна как цель выбранного действия.';
    }
    if (!canSeeInState(gameState, active, inspectedUnit).visible) {
      return 'Скрыта Укрытием (ландшафт, Эфирный Вихрь или дым); Ядовитое облако — только Зона Плохой Видимости.';
    }
    return 'Недоступна: проверьте дальность, сектор атаки и защиту союзников.';
  })();
  const inspectOverlay = (() => {
    if (!inspectedUnit) return null;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const footprint =
      inspectedUnit.size === 'big' ||
      inspectedUnit.size === 'largeInfantry' ||
      inspectedUnit.size === 'huge'
        ? unitFootprint(inspectedUnit, hexsonCenters)
        : null;
    const circle = footprint
      ? getInscribedCircleForHexes(footprint.hexes, HEX_SIZE)
      : null;
    const anchor = circle
      ? circle.center
      : hexToPixel(inspectedUnit.position);
    const iconRadius = circle?.radius ?? UNIT_RADIUS;
    const mapRad = (-ICON_COUNTER_ROTATION * Math.PI) / 180;
    const relX = anchor.x - centerX;
    const relY = anchor.y - centerY;
    const screenX =
      centerX + relX * Math.cos(mapRad) - relY * Math.sin(mapRad);
    const screenY =
      centerY + relX * Math.sin(mapRad) + relY * Math.cos(mapRad);
    const scaleX = rect.width / view.w;
    const scaleY = rect.height / view.h;
    const anchorX = (screenX - view.x) * scaleX;
    const anchorY = (screenY - view.y) * scaleY;
    const width = Math.min(320, Math.max(260, rect.width * 0.4));
    const estimatedHeight = 330;
    const above = anchorY - iconRadius * scaleY - 10 - estimatedHeight;
    const top = Math.max(
      8,
      above >= 8
        ? above
        : Math.min(
            rect.height - estimatedHeight - 8,
            anchorY + iconRadius * scaleY + 10,
          ),
    );
    const left = Math.max(
      8,
      Math.min(rect.width - width - 8, anchorX - width / 2),
    );
    return { left, top, width };
  })();

  const movementHighlightActive =
    reachableSet.size > 0 ||
    movePathOptionKeys.size > 0 ||
    moveRouteKeys.size > 0;

  return (
    <div
      style={{
        position: 'relative',
        userSelect: 'none',
        flex: '1 1 auto',
        minHeight: 0,
        minWidth: 0,
        display: 'flex',
      }}
    >
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          setHoveredUnitId(null);
        }}
        onClickCapture={e => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            e.stopPropagation();
          }
        }}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          minHeight: 0,
          border: '1px solid #2a3a4d',
          background: '#0f1822',
          borderRadius: 8,
          overflow: 'hidden',
          touchAction: 'none',
          cursor: isPanning ? 'grabbing' : 'grab',
        }}
      >
        <g transform={`rotate(-40 ${centerX} ${centerY})`}>
          <defs>
            {hazardHexsons.map(hazard => (
              <clipPath key={`clip-${hazard.id}`} id={`clip-${hazard.id}`}>
                <path d={hazard.path} />
              </clipPath>
            ))}
            {coverHexsons.map(cover => (
              <clipPath key={`clip-${cover.id}`} id={`clip-${cover.id}`}>
                <path d={cover.path} />
              </clipPath>
            ))}
            {whirlwindHexsons.map(whirlwind => (
              <clipPath
                key={`clip-${whirlwind.id}`}
                id={`clip-${whirlwind.id}`}
              >
                <path d={whirlwind.path} />
              </clipPath>
            ))}
          </defs>

          {/* PNG-подложки Опасного Ландшафта: один элемент = один Гексон. */}
          <g pointerEvents="none">
            {hazardHexsons.map(hazard => {
              return (
                <image
                  key={`image-${hazard.id}`}
                  href={hazard.image}
                  x={hazard.x - HEXSON_IMAGE_WIDTH / 2}
                  y={hazard.y - HEXSON_IMAGE_HEIGHT / 2}
                  width={HEXSON_IMAGE_WIDTH}
                  height={HEXSON_IMAGE_HEIGHT}
                  preserveAspectRatio="none"
                  clipPath={`url(#clip-${hazard.id})`}
                  opacity={0.78}
                />
              );
            })}
          </g>

          {/* СЛОЙ 1: Заливка маленьких гексов */}
          {grid.map(hex => {
            const { x, y } = hexToPixel(hex);
            const key = hexKey(hex);
            const unit = unitsByHex.get(key);

            return (
              <path
                key={`base-${key}`}
                data-hex={key}
                d={hexPath(x, y, HEX_SIZE - HEX_INSET)}
                fill={hexFill(key, unit, terrain.get(key))}
                stroke={
                  deathFogHexKeys.has(key) ? '#b03a46' : '#3a4a5d'
                }
                strokeWidth={
                  deathFogHexKeys.has(key) ? GRID_STROKE * 1.7 : GRID_STROKE
                }
                onClick={() => handleClick(hex)}
                onPointerEnter={() => {
                  if (unit) setHoveredUnitId(unit.id);
                }}
                onPointerLeave={() => {
                  if (unit) {
                    setHoveredUnitId(current =>
                      current === unit.id ? null : current,
                    );
                  }
                }}
              />
            );
          })}

          {/* При выборе движения заливка Гексов перекрывает Опасный Ландшафт.
              Возвращаем его текстуру поверх подсветки, но оставляем цвет
              маршрута видимым. */}
          {movementHighlightActive && (
            <g pointerEvents="none">
              {hazardHexsons.map(hazard => (
                <image
                  key={`hazard-overlay-${hazard.id}`}
                  href={hazard.image}
                  x={hazard.x - HEXSON_IMAGE_WIDTH / 2}
                  y={hazard.y - HEXSON_IMAGE_HEIGHT / 2}
                  width={HEXSON_IMAGE_WIDTH}
                  height={HEXSON_IMAGE_HEIGHT}
                  preserveAspectRatio="none"
                  clipPath={`url(#clip-${hazard.id})`}
                  opacity={0.62}
                />
              ))}
              {hazardHexsons.map(hazard => (
                <path
                  key={`hazard-outline-${hazard.id}`}
                  d={hazard.path}
                  fill="none"
                  stroke="#d06a4a"
                  strokeWidth={GRID_STROKE * 1.6}
                  strokeLinejoin="round"
                  opacity={0.6}
                />
              ))}
            </g>
          )}

          {/* Фоновые PNG-текстуры Объёмного Ландшафта и Эфирных Вихрей. */}
          <g pointerEvents="none">
            {coverHexsons.map(cover => {
              return (
                <image
                  key={`cover-texture-${cover.id}`}
                  href="/terrain/volumetric.png"
                  x={cover.x - HEXSON_IMAGE_WIDTH / 2}
                  y={cover.y - HEXSON_IMAGE_HEIGHT / 2}
                  width={HEXSON_IMAGE_WIDTH}
                  height={HEXSON_IMAGE_HEIGHT}
                  preserveAspectRatio="none"
                  clipPath={`url(#clip-${cover.id})`}
                  opacity={0.95}
                />
              );
            })}
            {whirlwindHexsons.map(whirlwind => {
              const x = whirlwind.x;
              const y = whirlwind.y;
              return (
                <g
                  key={`whirlwind-texture-${whirlwind.id}`}
                  clipPath={`url(#clip-${whirlwind.id})`}
                >
                  <image
                    href="/terrain/whirlwind.png"
                    x={x - HEXSON_IMAGE_WIDTH / 2}
                    y={y - HEXSON_IMAGE_HEIGHT / 2}
                    width={HEXSON_IMAGE_WIDTH}
                    height={HEXSON_IMAGE_HEIGHT}
                    preserveAspectRatio="none"
                    opacity={0.9}
                    transform={`rotate(${whirlwind.angle} ${x} ${y})`}
                  />
                </g>
              );
            })}
          </g>

          {/* Следы миниатюр: занятые Гексы подсвечены цветом игрока. */}
          <g pointerEvents="none">
            {grid.map(hex => {
              const key = hexKey(hex);
              const color = unitFootprintTints.get(key);
              if (!color) return null;
              const { x, y } = hexToPixel(hex);
              return (
                <path
                  key={`unit-footprint-${key}`}
                  d={hexPath(x, y, HEX_SIZE - HEX_INSET)}
                  fill={color}
                  fillOpacity={0.26}
                  stroke={color}
                  strokeOpacity={0.7}
                  strokeWidth={GRID_STROKE * 1.5}
                />
              );
            })}
          </g>

          {/* Выбранный вручную маршрут движения. */}
          {pendingMovePath.length > 1 && (
            <g pointerEvents="none">
              <polyline
                points={moveRoutePoints}
                fill="none"
                stroke="#e8c15a"
                strokeWidth={GRID_STROKE * 2.4}
                strokeDasharray={`${GRID_STROKE * 3} ${GRID_STROKE * 2}`}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.9}
              />
              {pendingMovePath.slice(1).map(hex => {
                const { x, y } = hexToPixel(hex);
                return (
                  <circle
                    key={`route-${hexKey(hex)}`}
                    cx={x}
                    cy={y}
                    r={GRID_STROKE * 2.2}
                    fill="#e8c15a"
                    opacity={0.8}
                  />
                );
              })}
            </g>
          )}

          {/*
            СЛОЙ 2: Границы гексонов.
            Рисуем в два отдельных прохода: сначала все тёмные подложки, затем все
            светлые линии. Иначе подложка следующего гексона перекрыла бы светлую
            линию предыдущего на общем ребре.
          */}
          <g style={{ pointerEvents: 'none' }}>
            <path
              d={hexsonOutlinePath}
              fill="none"
              stroke={BORDER_BACKDROP}
              strokeWidth={BORDER_BACKDROP_WIDTH}
              strokeLinejoin="round"
              strokeLinecap="round"
              shapeRendering="geometricPrecision"
            />
            <path
              d={hexsonOutlinePath}
              fill="none"
              stroke={BORDER_COLOR}
              strokeWidth={BORDER_WIDTH}
              strokeLinejoin="round"
              strokeLinecap="round"
              shapeRendering="geometricPrecision"
            />
          </g>

          {/* СЛОЙ 3: Декор — ландшафт, маркеры сценария и миниатюры */}
          {grid.map(hex => {
            const { x, y } = hexToPixel(hex);
            const key = hexKey(hex);
            const unit = unitsByHex.get(key);
            const markerHere = scenarioMarkers.find(
              marker =>
                hexKey(marker.position) === key &&
                !(marker.kind === 'portable' && marker.carrierUnitId),
            );
            const markerOnUnit = scenarioMarkers.find(
              marker =>
                marker.kind === 'portable' &&
                marker.carrierUnitId &&
                marker.carrierUnitId === unit?.id,
            );
            const carriedMarkerImage = markerOnUnit
              ? (STONE_ARTIFACT_IMAGE[markerOnUnit.artifactId ?? ''] ??
                (markerOnUnit.relicDomain === 'torgvar'
                  ? '/scenario/torgvar-marker.png'
                  : null))
              : null;
            const carriedStoneImage = markerOnUnit
              ? STONE_ARTIFACT_IMAGE[markerOnUnit.artifactId ?? '']
              : undefined;
            const carriedMarkerTitle = markerOnUnit?.artifactId
              ? (STONE_ARTIFACT_NAME[markerOnUnit.artifactId] ??
                markerOnUnit.artifactId)
              : 'Маркер Торгвара';

            const isUnitAnchor = Boolean(unit && hexKey(unit.position) === key);
            // Хвост Линдвурма — Большая Миниатюра: его токен занимает
            // весь Гексон, как и иконка Головы.
            const markerBigCircle =
              markerHere?.kind === 'lindwurmTail'
                ? getInscribedCircleForHexes(
                    hexesOfHexson(markerHere.position),
                    HEX_SIZE,
                  )
                : null;

            return (
              <g key={`decor-${key}`} pointerEvents="none">
                {markerHere && (
                  <g>
                    {/* Маркер Сценария: цвет — сторона, иконка — вид маркера. */}
                    {targetSet.has(markerHere.id) && (
                      <circle
                        cx={markerBigCircle?.center.x ?? x}
                        cy={markerBigCircle?.center.y ?? y}
                        r={
                          markerBigCircle
                            ? markerBigCircle.radius * 1.05
                            : HEX_SIZE * 0.9
                        }
                        fill="none"
                        stroke="#ffd166"
                        strokeWidth={HEX_SIZE * 0.05}
                      />
                    )}
                    {markerHere.kind === 'undead' ? (
                      <g>
                        <title>
                          {`Эфирная Нежить «Ноктиис»: ${markerHere.hp ?? 0}/${
                            markerHere.maxHp ?? markerHere.hp ?? 0
                          }, Защита ${markerHere.defense ?? 2}`}
                        </title>
                        {/* Токен — «шильдик» Гекса, поэтому не контр-вращается:
                            его шестигранник совпадает с сеткой поля. */}
                        <image
                          href="/scenario/undead.png"
                          x={x - HEX_SIZE * 1.05}
                          y={y - HEX_SIZE * 1.05}
                          width={HEX_SIZE * 2.1}
                          height={HEX_SIZE * 2.1}
                          preserveAspectRatio="xMidYMid meet"
                        />
                        <text
                          x={x}
                          y={y + HEX_SIZE * 0.9}
                          textAnchor="middle"
                          fontSize={HEX_SIZE * 0.22}
                          fontWeight="bold"
                          fill="#fff"
                          stroke="#0a1220"
                          strokeWidth={HEX_SIZE * 0.02}
                          transform={`rotate(${ICON_COUNTER_ROTATION} ${x} ${y + HEX_SIZE * 0.9})`}
                        >
                          {markerHere.hp ?? 0}/{markerHere.maxHp ?? markerHere.hp ?? 0}
                        </text>
                      </g>
                    ) : (() => {
                      const ownerColor =
                        markerHere.owner === 'player2'
                          ? '#d95757'
                          : markerHere.owner === 'player1'
                            ? '#4d8fd6'
                            : '#b8bcc8';
                      const ownerSuffix =
                        markerHere.owner === 'player1'
                          ? ' · Игрок 1'
                          : markerHere.owner === 'player2'
                            ? ' · Игрок 2'
                            : '';
                      if (markerHere.kind === 'lindwurmTail') {
                        const clipId = `marker-tail-${markerHere.id}`;
                        const tailCircle = markerBigCircle ?? {
                          center: { x, y },
                          radius: HEX_SIZE * 1.5,
                        };
                        const tailCenterX = tailCircle.center.x;
                        const tailCenterY = tailCircle.center.y;
                        const tailRadius = tailCircle.radius;
                        return (
                          <g>
                            <title>
                              {`${SCENARIO_MARKER_LABEL.lindwurmTail}${ownerSuffix}`}
                            </title>
                            <g
                              transform={`rotate(${ICON_COUNTER_ROTATION} ${tailCenterX} ${tailCenterY})`}
                            >
                              <defs>
                                <clipPath id={clipId}>
                                  <circle
                                    cx={tailCenterX}
                                    cy={tailCenterY}
                                    r={tailRadius}
                                  />
                                </clipPath>
                              </defs>
                              <image
                                href="/lindwurm-tail.png"
                                x={tailCenterX - tailRadius}
                                y={tailCenterY - tailRadius}
                                width={tailRadius * 2}
                                height={tailRadius * 2}
                                preserveAspectRatio="xMidYMid slice"
                                clipPath={`url(#${clipId})`}
                              />
                              {/* Хвост — Большая Миниатюра, как и Голова. */}
                              <circle
                                cx={tailCenterX}
                                cy={tailCenterY}
                                r={tailRadius}
                                fill="none"
                                stroke={ownerColor}
                                strokeWidth={HEX_SIZE * 0.07}
                              />
                            </g>
                          </g>
                        );
                      }
                      const hidden = markerHere.revealed === false;
                      const torgvar = !hidden && markerHere.relicDomain === 'torgvar';
                      const artifactImage = !hidden
                        ? STONE_ARTIFACT_IMAGE[markerHere.artifactId ?? '']
                        : undefined;
                      const pictured = Boolean(artifactImage) || torgvar;
                      const picturedClip = Boolean(artifactImage) || torgvar;
                      const badge = hidden
                        ? null
                        : markerHere.isCharge
                          ? '💣'
                          : markerHere.isPortal
                            ? '🌀'
                            : markerHere.isWell
                              ? '⛲'
                              : artifactImage
                                ? null
                                : markerHere.artifactId
                                  ? '◆'
                                  : markerHere.kind === 'common'
                                    ? null
                                    : SCENARIO_MARKER_ICON[markerHere.kind];
                      const badgeX = x + HEX_SIZE * 0.58;
                      const badgeY = y - HEX_SIZE * 0.58;
                      const markerClipId = `marker-picture-${markerHere.id}`;
                      const pictureSpan = artifactImage
                        ? HEX_SIZE * 2.4
                        : HEX_SIZE * 2.16;
                      const markerTitle = hidden
                        ? 'Закрытый маркер'
                        : markerHere.isPortal
                          ? 'Портал Торгвара'
                          : markerHere.isWell
                            ? 'Эфирный Колодец'
                            : artifactImage
                              ? (STONE_ARTIFACT_NAME[markerHere.artifactId ?? ''] ?? 'Маркер сценария')
                              : SCENARIO_MARKER_LABEL[markerHere.kind];
                      return (
                        <g>
                          <title>{`${markerTitle}${ownerSuffix}`}</title>
                          {picturedClip && (
                            <defs>
                              <clipPath id={markerClipId}>
                                <path d={hexPath(x, y, HEX_SIZE * 0.98)} />
                              </clipPath>
                            </defs>
                          )}
                          <image
                            href={
                              artifactImage ??
                              (torgvar
                                ? '/scenario/torgvar-marker.png'
                                : '/scenario/marker.png')
                            }
                            x={x - pictureSpan / 2}
                            y={y - pictureSpan / 2}
                            width={pictureSpan}
                            height={pictureSpan}
                            preserveAspectRatio={
                              torgvar ? 'xMidYMid slice' : 'xMidYMid meet'
                            }
                            clipPath={
                              picturedClip ? `url(#${markerClipId})` : undefined
                            }
                          />
                          {/* Сторона маркера — цветной кант по краю Гекса.
                              У закрытого и картинного маркера оставляем чистую картинку. */}
                          {!hidden && !pictured && (
                            <path
                              d={hexPath(x, y, HEX_SIZE * 0.9)}
                              fill="none"
                              stroke={ownerColor}
                              strokeWidth={HEX_SIZE * 0.07}
                              strokeLinejoin="round"
                            />
                          )}
                          {badge && (
                            <g
                              transform={`rotate(${ICON_COUNTER_ROTATION} ${badgeX} ${badgeY})`}
                            >
                              <circle
                                cx={badgeX}
                                cy={badgeY}
                                r={HEX_SIZE * 0.18}
                                fill="#0a1220"
                                stroke="#c9a227"
                                strokeWidth={HEX_SIZE * 0.025}
                              />
                              <text
                                x={badgeX}
                                y={badgeY + HEX_SIZE * 0.065}
                                textAnchor="middle"
                                fontSize={HEX_SIZE * 0.2}
                              >
                                {badge}
                              </text>
                            </g>
                          )}
                          {markerHere.hp !== undefined && (
                            <text
                              x={x}
                              y={y + HEX_SIZE * 0.9}
                              textAnchor="middle"
                              fontSize={HEX_SIZE * 0.2}
                              fontWeight="bold"
                              fill="#fff"
                              stroke="#0a1220"
                              strokeWidth={HEX_SIZE * 0.02}
                              transform={`rotate(${ICON_COUNTER_ROTATION} ${x} ${y + HEX_SIZE * 0.9})`}
                            >
                              {markerHere.hp}/{markerHere.maxHp ?? markerHere.hp}
                            </text>
                          )}
                        </g>
                      );
                    })()}
                  </g>
                )}
                {unit && isUnitAnchor && (() => {
                  const isFootprintIcon =
                    unit.size === 'big' ||
                    unit.size === 'largeInfantry' ||
                    unit.size === 'huge';
                  const footprint = isFootprintIcon
                    ? unitFootprint(unit, hexsonCenters)
                    : null;
                  const circle = footprint
                    ? getInscribedCircleForHexes(footprint.hexes, HEX_SIZE)
                    : null;
                  const iconRadius = circle?.radius ?? UNIT_RADIUS;
                  const frontAngle = machineFrontAngle(unit);
                  const centerX = circle?.center.x ?? x;
                  const centerY = circle?.center.y ?? y;
                  const clip = `unit-clip-${unit.id}-${key}`;
                  const fill =
                    unit.player === 'player1' ? '#a0c0e0' : '#e0b0b0';
                  const stroke =
                    unit.player === 'player1' ? '#1d3a5c' : '#6b2020';
                  const moveOffset =
                    moveAnimation?.unitId === unit.id && moveAnimationPoint
                      ? {
                          dx:
                            moveAnimationPoint.x -
                            hexToPixel(unit.position).x,
                          dy:
                            moveAnimationPoint.y -
                            hexToPixel(unit.position).y,
                        }
                      : null;
                  return (
                    <g
                      transform={`${
                        moveOffset
                          ? `translate(${moveOffset.dx} ${moveOffset.dy}) `
                          : ''
                      }rotate(${ICON_COUNTER_ROTATION} ${centerX} ${centerY})`}
                    >
                      {unit.imageUrl && (
                        <defs>
                          <clipPath id={clip}>
                            <circle cx={centerX} cy={centerY} r={iconRadius} />
                          </clipPath>
                        </defs>
                      )}
                      <circle
                        cx={centerX}
                        cy={centerY}
                        r={iconRadius}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={HEX_SIZE * 0.04}
                      />
                      {unit.imageUrl ? (
                        <image
                          href={unit.imageUrl}
                          x={centerX - iconRadius}
                          y={centerY - iconRadius}
                          width={iconRadius * 2}
                          height={iconRadius * 2}
                          clipPath={`url(#${clip})`}
                          preserveAspectRatio="xMidYMid slice"
                        />
                      ) : (
                        <text
                          x={centerX}
                          y={centerY + (isFootprintIcon ? iconRadius * 0.45 : UNIT_NAME_FONT * 0.36)}
                          textAnchor="middle"
                          fontSize={isFootprintIcon ? UNIT_NAME_FONT * 1.5 : UNIT_NAME_FONT}
                          fontWeight="bold"
                          fill="#000"
                        >
                          {unit.name.slice(0, 2)}
                        </text>
                      )}
                      <circle
                        cx={centerX}
                        cy={centerY}
                        r={iconRadius}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={HEX_SIZE * 0.04}
                      />
                      {Object.values(baneOfEvil).some(
                        mark =>
                          mark?.turn === turn && mark.targetId === unit.id,
                      ) && (
                        <circle
                          cx={centerX}
                          cy={centerY}
                          r={iconRadius * 1.14}
                          fill="none"
                          stroke="#e8c34a"
                          strokeWidth={HEX_SIZE * 0.045}
                          strokeDasharray={`${HEX_SIZE * 0.14} ${HEX_SIZE * 0.08}`}
                        >
                          <title>«Изгнать Зло»: цель</title>
                        </circle>
                      )}
                      {unit.activated && (
                        <circle
                          cx={centerX}
                          cy={centerY}
                          r={iconRadius * 1.08}
                          fill="none"
                          stroke="#8899aa"
                          strokeWidth={HEX_SIZE * 0.03}
                          strokeDasharray={`${HEX_SIZE * 0.12} ${HEX_SIZE * 0.1}`}
                        />
                      )}
                      {Array.from({ length: unit.timeMarkers }).map((_, index) => (
                        <rect
                          key={`tm-${key}-${index}`}
                          x={centerX - iconRadius + index * HEX_SIZE * 0.22}
                          y={centerY + iconRadius * 0.55}
                          width={HEX_SIZE * 0.15}
                          height={HEX_SIZE * 0.15}
                          fill="#c9a227"
                          stroke="#0a1220"
                          strokeWidth={HEX_SIZE * 0.02}
                          transform={`rotate(${45 - ICON_COUNTER_ROTATION} ${centerX - iconRadius + index * HEX_SIZE * 0.22 + HEX_SIZE * 0.075} ${centerY + iconRadius * 0.55 + HEX_SIZE * 0.075})`}
                        />
                      ))}
                      {unit.stateMarkers.map((marker, index) => {
                        const src = STATE_MARKER_IMAGE[marker];
                        const size = MARKER_FONT * 0.95;
                        const x = centerX + iconRadius * 0.62;
                        const y =
                          centerY - iconRadius * 0.9 + index * size * 1.02;
                        return src ? (
                          <image
                            key={`sm-${key}-${marker}-${index}`}
                            href={src}
                            x={x}
                            y={y}
                            width={size}
                            height={size}
                            preserveAspectRatio="xMidYMid meet"
                            transform={`rotate(${-ICON_COUNTER_ROTATION} ${x + size / 2} ${y + size / 2})`}
                          />
                        ) : (
                          <text
                            key={`sm-${key}-${marker}-${index}`}
                            x={centerX + iconRadius * 0.9}
                            y={centerY - iconRadius * 0.6 + index * MARKER_FONT * 0.9}
                            fontSize={MARKER_FONT}
                            textAnchor="middle"
                          >
                            {STATE_MARKER_ICON[marker]}
                          </text>
                        );
                      })}
                      {(() => {
                        const statuses = unit.statuses.filter(
                          status => MINI_STATUS_IMAGE[status],
                        );
                        if (statuses.length === 0) return null;
                        const size = HEX_SIZE * 0.38;
                        const total = statuses.length * size;
                        return statuses.map((status, index) => {
                          const x = centerX - total / 2 + index * size;
                          const y = centerY - iconRadius - size * 0.85;
                          return (
                            <image
                              key={`status-${key}-${status}-${index}`}
                              href={MINI_STATUS_IMAGE[status]!}
                              x={x}
                              y={y}
                              width={size}
                              height={size}
                              preserveAspectRatio="xMidYMid meet"
                              transform={`rotate(${-ICON_COUNTER_ROTATION} ${x + size / 2} ${y + size / 2})`}
                            />
                          );
                        });
                      })()}
                      {unit.inspiredUntilTurn && (
                        <g>
                          <title>«Вдохновение»: +1 красный кубик</title>
                          <circle
                            cx={centerX + iconRadius * 0.78}
                            cy={centerY + iconRadius * 0.78}
                            r={HEX_SIZE * 0.2}
                            fill="#c9a227"
                            stroke="#0a1220"
                            strokeWidth={HEX_SIZE * 0.025}
                          />
                          <text
                            x={centerX + iconRadius * 0.78}
                            y={centerY + iconRadius * 0.78 + HEX_SIZE * 0.07}
                            textAnchor="middle"
                            fontSize={HEX_SIZE * 0.22}
                            fontWeight="bold"
                            fill="#1a1408"
                          >
                            +1
                          </text>
                        </g>
                      )}
                      {markerOnUnit && (
                        carriedMarkerImage ? (() => {
                          const markerSize = HEX_SIZE * 0.82;
                          const markerX = centerX - iconRadius * 0.78;
                          const markerY = centerY - iconRadius * 0.78;
                          const clipId = `carried-artifact-${unit.id}-${key}`;
                          return (
                            <g>
                              <title>{`${carriedMarkerTitle} у носителя`}</title>
                              {!carriedStoneImage && (
                                <defs>
                                  <clipPath id={clipId}>
                                    <path
                                      d={hexPath(
                                        markerX,
                                        markerY,
                                        markerSize * 0.48,
                                      )}
                                    />
                                  </clipPath>
                                </defs>
                              )}
                              <image
                                href={carriedMarkerImage}
                                x={markerX - markerSize / 2}
                                y={markerY - markerSize / 2}
                                width={markerSize}
                                height={markerSize}
                                preserveAspectRatio={
                                  carriedStoneImage
                                    ? 'xMidYMid meet'
                                    : 'xMidYMid slice'
                                }
                                clipPath={
                                  carriedStoneImage
                                    ? undefined
                                    : `url(#${clipId})`
                                }
                              />
                            </g>
                          );
                        })() : (
                          <g>
                            <circle
                              cx={centerX - iconRadius * 0.75}
                              cy={centerY - iconRadius * 0.75}
                              r={HEX_SIZE * 0.36}
                              fill={markerOnUnit.owner === 'player2' ? '#8a4a4a' : '#4a6a8a'}
                              stroke="#0a1220"
                              strokeWidth={HEX_SIZE * 0.03}
                            />
                            <text
                              x={centerX - iconRadius * 0.75}
                              y={centerY - iconRadius * 0.75 + HEX_SIZE * 0.13}
                              textAnchor="middle"
                              fontSize={HEX_SIZE * 0.4}
                            >
                              {markerOnUnit.isCharge
                                ? '💣'
                                : markerOnUnit.revealed === false
                                  ? '❔'
                                  : markerOnUnit.artifactId
                                    ? '◆'
                                    : SCENARIO_MARKER_ICON[markerOnUnit.kind]}
                            </text>
                          </g>
                        )
                      )}
                      {unit.scenarioRole && (
                        <g>
                          <circle
                            cx={centerX + iconRadius * 0.75}
                            cy={centerY - iconRadius * 0.75}
                            r={HEX_SIZE * 0.23}
                            fill="#c9a227"
                            stroke="#0a1220"
                            strokeWidth={HEX_SIZE * 0.025}
                          />
                          <text
                            x={centerX + iconRadius * 0.75}
                            y={centerY - iconRadius * 0.75 + HEX_SIZE * 0.09}
                            textAnchor="middle"
                            fontSize={HEX_SIZE * 0.24}
                            fontWeight="bold"
                            fill="#1a1208"
                          >
                            {unit.scenarioRole === 'lieutenant'
                              ? 'Л'
                              : unit.scenarioRole === 'sergeant'
                                ? 'С'
                                : unit.scenarioRole === 'firstTarget'
                                  ? '1'
                                  : unit.scenarioRole === 'secondTarget'
                                    ? '2'
                                    : 'Ц'}
                          </text>
                        </g>
                      )}
                      {(() => {
                        const markTarget = unit.hunterMarkTargetId
                          ? units.find(
                              item => item.id === unit.hunterMarkTargetId,
                            )
                          : undefined;
                        const markedBy = units.find(
                          item => item.hunterMarkTargetId === unit.id,
                        );
                        if (!markTarget && !markedBy) return null;
                        return (
                          <g>
                            <title>
                              {markTarget
                                ? `Метка Охотника: цель — «${markTarget.name}»`
                                : `Отмечен Охотником «${markedBy?.name ?? ''}»`}
                            </title>
                            <circle
                              cx={centerX + iconRadius * 0.75}
                              cy={centerY + iconRadius * 0.55}
                              r={HEX_SIZE * 0.21}
                              fill={markedBy ? '#c9a227' : '#4d8a64'}
                              stroke="#0a1220"
                              strokeWidth={HEX_SIZE * 0.025}
                            />
                            <text
                              x={centerX + iconRadius * 0.75}
                              y={centerY + iconRadius * 0.55 + HEX_SIZE * 0.08}
                              textAnchor="middle"
                              fontSize={HEX_SIZE * 0.22}
                              fontWeight="bold"
                              fill={markedBy ? '#1a1208' : '#fff'}
                            >
                              М
                            </text>
                          </g>
                        );
                      })()}
                      <MachineArcs unit={unit} x={centerX} y={centerY} radius={iconRadius}
                        counterRotation={ICON_COUNTER_ROTATION} />
                      <text
                        x={centerX}
                        y={centerY + iconRadius * (frontAngle === null ? 0.95 : 0.27)}
                        stroke={frontAngle === null ? undefined : "#101827"}
                        strokeWidth={frontAngle === null ? 0 : 4}
                        paintOrder="stroke"
                        textAnchor="middle"
                        fontSize={UNIT_HP_FONT}
                        fill="#fff"
                      >
                        {unit.hp}/{unit.maxHp}
                      </text>
                    </g>
                  );
                })()}


              </g>
            );
          })}

          {activeDeployUnit && selectedDeployHex && activeDeployUnit.defenseArcs && (() => {
            const footprint = footprintAt(activeDeployUnit, selectedDeployHex, hexsonCenters);
            const { center, radius } = getInscribedCircleForHexes(footprint.hexes, HEX_SIZE);
            return (
              <g transform={`rotate(${ICON_COUNTER_ROTATION} ${center.x} ${center.y})`}>
                <MachineArcs unit={activeDeployUnit} x={center.x} y={center.y}
                  radius={radius} counterRotation={ICON_COUNTER_ROTATION} />
              </g>
            );
          })()}

          {/*
            СЛОЙ 4: Эфирные Вихри. Вихрь занимает целый гексон, поэтому
            рисуется полупрозрачным кругом поверх миниатюр — видно, кто в нём.
          */}
          <g style={{ pointerEvents: 'none' }}>
            {whirlwinds.map(whirlwind => {
              const { x, y } = hexToPixel(whirlwind.position);
              const domain = whirlwind.domain;
              const domainColor = domain ? DOMAIN_COLOR[domain] : null;
              const ringRadius = HEX_SIZE * 0.92;
              const hexson = whirlwindHexsons.find(
                item => item.whirlwindId === whirlwind.id,
              );
              const movesLeft =
                whirlwindMovement?.remainingIds.filter(
                  id => id === whirlwind.id,
                ).length ?? 0;
              const selectedForMove =
                whirlwindMovement?.selectedId === whirlwind.id;
              return (
                <g key={`whirlwind-${whirlwind.id}`}>
                  {phase === 'whirlwindMovement' &&
                    movesLeft > 0 &&
                    hexson && (
                      <path
                        d={hexson.path}
                        fill="none"
                        stroke={selectedForMove ? '#ffd166' : '#88bbee'}
                        strokeWidth={HEX_SIZE * 0.08}
                        strokeLinejoin="round"
                        strokeDasharray={
                          selectedForMove
                            ? undefined
                            : `${HEX_SIZE * 0.18} ${HEX_SIZE * 0.12}`
                        }
                      />
                    )}
                  {/* Приверженность Вихря: цветное кольцо вокруг числа
                      Кристаллов Эфира. */}
                  <g>
                    <title>
                      {domain
                        ? `Приверженность: ${DOMAIN_LABEL[domain]}`
                        : 'Приверженность: без домена'}
                    </title>
                    <circle
                      cx={x}
                      cy={y}
                      r={ringRadius}
                      fill="rgba(8, 12, 20, 0.66)"
                      stroke={domainColor ?? '#8a7aa8'}
                      strokeWidth={HEX_SIZE * (domain ? 0.16 : 0.07)}
                      strokeDasharray={
                        domain
                          ? undefined
                          : `${HEX_SIZE * 0.1} ${HEX_SIZE * 0.08}`
                      }
                    />
                    {domainColor && (
                      <circle
                        cx={x}
                        cy={y}
                        r={ringRadius}
                        fill="none"
                        stroke="rgba(255, 255, 255, 0.32)"
                        strokeWidth={HEX_SIZE * 0.025}
                      />
                    )}
                  </g>
                  <text
                    x={x}
                    y={y + HEX_SIZE * 0.06}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={HEX_SIZE * 1.02}
                    fontWeight="bold"
                    fill="#f2e9ff"
                    stroke="#0e0a18"
                    strokeWidth={HEX_SIZE * 0.08}
                    paintOrder="stroke"
                    transform={`rotate(${ICON_COUNTER_ROTATION} ${x} ${y + HEX_SIZE * 0.06})`}
                  >
                    {whirlwind.etherCrystals}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Фаза V: куда указывает бросок Вихря и почему он не двигается. */}
          {whirlwindMovement?.pending &&
            (() => {
              const pending = whirlwindMovement.pending;
              const present = new Set(grid.map(hexKey));
              const { x, y } = hexToPixel(pending.to);
              const blocked = Boolean(pending.blockedBy);
              const color = blocked ? '#ff6b6b' : '#5ee28a';
              return (
                <g style={{ pointerEvents: 'none' }}>
                  <title>
                    {blocked
                      ? 'Вихрь остаётся на месте: Гексон занят препятствием'
                      : 'Вихрь перемещается в этот Гексон'}
                  </title>
                  <path
                    d={getHexsonOutlinePaths(
                      pending.to,
                      hex => present.has(hexKey(hex)),
                      HEX_SIZE,
                    ).join(' ')}
                    fill={blocked ? 'rgba(255, 107, 107, 0.12)' : 'rgba(94, 226, 138, 0.12)'}
                    stroke={color}
                    strokeWidth={HEX_SIZE * 0.12}
                    strokeLinejoin="round"
                    strokeDasharray={`${HEX_SIZE * 0.18} ${HEX_SIZE * 0.12}`}
                  />
                  {blocked && (
                    <text
                      x={x}
                      y={y + HEX_SIZE * 0.1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={HEX_SIZE * 1.2}
                      fontWeight="bold"
                      fill="#ff6b6b"
                      stroke="#160b0b"
                      strokeWidth={HEX_SIZE * 0.07}
                      paintOrder="stroke"
                      transform={`rotate(${ICON_COUNTER_ROTATION} ${x} ${y + HEX_SIZE * 0.1})`}
                    >
                      ✕
                    </text>
                  )}
                </g>
              );
            })()}

          {/* СЛОЙ 5: Ядовитые облака — ☠️ в каждом Гексе Гексона. */}
          <g style={{ pointerEvents: 'none' }}>
            {poisonCloudCells.map(cell => (
              <g key={cell.key}>
                <title>{`Ядовитое облако Ур.${cell.level} — Зона Плохой Видимости (не Укрытие)`}</title>
                <path
                  d={hexPath(cell.x, cell.y, HEX_SIZE - HEX_INSET)}
                  fill="rgba(72, 160, 92, 0.18)"
                />
                <text
                  x={cell.x}
                  y={cell.y + HEX_SIZE * 0.06}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={HEX_SIZE * 0.82}
                  opacity={0.92}
                  transform={`rotate(${ICON_COUNTER_ROTATION} ${cell.x} ${cell.y + HEX_SIZE * 0.06})`}
                >
                  ☠️
                </text>
              </g>
            ))}
          </g>

          {/* СЛОЙ 6: Дымовые заряды — облачко в каждом Гексе Гексона. */}
          <g style={{ pointerEvents: 'none' }}>
            {smokeChargeCells.map(cell => (
              <g key={cell.key}>
                <title>Дымовой заряд</title>
                <path
                  d={hexPath(cell.x, cell.y, HEX_SIZE - HEX_INSET)}
                  fill="rgba(180, 190, 200, 0.22)"
                />
                <text
                  x={cell.x}
                  y={cell.y + HEX_SIZE * 0.06}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={HEX_SIZE * 0.82}
                  opacity={0.9}
                  transform={`rotate(${ICON_COUNTER_ROTATION} ${cell.x} ${cell.y + HEX_SIZE * 0.06})`}
                >
                  💨
                </text>
              </g>
            ))}
          </g>

        </g>
      </svg>

      {attackTooltip && attackTooltipOverlay && (
        <div
          style={{
            position: 'absolute',
            left: attackTooltipOverlay.left,
            top: attackTooltipOverlay.top,
            width: attackTooltipOverlay.width,
            padding: '9px 11px',
            borderRadius: 8,
            border: '1px solid #88bbee',
            background: 'rgba(10, 18, 32, 0.97)',
            color: '#dbeafe',
            pointerEvents: 'none',
            zIndex: 6,
            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
            fontSize: 12,
            lineHeight: 1.4,
          }}
        >
          <div style={{ fontWeight: 'bold', fontSize: 13, marginBottom: 4 }}>
            {attackTooltip.header}
          </div>
          {attackTooltip.lines.map((line, index) => (
            <div
              key={`attack-tooltip-${index}`}
              style={{ color: index === 0 ? '#f2dba4' : '#dbeafe' }}
            >
              {line}
            </div>
          ))}
        </div>
      )}

      {inspectedUnit && inspectOverlay && (
        <div
          onPointerDown={event => event.stopPropagation()}
          style={{
            position: 'absolute',
            left: inspectOverlay.left,
            top: inspectOverlay.top,
            width: inspectOverlay.width,
            maxHeight: 'calc(100% - 16px)',
            overflowY: 'auto',
            padding: 10,
            borderRadius: 9,
            border: '1px solid #c9a227',
            background: 'rgba(20, 31, 43, 0.98)',
            color: '#e8eef5',
            zIndex: 8,
            boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
            fontSize: 12,
            lineHeight: 1.4,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 7,
            }}
          >
            <div>
              <div style={{ fontWeight: 'bold', fontSize: 14 }}>
                {inspectedUnit.name}
              </div>
              <div style={{ opacity: 0.75, fontSize: 11 }}>
                {inspectedUnit.player === 'player1'
                  ? 'Игрок 1 (Синие)'
                  : 'Игрок 2 (Красные)'}
                {' · '}
                {inspectedUnit.hp}/{inspectedUnit.maxHp} Жизней
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInspectedUnitId(null)}
              title="Закрыть карточку"
              style={{
                flexShrink: 0,
                width: 22,
                height: 22,
                borderRadius: 5,
                border: '1px solid #55708a',
                background: '#243243',
                color: '#fff',
                cursor: 'pointer',
                lineHeight: 1,
              }}
            >
              ×
            </button>
          </div>

          <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
            <div style={{ width: 108, flexShrink: 0 }}>
              {inspectedUnit.cardImageUrl || inspectedUnit.imageUrl ? (
                <img
                  src={inspectedUnit.cardImageUrl ?? inspectedUnit.imageUrl ?? ''}
                  alt={inspectedUnit.name}
                  style={{
                    width: '100%',
                    maxHeight: 150,
                    objectFit: 'contain',
                    borderRadius: 6,
                    background: '#16212d',
                    display: 'block',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: 110,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 6,
                    background: '#16212d',
                    fontSize: 24,
                    fontWeight: 'bold',
                    opacity: 0.7,
                  }}
                >
                  {inspectedUnit.name.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div>
                Защита: {inspectedUnit.defensePool.defense}🛡 +{' '}
                {inspectedUnit.defensePool.agility}🌀
              </div>
              <div>Движение: {inspectedUnit.movement}</div>
              <div>Маркеры Времени: {inspectedUnit.timeMarkers}</div>
              {(inspectedUnit.keywords ?? []).length > 0 && (
                <div style={{ marginTop: 4, opacity: 0.85 }}>
                  {(inspectedUnit.keywords ?? []).slice(0, 4).join(' · ')}
                </div>
              )}
              {inspectedTargetNote && (
                <div
                  style={{
                    marginTop: 6,
                    padding: '4px 6px',
                    borderRadius: 5,
                    background: '#22313f',
                    color: '#d9e6f2',
                    fontSize: 11,
                  }}
                >
                  {inspectedTargetNote}
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              marginTop: 8,
              paddingTop: 7,
              borderTop: '1px solid #3a5068',
            }}
          >
            <b style={{ fontSize: 12 }}>Артефакты</b>
            {inspectedArtifacts.length > 0 ? (
              <ul
                style={{
                  margin: '3px 0 0',
                  paddingLeft: 17,
                  color: '#f0d9a0',
                }}
              >
                {inspectedArtifacts.map(artifact => (
                  <li key={artifact}>{artifact}</li>
                ))}
              </ul>
            ) : (
              <div style={{ opacity: 0.65, marginTop: 2 }}>
                Артефактов нет
              </div>
            )}
          </div>

          {inspectedEquipment.length > 0 && (
            <div
              style={{
                marginTop: 7,
                paddingTop: 7,
                borderTop: '1px solid #3a5068',
              }}
            >
              <b style={{ fontSize: 12 }}>Снаряжение</b>
              <div style={{ opacity: 0.85, marginTop: 2 }}>
                {inspectedEquipment.join(' · ')}
              </div>
            </div>
          )}
        </div>
      )}

      {/* «Возвращение»: выставление убитой миниатюры в своей зоне. */}
      {returnRequest && returnUnit && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            maxWidth: 340,
            background: 'rgba(24, 38, 30, 0.96)',
            border: '1px solid #6f9a6a',
            borderRadius: 8,
            padding: 12,
            fontSize: 13,
            color: '#d8f0d0',
          }}
        >
          <div style={{ fontWeight: 'bold', fontSize: 15, marginBottom: 6 }}>
            Возвращение
          </div>
          <div>«{returnUnit.name}» возвращается с 1 Жизнью в вашу Зону Расстановки.</div>
          <div style={{ opacity: 0.8, marginTop: 4 }}>
            Кликните гекс в подсвеченной зоне, затем подтвердите.
          </div>
          {pendingReturnHex && (
            <div style={{ marginTop: 8 }}>
              Гекс выбран
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button
              type="button"
              disabled={!pendingReturnHex}
              onClick={() => {
                if (pendingReturnHex && placeReturnedUnit(pendingReturnHex)) {
                  setPendingReturnHex(null);
                }
              }}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: pendingReturnHex ? 'pointer' : 'not-allowed',
                opacity: pendingReturnHex ? 1 : 0.5,
                fontSize: 12,
              }}
            >
              Выставить
            </button>
            <button
              type="button"
              onClick={() => setPendingReturnHex(null)}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#243243',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Сбросить выбор
            </button>
          </div>
        </div>
      )}

      {ghostGateRequest && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            maxWidth: 340,
            background: 'rgba(24, 34, 42, 0.96)',
            border: '1px solid #6a9ac9',
            borderRadius: 8,
            padding: 12,
            fontSize: 13,
            color: '#d0e8ff',
          }}
        >
          <div style={{ fontWeight: 'bold', fontSize: 15, marginBottom: 6 }}>
            {ghostGateRequest.title}
          </div>
          <div>Выберите Гекс в своей Зоне Расстановки.</div>
          {pendingGhostGateHex && (
            <div style={{ marginTop: 8 }}>
              Гекс выбран
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button
              type="button"
              disabled={!pendingGhostGateHex}
              onClick={() => {
                if (pendingGhostGateHex) {
                  placeGhostGateUnit(pendingGhostGateHex);
                  setPendingGhostGateHex(null);
                }
              }}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: pendingGhostGateHex ? 'pointer' : 'not-allowed',
                opacity: pendingGhostGateHex ? 1 : 0.5,
                fontSize: 12,
              }}
            >
              Выставить
            </button>
            <button
              type="button"
              onClick={() => setPendingGhostGateHex(null)}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#243243',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Сбросить выбор
            </button>
          </div>
        </div>
      )}

      {hexRequest && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            maxWidth: 340,
            background: 'rgba(34, 26, 48, 0.96)',
            border: '1px solid #8a6ac9',
            borderRadius: 8,
            padding: 12,
            fontSize: 13,
            color: '#e0d0ff',
          }}
        >
          <div style={{ fontWeight: 'bold', fontSize: 15, marginBottom: 6 }}>
            {hexRequest.title}
          </div>
          <div>Выберите подсвеченный Гекс/Гексон на поле.</div>
          {pendingGodHexChoice && (
            <div style={{ marginTop: 8 }}>
              Гекс выбран
              {pendingGodWhirlwindId
                ? ' — Эфирный Вихрь'
                : hasTerrainAtPendingHex
                  ? ' — элемент ландшафта'
                  : ''}
            </div>
          )}
          {hasWhirlwindAtPendingHex && hasTerrainAtPendingHex && (
            <button
              type="button"
              onClick={() =>
                setPendingGodWhirlwindId(current =>
                  current
                    ? null
                    : (pendingGodHexKey
                        ? whirlwindOptionByHex.get(pendingGodHexKey) ?? null
                        : null),
                )
              }
              style={{
                marginTop: 6,
                width: '100%',
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#3a2f1f',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              {pendingGodWhirlwindId
                ? 'Сделать целью элемент ландшафта'
                : 'Сделать целью Эфирный Вихрь'}
            </button>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button
              type="button"
              disabled={!pendingGodHexChoice}
              onClick={() => {
                if (pendingGodHexChoice) {
                  chooseGodHex(
                    pendingGodHexChoice,
                    pendingGodWhirlwindId ?? undefined,
                  );
                  setPendingGodHexChoice(null);
                  setPendingGodWhirlwindId(null);
                }
              }}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: pendingGodHexChoice ? 'pointer' : 'not-allowed',
                opacity: pendingGodHexChoice ? 1 : 0.5,
                fontSize: 12,
              }}
            >
              Подтвердить
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingGodHexChoice(null);
                setPendingGodWhirlwindId(null);
              }}
              style={{
                flex: 1,
                padding: '7px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#243243',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Сбросить выбор
            </button>
          </div>
        </div>
      )}

      {/* Панель Шага 3 «Расстановка»: очередь миниатюр текущего игрока. */}
      {isDeployment && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            width: 240,
            maxHeight: '70%',
            overflowY: 'auto',
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #4a6a8a',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#dbeafe',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>
            Шаг 3: расстановка
            {deployingPlayer ? (deployingPlayer === 'player1' ? ' — Игрок 1' : ' — Игрок 2') : ''}
          </div>
          <div style={{ marginBottom: 8, opacity: 0.8, lineHeight: 1.35 }}>
            Выберите миниатюру и кликните гекс своей зоны. Очередь: по одной Миниатюре.
          </div>
          {pendingDeploy.length === 0 ? (
            <>
              <div style={{ opacity: 0.7 }}>Очередь пуста.</div>
              <button
                type="button"
                onClick={() => finishDeployment()}
                style={{
                  marginTop: 8,
                  width: '100%',
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: '1px solid #55708a',
                  background: '#33506d',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Передать расстановку
              </button>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {pendingDeploy.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedDeployId(item.id)}
                  style={{
                    textAlign: 'left',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: `1px solid ${item.id === activeDeployId ? '#c9a227' : '#3a4a5d'}`,
                    background: item.id === activeDeployId ? '#2a3a52' : '#1a2632',
                    color: '#dbeafe',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  {item.name}
                  <span style={{ opacity: 0.6 }}> · {item.points} очк.</span>
                </button>
              ))}
            </div>
          )}
          {activeDeployId && activeDeployUnit && !hugeMustDeploy(gameState, activeDeployUnit) && (
            <button
              type="button"
              onClick={() => {
                deployToReserve(activeDeployId);
                setSelectedDeployId(null);
              }}
              style={{
                marginTop: 8,
                width: '100%',
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background: '#3a2e1e',
                color: '#f0d9a0',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              В Резерв (не помещается в зону)
            </button>
          )}
          {activeDeployUnit && hasAbility(activeDeployUnit, 'АТАКА С ФЛАНГА') && (
            <button
              type="button"
              onClick={() => {
                deployToFlank(activeDeployUnit.id);
                setSelectedDeployId(null);
              }}
              style={{
                marginTop: 8,
                width: '100%',
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #6b5bb5',
                background: '#332b52',
                color: '#e8ddff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Оставить для Атаки с Фланга
            </button>
          )}
          {activeDeployUnit &&
            (hasAbility(activeDeployUnit, 'ЗАСАДА') ||
              hasAbility(activeDeployUnit, 'ЛЕСНАЯ ЗАСАДА')) && (
              <button
                type="button"
                onClick={() => {
                  deployToAmbush(activeDeployUnit.id);
                  setSelectedDeployId(null);
                }}
                style={{
                  marginTop: 8,
                  width: '100%',
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: '1px solid #4f7d62',
                  background: '#20362a',
                  color: '#d8f0df',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Оставить для Засады
              </button>
            )}
          {activeDeployUnit &&
            (activeDeployUnit.size === 'largeInfantry' ||
              activeDeployUnit.size === 'huge' ||
              Boolean(activeDeployUnit.defenseArcs)) && (
              <button
                type="button"
                onClick={() => rotateUnit(activeDeployUnit.id)}
                style={{
                  marginTop: 8,
                  width: '100%',
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: '1px solid #55708a',
                  background: '#33506d',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {activeDeployUnit.defenseArcs ? 'Повернуть сектор' : 'Повернуть след'} ({(activeDeployUnit.orientation ?? 0) + 1}/
                {activeDeployUnit.defenseArcs ? 6 : orientationCount(activeDeployUnit.size)})
              </button>
            )}
          {selectedDeployHex && activeDeployId && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #3a4a5d' }}>
              <div style={{ marginBottom: 6 }}>
                Гекс выбран. Кликните другой, чтобы поменять.
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    if (deployUnit(activeDeployId, selectedDeployHex)) {
                      setSelectedDeployId(null);
                    }
                  }}
                  style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #8a6a3a', background: '#4a3f1f', color: '#fff', cursor: 'pointer', fontSize: 12 }}
                >
                  Подтвердить
                </button>
                <button
                  type="button"
                  onClick={() => closeSelection()}
                  style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #55708a', background: '#243243', color: '#fff', cursor: 'pointer', fontSize: 12 }}
                >
                  Отмена
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Резерв в Фазе IV: ввод миниатюры на поле с −1 Маркером Времени. */}
      {airborneUnits.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #55708a',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#dbeafe',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>В небе</div>
          {airborneUnits.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => beginActivation(item.id)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                marginBottom: 4,
                padding: '6px 8px',
                borderRadius: 5,
                border: '1px solid #55708a',
                background: '#33506d',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              {item.name} — Удар с Небес
            </button>
          ))}
        </div>
      )}

      {undergroundUnits.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: airborneUnits.length > 0 ? 105 : 12,
            left: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #8a6a3a',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#f0d9a0',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>Под землёй</div>
          {undergroundUnits.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => beginActivation(item.id)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                marginBottom: 4,
                padding: '6px 8px',
                borderRadius: 5,
                border: '1px solid #8a6a3a',
                background: '#4a3f1f',
                color: '#fff',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              {item.name} — Выйти на поверхность
            </button>
          ))}
        </div>
      )}

      {reserveUnits.length > 0 && !reserveUnitId && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #8a6a3a',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#f0d9a0',
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>Резерв</div>
          {reserveUnits.map(item => {
            const { anchors: options, canSkip } = reservePlacementOptions(gameState, item);
            return (
              <div key={item.id} style={{ marginBottom: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    if (!options.length) {
                      skipReserveDeployment(item.id);
                      return;
                    }
                    openSelection({
                      kind: 'hex',
                      title: `Резерв: выставьте «${item.name}»`,
                      required: true,
                      options: options.map(hex => ({
                        id: hexKey(hex),
                        label: `${hex.q},${hex.r}`,
                      })),
                      payload: { purpose: 'reserveHex', unitId: item.id },
                    });
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    marginBottom: 4,
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid #3a4a5d',
                    background: '#1a2632',
                    color: '#dbeafe',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  {item.name}{!options.length && ' — нет места, завершить активацию'}
                </button>
                {canSkip && options.length > 0 && (
                  <button
                    type="button"
                    onClick={() => skipReserveDeployment(item.id)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '5px 8px',
                      borderRadius: 6,
                      border: '1px solid #6a5a3a',
                      background: '#3a2f1f',
                      color: '#f0d9a0',
                      cursor: 'pointer',
                      fontSize: 11,
                    }}
                  >
                    Остаться в Резерве
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {reserveUnitId && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #c9a227',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#f0d9a0',
          }}
        >
          {reserveUnit && hasAbility(reserveUnit, 'ВЫСОКИЙ ПОЛЕТ')
            ? 'Кликните гекс в пределах 3 Гексонов от своей Зоны, чтобы выставить миниатюру.'
            : 'Кликните гекс в своей зоне, чтобы ввести миниатюру из Резерва.'}
          {reserveUnit && reservePlacementOptions(gameState, reserveUnit).canSkip && (
            <button
              type="button"
              onClick={() => skipReserveDeployment(reserveUnit.id)}
              style={{
                display: 'block',
                marginTop: 6,
                width: '100%',
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid #6a5a3a',
                background: '#3a2f1f',
                color: '#f0d9a0',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Остаться в Резерве
            </button>
          )}
          <button
            type="button"
            onClick={() => closeSelection()}
            style={{
              display: 'block',
              marginTop: 6,
              width: '100%',
              padding: '4px 8px',
              borderRadius: 6,
              border: '1px solid #3a4a5d',
              background: '#1a2632',
              color: '#dbeafe',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            Отмена
          </button>
        </div>
      )}

      {/* Управление камерой */}
      <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button type="button" style={buttonStyle} title="Приблизить" onClick={() => zoomAtCenter(1.3)}>+</button>
        <button type="button" style={buttonStyle} title="Отдалить" onClick={() => zoomAtCenter(1 / 1.3)}>−</button>
        <button type="button" style={buttonStyle} title="Сбросить вид" onClick={() => setView(defaultView())}>⟲</button>
      </div>

      {!pendingMoveAnchor && movePathOptions.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #4a6a8a',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#dbeafe',
            maxWidth: 260,
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 4 }}>Маршрут движения</div>
          Кликните соседний подсвеченный Гекс, чтобы начать маршрут. Клик по
          дальней цели подставит кратчайший путь.
        </div>
      )}

      {pendingMoveAnchor && activation?.selectedActionId && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            background: 'rgba(15, 24, 34, 0.94)',
            border: '1px solid #c9a227',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            color: '#dbeafe',
            maxWidth: 240,
          }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: 6 }}>Маршрут перемещения</div>
          <div style={{ opacity: 0.85, marginBottom: 8 }}>
            Шагов: {pendingMovePath.length - 1}. Конец: {pendingMoveAnchor.q},{pendingMoveAnchor.r}.
            {' '}Кликайте соседние подсвеченные Гексы, чтобы продлить маршрут,
            или Гекс на маршруте, чтобы сократить его.
          </div>
          <div style={{ opacity: canConfirmMove ? 0.9 : 0.65, marginBottom: 8 }}>
            {canConfirmMove
              ? 'Можно завершить движение в этой точке.'
              : 'В этой точке нельзя остановиться — выберите следующий шаг или сократите маршрут.'}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!canConfirmMove || Boolean(moveAnimation)}
              onClick={() => {
                if (!pendingMoveAnchor || !activeMoveUnit || !canConfirmMove) return;
                playMoveAnimation(
                  activeMoveUnit.id,
                  pendingMovePath,
                  pendingMoveAnchor,
                );
              }}
              style={{
                flex: '1 1 100%',
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #8a6a3a',
                background:
                  canConfirmMove && !moveAnimation ? '#4a3f1f' : '#2a2a2a',
                color: canConfirmMove && !moveAnimation ? '#fff' : '#888',
                cursor:
                  canConfirmMove && !moveAnimation
                    ? 'pointer'
                    : 'not-allowed',
                fontSize: 12,
              }}
            >
              {moveAnimation ? 'Движение…' : 'Пройти по маршруту'}
            </button>
            <button
              type="button"
              disabled={Boolean(moveAnimation)}
              onClick={() =>
                setPendingMovePath(current =>
                  current.length > 2 ? current.slice(0, -1) : [],
                )
              }
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#243243',
                color: moveAnimation ? '#888' : '#fff',
                cursor: moveAnimation ? 'not-allowed' : 'pointer',
                fontSize: 12,
              }}
            >
              Убрать шаг
            </button>
            <button
              type="button"
              disabled={Boolean(moveAnimation)}
              onClick={() => setPendingMovePath([])}
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid #55708a',
                background: '#243243',
                color: moveAnimation ? '#888' : '#fff',
                cursor: moveAnimation ? 'not-allowed' : 'pointer',
                fontSize: 12,
              }}
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      <div style={{
        position: 'absolute', bottom: 10, left: 12,
        fontSize: 12, color: '#9ecbff', opacity: 0.75, pointerEvents: 'none',
      }}>
        Колесо мыши — зум, перетаскивание — панорама
      </div>

      {deathFogRadius > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: 34,
            right: 60,
            padding: '6px 10px',
            border: '1px solid #b03a46',
            borderRadius: 7,
            background: 'rgba(74, 29, 36, 0.94)',
            color: '#ffd7dc',
            fontSize: 12,
            lineHeight: 1.3,
            maxWidth: 'calc(100% - 84px)',
            pointerEvents: 'none',
          }}
        >
          Смертоносный Туман: {deathFogRadius} Гекс. от длинных краёв · 2
          ядовитого урона и «Отравлен» в конце хода
        </div>
      )}
    </div>
  );
};

export default HexGrid;
