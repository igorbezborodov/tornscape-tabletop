/**
 * Завершение Активации при открытом окне последнего шага атаки:
 * урон должен примениться автоматически, а не оставлять висящее окно боя.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, HexCoord, Unit } from '../src/types/game';

const expect = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = tag;
  return selection;
};
const bare = (unit: Unit, position: HexCoord): Unit => ({
  ...unit,
  position,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 20,
  maxHp: 20,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
  orientation: 0,
});
const tile: ActionTile = {
  id: 'finish-activation-strike',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const setup = () => {
  useGameStore.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = useGameStore.getState();
  const attackerBase = base.units.find(unit => unit.player === 'player1')!;
  const targetBase = base.units.find(unit => unit.player === 'player2')!;
  const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
  const targetHex = hexNeighbors(center).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  const attacker = bare(attackerBase, center);
  attacker.attackTiles = [tile];
  const target = bare(targetBase, targetHex);
  useGameStore.setState({
    units: base.units.map(unit => {
      if (unit.id === attacker.id) return attacker;
      if (unit.id === target.id) return target;
      return { ...unit, deployed: false, reserve: false, hp: 1 };
    }),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: tile.id,
      selectedTargetId: target.id,
      targetConfirmed: true,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
    },
    defenseChoice: 'defend',
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  });
  Math.random = () => 0;
  useGameStore.getState().confirmAttack(target.id, { skipReactions: true });
  for (
    let step = 0;
    step < 20 && useGameStore.getState().pendingAttackStage;
    step += 1
  ) {
    const stage = useGameStore.getState().pendingAttackStage!;
    if (stage.phase === 'damage') break;
    useGameStore.getState().continueAttack(true);
  }
  return { attacker, target };
};

// 1. Нажатие «Завершить Активацию» на шаге урона применяет урон.
{
  const { target } = setup();
  const hpBefore = useGameStore
    .getState()
    .units.find(unit => unit.id === target.id)!.hp;
  expect(
    useGameStore.getState().pendingAttackStage?.phase === 'damage',
    'Атака не дошла до шага урона',
  );
  useGameStore.getState().finishActivation();
  const after = useGameStore.getState();
  const hpAfter = after.units.find(unit => unit.id === target.id)!.hp;
  expect(
    after.pendingAttackStage === null,
    'После завершения Активации осталось окно атаки',
  );
  expect(hpAfter < hpBefore, 'Урон не применился при завершении Активации');
  expect(!after.activation, 'Активация не завершилась после применения урона');
}

// 2. Старое сохранение, где Активация уже завершилась: окно атаки
//    восстанавливается, а урон применяется при завершении.
{
  const { target } = setup();
  expect(
    useGameStore.getState().pendingAttackStage?.phase === 'damage',
    'Вторая атака не дошла до шага урона',
  );
  const snapshot = Object.fromEntries(
    Object.entries(useGameStore.getState()).filter(
      ([, value]) => typeof value !== 'function',
    ),
  ) as Record<string, unknown>;
  snapshot.activation = null;
  snapshot.activeUnitId = null;
  snapshot.currentPlayer = 'player2';
  useGameStore.getState().hydrateGame(snapshot);
  const restored = useGameStore.getState();
  expect(
    restored.activation?.selectedActionId === tile.id,
    'Старое сохранение не восстановило окно атаки',
  );
  const hpBefore = restored.units.find(unit => unit.id === target.id)!.hp;
  restored.finishActivation();
  const after = useGameStore.getState();
  expect(
    after.pendingAttackStage === null,
    'Восстановленное окно атаки не закрылось',
  );
  expect(
    after.units.find(unit => unit.id === target.id)!.hp < hpBefore,
    'Урон не применился в восстановленном окне атаки',
  );
}

console.log('OK: завершение Активации применяет урон висящей атаки');
