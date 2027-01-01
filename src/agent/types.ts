import type {
  DeploymentZone,
  DomainSlug,
  GodCardInput,
  HexCoord,
  PlayerId,
  PoisonCloud,
  ScenarioMarker,
  SetupStage,
  SmokeCharge,
  TerrainData,
  TurnPhase,
  Unit,
  Whirlwind,
} from '../types/game';
import type {
  MatchScore,
  PlayerScenarioStats,
  ScenarioId,
} from '../lib/scenarios';

/** Сложность влияет на качество решений, но не на доступ к скрытой информации. */
export type AgentDifficulty = 'easy' | 'normal' | 'hard';

/** Характер агента задаёт приоритеты между риском, уроном и ПО сценария. */
export type AgentProfile = 'balanced' | 'aggressive' | 'defensive' | 'objective';

export type ControllerConfig =
  | { kind: 'human' }
  | {
      kind: 'bot';
      profile: AgentProfile;
      difficulty: AgentDifficulty;
      /** Сид детерминированных решений агента. */
      seed: number;
    };

export type AgentConfig = {
  player1: ControllerConfig;
  player2: ControllerConfig;
  observer: {
    paused: boolean;
    /** Задержка между командами в миллисекундах; 0 — без задержки. */
    speed: number;
  };
};

export type AgentPromptKind =
  | 'setupInitiative'
  | 'setupAttacker'
  | 'setupZone'
  | 'deployment'
  | 'deploymentComplete'
  | 'startOfTurn'
  | 'drawGodCard'
  | 'initiativeRoll'
  | 'initiativeAdvance'
  | 'initiativeChoice'
  | 'activationSelect'
  | 'actionSelect'
  | 'movement'
  | 'attackTarget'
  | 'regionAttack'
  | 'attackConfirm'
  | 'attackStage'
  | 'reaction'
  | 'step11'
  | 'externalDamage'
  | 'areaTarget'
  | 'freeAttackPlan'
  | 'actionRoll'
  | 'godCard'
  | 'selection'
  | 'abilityChoice'
  | 'officer'
  | 'scenarioRole'
  | 'hunterMark'
  | 'mulLink'
  | 'whirlwindDomain'
  | 'whirlwindMovement'
  | 'endOfTurn'
  | 'potion'
  | 'faithAction'
  | 'sealFaith'
  | 'lifeConduit'
  | 'deathConduit'
  | 'smokeCharge'
  | 'foretell'
  | 'spoilage'
  | 'feast'
  | 'takeItem'
  | 'rampageCancel'
  | 'bellyEmptying'
  | 'surface'
  | 'flankEntry'
  | 'ambushEntry'
  | 'ghostGate'
  | 'deathSave'
  | 'ethereal'
  | 'etherealCopyAttack'
  | 'none';

export type AgentOption = {
  id: string;
  label: string;
  detail?: string;
  disabled?: boolean;
};

export type AgentPrompt = {
  /** Стабильный идентификатор окна: позволяет раннеру не повторять решение. */
  id: string;
  kind: AgentPromptKind;
  player: PlayerId;
  title: string;
  options: AgentOption[];
  required: boolean;
  selectedIds?: string[];
  payload?: Record<string, unknown>;
};

/**
 * Наблюдение игрока. Все миниатюры и поле открыты, но рука Карт Богов
 * противника и его закрытые ресурсы сюда не попадают.
 */
export type AgentObservation = {
  player: PlayerId;
  turn: number;
  phase: TurnPhase;
  setupStage: SetupStage;
  currentPlayer: PlayerId;
  activeUnitId: string | null;
  units: Unit[];
  grid: HexCoord[];
  hexsonCenters: Set<string>;
  terrain: Map<string, TerrainData>;
  whirlwinds: Whirlwind[];
  poisonClouds: PoisonCloud[];
  smokeCharges: SmokeCharge[];
  scenarioMarkers: ScenarioMarker[];
  scenario: ScenarioId;
  deploymentZones: DeploymentZone[];
  ownHand: GodCardInput[];
  ownFaithByDomain: Record<DomainSlug, number>;
  ownCrystals: number;
  ownStats: PlayerScenarioStats;
  opponentStats: PlayerScenarioStats;
  score: MatchScore | null;
  godPriority: PlayerId | null;
  prompt: AgentPrompt | null;
};

export type AgentCommand =
  | { type: 'promptOption'; optionId: string }
  | { type: 'prepareGodCard'; slug: string }
  | {
      type: 'convertEtherToFaith';
      player: PlayerId;
      domain: DomainSlug;
      amount: number;
    }
  | { type: 'beginActivation'; unitId: string }
  | { type: 'rotateUnit'; unitId: string; orientation?: number }
  | { type: 'activateFromReserve'; unitId: string; hex: HexCoord }
  | { type: 'skipReserveDeployment'; unitId: string }
  | { type: 'deployUnit'; unitId: string; hex: HexCoord; orientation?: number }
  | { type: 'deployToReserve'; unitId: string }
  | { type: 'deployToFlank'; unitId: string }
  | { type: 'deployToAmbush'; unitId: string }
  | { type: 'finishDeployment' }
  | { type: 'chooseHunterMark'; targetId: string }
  | { type: 'discardEquipment'; unitId: string; slug: string }
  | { type: 'selectAction'; actionId: string }
  | { type: 'move'; to: HexCoord; path?: HexCoord[] }
  | { type: 'selectAttackTarget'; targetId: string }
  | { type: 'rotateRegionAttack'; orientation: number }
  | { type: 'confirmRegionAttack' }
  | {
      type: 'confirmAttack';
      areaHexson?: HexCoord;
      targetId: string;
      evasion?: boolean;
      skipReactions?: boolean;
      skipAgility?: boolean;
      /** «Мультиатака»: выбранные дополнительные цели. */
      secondaryMultiTargets?: string[];
    }
  | { type: 'finishActivation' }
  | {
      type: 'declareReaction';
      unitId: string;
      reaction: 'defend' | 'counterAttack' | 'action';
      reactionTargetId?: string;
      tileId?: string;
    }
  | { type: 'setDefenseChoice'; choice: 'defend' | 'evasion' }
  | { type: 'setCounterDefenseChoice'; choice: 'defend' | 'evasion' }
  | { type: 'advancePhase' }
  | { type: 'rollInitiative' }
  | { type: 'endTurn' }
  | { type: 'startWhirlwindMovement' }
  | { type: 'selectWhirlwind'; whirlwindId: string }
  | { type: 'rollWhirlwindMovement' }
  | { type: 'rotateWhirlwind'; orientation: number };

export type AgentDecision = {
  promptId: string;
  command: AgentCommand;
  /** Краткое объяснение для журнала решений и панели наблюдателя. */
  rationale: string;
  /** Оценка выбранного варианта; больше — лучше. */
  score?: number;
  /** Оценки альтернатив для отладки. */
  alternatives?: Array<{ command: AgentCommand; score: number; reason?: string }>;
};
