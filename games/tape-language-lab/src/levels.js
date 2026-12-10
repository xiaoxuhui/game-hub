import { TapeMachine,executionResult } from './machine.js?v=20261211-levels';
import { solvedCube,compileCubeProgram,cubeHistory,turnCube } from './cube.js?v=20261211-levels';

const level=(id,kind,title,goal,hint,settings,cases,extra={})=>({id,kind,title,goal,hint,settings,cases,...extra});
const tapeGoal=(tape,pointer,extra={})=>({tape,pointer,...extra});
export const LEVEL_KINDS={bf:'BF',bf2d:'BF 2D',pdouble:'P′′',tm:'TM',cube:'高阶魔方'};
export const LEVELS=[
 level('bf-1','bf','第一声输出','从空纸带出发，让 0 号格变成 3，并输出一次数值 3。','+ 改写当前格，. 输出当前格；读写头保持在 0。',{},[{goal:tapeGoal([[0,3]],0,{output:[3]})}]),
 level('bf-2','bf','把 3 搬到右边','0 号格初始为 3。把它搬到 1 号格，原格归零，读写头停在 1。','用循环每次从左格取 1，放到右格，再回到左格判断。',{initialTape:'3'},[{goal:tapeGoal([[1,3]],1,{output:[]})}]),
 level('bf-3','bf','读取两个数并求和','依次读入两个数，输出它们的和。必须通过三组给定输入。','两次 , 可以把输入放在相邻两格，再用循环相加。',{},[
  {input:'2,4',goal:{output:[6],inputAt:2}},{input:'0,7',goal:{output:[7],inputAt:2}},{input:'6,1',goal:{output:[7],inputAt:2}}]),
 level('bf2d-1','bf2d','画一个数字方块','在 (0,0)、(1,0)、(1,1)、(0,1) 依次写 1、2、3、4，最后回到原点。','>、v、<、^ 绕方块走一圈；每个坐标有自己的格值。',{},[{goal:tapeGoal([[[0,0],1],[[1,0],2],[[0,1],4],[[1,1],3]],[0,0])}]),
 level('bf2d-2','bf2d','向下搬运','(0,0) 初始为 3，把它搬到 (0,1)，上格归零，读写头停在下格。','循环中用 v 去下格，用 ^ 回上格判断。',{initialTape:'3'},[{goal:tapeGoal([[[0,1],3]],[0,1])}]),
 level('bf2d-3','bf2d','四行回声','把四个输入字符分别读入同一列的四行，再从上到下输出；结束在 (0,3)。','先向下读四行，再回到顶行输出。两组输入都要通过。',{},['ABCD','WXYZ'].map(input=>({input,inputMode:'text',goal:tapeGoal([...input].map((c,y)=>[[0,y],c.charCodeAt(0)]),[0,3],{output:[...input].map(c=>c.charCodeAt(0)),inputAt:4})}))),
 level('pdouble-1','pdouble','原地加三','字母表大小为 8，把 0 号格从 0 改成 3，结束时仍停在 0。','λ 改写后会左移；用 R 回到同一格。',{symbols:8},[{goal:tapeGoal([[0,3]],0)}]),
 level('pdouble-2','pdouble','二进制进位','纸带初始为 0111，低位在右边。加一得到 1000，并停在 −3 号格。','把末尾的 1 逐个清零，遇到第一个 0 时写 1。',{symbols:2,initialTape:'0 1 1 1',initialTapeStart:-3},[{goal:tapeGoal([[-3,1]],-3)}]),
 level('pdouble-3','pdouble','读入再加一','读入一个数，在原格加一，结束时指针仍在 0。通过输入 1、3、6 三组测试。','输入扩展为 ,；字母表大小是 8。',{symbols:8},[1,3,6].map(n=>({input:String(n),goal:tapeGoal([[0,n+1]],0,{inputAt:1})}))),
 level('tm-1','tm','一元数加一','初始三个 1，向右找到空白，再写一个 1 并进入 halt。结束时指针在 3。','状态 q0 读到 1 时向右；读到空白 _ 时写 1 并停机。',{initialTape:'1 1 1'},[{goal:tapeGoal([[0,'1'],[1,'1'],[2,'1'],[3,'1']],3,{outcome:'halt'})}]),
 level('tm-2','tm','翻转二进制','把 0 和 1 互换，遇到空白 _ 时进入 halt。通过两组初始纸带。','为读到 0、1 和 _ 分别写规则。',{},['1 0 1','0 0 1'].map(initialTape=>({initialTape,goal:tapeGoal(initialTape.split(' ').map((v,x)=>[x,v==='1'?'0':'1']),3,{outcome:'halt'})}))),
 level('tm-3','tm','识别偶数个 1','1 的数量为偶数时进入 accept，奇数时进入 reject；空输入也算偶数。','用两个状态记录当前读过的 1 是奇数个还是偶数个。',{},[2,3,0,4].map(count=>({initialTape:Array(count).fill('1').join(' '),goal:{pointer:count,outcome:count%2?'reject':'accept'}}))),
 level('cube-1','cube','整体换个朝向','4 阶复原魔方整体上翻，让绿色前面到上方；六面仍整齐，其他颜色朝向也必须正确。','整体上翻指令是 x；按钮也会把真实转动写入程序。',{order:4,start:'solved',scramble:''},[{goal:{cube:'x'}}]),
 level('cube-2','cube','撤销四阶打乱','撤销本关四阶打乱，回到白上绿前的复原状态。','从最后一步开始，按相反顺序、相反方向撤销。',{order:4,start:'scrambled',scramble:"Rw U F2 Rw'"},[{goal:{cube:'solved'}}]),
 level('cube-3','cube','用函数转动六阶','定义并调用函数，在 6 阶魔方上完成 3Rw U2 3Rw\' 的效果。','fn 名称 { 转动 } 定义，@名称 调用；本关必须实际调用函数。',{order:6,start:'solved',scramble:''},[{goal:{cube:"3Rw U2 3Rw'"}}],{requireFunction:true})
];
export const getLevel=id=>LEVELS.find(item=>item.id===id);
export function levelProject(item,source,index=0){
 const test=item.cases[index];
 return {format:'tape-language-lab',version:1,language:item.kind,source,input:'',inputMode:'decimal',inputPolicy:'preset',initialTape:'',initialTapeStart:0,initialTapeRow:0,cellBits:8,signedCells:false,symbols:2,functionsEnabled:true,speed:'turbo',blankSymbol:'_',tmStates:{start:'q0',halt:'halt',accept:'accept',reject:'reject'},...item.settings,...Object.fromEntries(Object.entries(test).filter(([key])=>key!=='goal'))};
}
export function levelCubeDraft(item,source,cursor=0){return {format:'cube-net-lab',version:2,...item.settings,moves:source,cursor,showNumbers:true,speed:2};}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function compare(result,goal){
 const failures=[];
 if(goal.output&&!same(result.numericOutput,goal.output))failures.push(`输出应为 ${goal.output.join(' ')||'空'}，实际为 ${result.numericOutput.join(' ')||'空'}。`);
 if(goal.tape&&!same(result.tape,goal.tape))failures.push(`纸带未达到目标。实际：${JSON.stringify(result.tape)}。`);
 if(goal.pointer!==undefined&&!same(result.pointer,goal.pointer))failures.push(`指针应在 ${JSON.stringify(goal.pointer)}，实际在 ${JSON.stringify(result.pointer)}。`);
 if(goal.inputAt!==undefined&&result.inputAt!==goal.inputAt)failures.push(`需要读取 ${goal.inputAt} 项输入，实际读取 ${result.inputAt} 项。`);
 if(goal.outcome&&result.outcome!==goal.outcome)failures.push(`应以 ${goal.outcome} 结束，实际为 ${result.outcome}。`);
 return failures;
}
export async function judgeLevel(id,source,{maxSteps=200000,signal,onCase=()=>{}}={}){
 const item=getLevel(id);if(!item)throw new Error('关卡不存在。');
 const checks=[];let totalSteps=0,firstMachine=null;
 if(signal?.aborted)return {status:'cancelled',checks,totalSteps};
 try{
  if(item.kind==='cube'){
   const {order}=item.settings,program=compileCubeProgram(source,{order});
   const base=item.settings.start==='scrambled'?cubeHistory(solvedCube(order),compileCubeProgram(item.settings.scramble,{order}).moves).at(-1):solvedCube(order);
   const actual=cubeHistory(base,program.moves).at(-1),goal=item.cases[0].goal.cube;
   const target=goal==='solved'?solvedCube(order):goal==='x'?turnCube(solvedCube(order),'x'):cubeHistory(solvedCube(order),compileCubeProgram(goal,{order}).moves).at(-1);
   const differences=Array.from(actual).filter((value,i)=>value!==target[i]).length,failures=[];
   if(differences)failures.push(`有 ${differences} 个色块尚未达到目标位置或朝向。`);
   if(item.requireFunction&&!program.contexts.some(context=>context!=='主程序'))failures.push('本关要求定义并实际调用至少一个函数。');
   checks.push({passed:!failures.length,failures,steps:program.moves.length});
   return {status:failures.length?'failed':'passed',checks,totalSteps:program.moves.length,cubeDraft:levelCubeDraft(item,source,program.moves.length)};
  }
  for(let index=0;index<item.cases.length;index++){
   const machine=new TapeMachine(levelProject(item,source,index));if(index===0)firstMachine=machine;
   const started=performance.now();
   while(!machine.done&&!machine.error&&machine.steps<maxSteps){
    if(machine.steps%5000===0){if(signal?.aborted)return {status:'cancelled',checks,totalSteps,firstMachine};if(performance.now()-started>5000)break;await new Promise(resolve=>setTimeout(resolve,0));}
    machine.step();
   }
   const failures=machine.error?[machine.error]:!machine.done?[`本组运行尚未结束（每组最多 ${maxSteps.toLocaleString()} 步或 5 秒），未判通关。`]:compare(executionResult(machine),item.cases[index].goal);
   totalSteps+=machine.steps;checks.push({passed:!failures.length,failures,steps:machine.steps});onCase(index+1,item.cases.length);
   if(signal?.aborted)return {status:'cancelled',checks,totalSteps,firstMachine};
  }
  return {status:checks.every(test=>test.passed)?'passed':'failed',checks,totalSteps,firstMachine};
 }catch(error){return {status:'failed',checks:[{passed:false,steps:0,failures:[error.message]}],totalSteps,firstMachine};}
}
