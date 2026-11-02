/**
 * «Печать Запретного Имени»: носитель Амулета может пожертвовать союзника
 * и полностью игнорировать урон. Жертва выбирается игроком, от неё можно
 * отказаться, а срабатывание возможно и при несмертельном уроне.
 */
import { hasAbility } from '../src/lib/abilities';
import type { AttackContext, StagedAttack } from '../src/lib/combat';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  DieResult,
  RosterUnitInput,
} from '../src/types/game';

const sword: ActionTile = {
  id: 'seal-forbidden-sword',
  name: 'Тестовая атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  abilities: RosterUnitInput['abilities'] = [],
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 5,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [sword],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities,
  equipment: [],
});

const die = (id: string, type: DieResult['type'], face: DieResult['face']): DieResult => ({
  id,
  type,
  face,
});

const prepare = (choice: 'seal' | null, targetHp = 5) => {
  useGameStore
    .getState()
    .startGameWithRosters(
      [unit('seal-attacker')],
      [
        unit('seal-target', [{ name: 'АМУЛЕТ ЗАПРЕТНОГО ИМЕНИ' }]),
        unit('seal-bearer', [
          {
            name: 'ПЕЧАТЬ ЗАПРЕТНОГО ИМЕНИ',
            text: 'Может игнорировать урон по носителю Амулета.',
          },
        ]),
      ],
      { scenario: 'meetingEngagement', hazard: 'none' },
    );
  const base = useGameStore.getState();
  const attacker = base.units.find(entry => entry.name === 'seal-attacker')!;
  const target = base.units.find(entry => entry.name === 'seal-target')!;
  const seal = base.units.find(entry => entry.name === 'seal-bearer')!;
  if (!hasAbility(target, 'АМУЛЕТ ЗАПРЕТНОГО ИМЕНИ')) {
    throw new Error('У цели не распознан Амулет Запретного Имени');
  }
  if (!hasAbility(seal, 'ПЕЧАТЬ ЗАПРЕТНОГО ИМЕНИ')) {
    throw new Error('У союзника не распознана Печать Запретного Имени');
  }
  const attackDice = [die('seal-hit', 'attack', 'success')];
  const defenseDice = [die('seal-defense', 'defense', 'blank')];
  const ctx: AttackContext = {
    action: sword,
    kind: 'melee',
    defender: {
      name: target.name,
      size: 'infantry',
      defensePool: { defense: 0, agility: 0 },
      maxHp: 5,
    },
  };
  const staged: StagedAttack = {
    ctx,
    targetName: target.name,
    steps: [],
    attackDice,
    attackAfterAgility: attackDice,
    defenseDice,
    phase: 'comparison',
    attackerStep4: 0,
    defenderStep5: 0,
    defenderStep8: 0,
    attackerStep9: 0,
    attackCrystalUsed: false,
    defenseCrystalUsed: false,
  };
  useGameStore.setState({
    units: base.units.map(entry => {
      if (entry.id === attacker.id) {
        return {
          ...entry,
          deployed: true,
          hp: 5,
          timeMarkers: 2,
          position: { q: 0, r: 0 },
        };
      }
      if (entry.id === target.id) {
        return {
          ...entry,
          deployed: true,
          hp: targetHp,
          position: { q: 1, r: 0 },
        };
      }
      if (entry.id === seal.id) {
        return {
          ...entry,
          deployed: true,
          hp: 5,
          position: { q: 0, r: 1 },
        };
      }
      return entry;
    }),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: sword.id,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      selectedTargetId: target.id,
      targetConfirmed: true,
      counterOptions: [],
      pendingCounters: [],
      startPosition: { q: 0, r: 0 },
    },
    pendingAttackStage: {
      attackerId: attacker.id,
      targetId: target.id,
      phase: 'comparison',
      attackDice,
      defenseDice,
      steps: [],
      ctx,
      staged,
    },
    pendingAttack: null,
    pendingStep11: null,
    pendingActionRoll: null,
    pendingGodCard: null,
    godReactionWindow: null,
    godStack: [],
    pendingFreeAttackPlan: null,
    selectionStack: [],
    logs: [],
    ethereal: emptyEtherealState(),
    matchFinished: false,
  });
  useGameStore.getState().chooseSealSacrifice(choice === 'seal' ? seal.id : null);
  return { attacker, target, seal };
};

// Явная жертва при несмертельном уроне: урон игнорируется.
{
  const prepared = prepare('seal');
  const chosen = useGameStore.getState().pendingAttackStage?.sealSacrificeId;
  if (chosen !== prepared.seal.id) {
    throw new Error(`Выбор Печати не сохранился: ${chosen}`);
  }
  useGameStore.getState().continueAttack();
  useGameStore.getState().continueAttack();
  const after = useGameStore.getState();
  if (!after.units.find(entry => entry.name === 'seal-bearer')?.dead) {
    throw new Error('Союзник с Печатью не погиб');
  }
  if (after.units.find(entry => entry.name === 'seal-target')?.hp !== 5) {
    throw new Error('Урон не был проигнорирован Печатью');
  }
  if (!after.logs.some(entry => entry.text.includes('Печать Запретного Имени'))) {
    throw new Error('В журнале нет записи о жертве Печати');
  }
  if (prepared.seal.hp !== 5) {
    throw new Error('Подготовка Печати изменила Жизни союзника');
  }
}

// Отказ от жертвы: урон применяется.
{
  prepare(null);
  useGameStore.getState().continueAttack();
  useGameStore.getState().continueAttack();
  const after = useGameStore.getState();
  if (after.units.find(entry => entry.name === 'seal-bearer')?.dead) {
    throw new Error('Печать погибла, хотя игрок отказался');
  }
  if (after.units.find(entry => entry.name === 'seal-target')?.hp !== 3) {
    throw new Error('Урон не применился после отказа от Печати');
  }
}

// Смертельный урон и отказ: автоматической жертвы быть не должно.
{
  prepare(null, 2);
  useGameStore.getState().continueAttack();
  useGameStore.getState().continueAttack();
  const after = useGameStore.getState();
  if (after.units.find(entry => entry.name === 'seal-bearer')?.dead) {
    throw new Error('Печать пожертвована автоматически, хотя игрок отказался');
  }
  if (!after.units.find(entry => entry.name === 'seal-target')?.dead) {
    throw new Error('Цель должна погибнуть после отказа от Печати');
  }
}

console.log('seal-forbidden-name-smoke: ok');
