/**
 * Концентрация берёт напечатанный пул плитки: у Некрокампфвагена-орудия
 * это +2 зелёных кубика, а не +1 красный.
 */
import { readFileSync } from 'node:fs';
import {
  previewAttackPool,
  type AttackContext,
} from '../src/lib/combat';
import { cardActionToTile } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  RosterUnitInput,
  Unit,
} from '../src/types/game';

const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

const cards = JSON.parse(
  readFileSync('data/unit-cards.json', 'utf8'),
) as { units: Array<{ slug: string; actions: Array<Record<string, unknown>> }> };
const heroCards = JSON.parse(
  readFileSync('data/hero-cards.json', 'utf8'),
) as { units: Array<{ slug: string; actions: Array<Record<string, unknown>> }> };
const concentrationPools: Array<[string, [number, number, number]]> = [
  ['sharifa', [0, 1, 0]],
  ['sharifa_glider', [0, 1, 0]],
  ['inquisitor_musket', [1, 0, 1]],
  ['deathbringer', [1, 0, 1]],
  ['lindwurm_blackthorn', [0, 0, 1]],
  ['tir_rakib_tower', [0, 1, 1]],
  ['nckpfw_1_vernichter', [0, 0, 2]],
  ['nckpfw_1_cannon', [0, 0, 2]],
  ['stahlreicher_1_gas', [0, 0, 2]],
  ['stahlreicher_1_vernichter', [0, 0, 2]],
  ['kellantra', [1, 0, 1]],
  ['morven_mounted', [1, 1, 0]],
];
for (const [slug, expected] of concentrationPools) {
  const source = [...cards.units, ...heroCards.units].find(
    unit => unit.slug === slug,
  );
  const tile = source?.actions.find(
    item => typeof item.name === 'string' && /КОНЦЕНТРАЦИЯ/i.test(item.name),
  );
  if (!tile) throw new Error(`Нет Концентрации у ${slug}`);
  const pool = (tile.pool ?? {}) as {
    attack?: number;
    mastery?: number;
    agility?: number;
  };
  const actual = [pool.attack ?? 0, pool.mastery ?? 0, pool.agility ?? 0];
  expect(
    actual.join('/') === expected.join('/'),
    `${slug}: Концентрация ${actual.join('/')}, ожидалось ${expected.join('/')}`,
  );
}
const card = cards.units.find(unit => unit.slug === 'nckpfw_1_cannon')!;
const action = (name: string): ActionTile => {
  const source = card.actions.find(item => item.name === name)!;
  return cardActionToTile(
    { ...source, id: `nckpfw_1_cannon:${name}` } as never,
  );
};
const shot = action('ВЫСТРЕЛ ЯДРОМ');
const concentration = action('КОНЦЕНТРАЦИЯ');
expect(
  concentration.pool?.agility === 2 &&
    (concentration.pool?.attack ?? 0) === 0 &&
    (concentration.pool?.mastery ?? 0) === 0,
  'Концентрация танка должна быть +2 зелёных',
);

const context: AttackContext = {
  action: shot,
  kind: 'ranged',
  defender: {
    name: 'Цель',
    size: 'infantry',
    defensePool: { defense: 0, agility: 0 },
    maxHp: 5,
  },
  attackerBonuses: { concentrationAgility: 2 },
};
const pool = previewAttackPool(context);
expect(
  pool.attack === 1 && pool.agility === 2 && pool.mastery === 0,
  `Ожидался пул 1 красный + 2 зелёных, получено ${JSON.stringify(pool)}`,
);

const rosterUnit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
});
const store = useGameStore;
store.getState().startGameWithRosters(
  [rosterUnit('shooter')],
  [rosterUnit('target')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const baseShooter = base.units.find(unit => unit.player === 'player1')!;
const baseTarget = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.has(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;
const ready = (unit: Unit, patch: Partial<Unit> = {}): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  activated: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  timeMarkers: 0,
  ...patch,
});
const shooter = ready(baseShooter, {
  attackTiles: [shot, concentration],
  cardActions: true,
});
const target = ready(baseTarget, { position: targetHex });
store.setState({
  units: [shooter, target],
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingActivationGroupId: null,
  pendingOfficerActivation: null,
  pendingAbilityChoice: null,
  pendingGodCard: null,
  godReactionWindow: null,
  matchFinished: false,
});
store.getState().beginActivation(shooter.id);
store.getState().selectAction(concentration.id);
const after = store.getState().units.find(unit => unit.id === shooter.id)!;
expect(
  after.concentration === 0 &&
    after.concentrationPool?.agility === 2 &&
    (after.concentrationPool?.attack ?? 0) === 0,
  `Концентрация танка дала неверный пул: ${JSON.stringify({
    concentration: after.concentration,
    pool: after.concentrationPool,
  })}`,
);

console.log('concentration-colored-smoke: ok');
