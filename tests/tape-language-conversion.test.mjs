import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TapeMachine, encodeText, convertProgram, executionResult, verifyConversion, validateProject, conversionBinding, compile } from '../examples/tape-language-release/src/machine.js';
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
      value += Number(read(-cell * wordWidth + index).at(-1)) * 2 ** index;
    }
    assert.equal(value, expected.read(cell), `cell ${cell}`);
  }
  assert.equal(layout ? headBinary(actual, layout) : actual.pointer, -expected.pointer * wordWidth || 0);
}

test('text encoding remains distinct from executable code, and interactive input requires an actual input fixture', () => {
  const { project: generated } = convertProgram(project({ language: 'tm', source: 'q0 0 -> halt A N' }), 'bf');
  const encoded = encodeText(generated.source, ['○', '红蓝', '◇']);
  assert.equal(encoded.split(' ').length, 6 * generated.source.length);
  assert.deepEqual(new Set(encoded.split(' ')), new Set(['○', '红蓝', '◇']));
  assert.throws(() => convertProgram(project({ language: 'bf', source: ',.', inputPolicy: 'ask' }), 'tm'), /预先输入/);
  assert.throws(() => convertProgram(project({ language: 'pdouble', source: ',', inputPolicy: 'ask' }), 'bf'), /预先输入/);
});

for (const [language, examples] of Object.entries(EXAMPLES)) {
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
  bad.source = bad.source.replace('->halt,1,N', '->halt,0,N');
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
  assert.deepEqual(checked.before.output, [66]);
  assert.deepEqual(checked.after.output, [65]);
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
