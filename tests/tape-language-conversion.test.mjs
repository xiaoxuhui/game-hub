import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TapeMachine, encodeText, convertProgram, executionResult, verifyConversion, validateProject, conversionBinding, compile, conversionSymbols, conversionTraceFrame, processResult, stepConverted } from '../examples/tape-language-release/src/machine.js';
import { EXAMPLES } from '../examples/tape-language-release/src/examples.js';

const project = settings => ({
  format: 'tape-language-lab', version: 1, input: '', inputMode: 'text',
  initialTape: '', symbols: 2, ...settings
});

function run(settings) {
  const machine = new TapeMachine(settings);
  while (!machine.done && !machine.error && machine.steps < 2_000_000) machine.step();
  assert.equal(machine.error, null);
  assert.equal(machine.done, true);
  return machine;
}

test('P double prime interactive input accepts matching UTF-8 and HEX byte queues', () => {
  const results = [];
  for (const [mode, text] of [['text', '你'], ['hex', 'E4 BD A0']]) {
    const machine = new TapeMachine({ language: 'pdouble', source: ',λ,λ,λ', symbols: 256, inputPolicy: 'ask' });
    assert.equal(machine.step(), false); assert.equal(machine.waitingForInput, true);
    machine.provideInput(text, mode);
    while (!machine.done) assert.equal(machine.step(), true);
    results.push(executionResult(machine));
    assert.equal(machine.inputAt, 3);
    assert.deepEqual(executionResult(machine).tape, [[-2, 161], [-1, 190], [0, 229]]);
  }
  assert.deepEqual(results[0], results[1]);
});

test('interactive input can change format between reads without restarting the program', () => {
  const machine = new TapeMachine({ language: 'pdouble', source: ',R,R,', symbols: 256, inputPolicy: 'ask' });
  for (const [mode, text] of [['decimal', '1'], ['text', 'A'], ['hex', 'FF']]) {
    while (!machine.waitingForInput && !machine.done) machine.step();
    assert.equal(machine.waitingForInput, true);
    machine.provideInput(text, mode); assert.equal(machine.step(), true);
  }
  assert.equal(machine.done, true);
  assert.deepEqual(executionResult(machine).tape, [[0, 1], [1, 65], [2, 255]]);
});

test('invalid or out-of-range interactive input leaves the paused queue untouched', () => {
  const machine = new TapeMachine({ language: 'pdouble', source: ',', symbols: 2, inputPolicy: 'ask' });
  machine.step();
  assert.throws(() => machine.provideInput('A', 'text'), /字母表/);
  assert.throws(() => machine.provideInput('E', 'hex'), /完整字节/);
  assert.equal(machine.waitingForInput, true); assert.equal(machine.input.length, 0);
  assert.equal(machine.pointer, 0); assert.equal(machine.steps, 0);
  machine.provideInput('1'); machine.step(); assert.equal(machine.value, 1);
});

test('interactive input format survives project export and import', () => {
  const original = project({ language: 'pdouble', source: ',', symbols: 256, inputPolicy: 'ask', askInputMode: 'hex' });
  assert.equal(validateProject(JSON.parse(JSON.stringify(original))).askInputMode, 'hex');
  assert.throws(() => validateProject({ ...original, askInputMode: 'invalid' }), /运行时输入格式/);
});

test('initial input begins at the chosen positive or negative cell while the read head stays at zero', () => {
  for (const language of ['bf', 'pdouble', 'tm']) for (const start of [5, 0, -5]) {
    const settings = project({ language, source: '', initialTape: '1,2,3', symbols: 4, initialTapeStart: start });
    const restored = validateProject(JSON.parse(JSON.stringify(settings)));
    const machine = new TapeMachine(restored);
    assert.deepEqual([...machine.cells.keys()], [start, start + 1, start + 2]);
    assert.equal(machine.pointer, 0); assert.equal(machine.initialTapeStart, start);
  }
});

test('projects without an input start retain their legacy placement', () => {
  for (const language of ['bf', 'pdouble', 'tm']) {
    const restored = validateProject(project({ language, source: '', initialTape: '1 2 3', symbols: 4 }));
    assert.equal(Object.hasOwn(restored, 'initialTapeStart'), false);
    assert.deepEqual([...new TapeMachine(restored).cells.keys()], language === 'tm' ? [0, 1, 2] : [-2, -1, 0]);
  }
});

test('input start rejects fractions, strings, null and coordinate overflow', () => {
  const base = project({ language: 'pdouble', source: '', symbols: 4, initialTape: '1 2 3' });
  for (const initialTapeStart of [1.5, '5', null, Number.MAX_SAFE_INTEGER - 1]) {
    assert.throws(() => validateProject({ ...base, initialTapeStart }), /输入起始格/);
    assert.throws(() => new TapeMachine({ ...base, initialTapeStart }), /输入起始格/);
  }
});

test('shifted numeric initial input survives both conversion destinations and export/import', async () => {
  for (const language of ['bf', 'pdouble']) {
    const original = project({ language, source: language === 'bf' ? '>>>>>+' : 'RRRRRλR', symbols: 4, initialTape: '1 2 3', initialTapeStart: 5 });
    for (const target of ['bf', 'pdouble', 'tm'].filter(name => name !== language)) {
      const converted = validateProject(JSON.parse(JSON.stringify(convertProgram(original, target).project)));
      const checked = await verifyConversion(original, converted);
      assert.equal(checked.status, 'equal', JSON.stringify(checked));
      assert.deepEqual(checked.before.tape, [[5, 2], [6, 2], [7, 3]]);
    }
  }
});

test('TM symbols seeded left of zero survive native BF and P double prime conversion', async () => {
  const original = project({ language: 'tm', blankSymbol: '_', initialTape: '汉 乙 丙', initialTapeStart: -3,
    source: 'q0 _ -> walk1 _ L\nwalk1 丙 -> walk2 丙 L\nwalk2 乙 -> check 乙 L\ncheck 汉 -> halt 字 N' });
  for (const target of ['bf', 'pdouble']) {
    const converted = validateProject(JSON.parse(JSON.stringify(convertProgram(original, target).project)));
    const checked = await verifyConversion(original, converted);
    assert.equal(checked.status, 'equal', JSON.stringify(checked));
    assert.deepEqual(checked.after.tape, [[-3, '字'], [-2, '乙'], [-1, '丙']]);
  }
});

test('shifted initial input remains intact when converted programs also read and output input', async () => {
  for (const language of ['bf', 'pdouble']) {
    const original = project({ language, source: language === 'bf' ? '>,.<,.' : 'R,λRR,λ', symbols: 256, initialTape: '1 2 3', initialTapeStart: 5, input: '4,2', inputMode: 'decimal', inputPolicy: 'preset' });
    for (const target of ['tm', language === 'bf' ? 'pdouble' : 'bf']) assert.equal((await verifyConversion(original, convertProgram(original, target).project)).status, 'equal');
  }
});

test('changing a converted input position invalidates its decoder and excessive spans fail before allocating moves', () => {
  const original = project({ language: 'bf', source: '+', initialTape: '1', initialTapeStart: 5 });
  const converted = convertProgram(original, 'tm').project;
  assert.throws(() => validateProject({ ...converted, initialTapeStart: 0 }), /已改变/);
  const far = { ...original, initialTapeStart: 100000000 };
  for (const target of ['tm', 'pdouble']) assert.throws(() => convertProgram(far, target), /跨度|100,000/);
});

function readBinary(machine, layout, position) {
  const block = (position < 0 ? -position - 1 : position) * -layout.block;
  const offsets = position < 0 ? layout.negative : layout.positive;
  const value = offsets.reduce((sum, offset, index) => sum + machine.read(block + offset) * 2 ** index, 0);
  return layout.symbols[value];
}

function headBinary(machine, layout) {
  const block = -machine.pointer / layout.block;
  return machine.read(machine.pointer + layout.side) ? -block - 1 : block;
}

test('TM compiles to native BF and P double prime, including both directions and terminal outcomes', () => {
  const original = project({
    language: 'tm', blankSymbol: '□', initialTape: '红蓝 #',
    tmStates: { start: 'init', halt: 'halt', accept: 'yes', reject: 'no' },
    source: [
      'init,红蓝->west,□,L', 'west,□->west.1,甲,L', 'west.1,□->east,乙,R',
      'east,甲->east.1,甲,R', 'east.1,□->east.2,红蓝,R', 'east.2,#->east.3,甲,R',
      'east.3,□->yes,乙,L'
    ].join('\n')
  });
  const expected = run(original);
  for (const target of ['bf', 'pdouble']) {
    const converted = convertProgram(original, target);
    assert.match(converted.project.source, target === 'bf' ? /^[<>+\-[\]\s]+$/ : /^[λR()\s]+$/);
    const actual = run(converted.project);
    for (let position = -4; position <= 4; position++) {
      assert.equal(readBinary(actual, converted.layout, position), expected.read(position));
    }
    assert.equal(headBinary(actual, converted.layout), expected.pointer);
    assert.deepEqual(converted.layout.outcome.map(offset => actual.read(actual.pointer + offset)), [0, 1]);
  }
});

test('BF compiles to TM and native P double prime and preserves 32-bit wraparound and loops', () => {
  const original = project({ language: 'bf', cellBits: 32, initialTape: '1 0', source: '<[->+<]>-<-' });
  const expected = run(original);
  for (const target of ['tm', 'pdouble']) {
    assertNumericTape(original, target, expected);
  }
});

test('P double prime compiles to TM and native BF and preserves custom moduli and rightward extension', () => {
  const original = project({ language: 'pdouble', initialTape: '4 3 4', symbols: 5, source: 'λR(λR)λ' });
  const expected = run(original);
  for (const target of ['tm', 'bf']) {
    assertNumericTape(original, target, expected);
    const rightward = { ...original, source: 'R' };
    const result = run(convertProgram(rightward, target).project);
    assert.deepEqual(executionResult(result), executionResult(run(rightward)));
    assert.equal(executionResult(result).pointer, 1);
  }
});

test('P double prime grows rightward without allocating untouched zero cells and can cross zero in both directions', () => {
  const rightward = run({ language: 'pdouble', source: 'R'.repeat(100), symbols: 5 });
  assert.equal(rightward.pointer, 100);
  assert.equal(rightward.value, 0);
  assert.equal(rightward.cells.size, 0);
  const crossed = run({ language: 'pdouble', source: 'RλRRλRRλλλλR', symbols: 5 });
  assert.equal(crossed.pointer, 0);
  assert.deepEqual(executionResult(crossed).tape, [[0, 1], [1, 2], [2, 2], [3, 1]]);
});

test('positive P double prime cells, input and modulus wrap survive actual BF and TM conversion', async () => {
  for (const source of ['RλRRλRRλλλλR', 'R,λRR,λ']) {
    const original = project({ language: 'pdouble', source, symbols: 5, input: '4,2', inputMode: 'decimal', inputPolicy: 'preset' });
    for (const target of ['bf', 'tm']) {
      const converted = validateProject(JSON.parse(JSON.stringify(convertProgram(original, target).project)));
      const checked = await verifyConversion(original, converted);
      assert.equal(checked.status, 'equal', JSON.stringify(checked));
      assert.equal(checked.after.error, null);
    }
  }
});

function assertNumericTape(original, target, expected) {
  const converted = convertProgram(original, target);
  const actual = run(converted.project), { layout, wordWidth } = converted;
  assert.deepEqual(executionResult(actual), executionResult(expected));
  if (converted.numericLayout) return;
  const read = layout ? position => readBinary(actual, layout, position) : position => actual.read(position);
  for (let cell = -3; cell <= 2; cell++) {
    let value = 0;
    for (let index = 0; index < wordWidth; index++) {
      value += Number(read(cell * wordWidth + index).at(-1)) * 2 ** (wordWidth - 1 - index);
    }
    assert.equal(value, expected.read(cell), `cell ${cell}`);
  }
  assert.equal(layout ? headBinary(actual, layout) : actual.pointer, expected.pointer * wordWidth || 0);
}

test('numeric to TM preserves physical left/right direction at every source step', async () => {
  for (const settings of [
    { language: 'bf', source: '>><<<>+', cellBits: 8 },
    { language: 'pdouble', source: 'RRλλλR', symbols: 5 }
  ]) {
    const original = project({ ...settings, initialTape: '1 2 3', initialTapeStart: -1 });
    const converted = convertProgram(original, 'tm');
    const exported = validateProject(JSON.parse(JSON.stringify(converted.project)));
    const source = new TapeMachine(original), target = new TapeMachine(exported), width = converted.wordWidth;
    assert.equal(exported.conversion.orientation, 1);
    for (let cell = -1; cell <= 1; cell++) {
      let value = 0;
      for (let bit = 0; bit < width; bit++) value += Number(target.read(cell * width + bit)) * 2 ** (width - 1 - bit);
      assert.equal(value, source.read(cell));
    }
    while (!source.done) {
      const before = target.pointer;
      source.step();
      await stepConverted(target);
      assert.equal(target.pointer, source.pointer * width || 0);
      assert.deepEqual(processResult(target), processResult(source));
      if (source.pointer * width !== before) assert.equal(Math.sign(target.pointer - before), Math.sign(source.pointer - before / width));
    }
    assert.equal((await verifyConversion(original, exported)).status, 'equal');
  }
});

test('previously exported mirrored numeric TM programs retain their coordinate decoder', async () => {
  const original = project({ language: 'bf', source: '>' });
  const converted = convertProgram(original, 'tm').project;
  converted.source = converted.source.replaceAll(',R', ',L');
  delete converted.conversion.orientation;
  delete converted.conversion.bitOrder;
  converted.conversion.binding = conversionBinding(converted);
  const legacy = validateProject(JSON.parse(JSON.stringify(converted)));
  assert.equal(run(legacy).pointer, -8);
  assert.equal(executionResult(run(legacy)).pointer, 1);
  assert.equal((await verifyConversion(original, legacy)).status, 'equal');
  assert.throws(() => validateProject({ ...legacy, conversion: { ...legacy.conversion, orientation: 0 } }), /坐标方向/);
});

test('binary tape 10 stays 10 on the actual TM tape instead of becoming 01', async () => {
  for (const initialTape of ['1 0', '0 1', '1 0 0']) {
    const original = project({ language: 'pdouble', source: 'R', symbols: 2, initialTape });
    const converted = convertProgram(original, 'tm').project;
    assert.equal(converted.initialTape, initialTape);
    const source = new TapeMachine(original), target = new TapeMachine(converted);
    assert.equal(target.initialTapeStart, source.initialTapeStart);
    for (let position = source.initialTapeStart; position <= 0; position++) assert.equal(target.read(position), String(source.read(position)));
    source.step(); target.step();
    assert.equal(source.pointer, 1); assert.equal(target.pointer, 1);
    assert.equal((await verifyConversion(original, converted)).status, 'equal');
  }
});

test('text encoding remains distinct from executable code, and interactive input requires an actual input fixture', () => {
  const { project: generated } = convertProgram(project({ language: 'tm', source: 'q0 0 -> halt A N' }), 'bf');
  const encoded = encodeText(generated.source, ['○', '红蓝', '◇']);
  assert.equal(encoded.split(' ').length, 6 * generated.source.length);
  assert.deepEqual(new Set(encoded.split(' ')), new Set(['○', '红蓝', '◇']));
  assert.throws(() => convertProgram(project({ language: 'bf', source: ',.', inputPolicy: 'ask' }), 'tm'), /预先输入/);
  assert.throws(() => convertProgram(project({ language: 'pdouble', source: ',', inputPolicy: 'ask' }), 'bf'), /预先输入/);
});

for (const [language, examples] of Object.entries(EXAMPLES)) {
  if (language === 'bf2d') continue;
  for (const [index, example] of examples.entries()) {
    for (const target of ['bf', 'pdouble', 'tm'].filter(name => name !== language)) {
      test(`${language} to ${target}: execute ${example.name} and compare every observable result`, async () => {
        const original = project({ ...example, language, inputPolicy: 'preset', inputMode: example.inputMode ?? 'text' });
        if (language === 'pdouble' && index === 4) { original.input = '3,72'; original.inputMode = 'decimal'; }
        const converted = convertProgram(original, target).project;
        if (target === 'bf') assert.match(converted.source, /^[<>+\-[\]\s]+$/);
        if (target === 'pdouble') assert.match(converted.source, /^[λR()\s]+$/);
        compile(converted.source, target, converted);
        const restored = validateProject(JSON.parse(JSON.stringify(converted)));
        const checked = await verifyConversion(original, restored);
        assert.equal(checked.status, 'equal', JSON.stringify(checked));
        assert.deepEqual(checked.after, checked.before);
      });
    }
  }
}

test('comparison detects a runnable but wrong target instead of trusting conversion metadata', async () => {
  const original = project({ language: 'bf', source: '+' });
  const bad = structuredClone(convertProgram(original, 'tm').project);
  bad.source = bad.source.replace('pc.0.bit.7,0->pc.0.return.7,1,N', 'pc.0.bit.7,0->pc.0.return.7,0,N');
  bad.conversion.binding = conversionBinding(bad);
  const checked = await verifyConversion(original, bad);
  assert.equal(checked.status, 'different');
  assert.ok(checked.differences.includes('tape'));
});

test('input changes are caught by actual output comparison', async () => {
  const original = project({ language: 'bf', source: ',.', input: 'A', inputPolicy: 'preset' });
  const converted = convertProgram(original, 'pdouble').project;
  const checked = await verifyConversion({ ...original, input: 'B' }, converted);
  assert.equal(checked.status, 'different');
  assert.equal(checked.mismatchStep, 1);
  assert.deepEqual(checked.before.tape, [[0, 66]]);
  assert.deepEqual(checked.after.tape, [[0, 65]]);
});

test('symbol mappings automatically include every TM symbol, including symbols beyond 0, 1, 2 and whole Unicode tokens', async () => {
  const original = project({ language: 'tm', blankSymbol: '空', initialTape: '0 1 2 3 绿 🔴🔵', source: 'q0 0 -> step1 红蓝 R\nstep1 1 -> halt 完成 N' });
  const mapping = conversionSymbols(original);
  assert.equal(mapping.total, 9);
  assert.deepEqual(mapping.entries.map(row => row.symbol), ['空', '0', '1', '2', '3', '绿', '🔴🔵', '红蓝', '完成']);
  assert.deepEqual(mapping.entries.map(row => row.id), [0,1,2,3,4,5,6,7,8]);
  for (const target of ['bf','pdouble']) {
    const converted = convertProgram(original, target).project;
    assert.deepEqual(converted.conversion.layout.symbols, mapping.entries.map(row => row.symbol));
    const checked = await verifyConversion(original, validateProject(JSON.parse(JSON.stringify(converted))));
    assert.equal(checked.status, 'equal'); assert.equal(checked.comparedSteps, 2);
    assert.equal(checked.trace[0].target.control.state, 'step1');
    assert.deepEqual(conversionTraceFrame(checked, 1).target.tape, [[0,'红蓝'],[1,'1'],[2,'2'],[3,'3'],[4,'绿'],[5,'🔴🔵']]);
    assert.deepEqual(checked.before, checked.after);
  }
});

test('large numeric alphabets generate exact codes for observed values without enumerating billions of symbols', () => {
  const mapping = conversionSymbols(project({language:'bf',cellBits:32,source:'+',initialTape:'1024'}), {observed:[4294967295]});
  assert.equal(mapping.capacity, 4294967296); assert.equal(mapping.width,32);
  assert.deepEqual(mapping.entries.map(row=>row.id),[0,1024,4294967295]);
  assert.equal(mapping.entries.find(row=>row.id===1024).bits[21],1);
  assert.ok(mapping.entries.find(row=>row.id===4294967295).bits.every(bit=>bit===1));
});

test('1, 2, 3, 4 use ordinary binary order in mappings and in the actual TM data words', async () => {
  const mapping = conversionSymbols(project({ language: 'pdouble', symbols: 8, source: '' }));
  assert.deepEqual(mapping.entries.slice(1, 5).map(row => row.bits.join('')), ['001', '010', '011', '100']);
  for (const original of [
    project({ language: 'bf', source: '++++' }),
    project({ language: 'pdouble', symbols: 8, source: 'λRλRλRλR' })
  ]) {
    const converted = validateProject(JSON.parse(JSON.stringify(convertProgram(original, 'tm').project)));
    const source = new TapeMachine(original), target = new TapeMachine(converted), width = converted.conversion.width;
    const words = [];
    while (!source.done) {
      const changesValue = ['+', 'λ'].includes(source.program.ops[source.pc]);
      source.step(); await stepConverted(target);
      assert.deepEqual(processResult(target), processResult(source));
      if (changesValue) {
        const actual = Array.from({ length: width }, (_, i) => target.read(i)).join('');
        assert.equal(actual, source.read(0).toString(2).padStart(width, '0'));
        words.push(actual.replace(/^0+(?=.)/, ''));
      }
    }
    assert.deepEqual(words, ['1', '10', '11', '100']);
  }
});

test('TM initial data, input and actual output words all store the high bit first', async () => {
  const original = project({ language: 'bf', source: ',.+.+.+.', input: '1', inputMode: 'decimal', inputPolicy: 'preset', initialTape: '2 4', initialTapeStart: 1 });
  const converted = validateProject(JSON.parse(JSON.stringify(convertProgram(original, 'tm').project)));
  const target = new TapeMachine(converted), layout = converted.conversion;
  assert.equal(layout.bitOrder, 'msb-first');
  const word = start => Array.from({ length: layout.width }, (_, i) => target.read(start + i)).join('');
  assert.equal(word(layout.inputData), '00000001');
  assert.equal(word(layout.stride), '00000010');
  assert.equal(word(layout.stride * 2), '00000100');
  while (!target.done) await stepConverted(target);
  assert.deepEqual([0, 1, 2, 3].map(i => word(i * layout.stride + layout.outputData)), ['00000001', '00000010', '00000011', '00000100']);
  assert.deepEqual(executionResult(target).numericOutput, [1, 2, 3, 4]);
  assert.equal((await verifyConversion(original, converted)).status, 'equal');
});

test('TM symbol codes on native BF and P double prime tapes read high bit first from left to right', () => {
  const original = project({ language: 'tm', blankSymbol: '_', initialTape: '甲 乙 丙 丁', source: 'q0 甲 -> halt 甲 N' });
  const mapping = conversionSymbols(original);
  assert.deepEqual(mapping.entries.slice(1, 5).map(row => row.bits.join('')), ['001', '010', '011', '100']);
  for (const language of ['bf', 'pdouble']) {
    const converted = convertProgram(original, language), target = run(converted.project), layout = converted.layout;
    const physicalWords = [0, 1, 2, 3].map(position => [...layout.positive].sort((a, b) => a - b).map(offset => target.read(-position * layout.block + offset)).join(''));
    assert.deepEqual(physicalWords, ['001', '010', '011', '100']);
  }
});

test('older little-endian TM exports still decode according to their saved convention', async () => {
  const original = project({ language: 'bf', source: '>', initialTape: '1 2', initialTapeStart: 0 });
  for (const orientation of [1, -1]) {
    const old = convertProgram(original, 'tm').project;
    delete old.conversion.bitOrder;
    if (orientation === -1) {
      delete old.conversion.orientation;
      old.source = old.source.replaceAll(',R', ',L');
    }
    old.initialTape = orientation === 1 ? '1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0' : '0 1 0 0 0 0 0 0 1 0 0 0 0 0 0 0';
    old.initialTapeStart = orientation === 1 ? 0 : -8;
    old.conversion.binding = conversionBinding(old);
    const restored = validateProject(JSON.parse(JSON.stringify(old)));
    assert.deepEqual(executionResult(run(restored)), executionResult(run(original)));
    assert.equal((await verifyConversion(original, restored)).status, 'equal');
  }
});

test('every source step, including Unicode output prefixes, is compared and can be replayed', async () => {
  const original=project({language:'bf',source:',[.,]',input:'你',inputPolicy:'preset'});
  for(const target of ['tm','pdouble']){
    const checked=await verifyConversion(original,convertProgram(original,target).project);
    assert.equal(checked.status,'equal');assert.equal(checked.comparedSteps,checked.sourceSteps);
    for(let i=0;i<=checked.trace.length;i++){
      const frame=conversionTraceFrame(checked,i);
      assert.deepEqual(frame.source,frame.target);
    }
    assert.deepEqual(checked.after.output,[228,189,160]);
  }
});

test('a wrong intermediate write is rejected even when both programs would finish with identical output and tape', async () => {
  const original=project({language:'bf',source:'+[-]'});
  const corrupted=structuredClone(convertProgram(original,'tm').project);
  corrupted.source=corrupted.source.replace('pc.0.bit.7,0->pc.0.return.7,1,N','pc.0.bit.7,0->pc.0.return.7,0,N');
  corrupted.conversion.binding=conversionBinding(corrupted);
  assert.deepEqual(executionResult(run(original)),executionResult(run(corrupted)));
  const checked=await verifyConversion(original,corrupted);
  assert.equal(checked.status,'different');assert.equal(checked.mismatchStep,1);assert.ok(checked.differences.includes('tape'));
});

test('semantic stepping advances real target instructions and preserves state at a no-rule stop', async () => {
  const original=project({language:'tm',blankSymbol:'_',initialTape:'A',source:'q0 A -> missing B R'});
  for(const language of ['bf','pdouble']){
    const machine=new TapeMachine(convertProgram(original,language).project);
    const step=await stepConverted(machine);
    assert.equal(step.status,'checkpoint');assert.equal(machine.done,true);assert.ok(step.nativeSteps>1);
    assert.equal(step.snapshot.outcome,'no-rule');assert.equal(step.snapshot.control.state,'missing');
    assert.deepEqual(step.snapshot.tape,[[0,'B']]);
  }
});

test('no-rule cleanup cannot hide a state change, and initial terminal states need no logical steps', async () => {
  const noRule=project({language:'tm',blankSymbol:'_',initialTape:'A',source:'q0 A -> next B R\nnext A -> halt A N'});
  const halted=project({language:'tm',source:'other 0 -> end 0 N',tmStates:{start:'end',halt:'end',accept:'',reject:''}});
  for(const original of [noRule,halted])for(const target of ['bf','pdouble']){
    const checked=await verifyConversion(original,convertProgram(original,target).project);
    assert.equal(checked.status,'equal');assert.equal(checked.comparedSteps,original===noRule?1:0);
    assert.equal(checked.after.control.state,original===noRule?'next':'end');
  }
});

test('wrong control flow is caught even if final tape and output agree', async () => {
  const original=project({language:'bf',source:'++[-]'});
  const corrupted=structuredClone(convertProgram(original,'tm').project);
  corrupted.source=corrupted.source.replaceAll('->pc.1,','->pc.2,');
  corrupted.conversion.binding=conversionBinding(corrupted);
  assert.deepEqual(executionResult(run(original)),executionResult(run(corrupted)));
  const checked=await verifyConversion(original,corrupted);
  assert.equal(checked.status,'different');assert.equal(checked.mismatchStep,1);assert.ok(checked.differences.includes('control'));
});

test('process mapping composes across a new TM conversion and its original numeric checkpoints', async () => {
  const original=project({language:'bf',source:'+>+'});
  const tm=convertProgram(original,'tm').project;
  const bf=convertProgram(tm,'bf').project;
  const checked=await verifyConversion(tm,bf);
  assert.equal(checked.status,'equal');assert.equal(checked.comparedSteps,3);
});

test('semantic stepping from the middle of a native instruction finishes that source step without skipping another', async () => {
  const original=project({language:'bf',source:'>+'});
  for(const language of ['tm','pdouble']){
    const machine=new TapeMachine(convertProgram(original,language).project);
    while(!processResult(machine))machine.step();
    machine.step(); assert.equal(processResult(machine),null);
    const result=await stepConverted(machine);
    assert.equal(result.snapshot.pointer,1); assert.equal(result.snapshot.control.pc,1);
    assert.deepEqual(result.snapshot.tape,[]); assert.equal(result.snapshot.outcome,'running');
  }
});

test('editing executable code invalidates its imported result decoder', () => {
  const converted = convertProgram(project({ language: 'bf', source: '+' }), 'tm').project;
  assert.throws(() => validateProject({ ...converted, source: converted.source + '\n# changed' }), /已改变/);
});

test('nonterminating and cancelled comparisons never report equality', async () => {
  const original = project({ language: 'bf', source: '+[]' });
  const converted = convertProgram(original, 'pdouble').project;
  assert.equal((await verifyConversion(original, converted, { maxSteps: 1000 })).status, 'incomplete');
  const controller = new AbortController(); controller.abort();
  assert.equal((await verifyConversion(original, converted, { signal: controller.signal })).status, 'cancelled');
});
