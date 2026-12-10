import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUBE_FACES, solvedCube, parseCubeMoves, compileCubeProgram, turnCube, cubeHistory, inverseCubeMoves, cubeIsSolved, cubeFace, scrambleCubeMoves, validateCubeDraft } from '../examples/tape-language-release/src/cube.js';

test('solved cube has six numbered colors, nine stickers each and fixed face centers', () => {
  const cube = solvedCube(); assert.equal(cube.length,54);assert.equal(cubeIsSolved(cube),true);
  for(let color=0;color<6;color++)assert.equal([...cube].filter(v=>v===color).length,9);
  for(const face of CUBE_FACES)assert.equal(new Set(cubeFace(cube,face)).size,1);
});
test('parses U, U prime, U2, adjacent moves and pasted Unicode primes; rejects unknown commands', () => {
  assert.deepEqual(parseCubeMoves("U U' U2,RUR’U′;D2'"),['U',"U'",'U2','R','U',"R'","U'",'D2']);
  for(const bad of ['U3','X','u','R/','U 2',"''"])assert.throws(()=>parseCubeMoves(bad),/无法识别/);
});
for(const face of CUBE_FACES)test(`${face} is a legal layer permutation with inverse, half-turn and four-turn identities`,()=>{
  const cube=solvedCube(),once=turnCube(cube,face);
  assert.equal(cubeIsSolved(once),false);
  assert.deepEqual(turnCube(once,`${face}'`),cube);
  assert.deepEqual(cubeHistory(cube,[face,face,face,face]).at(-1),cube);
  assert.deepEqual(turnCube(cube,`${face}2`),turnCube(once,face));
  for(let f=0;f<6;f++)assert.equal(once[f*9+4],cube[f*9+4]);
  for(let color=0;color<6;color++)assert.equal([...once].filter(v=>v===color).length,9);
  assert.deepEqual(cube,solvedCube());
});
test('U clockwise moves front top strip to left, and right top strip to front',()=>{
  const cube=turnCube(solvedCube(),'U');
  assert.deepEqual(cubeFace(cube,'L').slice(0,3),[2,2,2]);
  assert.deepEqual(cubeFace(cube,'F').slice(0,3),[3,3,3]);
  assert.deepEqual(cubeFace(cube,'R').slice(0,3),[4,4,4]);
  assert.deepEqual(cubeFace(cube,'B').slice(0,3),[1,1,1]);
});
test('F clockwise moves U bottom to R left and R left to D top in standard net orientation',()=>{
  const cube=turnCube(solvedCube(),'F');
  assert.deepEqual(cubeFace(cube,'U').slice(6,9),[1,1,1]);
  assert.deepEqual([0,3,6].map(i=>cubeFace(cube,'R')[i]),[0,0,0]);
  assert.deepEqual(cubeFace(cube,'D').slice(0,3),[3,3,3]);
  assert.deepEqual([2,5,8].map(i=>cubeFace(cube,'L')[i]),[5,5,5]);
});
test('turns rotate the selected face clockwise as well as adjacent strips',()=>{
  // Nonuniform labels expose orientation mistakes that uniform faces hide.
  const cube=Array.from({length:54},(_,i)=>i%6);
  for(const face of CUBE_FACES){
    const before=cubeFace(cube,face),after=cubeFace(turnCube(cube,face),face);
    assert.deepEqual(after,[before[6],before[3],before[0],before[7],before[4],before[1],before[8],before[5],before[2]]);
  }
});
test('all six clockwise turns preserve the expected corner sticker orientation across adjacent faces',()=>{
  const cycles={U:[['F',0],['L',0],['B',0],['R',0]],D:[['F',6],['R',6],['B',6],['L',6]],
    F:[['U',6],['R',0],['D',2],['L',8]],B:[['U',0],['L',6],['D',8],['R',2]],
    R:[['F',2],['U',2],['B',6],['D',2]],L:[['F',0],['D',0],['B',8],['U',0]]};
  for(const [move,cycle] of Object.entries(cycles))for(let i=0;i<4;i++){
    const state=new Uint8Array(54),[fromFace,fromCell]=cycle[i],[toFace,toCell]=cycle[(i+1)%4];
    state[CUBE_FACES.indexOf(fromFace)*9+fromCell]=5;
    const after=turnCube(state,move);
    assert.equal(after[CUBE_FACES.indexOf(toFace)*9+toCell],5,`${move}: ${fromFace}${fromCell} -> ${toFace}${toCell}`);
  }
});
test('six repetitions of R U R prime U prime return to solved; history stores independent snapshots',()=>{
  const moves=Array(6).fill("R U R' U'").join(' '),frames=cubeHistory(solvedCube(),parseCubeMoves(moves));
  assert.equal(frames.length,25);assert.equal(cubeIsSolved(frames[4]),false);assert.equal(cubeIsSolved(frames.at(-1)),true);
  assert.deepEqual(frames[0],solvedCube());assert.notEqual(frames[0],frames[24]);
});
test('scramble is replayable, changes the cube and its exact inverse solves it',()=>{
  let seed=12345;const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const moves=scrambleCubeMoves(25,random);
  assert.equal(moves.length,25);assert.deepEqual(parseCubeMoves(moves.join(' ')),moves);
  for(let i=1;i<moves.length;i++)assert.notEqual(moves[i][0],moves[i-1][0]);
  const initial=cubeHistory(solvedCube(),moves).at(-1);assert.equal(cubeIsSolved(initial),false);
  assert.deepEqual(cubeHistory(initial,inverseCubeMoves(moves)).at(-1),solvedCube());
});
test('export/import retains exact scramble, input and cursor; invalid imports reject before use',()=>{
  const value={format:'cube-net-lab',version:1,start:'scrambled',scramble:"R U' F2",moves:"U U'",cursor:1,showNumbers:true,speed:2};
  assert.deepEqual(validateCubeDraft(JSON.parse(JSON.stringify(value))),{...value,version:2,order:3});
  assert.throws(()=>validateCubeDraft({...value,scramble:'R Q'}),/无法识别/);
  assert.throws(()=>validateCubeDraft({...value,cursor:3}),/步骤位置/);
  assert.throws(()=>validateCubeDraft({...value,start:'scrambled',scramble:''}),/打乱开局/);
});

for(const order of [2,3,4,5,6,7,8,9,10,11,12])test(`${order} by ${order}: valid colors, outer turns, whole rotations and exact inverses`,()=>{
  const initial=solvedCube(order);assert.equal(initial.length,6*order*order);
  const moves=['R',"U'",'F2','x',"y'",'z2',...(order>2?['Rw',"2R'"]:[]),...(order>3?['3Rw']:[])];
  const mixed=cubeHistory(initial,moves).at(-1);
  for(let color=0;color<6;color++)assert.equal([...mixed].filter(x=>x===color).length,order*order);
  assert.deepEqual(cubeHistory(mixed,inverseCubeMoves(moves)).at(-1),initial);
  for(const move of ['x','y','z','R',...(order>2?['Rw','2R']:[])])assert.deepEqual(cubeHistory(initial,[move,move,move,move]).at(-1),initial);
});

test('whole rotation x moves the entire front to top, including centers',()=>{
  for(const order of [3,4,7]){
    const after=turnCube(solvedCube(order),'x');assert.equal(cubeIsSolved(after),true);
    assert.ok(cubeFace(after,'U').every(c=>c===2));assert.ok(cubeFace(after,'F').every(c=>c===5));
    assert.ok(cubeFace(after,'B').every(c=>c===0));assert.ok(cubeFace(after,'D').every(c=>c===4));
    assert.deepEqual(cubeHistory(solvedCube(order),Array.from({length:order},(_,i)=>i?`${i+1}R`:'R')).at(-1),after);
  }
});
test('wide turns equal their constituent layers and inner turns do not rotate the outer face',()=>{
  for(const order of [4,5,8]){
    const cube=solvedCube(order);
    assert.deepEqual(turnCube(cube,'Rw'),cubeHistory(cube,['R','2R']).at(-1));
    assert.deepEqual(turnCube(cube,'3Rw'),cubeHistory(cube,['R','2R','3R']).at(-1));
    const middle=turnCube(cube,'2R');assert.deepEqual(cubeFace(middle,'R'),cubeFace(cube,'R'));assert.equal(cubeIsSolved(middle),false);
    assert.throws(()=>turnCube(cube,`${order}Rw`),/层数/);
  }
});
test('cube functions, nested calls and repeated formulas expand to the same actual turns',()=>{
  const source="fn 转角 { R U R' U' }\nfn 两次 { @转角 @转角 }\n@两次 (@转角)4 x x' Rw Rw'";
  const program=compileCubeProgram(source,{order:4});
  assert.equal(program.moves.length,28);assert.equal(program.contexts[0],'两次 → 转角');
  assert.equal(program.contexts[8],'转角');assert.ok(program.definitionsSource.includes('fn 两次'));
  assert.deepEqual(cubeHistory(solvedCube(4),program.moves).at(-1),solvedCube(4));
  for(const invalid of ['fn a { @a } @a','fn a { @b } fn b { @a } @a','@missing','(R)1001','fn a { R','R }'])assert.throws(()=>compileCubeProgram(invalid),/递归|未定义|重复|缺少|无法识别/);
  assert.throws(()=>compileCubeProgram('(R U)1000 (R U)1000 (R U)1000 (R U)1000 (R U)1000 R'),/10,000/);
});
test('high-order function source, stage and expanded cursor survive export/import',()=>{
  const value={format:'cube-net-lab',version:2,order:6,start:'scrambled',scramble:"3Rw U2 2F'",moves:"fn f { x Rw U' }\n@f @f",cursor:4,showNumbers:true,speed:2};
  assert.deepEqual(validateCubeDraft(JSON.parse(JSON.stringify(value))),value);
  assert.throws(()=>validateCubeDraft({...value,order:3}),/层数/);
});
