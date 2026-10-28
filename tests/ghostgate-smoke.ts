import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexKey, hexsonOf } from '../src/lib/hex';

const store=useGameStore;
const build=(tag:string):RosterSelection=>{const s=createEmptySelection(300);['Лидер','Воин','Стрелок'].forEach((name,i)=>s.units.push({unitId:`${tag}-${i}`,slug:`${tag}-${i}`,name:`${name} ${tag}`,points:60,limit:1,weight:i,uniqKey:null,imageUrl:null,cardImageUrl:null,cardBackImageUrl:null,requires:[],quantity:1,optionId:`o-${tag}-${i}`}));s.heroName=`Лидер ${tag}`;return s;};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')),expandUnitsForBattle(build('p2')),{scenario:'meetingEngagement'});
const base=store.getState();
const p1=base.units.find(u=>u.player==='player1')!;
const p2=base.units.find(u=>u.player==='player2')!;
const center=base.grid.find(h=>base.whirlwinds.every(w=>w.position.q!==h.q||w.position.r!==h.r))!;
const zone1=base.deploymentZones[0]!; const zone2=base.deploymentZones[1]!;
const units=base.units.map(u=>u.id===p1.id?{...u,position:center,size:'infantry' as const,deployed:true,reserve:false,hp:5,maxHp:5,stateMarkers:[],statuses:[],defensePool:{defense:1,agility:0},timeMarkers:0}:u.id===p2.id?{...u,position:center,size:'infantry' as const,deployed:true,reserve:false,hp:5,maxHp:5,stateMarkers:[],statuses:[],defensePool:{defense:1,agility:0},timeMarkers:0}:{...u,deployed:false,reserve:false,hp:1,maxHp:1});
store.setState({
  units,
  deploymentZones:[{...zone1,player:'player1'},{...zone2,player:'player2'}],
  setupStage:'complete',phase:'endOfTurn',currentPlayer:'player1',firstFinishedPlayer:'player1',
  activeUnitId:null,activation:null,pendingGhostGate:null,
  selectionStack:[{id:'gate',kind:'hex',title:'Гексон',required:true,options:[{id:hexKey(center),label:'center'}],payload:{purpose:'godHex',player:'player1',hexKind:'ghostGate'}}],
  matchFinished:false,
});
store.getState().chooseGodHex(center);
let s=store.getState();
console.log('removed',s.units.filter(u=>u.ghostGateRemoved).map(u=>u.name),'pending',s.pendingGhostGate);
if(s.units.filter(u=>u.ghostGateRemoved).length!==2) throw new Error('ghost gate did not remove units');
if(!s.pendingGhostGate || s.pendingGhostGate.firstPlayer!=='player1') throw new Error('pending ghost gate wrong');
store.getState().openGhostGatePlacement();
s=store.getState(); let req=s.selectionStack[s.selectionStack.length-1];
console.log('first placement',req?.title,req?.payload);
if(req?.payload?.unitId!==p1.id) throw new Error('first placement should be player1');
store.getState().placeGhostGateUnit((()=>{const [q,r]=req.options[0]!.id.split(',').map(Number);return{q,r};})());
s=store.getState(); req=s.selectionStack[s.selectionStack.length-1];
console.log('second placement',req?.title,req?.payload,'next',s.pendingGhostGate?.nextPlayer);
if(req?.payload?.unitId!==p2.id) throw new Error('second placement should be player2');
store.getState().placeGhostGateUnit((()=>{const [q,r]=req.options[0]!.id.split(',').map(Number);return{q,r};})());
s=store.getState();
console.log('pending after',s.pendingGhostGate,'p1',s.units.find(u=>u.id===p1.id)?.deployed,'p2',s.units.find(u=>u.id===p2.id)?.deployed);
if(s.pendingGhostGate) throw new Error('pending not cleared');
for(const id of [p1.id,p2.id]){const u=s.units.find(x=>x.id===id)!; if(!u.deployed||u.ghostGateRemoved) throw new Error('unit not returned');}
console.log('OK ghost gate');
