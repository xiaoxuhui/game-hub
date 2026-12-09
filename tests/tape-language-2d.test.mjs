import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TapeMachine, validateProject, compile, nativeCode, executionResult, convertProgram } from '../examples/tape-language-release/src/machine.js';
import { EXAMPLES } from '../examples/tape-language-release/src/examples.js';

const project = settings => ({ format: 'tape-language-lab', version: 1, language: 'bf2d', source: '', initialTape: '', input: '', inputMode: 'text', inputPolicy: 'preset', ...settings });
function run(settings) {
  const machine = new TapeMachine(project(settings));
  while (!machine.done && !machine.error && machine.steps < 100000) machine.step();
  assert.equal(machine.error, null); assert.equal(machine.done, true);
  return machine;
}

test('BF 2D ^ and v move vertically without aliasing different rows', () => {
  const machine = run({ source: '+>++v+++<++++^' });
  assert.deepEqual(executionResult(machine).tape, [[[0,0],1],[[1,0],2],[[0,1],4],[[1,1],3]]);
  assert.deepEqual(executionResult(machine).pointer, [0,0]);
  assert.equal(machine.read(0,0),1); assert.equal(machine.read(0,1),4);
  const negative = run({ source: '^+<++v+++>++++' });
  assert.equal(negative.read(0,-1),1); assert.equal(negative.read(-1,-1),2);
  assert.equal(negative.read(-1,0),3); assert.equal(negative.read(0,0),4);
});

test('vertical movement does not allocate blank cells or wrap row boundaries', () => {
  const machine = run({ source: '^'.repeat(1000)+'v'.repeat(2000) });
  assert.equal(machine.pointerY,1000); assert.equal(machine.pointer,0); assert.equal(machine.cells.size,0);
  machine.pointerY = Number.MAX_SAFE_INTEGER;
  machine.program = compile('v','bf2d'); machine.pc=0;
  assert.equal(machine.step(),false); assert.match(machine.error,/行坐标/);
  assert.equal(machine.pointerY,Number.MAX_SAFE_INTEGER);
});

test('BF 2D loops test the current coordinate and can transfer values between rows', () => {
  const machine = run({ source: '+++[-v+^]v.' });
  assert.equal(machine.read(0,0),0); assert.equal(machine.read(0,1),3);
  assert.deepEqual(machine.numericOutput,[3]); assert.equal(machine.pointerY,1);
  const nested = run({ source: '++[v++[>+<-]^-]v>.' });
  assert.deepEqual(nested.numericOutput,[4]); assert.equal(nested.read(1,1),4);
});

test('BF 2D reads and outputs different rows and supports interactive input', () => {
  const machine = run({ source: ',v,v,v,^^^.v.v.v.',input:'ABCD' });
  assert.equal(new TextDecoder().decode(Uint8Array.from(machine.output)),'ABCD');
  assert.deepEqual([0,1,2,3].map(y=>machine.read(0,y)),[65,66,67,68]);
  const interactive=new TapeMachine(project({source:'^,.v,.',inputPolicy:'ask'}));
  interactive.step(); interactive.step(); assert.equal(interactive.waitingForInput,true);
  interactive.provideInput('7,9'); while(!interactive.done)interactive.step();
  assert.deepEqual(interactive.numericOutput,[7,9]);
  assert.equal(interactive.read(0,-1),7); assert.equal(interactive.read(0,0),9);
});

test('cell width, signed arithmetic and initial x/y placement survive export/import', () => {
  const original=project({source:'^<.v-.',initialTape:'-2 3',initialTapeStart:-1,initialTapeRow:-1,signedCells:true,cellBits:16});
  const restored=validateProject(JSON.parse(JSON.stringify(original))),machine=run(restored);
  assert.equal(restored.initialTapeRow,-1); assert.equal(machine.read(0,-1),3);
  assert.deepEqual(machine.numericOutput,[-2,-1]);
  assert.equal(run({source:'-.',cellBits:32}).numericOutput[0],4294967295);
  for(const initialTapeRow of [1.5,'2',null,Infinity])assert.throws(()=>validateProject({...original,initialTapeRow}),/初始行/);
});

test('BF 2D functions expand while retaining both vertical commands', () => {
  const settings=EXAMPLES.bf2d.find(example=>example.functionsEnabled);
  const code=nativeCode(settings.source,'bf2d',{functionsEnabled:true});
  assert.equal(code,'+v++^>+v++^');
  assert.deepEqual(executionResult(run(settings)),executionResult(run({...settings,source:code,functionsEnabled:false})));
});

test('original BF still ignores vertical characters and stays one dimensional', () => {
  const machine=run({language:'bf',source:'^+v>++'});
  assert.equal(machine.pointer,1); assert.equal(machine.pointerY,0);
  assert.deepEqual(executionResult(machine).tape,[[0,1],[1,2]]);
});

test('unsupported 2D conversion rejects vertical movement instead of dropping it', () => {
  assert.throws(()=>convertProgram(project({source:'v+'}),'bf'),/二维/);
  assert.throws(()=>convertProgram(project({language:'bf',source:'+'}),'bf2d'),/二维/);
});

for(const example of EXAMPLES.bf2d)test(`BF 2D example executes: ${example.name}`,()=>{
  const restored=validateProject(JSON.parse(JSON.stringify(project(example))));
  run(restored);
});
