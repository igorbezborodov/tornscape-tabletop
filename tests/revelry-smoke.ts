import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { emptyEtherealState, type EtherealPhenomenonSlug } from '../src/lib/etherealPhenomena';
import { hexDistance } from '../src/lib/hex';

const store=useGameStore;
const build=(tag:string):RosterSelection=>{const s=createEmptySelection(300);['Лидер','Воин'].forEach((name,i)=>s.units.push({unitId:`${tag}-${i}`,slug:`${tag}-${i}`,name:`${name} ${tag}`,points:60,limit:1,weight:i,uniqKey:null,imageUrl:null,cardImageUrl:null,cardBackImageUrl:null,requires:[],quantity:1,optionId:`o-${tag}-${i}`}));s.heroName=`Лидер ${tag}`;return s;};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')),expandUnitsForBattle(build('p2')),{scenario:'meetingEngagement'});
const base=store.getState(); const caster=base.units.find(u=>u.player==='player1')!; const target=base.units.find(u=>u.player==='player2')!;
const center=base.grid.find(h=>base.whirlwinds.every(w=>hexDistance(h,w.position)>8))!;
const units=base.units.map(u=>u.id===target.id?{...u,position:center,deployed:true,reserve:false,hp:10,maxHp:10,stateMarkers:[],statuses:[],faithDomains:['torgvar' as const],domain:'torgvar' as const,size:'infantry' as const}:{...u,position:center,deployed:false,reserve:false,hp:10,maxHp:10});
const card={id:'revelry-test',slug:'revelry_breakthrough',name:'Прорыв Разгула',points:null,faithCost:3,domains:['otraaks' as const],rarity:'rare',limit:1,tags:['Отраакс'],conditionText:'В начале Активации любой Миниатюры.',effectText:'Выберите врага: он считается исследователем, попавшим в Вихрь с приверженностью Разрушение - немедленно отыграйте эффекты Попадания в Вихрь.',imageUrl:''};
store.setState({
  units,
  setupStage:'complete',phase:'activation',currentPlayer:'player1',godPriority:'player1',resolvingGodCardPlayer:'player1',
  activeUnitId:null,activation:{unitId:caster.id,owner:'player1',controller:'player1',usage:{actionIds:[],attackUsed:false,timeSpent:0},selectedActionId:null,reachable:[],targetIds:[],hazardsTriggered:[],selectedTargetId:null,counterOptions:[],pendingCounters:[]},
  godHand:{player1:[card],player2:[]},godDiscard:{player1:[],player2:[]},pendingGodCard:card,
  faithMarkers:{player1:3,player2:0},faithByDomain:{player1:{torgvar:0,otraaks:3,rouna:0,noktiis:0},player2:{torgvar:0,otraaks:0,rouna:0,noktiis:0}},
  ethereal:{...emptyEtherealState(),deck:Array(16).fill('maze') as EtherealPhenomenonSlug[],unreturned:[],draws:[],context:null,resolving:false},
  matchFinished:false,
});
store.getState().playGodCard(target.id);
const s=store.getState(); const t=s.units.find(u=>u.id===target.id)!;
console.log('target hp',t.hp,'markers',t.stateMarkers,'ethereal context',Boolean(s.ethereal.context));
console.log(s.logs.filter(l=>l.step==='Эфирные Явления'||l.step==='Карты Богов').slice(0,8).map(l=>`[${l.step}] ${l.text}`).join('\n'));
if(!s.logs.some(l=>l.text.includes('«Лабиринт»')&&l.step==='Эфирные Явления')) throw new Error('no ethereal draw');
if(t.hp>=10) throw new Error('maze effects not applied');
if(t.stateMarkers.includes('slowed')) throw new Error('old simplified effect still applied');
console.log('OK revelry breakthrough');
