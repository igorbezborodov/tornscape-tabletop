import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { canSee } from '../src/lib/visibility';
import { unitDistance } from '../src/lib/footprint';

const store=useGameStore;
const build=(tag:string):RosterSelection=>{const s=createEmptySelection(300);['Лидер','Воин'].forEach((name,i)=>s.units.push({unitId:`${tag}-${i}`,slug:`${tag}-${i}`,name:`${name} ${tag}`,points:60,limit:1,weight:i,uniqKey:null,imageUrl:null,cardImageUrl:null,cardBackImageUrl:null,requires:[],quantity:1,optionId:`o-${tag}-${i}`}));s.heroName=`Лидер ${tag}`;return s;};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')),expandUnitsForBattle(build('p2')),{scenario:'meetingEngagement'});
const base=store.getState();
const ambusherBase=base.units.find(u=>u.player==='player1')!;
const enemyBase=base.units.find(u=>u.player==='player2')!;
const cover=[...base.terrain.entries()].find(([,t])=>t.type==='ruins'||t.type==='etherCrystals');
if(!cover) throw new Error('no cover');
const [coverKey]=cover; const [cq,cr]=coverKey.split(',').map(Number); const coverHex={q:cq,r:cr};
const placement = base.grid.find(h => {
  const own = base.terrain.get(hexKey(h))?.type;
  if (own === 'ruins' || own === 'etherCrystals') return false;
  return hexNeighbors(h).some(n => {
    const t = base.terrain.get(hexKey(n))?.type;
    return t === 'ruins' || t === 'etherCrystals';
  });
})!;
const enemyPos=hexNeighbors(placement).find(h=>{const t=base.terrain.get(hexKey(h))?.type;return base.grid.some(g=>g.q===h.q&&g.r===h.r)&&t!=='ruins'&&t!=='etherCrystals';})!;
console.log('terrain placement',base.terrain.get(hexKey(placement))?.type,'cover',base.terrain.get(coverKey)?.type,'neighbors',hexNeighbors(placement).map(h=>base.terrain.get(hexKey(h))?.type));
const ambusher={...ambusherBase,name:'Лесной Засадник',position:{q:0,r:0},size:'infantry' as const,deployed:false,reserve:true,activated:false,hp:5,maxHp:5,stateMarkers:[],statuses:[],timeMarkers:0,abilities:[...(ambusherBase.abilities??[]),{name:'ЛЕСНАЯ ЗАСАДА',text:''}]};
const enemy={...enemyBase,position:enemyPos,size:'infantry' as const,deployed:true,reserve:false,activated:false,hp:10,maxHp:10,stateMarkers:[],statuses:[]};
const others=base.units.filter(u=>u.id!==ambusherBase.id&&u.id!==enemyBase.id).map(u=>({...u,deployed:false,reserve:false,position:{q:0,r:0},hp:1,maxHp:1}));
store.setState({
  units:[ambusher,enemy,...others],
  setupStage:'complete',phase:'activation',currentPlayer:'player1',activeUnitId:null,activation:null,matchFinished:false,
  selectionStack:[{id:'strike-place',kind:'hex',title:'Удар из Тени',required:true,options:[{id:hexKey(placement),label:'place'}],payload:{purpose:'godHex',player:'player1',hexKind:'strikeShadow',targetId:ambusher.id}}],
});
console.log('cover',coverKey,'placement',placement,'enemy',enemyPos,'canSee',canSee(ambusher,enemy,base.terrain,base.hexsonCenters).visible);
store.getState().chooseGodHex(placement);
let s=store.getState(); let top=s.selectionStack[s.selectionStack.length-1];
console.log('after placement',s.units.find(u=>u.id===ambusher.id)?.position,'selection',top?.payload);
console.log(s.logs.slice(0,6).map(l=>l.text));
if(top?.payload?.purpose!=='strikeShadowTarget') throw new Error('target selection missing');
if(!s.units.find(u=>u.id===ambusher.id)?.deployed) throw new Error('ambusher not deployed');
store.getState().resolveStrikeShadowTarget(top.options[0]!.id);
s=store.getState();
console.log('after attack selection',s.selectionStack.length,'logs',s.logs.slice(0,5).map(l=>l.text));
if(s.selectionStack.some(r=>r.payload?.purpose==='strikeShadowTarget')) throw new Error('target selection not cleared');
if(!s.logs.some(l=>l.text.includes('Удар из Тени'))) throw new Error('no attack log');
console.log('OK strike from shadows');
