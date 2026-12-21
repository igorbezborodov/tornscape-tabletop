import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { footprintAt } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';
import { fitsInZone, zoneHexKeys } from '../src/lib/setup';
import { fitsInDeploymentZone, hugeMustDeploy, reservePlacementOptions, useGameStore } from '../src/store/gameStore';
import { applyAgentCommand, deploymentPlacements, legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import type { MiniSize } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const p1Zone = zones.find(zone => zone.player === 'player1')!;
const p1ZoneKeys = zoneHexKeys(p1Zone);
const coverHex = base.grid.find(hex => p1ZoneKeys.has(hexKey(hex)))!;
if (!coverHex) throw new Error('В зоне расстановки нет Гекса для Руин');

for (const size of ['big', 'huge'] as MiniSize[]) {
  store.setState({
    ...base,
    setupStage: 'deployment',
    phase: 'startOfTurn',
    currentPlayer: 'player1',
    deployingPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(unit =>
      unit.id === p1.id
        ? {
            ...unit,
            size,
            orientation: 0,
            deployed: false,
            reserve: false,
            position: base.grid[0]!,
          }
        : { ...unit, deployed: false, reserve: false },
    ),
    deploymentZones: zones,
    terrain: new Map([
      [hexKey(coverHex), { type: 'ruins' as const, coverBonus: 0 }],
    ]),
    whirlwinds: [],
    poisonClouds: [],
    smokeCharges: [],
    selectionStack: [],
    ethereal: emptyEtherealState(),
    pendingTakeItem: null,
    pendingSurface: null,
    godStack: [],
    godPriority: null,
    pendingGodCard: null,
    matchFinished: false,
  });
  const state = store.getState();
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== 'deployment') {
    throw new Error(`${size}: не открылось окно расстановки`);
  }
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) {
    throw new Error(`${size}: нет команд расстановки`);
  }
  const unit = state.units.find(item => item.id === p1.id)!;
  const deployCommands = commands.filter(
    command => command.type === 'deployUnit',
  );
  const reserve = commands.find(
    command => command.type === 'deployToReserve',
  );
  if (deployCommands.length === 0 && !reserve) {
    throw new Error(`${size}: нет ни места выставления, ни Резерва`);
  }
  if (deployCommands.length === 0) {
    throw new Error(size + ': нет ни одного места выставления');
  }
  for (const command of deployCommands) {
    if (command.type !== 'deployUnit') continue;
    if (!fitsInDeploymentZone(state, p1Zone, unit, command.hex, command.orientation ?? 0)) {
      throw new Error(`${size}: команда выставляет Миниатюру за пределы зоны`);
    }
    const footprint = footprintAt(
      unit,
      command.hex,
      state.hexsonCenters,
      command.orientation,
    );
    if (
      size !== 'huge' &&
      footprint.hexes.some(hex => hexKey(hex) === hexKey(coverHex))
    ) {
      throw new Error(
        `${size}: команда предлагает Объёмный Ландшафт, который движок отклонит`,
      );
    }
  }
  const deploy = deployCommands[0];
  if (deploy && !applyAgentCommand(deploy)) {
    throw new Error(`${size}: команда расстановки не применилась`);
  }
  if (!deploy && reserve && !applyAgentCommand(reserve)) {
    throw new Error(`${size}: команда отправки в Резерв не применилась`);
  }
  const after = store.getState().units.find(unit => unit.id === p1.id)!;
  if (!after.deployed && !after.reserve) {
    throw new Error(`${size}: миниатюра не выставлена и не в Резерве`);
  }
}

// Строгая проверка всего следа по-прежнему нужна для Резерва.
const hugePartial = p1Zone.hexsons.find(center => {
  const footprint = footprintAt(
    { ...p1, size: 'huge' },
    center,
    base.hexsonCenters,
    0,
  );
  return footprint.hexes.some(hex => !p1ZoneKeys.has(hexKey(hex)));
});
if (hugePartial && fitsInZone(p1Zone, hugePartial, 'huge', 0)) {
  throw new Error('Огромная миниатюра выставлена за пределы зоны частично');
}

// Синтетическая проверка: один Гексон в зоне, два за её пределами.
const partialZone = {
  id: 'west' as const,
  player: 'player1' as const,
  hexsons: [{ q: 0, r: 0 }],
};
if (fitsInZone(partialZone, { q: 0, r: 0 }, 'huge', 0)) {
  throw new Error('Неполное размещение ошибочно признано полным');
}
const fullZone = {
  ...partialZone,
  hexsons: [{ q: 0, r: 0 }, { q: 1, r: 2 }, { q: 3, r: -1 }],
};
if (!fitsInZone(fullZone, { q: 0, r: 0 }, 'huge', 0)) {
  throw new Error('Полностью помещающаяся Огромная миниатюра отклонена');
}


const huge = {...p1, size:'huge' as const, orientation:3, deployed:false, reserve:false, activated:false};
const narrow = {...base, units:[huge], deploymentZones:zones, terrain:new Map(), whirlwinds:[], scenarioMarkers:[]};
const partial = deploymentPlacements(narrow,huge);
if (!partial.length || !partial.every(p => footprintAt(huge,p.hex,base.hexsonCenters,p.orientation)
  .hexsons.some(h => p1Zone.hexsons.some(z => hexKey(z)===hexKey(h))))) {
  throw new Error('На Шаге 3 нужен хотя бы один Гексон в зоне');
}
if (!partial.some(p => footprintAt(huge,p.hex,base.hexsonCenters,p.orientation)
  .hexsons.filter(h => p1Zone.hexsons.some(z => hexKey(z)===hexKey(h))).length===1)) {
  throw new Error('Пример из правил с одним Гексоном в зоне недоступен');
}
const center = {q:10,r:-1};
const fp = footprintAt(huge,center,base.hexsonCenters,0);
const triangle = {...p1Zone,hexsons:fp.hexsons};
const wide = {...narrow,deploymentZones:[triangle]};
const placements = deploymentPlacements(wide,huge);
if (!placements.length || placements.some(p=>!fitsInZone(triangle,p.hex,'huge',p.orientation))) {
  throw new Error('При наличии целого треугольника выход за границу запрещён');
}
if (!hugeMustDeploy(wide, huge) || !hugeMustDeploy(narrow, huge)) {
  throw new Error('Безопасную расстановку нельзя пропустить');
}
store.setState({...wide, setupStage:'deployment', deployingPlayer:'player1', selectionStack:[]});
store.getState().deployToReserve(huge.id);
if (store.getState().units[0]?.reserve) throw new Error('Необязательный Резерв');
store.getState().openSelection({kind:'hex',title:'Расстановка',required:true,
  options:[{id:hexKey(center),label:'центр'}],payload:{purpose:'deployHex',unitId:huge.id}});
store.getState().rotateUnit(huge.id,0);
if (store.getState().selectionStack.length) throw new Error('Старое меню осталось после поворота');
const reserveHuge = {...huge,reserve:true, timeMarkers:0, abilities:[], keywords:[]};
const reserveState = {...wide,units:[reserveHuge],setupStage:'complete' as const,phase:'activation' as const,
  currentPlayer:'player1' as const,activation:null,activeUnitId:null,matchFinished:false};
const noSpace = reservePlacementOptions({...reserveState,deploymentZones:zones},reserveHuge);
if (noSpace.anchors.length || !noSpace.canSkip) throw new Error('В Резерве не действует исключение Шага 3');
const options = reservePlacementOptions(reserveState,reserveHuge);
if (options.canSkip || !options.anchors.some(h=>hexKey(h)===hexKey(center))) {
  throw new Error('Не найден безопасный выход после поворота');
}
for (const type of ['ruins','flame'] as const) {
  const hazards = new Map([[hexKey(fp.hexsons[1]!),{type,coverBonus:0}]]);
  const result = reservePlacementOptions({...reserveState,terrain:hazards},reserveHuge);
  if (!result.canSkip || Boolean(result.anchors.length) !== (type==='flame')) {
    throw new Error('Не проверен весь след выхода из Резерва: '+type);
  }
}
store.setState(reserveState);
if (store.getState().skipReserveDeployment(huge.id)) throw new Error('Нельзя пропустить безопасный выход');
if (!store.getState().activateFromReserve(huge.id,center)) throw new Error('Не сработал поворот из Резерва');
const activeHuge = store.getState().units[0]!;
if (activeHuge.orientation!==0 || !activeHuge.deployed || activeHuge.reserve || activeHuge.timeMarkers!==1) {
  throw new Error('Ошибка ориентации или штрафа за Резерв: '+activeHuge.orientation+' / '+activeHuge.timeMarkers);
}
console.log('OK: расстановка Больших и Огромных миниатюр');
