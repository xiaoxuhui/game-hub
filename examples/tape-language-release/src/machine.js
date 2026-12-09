export const LANGUAGES = Object.freeze({
  bf: { name: 'BF', commands: '><+-.,[]', open: '[', close: ']' },
  bf2d: { name: 'BF 2D · 二维 BF', commands: '><^v+-.,[]', open: '[', close: ']' },
  pdouble: { name: 'P′′ · P double prime', commands: 'λR(),', open: '(', close: ')' },
  tm: { name: 'TM · 图灵机' }
});
export const LIMITS = Object.freeze({ source: 1000000, cells: 100000, output: 65536, input: 65536, functions: 256, functionDepth: 64, expansionOps: 200000, expansionWork: 500000 });
export const MAX_SYMBOLS = 4294967296;
export const CELL_BITS = [8, 16, 32];
export function valueRange(modulus, signed = false) {
  return signed ? { minimum: -modulus / 2, maximum: modulus / 2 - 1 } : { minimum: 0, maximum: modulus - 1 };
}
export function cellModulus(language, symbols = 2, cellBits = 8) {
  if (!CELL_BITS.includes(cellBits)) throw new Error('BF 单元大小必须是 8、16 或 32 位。');
  if (!Number.isInteger(symbols) || symbols < 2 || symbols > MAX_SYMBOLS) throw new Error('纸带字母表大小必须是 2～4294967296。');
  return language === 'bf' || language === 'bf2d' ? 2 ** cellBits : symbols;
}

export class ProgramError extends Error {
  constructor(message, offset = 0) { super(message); this.offset = offset; }
}

export const DEFAULT_TM_STATES = Object.freeze({ start: 'q0', halt: 'halt', accept: 'accept', reject: 'reject' });
const TM_STATE_LABELS = { start: '初始状态', halt: '停机状态', accept: '接受状态', reject: '拒绝状态' };
const TM_STATE_SEGMENT = String.raw`[\p{L}\p{N}_]`;
const TM_STATE_NAME = String.raw`[\p{L}_]${TM_STATE_SEGMENT}*(?:\.${TM_STATE_SEGMENT}+)*`;
const TM_STATE_PATTERN = new RegExp(`^${TM_STATE_NAME}$`, 'u');
const TM_SYMBOL = String.raw`[^\s,，]+`;
const TM_SYMBOL_PATTERN = new RegExp(`^${TM_SYMBOL}$`, 'u');
const FIELD_SEPARATOR = /(?:\s*[,，]\s*|\s+)/;
const TM_RULE_PATTERN = new RegExp(
  String.raw`^(${TM_STATE_NAME})${FIELD_SEPARATOR.source}(${TM_SYMBOL}?)\s*(?:->|→)\s*(${TM_STATE_NAME})${FIELD_SEPARATOR.source}(${TM_SYMBOL})${FIELD_SEPARATOR.source}([LRNS])(?:\s*\\)?(?:\s*#[^\n]*)?$`,
  'u'
);
const TM_MOVE = { L: -1, R: 1, N: 0 };

function normalizeBlankSymbol(value = '0') {
  // Older TM projects stored the blank as a number.
  const symbol = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : value;
  if (typeof symbol !== 'string' || !TM_SYMBOL_PATTERN.test(symbol.trim())) {
    throw new Error('空白符号不能为空，且不能包含空格或逗号。');
  }
  return symbol.trim();
}

function normalizeTmStates(value = DEFAULT_TM_STATES) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('TM 状态设置无效。');
  const states = {};
  for (const [role, label] of Object.entries(TM_STATE_LABELS)) {
    const name = Object.hasOwn(value, role) ? value[role] : DEFAULT_TM_STATES[role];
    const trimmed = typeof name === 'string' ? name.trim() : null;
    if (!(trimmed === '' && role !== 'start') && !TM_STATE_PATTERN.test(trimmed ?? '')) {
      throw new Error(`${label}名称须以字母、汉字或下划线开头，可用点号连接非空段，如 clean.0.0。每段可含字母、汉字、数字或下划线。`);
    }
    states[role] = trimmed;
  }
  const terminalNames = [states.halt, states.accept, states.reject].filter(Boolean);
  if (new Set(terminalNames).size !== terminalNames.length) {
    throw new Error('停机、接受和拒绝状态必须使用不同的名称。');
  }
  return states;
}

function compileTransitions(source, tmStates) {
  const { start, ...outcomes } = normalizeTmStates(tmStates);
  const terminalStates = new Map(Object.entries(outcomes).filter(([, name]) => name).map(([outcome, name]) => [name, outcome]));
  const transitions = new Map(), rules = [], ops = [], offsets = [], listingOffsets = [];
  const ruleSymbols = new Set();
  let offset = 0, listingOffset = 0;
  for (const line of source.split('\n')) {
    const text = line.trim();
    const ruleOffset = offset + (line.length - line.trimStart().length);
    offset += line.length + 1;
    if (!text || text.startsWith('#')) continue;

    const match = TM_RULE_PATTERN.exec(text);
    if (!match) throw new ProgramError('每条规则填写当前状态、读入、->、下一状态、写入和移动方向 L/R/N。', ruleOffset);
    const [, state, read, nextState, write, move] = match;
    const direction = move === 'S' ? 'N' : move;
    if (terminalStates.has(state)) throw new ProgramError(`终止状态 ${state} 不写出边规则。`, ruleOffset);
    if (!transitions.has(state)) transitions.set(state, new Map());
    const stateTransitions = transitions.get(state);
    if (stateTransitions.has(read)) throw new ProgramError(`状态 ${state} 读取 ${read} 的规则重复。`, ruleOffset);
    stateTransitions.set(read, rules.length);
    ruleSymbols.add(read);
    ruleSymbols.add(write);
    rules.push({ nextState, write, direction });
    ops.push(`${state} ${read} -> ${nextState} ${write} ${direction}`);
    offsets.push(ruleOffset);
    listingOffsets.push(listingOffset);
    listingOffset += ops.at(-1).length + 1;
  }
  return { ops, offsets, contexts: [], functions: [], rules, transitions, listingOffsets, start, terminalStates, ruleSymbols };
}

export function compile(source, language, { functionsEnabled = false, tmStates } = {}) {
  if (!Object.hasOwn(LANGUAGES, language)) throw new Error('不支持的语言。');
  const spec = LANGUAGES[language];
  if (typeof source !== 'string' || source.length > LIMITS.source) throw new Error('代码最多 1,000,000 个字符。');
  if (language === 'tm') return compileTransitions(source, tmStates);
  if (typeof functionsEnabled !== 'boolean') throw new Error('函数扩展设置无效。');
  const main = [], definitions = new Map();
  let active = null, mainDepth = 0;
  const identifier = /^[_\p{L}][_\p{L}\p{N}]*/u;
  const append = unit => (active ? active.units : main).push(unit);
  for (let offset = 0; offset < source.length; offset++) {
    const op = source[offset];
    if (functionsEnabled) {
      const rest = source.slice(offset);
      if (rest.startsWith('fn') && /^fn(?=\s|\{|$)/.test(rest) && (offset === 0 || !/[_\p{L}\p{N}]/u.test(source[offset - 1]))) {
        if (active || mainDepth !== 0) throw new ProgramError('函数只能定义在主程序的循环之外，不能嵌套定义。', offset);
        const header = /^fn\s+([_\p{L}][_\p{L}\p{N}]*)\s*\{/u.exec(rest);
        if (!header) throw new ProgramError('函数定义请写成 fn 名称 { 指令 }。', offset);
        const name = header[1];
        if (name.length > 64) throw new ProgramError('函数名最多 64 个字符。', offset);
        if (definitions.has(name)) throw new ProgramError(`函数「${name}」重复定义。`, offset);
        if (definitions.size >= LIMITS.functions) throw new ProgramError('最多定义 256 个函数。', offset);
        active = { name, offset, units: [] }; definitions.set(name, active);
        offset += header[0].length - 1; continue;
      }
      if (op === '}') {
        if (!active) throw new ProgramError('这个 } 没有对应的函数定义。', offset);
        active = null; continue;
      }
      if (op === '{') throw new ProgramError('函数体需要使用 fn 名称 { 指令 } 定义。', offset);
      if (op === '@') {
        const name = identifier.exec(source.slice(offset + 1))?.[0];
        if (!name || name.length > 64) throw new ProgramError('函数调用请写成 @名称，名称最多 64 个字符。', offset);
        append({ name, offset }); offset += name.length; continue;
      }
    }
    if (!spec.commands.includes(op)) {
      if (language === 'pdouble' && !/\s/.test(op)) throw new ProgramError(`P′′ 不认识「${op}」，请使用 λ、R、(、) 或输入扩展 ,。`, offset);
      continue;
    }
    append({ op, offset });
    if (!active) {
      if (op === spec.open) mainDepth++;
      if (op === spec.close) mainDepth--;
    }
  }
  if (active) throw new ProgramError(`函数「${active.name}」缺少结束的 }。`, active.offset);
  const checkBlock = units => {
    const stack = [];
    for (const unit of units) {
      if (unit.name && !definitions.has(unit.name)) throw new ProgramError(`未定义函数「${unit.name}」。`, unit.offset);
      if (unit.op === spec.open) stack.push(unit.offset);
      if (unit.op === spec.close && !stack.length) throw new ProgramError(`「${unit.op}」缺少对应的「${spec.open}」。`, unit.offset);
      if (unit.op === spec.close) stack.pop();
    }
    if (stack.length) throw new ProgramError(`「${spec.open}」缺少对应的「${spec.close}」。`, stack.at(-1));
  };
  checkBlock(main); for (const definition of definitions.values()) checkBlock(definition.units);
  const depths = new Map(), visiting = new Set();
  function depth(name, offset) {
    if (visiting.has(name)) throw new ProgramError(`函数不能递归调用：${[...visiting, name].join(' → ')}。递归无法展开为有限的原始代码。`, offset);
    if (depths.has(name)) return depths.get(name);
    visiting.add(name); let result = 1;
    for (const unit of definitions.get(name).units) if (unit.name) result = Math.max(result, depth(unit.name, unit.offset) + 1);
    visiting.delete(name);
    if (result > LIMITS.functionDepth) throw new ProgramError('函数调用最多嵌套 64 层。', offset);
    depths.set(name, result); return result;
  }
  for (const definition of definitions.values()) depth(definition.name, definition.offset);
  const ops = [], offsets = [], contexts = [], jumps = new Map(), stack = [];
  let work = 0;
  function expand(units, context) {
    for (const unit of units) {
      if (functionsEnabled && ++work > LIMITS.expansionWork) throw new ProgramError('函数展开次数过多，请减少重复调用。', context?.callOffset ?? unit.offset);
      if (unit.name) expand(definitions.get(unit.name).units, { name: unit.name, callOffset: unit.offset, parent: context });
      else {
        if (functionsEnabled && ops.length >= LIMITS.expansionOps) throw new ProgramError('函数展开过大：最多 200,000 条原始指令，请减少重复调用。', context?.callOffset ?? unit.offset);
        const pc = ops.length;
        ops.push(unit.op); offsets.push(unit.offset); contexts.push(context);
        if (unit.op === spec.open) stack.push(pc);
        if (unit.op === spec.close) {
          const open = stack.pop();
          if (language === 'pdouble' && open + 1 === pc) throw new ProgramError('P′′ 的循环体不能为空。', unit.offset);
          jumps.set(open, pc); jumps.set(pc, open);
        }
      }
    }
  }
  expand(main, null);
  return { ops, offsets, jumps, contexts, functions: [...definitions.keys()] };
}

export function nativeCode(source, language, options = {}) {
  const program = compile(source, language, options);
  const input = program.ops.indexOf(',');
  if (language === 'pdouble' && input !== -1) throw new ProgramError('原始 P′′ 没有 , 输入指令，无法将它转换成纯原始 P′′。请移除输入扩展后再转换。', program.offsets[input]);
  return program.ops.join(language === 'tm' ? '\n' : '');
}

export function parseInput(text, mode = 'text', modulus = 256, signed = false) {
  if (typeof text !== 'string') throw new Error('输入必须是文字。');
  let bytes;
  if (mode === 'text') bytes = new TextEncoder().encode(text);
  else if (mode === 'hex') {
    const cleaned = text.trim();
    if (cleaned && !/^[\da-fA-F]{2}(?:\s+[\da-fA-F]{2})*$/.test(cleaned)) throw new Error('十六进制输入请用空格分隔完整字节，例如 48 69 0A。');
    bytes = Uint8Array.from(cleaned ? cleaned.split(/\s+/).map(x => Number.parseInt(x, 16)) : []);
  } else if (mode === 'decimal') {
    const values = decimalValues(text, modulus, signed);
    if (values.length > LIMITS.input) throw new Error('输入最多 65,536 字节。');
    bytes = values;
  } else throw new Error('不支持的输入格式。');
  if (bytes.length > LIMITS.input) throw new Error('输入最多 65,536 字节。');
  return bytes;
}

export function decimalValues(text, modulus = 256, signed = false) {
  const cleaned = text.trim().replaceAll('−', '-');
  if (!cleaned) return [];
  const { minimum, maximum } = valueRange(modulus, signed);
  const error = `请输入 ${minimum}～${maximum} 的十进制整数，多个数字用逗号分隔，例如 ${signed ? '-1,0,1' : modulus > 3 ? '1,2,3' : '1,0,1'}。`;
  if (!(signed ? /^-?\d+(?:(?:\s*[,，]\s*|\s+)-?\d+)*$/ : /^\d+(?:(?:\s*[,，]\s*|\s+)\d+)*$/).test(cleaned)) throw new Error(error);
  const parts = cleaned.split(/[,，\s]+/);
  if (parts.length > LIMITS.input) throw new Error('输入最多 65,536 个数值。');
  return parts.map(part => {
    const value = Number(part);
    if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(error);
    return value < 0 ? value + modulus : value;
  });
}

function tapeTokens(text) {
  if (typeof text !== 'string') throw new Error('初始纸带必须是文字。');
  if (!text.trim()) return [];
  const tokens = text.trim().split(FIELD_SEPARATOR);
  if (tokens.length > LIMITS.cells) throw new Error('初始纸带最多 100,000 格。');
  if (tokens.includes('')) throw new Error('逗号之间需要填写纸带符号，开头和结尾也不能留空项。');
  return tokens;
}

export function parseTape(text, modulus, signed = false) {
  const tokens = tapeTokens(text);
  const { minimum, maximum } = valueRange(modulus, signed);
  return tokens.map(x => {
    const normalized = x.replaceAll('−', '-'), value = Number(normalized);
    if (!(signed ? /^-?\d+$/ : /^\d+$/).test(normalized) || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(`初始纸带的每个值必须是 ${minimum}～${maximum} 的整数。`);
    return value < 0 ? value + modulus : value;
  });
}

function initialTapeIndex(start, isTm, count) {
  const first = start === undefined ? (isTm ? 0 : Math.min(0, 1 - count)) : start;
  if (!Number.isSafeInteger(first) || count && !Number.isSafeInteger(first + (count - 1))) throw new Error('输入起始格及最后一格必须在精确整数范围内，请填写整数。');
  return first;
}

export function validateProject(value) {
  if (!value || value.format !== 'tape-language-lab' || value.version !== 1 || !Object.hasOwn(LANGUAGES, value.language)) throw new Error('这不是受支持的编程语言实验文件。');
  for (const key of ['source', 'input', 'initialTape']) if (typeof value[key] !== 'string') throw new Error('实验文件缺少代码、输入或初始纸带。');
  if (!['text', 'hex', 'decimal'].includes(value.inputMode)) throw new Error('输入格式无效。');
  if (value.inputPolicy !== undefined && !['ask', 'preset'].includes(value.inputPolicy)) throw new Error('输入方式无效。');
  if (value.askInputMode !== undefined && !['text', 'hex', 'decimal'].includes(value.askInputMode)) throw new Error('运行时输入格式无效。');
  const isTm = value.language === 'tm';
  const modulus = isTm ? null : cellModulus(value.language, value.symbols, value.cellBits ?? 8);
  if (value.signedCells !== undefined && typeof value.signedCells !== 'boolean') throw new Error('有符号数设置无效。');
  if (value.functionsEnabled !== undefined && typeof value.functionsEnabled !== 'boolean') throw new Error('函数扩展设置无效。');
  if (value.speed !== undefined && !(value.speed === 'turbo' || typeof value.speed === 'string' && /^\d+$/.test(value.speed) && Number.isSafeInteger(Number(value.speed)) && Number(value.speed) > 0)) throw new Error('运行速度必须是正整数或不限速。');
  const signed = ['bf', 'bf2d'].includes(value.language) && value.signedCells === true;
  // An unfinished draft can be saved; execution performs syntax validation.
  if (value.source.length > LIMITS.source || value.initialTape.length > 700000 || value.input.length > 300000) throw new Error('实验文件过大。');
  if (value.language !== 'tm' && value.inputPolicy !== 'ask') {
    const input = parseInput(value.input, value.inputMode, modulus, signed);
    if ([...input].some(number => number >= modulus)) throw new Error(`输入必须在 0～${modulus - 1} 范围内。`);
  }
  const initialValues = isTm ? tapeTokens(value.initialTape) : parseTape(value.initialTape, modulus, signed);
  initialTapeIndex(value.initialTapeStart, isTm || value.language === 'bf2d', initialValues.length);
  if (value.language === 'bf2d' && value.initialTapeRow !== undefined && !Number.isSafeInteger(value.initialTapeRow)) throw new Error('初始行 y 必须是精确整数范围内的整数。');
  const keys = ['format', 'version', 'language', 'source', 'input', 'initialTape', 'inputMode'];
  if (!isTm) keys.push('symbols');
  if (value.inputPolicy !== undefined) keys.push('inputPolicy');
  if (value.askInputMode !== undefined) keys.push('askInputMode');
  if (value.initialTapeStart !== undefined) keys.push('initialTapeStart');
  if (value.language === 'bf2d' && value.initialTapeRow !== undefined) keys.push('initialTapeRow');
  if (value.cellBits !== undefined) keys.push('cellBits');
  if (value.signedCells !== undefined) keys.push('signedCells');
  if (value.functionsEnabled !== undefined) keys.push('functionsEnabled');
  if (value.speed !== undefined) keys.push('speed');
  const project = Object.fromEntries(keys.map(key => [key, value[key]]));
  if (value.language === 'tm' && value.tmStates !== undefined) project.tmStates = normalizeTmStates(value.tmStates);
  if (isTm && value.blankSymbol !== undefined) project.blankSymbol = normalizeBlankSymbol(value.blankSymbol);
  if (value.conversion !== undefined) {
    if (value.language === 'bf2d') throw new Error('二维 BF 暂不支持跨语言转换文件。');
    project.conversion = validateConversion(value.conversion);
    if (project.conversion.binding !== conversionBinding(project)) throw new Error('转换结果的代码或初始设置已改变，请重新转换。');
  }
  return project;
}

function encodingAlphabet(symbols) {
  const alphabet = Array.isArray(symbols) ? Array.from(symbols) : [];
  if (alphabet.length === 3 && new Set(alphabet).size === 3 &&
      alphabet.every(symbol => typeof symbol === 'string' && symbol && !/[\s\uD800-\uDFFF]/u.test(symbol))) return alphabet;
  throw new Error('请为 0、1、2 各填一个不同的符号，符号内不能有空格。');
}

export function encodeText(text, symbols = ['0', '1', '2']) {
  const alphabet = encodingAlphabet(symbols);
  const separator = alphabet.some(symbol => [...symbol].length > 1) ? ' ' : '';
  const bytes = new TextEncoder().encode(text);
  const byteCodes = Array.from({ length: 256 }, (_, byte) =>
    Array.from(byte.toString(3).padStart(6, '0'), digit => alphabet[Number(digit)]).join(separator));
  return Array.from(bytes, byte => byteCodes[byte]).join(separator);
}

export function encodeProject(project, symbols) {
  return encodeText(JSON.stringify(validateProject(project)), symbols);
}

export function decodeProject(code, symbols = ['0', '1', '2']) {
  const alphabet = encodingAlphabet(symbols);
  const text = code.trim();
  if (!text) throw new Error('请先粘贴或生成编码。');
  const tokens = alphabet.some(symbol => [...symbol].length > 1) ? text.split(/\s+/u) : text.replace(/\s+/gu, '');
  const bytes = new Uint8Array(Math.floor(tokens.length / 6));
  let byte = 0, digits = 0, length = 0;

  for (const token of tokens) {
    const digit = alphabet.indexOf(token);
    if (digit === -1) throw new Error('编码包含未设置的符号，请检查 0、1、2 的映射。');
    byte = byte * 3 + digit;
    if (++digits === 6) {
      if (byte > 255) throw new Error('编码中有超出 0～255 的字节，请检查符号映射。');
      bytes[length++] = byte;
      byte = 0;
      digits = 0;
    }
  }
  if (digits) throw new Error('编码长度不完整，每六个编码符号对应一个字节。');
  let project;
  try {
    project = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    throw new Error('无法解码为实验文件，请检查编码和符号映射。');
  }
  return validateProject(project);
}

export class TapeMachine {
  constructor({ source = '', language = 'bf', input = '', inputMode = 'text', inputPolicy = 'preset', initialTape = '', initialTapeStart, initialTapeRow = 0, symbols = 2, cellBits = 8, signedCells = false, functionsEnabled = false, tmStates, blankSymbol, conversion } = {}) {
    this.language = language;
    this.conversion = conversion;
    const isTm = language === 'tm';
    this.is2d = language === 'bf2d';
    if (this.is2d && !Number.isSafeInteger(initialTapeRow)) throw new Error('初始行 y 必须是精确整数范围内的整数。');
    if (this.is2d && conversion) throw new Error('二维 BF 暂不支持跨语言转换文件。');
    this.modulus = isTm ? null : cellModulus(language, symbols, cellBits);
    this.blankSymbol = isTm ? normalizeBlankSymbol(blankSymbol) : 0;
    if (typeof signedCells !== 'boolean') throw new Error('有符号数设置无效。');
    this.signedCells = (language === 'bf' || this.is2d) && signedCells;
    this.program = compile(source, language, { functionsEnabled, tmStates });
    if (!['ask', 'preset'].includes(inputPolicy)) throw new Error('输入方式无效。');
    this.inputPolicy = inputPolicy; this.waitingForInput = false; this.inputEnded = false;
    this.input = language === 'tm' || inputPolicy === 'ask' ? [] : Array.from(parseInput(input, inputMode, this.modulus, this.signedCells));
    if (this.input.some(value => value >= this.modulus)) throw new Error(`输入必须在 0～${this.modulus - 1} 范围内。`);
    this.inputAt = 0; this.output = []; this.numericOutput = []; this.cells = new Map();
    this.pointer = 0; this.pointerY = 0; this.pc = 0; this.steps = 0;
    this.minVisited = 0; this.maxVisited = 0; this.lastWrite = null;
    this.error = null;
    const values = isTm ? tapeTokens(initialTape) : parseTape(initialTape, this.modulus, this.signedCells);
    const firstIndex = initialTapeIndex(initialTapeStart, isTm || this.is2d, values.length);
    this.initialTapeStart = firstIndex;
    this.initialTapeRow = this.is2d ? initialTapeRow : 0;
    values.forEach((value, i) => { if (value !== this.blankSymbol) this.cells.set(this.cellKey(firstIndex + i, this.initialTapeRow), value); });
    this.minVisited = values.length ? Math.min(0, firstIndex) : 0;
    this.maxVisited = values.length ? Math.max(0, firstIndex + (values.length - 1)) : 0;
    if (isTm) {
      this.alphabet = new Set([this.blankSymbol, ...values, ...this.program.ruleSymbols]);
      this.tmState = this.program.start;
      this.selectTransition();
    }
  }
  get done() { return this.pc >= this.program.ops.length; }
  get value() { return this.read(this.pointer); }
  cellKey(x, y = this.pointerY) { return this.is2d ? `${x},${y}` : x; }
  read(index, y = this.pointerY) { return this.cells.get(this.cellKey(index, y)) ?? this.blankSymbol; }
  display(value) { return this.signedCells && value >= this.modulus / 2 ? value - this.modulus : value; }
  provideInput(text, mode = 'decimal') {
    if (!this.waitingForInput) throw new Error('当前没有等待输入。');
    const values = Array.from(parseInput(text, mode, this.modulus, this.signedCells));
    if (!values.length) throw new Error('请至少输入一项内容，或选择“结束输入”。');
    if (values.some(value => value >= this.modulus)) throw new Error(`输入值超出当前范围 0～${this.modulus - 1}。文字与 HEX 按字节输入，可将字母表大小设为 256 或更大，或改用范围内的十进制数字。`);
    if (this.input.length + values.length > LIMITS.input) throw new Error('本次运行输入最多 65,536 个数值。');
    this.input = this.input.concat(values); this.waitingForInput = false;
  }
  finishInput() { this.inputEnded = true; this.waitingForInput = false; }
  write(value) {
    const key = this.cellKey(this.pointer);
    if (value === this.blankSymbol) this.cells.delete(key);
    else {
      if (this.language !== 'tm' && this.cells.size >= LIMITS.cells && !this.cells.has(key)) {
        throw new Error('已达到 100,000 个非零格的运行保护上限，请重置后缩小实验。');
      }
      this.cells.set(key, value);
    }
    this.lastWrite = this.pointer;
  }
  moveVertical(delta) {
    const next = this.pointerY + delta;
    if (!Number.isSafeInteger(next)) throw new Error('网格行坐标超出精确整数范围。');
    this.pointerY = next;
  }
  move(delta) {
    const next = this.pointer + delta;
    if (!Number.isSafeInteger(next)) throw new Error('纸带位置超出精确整数范围。');
    this.pointer = next;
    this.minVisited = Math.min(this.minVisited, next); this.maxVisited = Math.max(this.maxVisited, next);
  }
  selectTransition() {
    const outcome = this.program.terminalStates.get(this.tmState);
    const next = outcome ? undefined : this.program.transitions.get(this.tmState)?.get(this.value);
    this.pc = next ?? this.program.ops.length;
    this.tmStop = outcome ?? (next === undefined ? 'no-rule' : null);
  }
  stepTransition() {
    const rule = this.program.rules[this.pc];
    const delta = TM_MOVE[rule.direction];
    try {
      if (!Number.isSafeInteger(this.pointer + delta)) throw new Error('纸带位置超出精确整数范围。');
      this.write(rule.write);
      if (delta) this.move(delta);
      this.tmState = rule.nextState;
      this.steps++;
      this.selectTransition();
      return true;
    } catch (error) {
      this.error = error.message;
      return false;
    }
  }
  step() {
    if (this.done || this.error) return false;
    if (this.language === 'tm') return this.stepTransition();
    const op = this.program.ops[this.pc];
    if (op === ',' && this.inputAt >= this.input.length && this.inputPolicy === 'ask' && !this.inputEnded) {
      this.waitingForInput = true;
      return false;
    }
    let next = this.pc + 1;
    try {
      if (op === '>' || op === 'R') this.move(1);
      else if (op === '<') this.move(-1);
      else if (op === '^' && this.is2d) this.moveVertical(-1);
      else if (op === 'v' && this.is2d) this.moveVertical(1);
      else if (op === '+' || op === 'λ') {
        this.write((this.value + 1) % this.modulus);
        if (op === 'λ') this.move(-1);
      } else if (op === '-') this.write(this.value === 0 ? this.modulus - 1 : this.value - 1);
      else if (op === ',') {
        this.write(this.input[this.inputAt] ?? 0);
        if (this.inputAt < this.input.length) this.inputAt++;
      }
      else if (op === '.') {
        if (this.output.length >= LIMITS.output) throw new Error('输出已达到 65,536 次上限，请重置后缩小实验。');
        this.output.push(this.value % 256);
        this.numericOutput.push(this.display(this.value));
      } else if (op === LANGUAGES[this.language].open && this.value === 0) next = this.program.jumps.get(this.pc) + 1;
      else if (op === LANGUAGES[this.language].close && this.value !== 0) next = this.program.jumps.get(this.pc) + 1;
      this.pc = next; this.steps++;
      return true;
    } catch (error) { this.error = error.message; return false; }
  }
}

const outcomeCodes = { halt: 1, accept: 2, reject: 3 };
const bit = (value, index) => (value >>> index) & 1;
const indices = count => Array.from({ length: count }, (_, index) => index);
const widthOf = count => Math.max(1, Math.ceil(Math.log2(count)));

function generatedProject(language, source, settings = {}) {
  return validateProject({
    format: 'tape-language-lab', version: 1, language, source, input: '', inputMode: 'text',
    initialTape: '', inputPolicy: 'preset', speed: 'turbo', symbols: 2, ...settings
  });
}

// Lower one numeric tape cell to a most-significant-bit-first word at x*width.
// Preserve the source tape's left-to-right order and head movement direction.
function numericToTm(machine) {
  const { language, modulus, program } = machine;
  const width = widthOf(modulus), positions = indices(width);
  const io = program.ops.findIndex(op => op === ',' || op === '.');
  if (io !== -1) return numericIoToTm(machine);
  const initialSize = (machine.maxVisited - machine.minVisited + 1) * width;
  if (!Number.isSafeInteger(initialSize) || initialSize > LIMITS.cells) throw new Error('按位展开后的初始纸带超过 100,000 格。请缩小输入位置之间的跨度。');
  const rules = [];
  let length = 0;
  const stateOf = index => index >= program.ops.length ? 'halt' : `pc.${index}`;
  function emit(state, offset, action) {
    for (const read of ['0', '1']) {
      const value = Number(read);
      const { next, write = value, direction = 'N' } = action(value);
      const rule = `${state},${read}->${next},${write},${direction}`;
      length += rule.length + 1;
      if (length > LIMITS.source) throw new Error('生成的 TM 转移表超过代码长度上限。');
      rules.push(rule);
    }
  }
  function travel(label, position, distance, end) {
    const direction = distance < 0 ? 'L' : 'R';
    const step = Math.sign(distance);
    for (const index of indices(Math.abs(distance))) {
      const name = index === 0 ? label : `${label}.${index}`;
      const next = index + 1 === Math.abs(distance) ? end : `${label}.${index + 1}`;
      emit(name, position + step * index, () => ({ next, direction }));
    }
  }
  function finishWord(label, next) {
    return positions.map(offset => {
      if (offset === 0) return next;
      const name = `${label}.${offset}`;
      emit(name, offset, () => ({ next: offset === 1 ? next : `${label}.${offset - 1}`, direction: 'L' }));
      return name;
    });
  }
  function compare(label, expected, yes, no) {
    const yesReturn = finishWord(`${label}.yes`, yes), noReturn = finishWord(`${label}.no`, no);
    for (const offset of positions) {
      const state = offset ? `${label}.${offset}` : label;
      emit(state, offset, value => {
        if (value !== bit(expected, width - 1 - offset)) return { next: noReturn[offset] };
        if (offset + 1 === width) return { next: yesReturn[offset] };
        return { next: `${label}.${offset + 1}`, direction: 'R' };
      });
    }
  }
  function update(label, operation, next) {
    const complete = finishWord(`${label}.return`, next);
    if (width > 1) travel(label, 0, width - 1, `${label}.bit.${width - 1}`);
    for (const offset of positions) {
      emit(width === 1 ? label : `${label}.bit.${offset}`, offset, value => {
        const write = operation === 'clear' ? 0 : 1 - value;
        const carry = operation === 'clear' || value === (operation === '-' ? 0 : 1);
        return carry && offset > 0
          ? { write, next: `${label}.bit.${offset - 1}`, direction: 'L' }
          : { write, next: complete[offset] };
      });
    }
  }
  program.ops.forEach((op, pc) => {
    const state = stateOf(pc), next = stateOf(pc + 1);
    if ('><R'.includes(op)) {
      travel(state, 0, op === '<' ? -width : width, next);
    } else if ('[]()'.includes(op)) {
      const jump = stateOf(program.jumps.get(pc) + 1);
      compare(state, 0, '[('.includes(op) ? jump : next, '[('.includes(op) ? next : jump);
    } else if (op === 'λ') {
      const move = `${state}.move`;
      travel(move, 0, -width, next);
      if (modulus === 2 ** width) {
        update(state, '+', move);
      } else {
        compare(state, modulus - 1, `${state}.clear`, `${state}.inc`);
        update(`${state}.clear`, 'clear', move);
        update(`${state}.inc`, '+', move);
      }
    } else {
      update(state, op, next);
    }
  });

  const initial = [];
  for (let index = machine.minVisited; index <= machine.maxVisited; index++) {
    const value = machine.read(index);
    for (const offset of positions) {
      initial.push(String(bit(value, width - 1 - offset)));
    }
  }
  return generatedProject('tm', rules.join('\n'), {
    blankSymbol: '0', initialTape: initial.join(' '),
    ...(machine.minVisited ? { initialTapeStart: machine.minVisited * width } : {}),
    tmStates: { start: stateOf(0), halt: 'halt', accept: '', reject: '' }
  });
}

// A native, binary TM with separate data, input and output tracks. I/O values
// are copied by transition rules; the result reader never executes the source.
function numericIoToTm(machine) {
  const { program, language, modulus } = machine;
  if (program.ops.includes(',') && machine.inputPolicy === 'ask') {
    throw new Error('此程序需要输入。请先选择“使用预先输入”并填写同一份输入，再转换和对照运行。');
  }
  const width = widthOf(modulus), returnWidth = widthOf(program.ops.length), stride = 4 * width + 4 + returnWidth;
  const origin = 2 * width, saved = origin + 1, inputCursor = origin + 2, outputCursor = origin + 3;
  const inputData = origin + 4, outputData = inputData + width, returnData = 4 * width + 4;
  const rules = [];
  const names = new Map();
  const short = state => ['halt', 'reject'].includes(state) ? state : (names.has(state) ? names.get(state) : (names.set(state, `s${names.size}`), names.get(state)));
  let length = 0;
  function rule(state, read, next, write = read, direction = 'N') {
    const text = `${short(state)},${read}->${short(next)},${write},${direction}`;
    length += text.length + 1;
    if (length > LIMITS.source) throw new Error('包含输入输出的目标程序超过源码长度上限，请缩小程序后转换。');
    rules.push(text);
  }
  function act(state, next, write, direction = 'N') {
    for (const read of [0, 1]) rule(state, read, next, write ?? read, direction);
  }
  function travel(label, from, to, next) {
    const distance = to - from, count = Math.abs(distance), direction = distance < 0 ? 'L' : 'R';
    if (!count) { act(label, next); return; }
    for (let i = 0; i < count; i++) act(i ? `${label}.${i}` : label, i + 1 === count ? next : `${label}.${i + 1}`, undefined, direction);
  }
  function seek(label, from, column, direction, next) {
    travel(label, from, column, `${label}.scan`);
    rule(`${label}.scan`, 1, next);
    rule(`${label}.scan`, 0, `${label}.move`);
    travel(`${label}.move`, column, column + direction * stride, `${label}.scan`);
  }
  function find(label, from, column, next) {
    seek(label, from, origin, -1, `${label}.home`);
    seek(`${label}.home`, origin, column, 1, next);
  }
  function restore(label, from, to, next) {
    find(label, from, saved, `${label}.found`);
    travel(`${label}.found`, saved, to, next);
  }
  const stateOf = (pc, side) => pc >= program.ops.length ? 'halt' : `pc.${pc}.${side}`;
  function move(label, main, side, direction, nextPc) {
    const away = side === 'p' ? direction === 1 : direction === -1;
    if (away) {
      travel(label, main, main + stride, stateOf(nextPc, side));
      return;
    }
    travel(label, main, origin, `${label}.edge`);
    rule(`${label}.edge`, 0, `${label}.same`);
    rule(`${label}.edge`, 1, `${label}.cross`);
    travel(`${label}.same`, origin, main + (away ? stride : -stride), stateOf(nextPc, side));
    travel(`${label}.cross`, origin, side === 'p' ? width : 0,
      stateOf(nextPc, side === 'p' ? 'n' : 'p'));
  }
  function finish(label, main, next) {
    const result = [next];
    for (let b = 1; b < width; b++) {
      result[b] = `${label}.${b}`;
      act(result[b], b === 1 ? next : `${label}.${b - 1}`, undefined, 'L');
    }
    return result;
  }
  function compare(label, main, expected, yes, no) {
    const yesReturn = finish(`${label}.yes`, main, yes), noReturn = finish(`${label}.no`, main, no);
    for (let b = 0; b < width; b++) for (const read of [0, 1]) {
      rule(b ? `${label}.${b}` : label, read,
        read !== bit(expected, width - 1 - b) ? noReturn[b] : b + 1 === width ? yesReturn[b] : `${label}.${b + 1}`,
        read, read === bit(expected, width - 1 - b) && b + 1 < width ? 'R' : 'N');
    }
  }
  function update(label, main, operation, next) {
    const complete = finish(`${label}.return`, main, next);
    if (width > 1) travel(label, main, main + width - 1, `${label}.bit.${width - 1}`);
    for (let b = 0; b < width; b++) for (const read of [0, 1]) {
      const carry = operation === 'clear' || read === (operation === '-' ? 0 : 1);
      rule(width === 1 ? label : `${label}.bit.${b}`, read,
        carry && b > 0 ? `${label}.bit.${b - 1}` : complete[b],
        operation === 'clear' ? 0 : 1 - read, carry && b > 0 ? 'L' : 'N');
    }
  }
  function io(label, main, output, next) {
    const cursor = output ? outputCursor : inputCursor, data = output ? outputData : inputData;
    travel(label, main, saved, `${label}.mark`);
    act(`${label}.mark`, `${label}.start`, 1);
    travel(`${label}.start`, saved, main, `${label}.bit.0`);
    for (let b = 0; b < width; b++) {
      const tag = `${label}.bit.${b}`, after = b + 1 === width ? `${label}.advance` : `${label}.bit.${b + 1}`;
      if (output) {
        for (const value of [0, 1]) {
          rule(tag, value, `${tag}.v${value}`);
          if (value === 0) {
            travel(`${tag}.v${value}`, main + b, main + Math.min(b + 1, width - 1), after);
            continue;
          }
          find(`${tag}.v${value}`, main + b, cursor, `${tag}.at${value}`);
          travel(`${tag}.at${value}`, cursor, data + b, `${tag}.put${value}`);
          act(`${tag}.put${value}`, `${tag}.back${value}`, value);
          restore(`${tag}.back${value}`, data + b, main + Math.min(b + 1, width - 1), after);
        }
      } else {
        find(tag, main + b, cursor, `${tag}.at`);
        travel(`${tag}.at`, cursor, data + b, `${tag}.read`);
        for (const value of [0, 1]) {
          rule(`${tag}.read`, value, `${tag}.back${value}`);
          restore(`${tag}.back${value}`, data + b, main + b, `${tag}.put${value}`);
          act(`${tag}.put${value}`, `${tag}.next${value}`, value);
          travel(`${tag}.next${value}`, main + b, main + Math.min(b + 1, width - 1), after);
        }
      }
    }
    find(`${label}.advance`, main + width - 1, cursor, `${label}.old`);
    act(`${label}.old`, `${label}.shift`, 0);
    travel(`${label}.shift`, cursor, cursor + stride, `${label}.new`);
    act(`${label}.new`, `${label}.back`, 1);
    restore(`${label}.back`, cursor, saved, `${label}.clear`);
    act(`${label}.clear`, `${label}.resume`, 0);
    travel(`${label}.resume`, saved, main, next);
  }
  program.ops.forEach((op, pc) => {
    for (const side of ['p', 'n']) {
      const main = side === 'p' ? 0 : width, state = stateOf(pc, side), next = stateOf(pc + 1, side);
      if (op === '>' || op === 'R' || op === '<') move(state, main, side, op === '<' ? -1 : 1, pc + 1);
      else if ('[]()'.includes(op)) {
        const jump = stateOf(program.jumps.get(pc) + 1, side);
        compare(state, main, 0, '[('.includes(op) ? jump : next, '[('.includes(op) ? next : jump);
      } else if (op === ',' || op === '.') {
        const label = `io.${op === '.' ? 'out' : 'in'}.${side}`;
        travel(state, main, returnData, `${state}.save.0`);
        for (let b = 0; b < returnWidth; b++) act(`${state}.save.${b}`, b + 1 === returnWidth ? `${state}.call` : `${state}.save.${b + 1}`, bit(pc, returnWidth - 1 - b), b + 1 === returnWidth ? 'N' : 'R');
        travel(`${state}.call`, returnData + returnWidth - 1, main, label);
      }
      else {
        const after = op === 'λ' ? `${state}.move` : next;
        if (op === 'λ') move(after, main, side, -1, pc + 1);
        if (op === 'λ' && modulus !== 2 ** width) {
          compare(state, main, modulus - 1, `${state}.zero`, `${state}.inc`);
          update(`${state}.zero`, main, 'clear', after);
          update(`${state}.inc`, main, '+', after);
        } else update(state, main, op === 'λ' ? '+' : op, after);
      }
    }
  });
  for (const op of [',', '.']) if (program.ops.includes(op)) for (const side of ['p', 'n']) {
    const main = side === 'p' ? 0 : width, label = `io.${op === '.' ? 'out' : 'in'}.${side}`;
    io(label, main, op === '.', `${label}.return`);
    travel(`${label}.return`, main, returnData, `${label}.dispatch`);
    const dispatch = (pcs, b, name) => {
      if (b === returnWidth) { travel(name, returnData + b - 1, main, stateOf(pcs[0] + 1, side)); return; }
      for (const value of [0, 1]) {
        const nextPcs = pcs.filter(pc => bit(pc, returnWidth - 1 - b) === value);
        if (!nextPcs.length) continue;
        const next = `${name}.b${value}`;
        rule(name, value, next, value, b + 1 < returnWidth ? 'R' : 'N');
        dispatch(nextPcs, b + 1, next);
      }
    };
    dispatch(indices(program.ops.length).filter(pc => program.ops[pc] === op), 0, `${label}.dispatch`);
  }
  const initial = new Map([[origin, 1], [inputCursor, 1], [outputCursor, 1]]);
  const word = (at, value) => { for (let b = 0; b < width; b++) if (bit(value, width - 1 - b)) initial.set(at + b, 1); };
  for (const [position, value] of machine.cells) word(position >= 0 ? position * stride : (-position - 1) * stride + width, value);
  machine.input.forEach((value, i) => word(i * stride + inputData, value));
  let last = 0;
  for (const position of initial.keys()) last = Math.max(last, position);
  if (last > LIMITS.cells) throw new Error('输入与初始纸带展开后过长，请缩小实验。');
  const project = generatedProject('tm', rules.join('\n'), {
    blankSymbol: '0', initialTape: Array.from({ length: last + 1 }, (_, i) => initial.get(i) ?? 0).join(' '),
    tmStates: { start: short(stateOf(0, 'p')), halt: 'halt', accept: '', reject: 'reject' }
  });
  const checkpoints = { kind: 'tm-pc', length: program.ops.length, states: program.ops.flatMap((_, pc) => ['p', 'n'].map(side => [short(stateOf(pc, side)), pc])) };
  return { project, ioLayout: { width, stride, returnWidth, inputCursor, outputCursor, inputData, outputData, inputLength: machine.input.length, checkpoints } };
}

class BinaryCode {
  constructor(target) {
    this.instructions = target === 'bf'
      ? { left: '<', right: '>', on: '+', off: '-', open: '[', close: ']' }
      : { left: 'λRλ', right: 'R', on: 'λR', off: 'λR', open: '(', close: ')' };
    this.parts = [];
    this.length = 0;
    this.position = 0;
  }
  emit(code) {
    this.length += code.length;
    if (this.length > LIMITS.source) throw new Error('生成的目标源码超过代码长度上限。');
    if (code) this.parts.push(code);
  }
  at(position) {
    const distance = position - this.position;
    const instruction = distance < 0 ? this.instructions.left : this.instructions.right;
    if (!Number.isSafeInteger(distance) || this.length + Math.abs(distance) * instruction.length > LIMITS.source) throw new Error('目标程序的纸带跨度过大，生成的移动指令超过源码长度上限。');
    this.emit(instruction.repeat(Math.abs(distance)));
    this.position = position;
  }
  write(position, value) {
    this.at(position);
    this.emit(value ? this.instructions.on : this.instructions.off);
  }
  once(position, body) {
    this.at(position);
    this.emit(this.instructions.open + this.instructions.off);
    body();
    this.at(position);
    this.emit(this.instructions.close);
  }
  transfer(from, to) {
    this.once(from, () => this.write(to, 1));
  }
  // The flag in the destination block is zero, so this loop moves exactly once.
  shift(flag, distance) {
    this.at(flag);
    this.emit(this.instructions.open + this.instructions.off);
    this.at(flag + distance);
    this.emit(this.instructions.close);
    this.position = flag;
  }
  source() {
    const source = this.parts.join('').replace(/(.{100})/g, '$1\n');
    if (source.length > LIMITS.source) throw new Error('生成的目标源码超过代码长度上限。');
    return source;
  }
}

// Each native block holds two source cells, at j and -j-1, plus local control
// bits. Only the current block has live control bits. Blocks extend to the left
// so the same encoding runs on BF and P′′ using only the left of the origin.
function tmToBinary(machine, target) {
  const symbols = [...machine.alphabet];
  const symbolIds = new Map(symbols.map((symbol, id) => [symbol, id]));
  const { program } = machine;
  const states = [...new Set([program.start, ...program.transitions.keys(), ...program.rules.map(rule => rule.nextState), ...program.terminalStates.keys()])];
  const stateIds = new Map(states.map((state, id) => [state, id]));
  const stateWidth = widthOf(states.length), dataWidth = widthOf(symbols.length);
  let allocated = 0;
  const allocate = () => -allocated++;
  const run = allocate(), origin = allocate(), side = allocate();
  const left = allocate(), right = allocate(), goLeft = allocate(), goRight = allocate();
  const outcome = indices(2).map(allocate);
  const restore = allocate();
  const flagSlots = indices(2).map(() => [allocate(), allocate()]);
  const stateTests = indices(stateWidth).map(() => [allocate(), allocate()]);
  const dataTests = indices(dataWidth).map(() => [allocate(), allocate()]);
  const stateBits = stateTests.map(([position]) => position);
  const nextBits = indices(stateWidth).map(allocate), dataBits = indices(dataWidth).map(allocate);
  const positive = indices(dataWidth).map(allocate), negative = indices(dataWidth).map(allocate);
  const block = allocated;
  const code = new BinaryCode(target);
  let initialCheckpoint = null, stepCheckpoint = null;

  function branch(flag, depth, yes, no) {
    const [one, zero] = flagSlots[depth];
    code.once(flag, () => { code.write(one, 1); code.write(restore, 1); });
    code.transfer(restore, flag);
    if (no) code.write(zero, 1);
    code.once(one, () => { if (no) code.write(zero, 0); yes(); });
    if (no) code.once(zero, no);
  }
  function update(bits, from, to) {
    bits.forEach((position, index) => {
      if (bit(from, index) !== bit(to, index)) code.write(position, bit(to, index));
    });
  }
  function dispatch(entries, tests, execute, index = 0) {
    if (!entries.length) return;
    if (index === tests.length) { execute(entries[0][0], entries[0][1]); return; }
    const ones = [], zeros = [];
    for (const entry of entries) (bit(entry[0], index) ? ones : zeros).push(entry);
    const [test, zero] = tests[index];
    if (zeros.length) code.write(zero, 1);
    code.once(test, () => {
      if (zeros.length) code.write(zero, 0);
      dispatch(ones, tests, execute, index + 1);
    });
    if (zeros.length) code.once(zero, () => dispatch(zeros, tests, execute, index + 1));
  }
  function transferWord(from, to) {
    from.forEach((position, index) => code.transfer(position, to[index]));
  }
  function prepareSymbol(from) {
    from.forEach((position, index) => code.once(position, () => {
      code.write(dataTests[index][0], 1);
      code.write(dataBits[index], 1);
    }));
  }

  code.write(origin, 1);
  for (const [index, symbol] of machine.cells) {
    const id = symbolIds.get(symbol), base = -(index < 0 ? -index - 1 : index) * block;
    (index < 0 ? negative : positive).forEach((position, digit) => { if (bit(id, digit)) code.write(base + position, 1); });
  }
  update(stateBits, 0, stateIds.get(program.start));
  if (machine.done) {
    update(outcome, 0, outcomeCodes[machine.tmStop] ?? 0);
  } else {
    code.write(run, 1);
    initialCheckpoint = code.length;
    code.emit(code.instructions.open + code.instructions.off);
    branch(side, 0, () => prepareSymbol(negative), () => prepareSymbol(positive));
    dispatch([...program.transitions].map(([state, transitions]) => [stateIds.get(state), transitions]), stateTests, (stateId, transitions) => {
      update(nextBits, 0, stateId);
      dispatch([...transitions].map(([read, index]) => [symbolIds.get(read), program.rules[index]]), dataTests, (read, rule) => {
        update(dataBits, read, symbolIds.get(rule.write));
        const next = stateIds.get(rule.nextState);
        update(nextBits, stateId, next);
        if (program.transitions.has(rule.nextState) && !program.terminalStates.has(rule.nextState)) code.write(run, 1);
        else update(outcome, 0, outcomeCodes[program.terminalStates.get(rule.nextState)] ?? 0);
        if (rule.direction === 'L') code.write(goLeft, 1);
        if (rule.direction === 'R') code.write(goRight, 1);
      });
    });
    transferWord(nextBits, stateBits);
    branch(side, 0, () => transferWord(dataBits, negative), () => transferWord(dataBits, positive));
    code.once(goLeft, () => branch(side, 0, () => code.write(left, 1),
      () => branch(origin, 1, () => code.write(side, 1), () => code.write(right, 1))));
    code.once(goRight, () => branch(side, 0,
      () => branch(origin, 1, () => code.write(side, 0), () => code.write(right, 1)), () => code.write(left, 1)));
    const controls = [run, side, ...outcome, ...stateBits];
    for (const [flag, distance] of [[left, -block], [right, block]]) {
      branch(flag, 0, () => transferWord(controls, controls.map(position => position + distance)));
      code.shift(flag, distance);
    }
    code.at(run);
    stepCheckpoint = code.length;
    code.emit(code.instructions.close);
  }
  code.at(run);
  const checkpoints = { kind: 'binary-loop', initial: initialCheckpoint, step: stepCheckpoint, run, pcBits: stateBits, length: program.ops.length,
    stateNames: states, rules: [...program.transitions].flatMap(([state, transitions]) => [...transitions].map(([symbol, index]) => [stateIds.get(state), symbolIds.get(symbol), index])),
    terminals: [...program.terminalStates].map(([state, outcome]) => [stateIds.get(state), outcome]) };
  return { project: generatedProject(target, code.source(), { cellBits: 8 }), layout: { symbols, block, positive, negative, side, outcome }, checkpoints };
}

function numericToBinary(machine, target) {
  const { program, modulus, language } = machine, width = widthOf(modulus);
  if (program.ops.includes(',') && machine.inputPolicy === 'ask') throw new Error('此程序需要输入。请先选择“使用预先输入”并填写同一份输入，再转换和对照运行。');
  const code = new BinaryCode(target);
  let initialCheckpoint = null, stepCheckpoint = null;
  let allocated = 0;
  const allocate = () => -allocated++;
  const run = allocate(), origin = allocate(), side = allocate(), left = allocate(), right = allocate(), goLeft = allocate(), goRight = allocate();
  const outcome = indices(2).map(allocate), restore = allocate();
  const flags = indices(2).map(() => [allocate(), allocate()]);
  const tests = indices(widthOf(program.ops.length)).map(() => [allocate(), allocate()]);
  const stateBits = tests.map(([p]) => p), nextBits = indices(tests.length).map(allocate), data = indices(width).map(allocate);
  const carry = indices(2).map(allocate), equal = allocate(), scan = allocate(), payload = allocate(), saved = allocate();
  const inputCursor = allocate(), outputCursor = allocate();
  const inputData = indices(width).map(allocate), outputData = indices(width).map(allocate);
  const positive = indices(width).map(allocate), negative = indices(width).map(allocate), block = allocated;
  const clear = position => code.once(position, () => {});
  function branch(flag, depth, yes, no) {
    const [one, zero] = flags[depth];
    code.once(flag, () => { code.write(one, 1); code.write(restore, 1); });
    code.transfer(restore, flag);
    if (no) code.write(zero, 1);
    code.once(one, () => { if (no) code.write(zero, 0); yes(); });
    if (no) code.once(zero, no);
  }
  const transfer = (from, to) => from.forEach((p, i) => code.transfer(p, to[i]));
  function dispatch(entries, index = 0) {
    if (!entries.length) return;
    if (index === tests.length) { execute(entries[0]); return; }
    const ones = entries.filter(pc => bit(pc, index)), zeros = entries.filter(pc => !bit(pc, index));
    const [one, zero] = tests[index];
    if (zeros.length) code.write(zero, 1);
    code.once(one, () => { if (zeros.length) code.write(zero, 0); dispatch(ones, index + 1); });
    if (zeros.length) code.once(zero, () => dispatch(zeros, index + 1));
  }
  function schedule(pc) {
    if (pc >= program.ops.length) code.write(outcome[0], 1);
    else { nextBits.forEach((p, i) => { if (bit(pc, i)) code.write(p, 1); }); code.write(run, 1); }
  }
  function seek(marker, distance, transport = false) {
    code.write(scan, 1);
    code.at(scan); code.emit(code.instructions.open + code.instructions.off);
    branch(marker, 0, () => {}, () => {
      if (transport) code.transfer(payload, payload + distance);
      code.write(scan, 1); code.shift(scan, distance); code.write(scan, 1);
    });
    code.at(scan); code.emit(code.instructions.close);
  }
  function find(marker, transport = false) { seek(origin, block, transport); seek(marker, -block, transport); }
  function io(output) {
    const cursor = output ? outputCursor : inputCursor, stream = output ? outputData : inputData;
    code.write(saved, 1);
    for (let b = 0; b < width; b++) {
      if (output) {
        branch(data[b], 0, () => code.write(payload, 1));
        find(cursor, true);
        code.transfer(payload, stream[b]);
        find(saved);
      } else {
        clear(data[b]);
        find(cursor);
        code.transfer(stream[b], payload);
        find(saved, true);
        code.transfer(payload, data[b]);
      }
    }
    find(cursor);
    code.write(cursor, 0);
    code.write(scan, 1); code.shift(scan, -block); code.write(cursor, 1);
    find(saved); code.write(saved, 0);
  }
  function arithmetic(decrement = false) {
    code.write(carry[0], 1);
    data.forEach((p, i) => code.once(carry[i % 2], () => {
      branch(p, 0, () => {
        code.write(p, 0);
        if (!decrement && i + 1 < width) code.write(carry[(i + 1) % 2], 1);
      }, () => {
        code.write(p, 1);
        if (decrement && i + 1 < width) code.write(carry[(i + 1) % 2], 1);
      });
    }));
    if (!decrement && modulus !== 2 ** width) {
      code.write(equal, 1);
      data.forEach((p, i) => branch(p, 0, () => { if (!bit(modulus, i)) clear(equal); }, () => { if (bit(modulus, i)) clear(equal); }));
      code.once(equal, () => data.forEach(clear));
    }
  }
  function execute(pc) {
    const op = program.ops[pc];
    if (op === '+' || op === '-' || op === 'λ') arithmetic(op === '-');
    if (op === ',' || op === '.') io(op === '.');
    if ('[]()'.includes(op)) {
      code.write(equal, 1);
      data.forEach(p => branch(p, 0, () => clear(equal)));
      branch(equal, 0, () => { code.write(equal, 0); schedule('[('.includes(op) ? program.jumps.get(pc) + 1 : pc + 1); },
        () => schedule('[('.includes(op) ? pc + 1 : program.jumps.get(pc) + 1));
    } else schedule(pc + 1);
    if (op === '<' || op === 'λ') code.write(goLeft, 1);
    if (op === '>' || op === 'R') code.write(goRight, 1);
  }
  code.write(origin, 1); code.write(inputCursor, 1); code.write(outputCursor, 1);
  for (const [position, value] of machine.cells) {
    const j = position < 0 ? -position - 1 : position, offsets = position < 0 ? negative : positive;
    offsets.forEach((p, i) => { if (bit(value, i)) code.write(-j * block + p, 1); });
  }
  machine.input.forEach((value, j) => inputData.forEach((p, i) => { if (bit(value, i)) code.write(-j * block + p, 1); }));
  if (program.ops.length) {
    code.write(run, 1); code.at(run); initialCheckpoint = code.length; code.emit(code.instructions.open + code.instructions.off);
    branch(side, 0, () => transfer(negative, data), () => transfer(positive, data));
    dispatch(indices(program.ops.length));
    transfer(nextBits, stateBits);
    branch(side, 0, () => transfer(data, negative), () => transfer(data, positive));
    code.once(goLeft, () => branch(side, 0, () => code.write(left, 1),
      () => branch(origin, 1, () => code.write(side, 1), () => code.write(right, 1))));
    code.once(goRight, () => branch(side, 0,
      () => branch(origin, 1, () => code.write(side, 0), () => code.write(right, 1)),
      () => code.write(left, 1)));
    const controls = [run, side, ...outcome, ...stateBits];
    for (const [flag, distance] of [[left, -block], [right, block]]) {
      branch(flag, 0, () => transfer(controls, controls.map(p => p + distance)));
      code.shift(flag, distance);
    }
    code.at(run); stepCheckpoint = code.length; code.emit(code.instructions.close);
  } else code.write(outcome[0], 1);
  code.at(run);
  return {
    project: generatedProject(target, code.source(), { cellBits: 8 }),
    numericLayout: { block, positive, negative, side, outcome, inputCursor, outputCursor, inputData, outputData, inputLength: machine.input.length },
    checkpoints: { kind: 'binary-loop', initial: initialCheckpoint, step: stepCheckpoint, run, pcBits: stateBits, length: program.ops.length }
  };
}

export function convertProgram(project, target) {
  const original = validateProject(project);
  if (original.language === 'bf2d' || target === 'bf2d') throw new Error('二维 BF 的跨语言转换尚未实现，请在二维编辑器中直接运行；不会忽略上下移动来假装转换成功。');
  if (!['bf', 'pdouble', 'tm'].includes(target) || target === original.language) throw new Error('请选择另一种目标语言。');
  const source = new TapeMachine(original);
  if (original.language !== 'tm' && target !== 'tm') {
    const result = numericToBinary(source, target);
    result.project.conversion = {
      kind: 'numeric-binary', layout: result.numericLayout, language: original.language,
      modulus: source.modulus, signedCells: source.signedCells, checkpoints: result.checkpoints,
      ...(original.conversion ? { inner: original.conversion } : {}), binding: conversionBinding(result.project)
    };
    return result;
  }
  const compiled = original.language === 'tm' ? original : numericToTm(source);
  const tm = compiled.project ?? compiled;
  let meaning = original.conversion;
  if (original.language !== 'tm') meaning = {
    kind: compiled.ioLayout ? 'io' : 'numeric', width: widthOf(source.modulus),
    language: original.language, modulus: source.modulus, signedCells: source.signedCells,
    bitOrder: 'msb-first',
    ...(!compiled.ioLayout ? { orientation: 1 } : {}),
    checkpoints: compiled.ioLayout?.checkpoints ?? { kind: 'tm-pc', length: source.program.ops.length, prefix: 'pc.' },
    ...(compiled.ioLayout ?? {}), ...(meaning ? { inner: meaning } : {})
  };
  if (target === 'tm') {
    tm.conversion = { ...meaning, binding: conversionBinding(tm) };
    return { project: tm, wordWidth: widthOf(source.modulus), ioLayout: compiled.ioLayout };
  }
  const result = tmToBinary(original.language === 'tm' ? source : new TapeMachine(tm), target);
  result.project.conversion = {
    kind: 'binary', layout: result.layout, checkpoints: result.checkpoints, ...(meaning ? { inner: meaning } : {}),
    binding: conversionBinding(result.project)
  };
  if (original.language !== 'tm') result.wordWidth = widthOf(source.modulus);
  return result;
}

// Bind a display decoder to the exact executable and machine settings. Editing
// the target invalidates it; no original program or recorded answer is stored.
export function conversionBinding(project) {
  const fields = [
    project.language, project.source, project.initialTape, project.cellBits ?? 8,
    project.symbols ?? 2, project.blankSymbol ?? '0', project.functionsEnabled ?? false,
    project.signedCells ?? false, normalizeTmStates(project.tmStates)
  ];
  // Keep previously exported bindings valid when the legacy placement is used.
  if (project.initialTapeStart !== undefined) fields.push('initialTapeStart', project.initialTapeStart);
  const text = JSON.stringify(fields);
  let a = 2166136261, b = 2246822507;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b ^ text.charCodeAt(i), 3266489909);
  }
  return [a, b].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

function validateCheckpoints(value, descriptor) {
  const integer = (x, min = 0, max = LIMITS.source) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (!value || !integer(value.length)) throw new Error('转换过程的检查点无效。');
  if (value.kind === 'tm-pc') {
    if (!['numeric', 'io'].includes(descriptor.kind)) throw new Error('检查点与纸带类型不一致。');
    if (value.prefix === 'pc.') return { kind: value.kind, length: value.length, prefix: 'pc.' };
    if (!Array.isArray(value.states) || value.states.length > LIMITS.cells || !value.states.every(pair => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && TM_STATE_PATTERN.test(pair[0]) && integer(pair[1], 0, value.length))) throw new Error('源指令与目标状态的对应表无效。');
    return { kind: value.kind, length: value.length, states: value.states.map(pair => [...pair]) };
  }
  const l = descriptor.layout;
  if (value.kind !== 'binary-loop' || !l || ![value.initial, value.step].every(x => x === null || integer(x)) || !integer(value.run, 1 - l.block, 0) ||
      !Array.isArray(value.pcBits) || !value.pcBits.length || value.pcBits.length > 32 || !value.pcBits.every(x => integer(x, 1 - l.block, 0))) throw new Error('目标循环检查点无效。');
  const result = { kind: value.kind, length: value.length, initial: value.initial, step: value.step, run: value.run, pcBits: [...value.pcBits] };
  if (descriptor.kind === 'binary') {
    if (!Array.isArray(value.stateNames) || !value.stateNames.length || value.stateNames.length > LIMITS.cells || !value.stateNames.every(x => typeof x === 'string' && TM_STATE_PATTERN.test(x)) ||
        !Array.isArray(value.rules) || value.rules.length > LIMITS.cells || !value.rules.every(x => Array.isArray(x) && x.length === 3 && integer(x[0], 0, value.stateNames.length - 1) && integer(x[1], 0, l.symbols.length - 1) && integer(x[2], 0, value.length - 1)) ||
        !Array.isArray(value.terminals) || !value.terminals.every(x => Array.isArray(x) && x.length === 2 && integer(x[0], 0, value.stateNames.length - 1) && ['halt','accept','reject'].includes(x[1]))) throw new Error('TM 状态过程对应表无效。');
    Object.assign(result, { stateNames: [...value.stateNames], rules: value.rules.map(x => [...x]), terminals: value.terminals.map(x => [...x]) });
  }
  return result;
}

function validateConversion(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) throw new Error('转换结果说明无效或嵌套过深。');
  const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
  const result = { kind: value.kind };
  if (value.kind === 'binary' || value.kind === 'numeric-binary') {
    const l = value.layout;
    if (!l || !integer(l.block, 1, 2048)) throw new Error('转换纸带块大小无效。');
    if (value.kind === 'binary' && (!Array.isArray(l.symbols) || !l.symbols.length || l.symbols.length > LIMITS.cells ||
        !l.symbols.every(x => typeof x === 'string' && x.length && x.length <= LIMITS.source))) throw new Error('转换字母表无效。');
    const offsets = list => Array.isArray(list) && list.length >= 1 && list.length <= 32 && list.every(x => integer(x, 1 - l.block, 0));
    if (!offsets(l.positive) || !offsets(l.negative) || l.positive.length !== l.negative.length || !offsets(l.outcome) || l.outcome.length !== 2 || !integer(l.side, 1 - l.block, 0)) throw new Error('转换纸带位置无效。');
    result.layout = { ...(value.kind === 'binary' ? { symbols: [...l.symbols] } : {}), block: l.block, positive: [...l.positive], negative: [...l.negative], side: l.side, outcome: [...l.outcome] };
    if (value.kind === 'numeric-binary') {
      if (!['bf', 'pdouble'].includes(value.language) || !integer(value.modulus, 2, MAX_SYMBOLS) || typeof value.signedCells !== 'boolean' ||
          !offsets(l.inputData) || !offsets(l.outputData) || l.inputData.length !== l.positive.length || l.outputData.length !== l.positive.length ||
          !integer(l.inputCursor, 1 - l.block, 0) || !integer(l.outputCursor, 1 - l.block, 0) || !integer(l.inputLength, 0, LIMITS.input)) throw new Error('转换输入输出布局无效。');
      Object.assign(result, { language: value.language, modulus: value.modulus, signedCells: value.signedCells });
      Object.assign(result.layout, { inputData: [...l.inputData], outputData: [...l.outputData], inputCursor: l.inputCursor, outputCursor: l.outputCursor, inputLength: l.inputLength });
    }
  } else if (value.kind === 'numeric' || value.kind === 'io') {
    if (!['bf', 'pdouble'].includes(value.language) || !integer(value.width, 1, 32) || !integer(value.modulus, 2, MAX_SYMBOLS) || typeof value.signedCells !== 'boolean') throw new Error('转换数值范围无效。');
    Object.assign(result, { width: value.width, language: value.language, modulus: value.modulus, signedCells: value.signedCells });
    if (value.bitOrder !== undefined) {
      if (!['msb-first', 'lsb-first'].includes(value.bitOrder)) throw new Error('转换二进制的位序无效。');
      result.bitOrder = value.bitOrder;
    }
    if (value.kind === 'numeric' && value.orientation !== undefined) {
      if (![1, -1].includes(value.orientation)) throw new Error('转换纸带的坐标方向无效。');
      result.orientation = value.orientation;
    }
    if (value.kind === 'io') {
      const w = value.width;
      if (!integer(value.returnWidth, 1, 32)) throw new Error('转换返回地址无效。');
      const fields = { returnWidth: value.returnWidth, stride: 4 * w + 4 + value.returnWidth, inputCursor: 2 * w + 2, outputCursor: 2 * w + 3, inputData: 2 * w + 4, outputData: 3 * w + 4 };
      if (!Object.entries(fields).every(([key, expected]) => value[key] === expected) || !integer(value.inputLength, 0, LIMITS.input)) throw new Error('转换输入输出位置无效。');
      Object.assign(result, fields, { inputLength: value.inputLength });
    }
  } else throw new Error('不支持的转换结果说明。');
  if (value.checkpoints !== undefined) result.checkpoints = validateCheckpoints(value.checkpoints, result);
  if (value.inner !== undefined) result.inner = validateConversion(value.inner, depth + 1);
  if (value.binding !== undefined) {
    if (typeof value.binding !== 'string' || !/^[a-f0-9]{16}$/.test(value.binding)) throw new Error('转换代码校验无效。');
    result.binding = value.binding;
  }
  return result;
}

const checkpointCaches = new WeakMap();
function checkpointCache(checkpoints) {
  if (!checkpointCaches.has(checkpoints)) checkpointCaches.set(checkpoints, {
    states: new Map(checkpoints.states ?? []),
    rules: new Map((checkpoints.rules ?? []).map(([state, symbol, pc]) => [`${state}:${symbol}`, pc])),
    terminals: new Map(checkpoints.terminals ?? [])
  });
  return checkpointCaches.get(checkpoints);
}
function atCheckpoint(view, descriptor) {
  if (view.done || view.error) return true;
  const c = descriptor.checkpoints;
  if (!c) return false;
  if (c.kind === 'binary-loop') return view.pc === c.initial || view.pc === c.step;
  if (c.prefix) return /^pc\.\d+$/.test(view.state);
  return checkpointCache(c).states.has(view.state);
}

export function executionResult(machine, { process = false } = {}) {
  if (!machine.done && !machine.error && !process) throw new Error('程序尚未结束，不能把中间编码当作最终结果。');
  if (machine.is2d) return {
    language: 'bf2d', blank: 0,
    tape: [...machine.cells].map(([key, value]) => [key.split(',').map(Number), value]).sort((a, b) => a[0][1] - b[0][1] || a[0][0] - b[0][0]),
    pointer: [machine.pointer, machine.pointerY], outcome: machine.error ? 'error' : machine.done ? 'halt' : 'running', error: machine.error,
    output: [...machine.output], numericOutput: [...machine.numericOutput], inputAt: machine.inputAt,
    ...(process ? { control: { pc: machine.pc, state: null } } : {})
  };
  let view = {
    cells: machine.cells, pointer: machine.pointer, blank: machine.blankSymbol, language: machine.language,
    outcome: machine.error ? 'error' : !machine.done ? 'running' : machine.language === 'tm' ? machine.tmStop : 'halt',
    pc: machine.pc, state: machine.tmState ?? null, done: machine.done,
    error: machine.error, output: [...machine.output], numericOutput: [...machine.numericOutput], inputAt: machine.inputAt
  };
  for (let descriptor = machine.conversion; descriptor; descriptor = descriptor.inner) {
    if (process && !atCheckpoint(view, descriptor)) return null;
    const read = position => view.cells.get(position) ?? view.blank;
    const bitAt = position => {
      const value = read(position);
      if (![0, 1, '0', '1', 'E0', 'E1'].includes(value)) throw new Error('目标纸带包含无效的编码位，无法还原结果。');
      return Number(String(value).at(-1));
    };
    const cells = new Map();
    let pointer, outcome = view.outcome, error = view.error, blank, language, pc = view.pc, state = null;
    let output = [], numericOutput = [], inputAt = 0;
    if (descriptor.kind === 'binary' || descriptor.kind === 'numeric-binary') {
      const l = descriptor.layout, blocks = new Set([0]);
      for (const position of view.cells.keys()) {
        if (position > 0) throw new Error('目标纸带越出了转换使用的范围。');
        blocks.add(Math.floor(-position / l.block));
      }
      const decode = (base, offsets) => offsets.reduce((value, offset, i) => value + bitAt(base + offset) * 2 ** i, 0);
      for (const j of blocks) for (const [position, offsets] of [[j, l.positive], [-j - 1, l.negative]]) {
        const value = decode(-j * l.block, offsets);
        const symbol = descriptor.kind === 'binary' ? l.symbols[value] : value;
        if (symbol === undefined || descriptor.kind === 'numeric-binary' && value >= descriptor.modulus) throw new Error('目标纸带的符号或数值无效。');
        if (symbol !== (descriptor.kind === 'binary' ? l.symbols[0] : 0)) cells.set(position, symbol);
      }
      const j = -view.pointer / l.block;
      if (!Number.isSafeInteger(j) || j < 0) throw new Error('目标程序没有停在有效的结果位置。');
      pointer = bitAt(view.pointer + l.side) ? -j - 1 : j;
      if (!error) outcome = ['no-rule', 'halt', 'accept', 'reject'][decode(view.pointer, l.outcome)];
      const c = descriptor.checkpoints;
      if (c && !error) {
        const running = bitAt(view.pointer + c.run);
        if (descriptor.kind === 'numeric-binary') {
          if (running) outcome = 'running';
          pc = running ? decode(view.pointer, c.pcBits) : c.length;
        } else {
          const stateId = decode(view.pointer, c.pcBits), symbol = cells.get(pointer) ?? l.symbols[0];
          state = c.stateNames[stateId];
          if (state === undefined) throw new Error('目标程序的状态编号无效。');
          const cache = checkpointCache(c), rule = cache.rules.get(`${stateId}:${l.symbols.indexOf(symbol)}`);
          const logicalOutcome = cache.terminals.get(stateId) ?? (rule === undefined ? 'no-rule' : 'running');
          if (!running && logicalOutcome !== outcome || running && !['running', 'no-rule'].includes(logicalOutcome)) throw new Error('目标程序的结束标记与实际状态不一致。');
          outcome = logicalOutcome; pc = rule ?? c.length;
        }
      }
      blank = descriptor.kind === 'binary' ? l.symbols[0] : 0;
      language = descriptor.kind === 'binary' ? 'tm' : descriptor.language;
      if (descriptor.kind === 'numeric-binary') {
        const cursor = column => {
          const matches = [...view.cells].filter(([p, value]) => p + Math.floor(-p / l.block) * l.block === column && value === 1);
          if (matches.length !== 1) throw new Error('输入输出游标无效。');
          return Math.floor(-matches[0][0] / l.block);
        };
        const count = cursor(l.outputCursor);
        if (count > LIMITS.output) throw new Error('转换后的输出超过显示上限。');
        inputAt = Math.min(cursor(l.inputCursor), l.inputLength);
        for (let i = 0; i < count; i++) {
          const value = decode(-i * l.block, l.outputData);
          output.push(value % 256);
          numericOutput.push(descriptor.signedCells && value >= descriptor.modulus / 2 ? value - descriptor.modulus : value);
        }
        if (!error && outcome === 'reject' && descriptor.language === 'pdouble') {
          error = 'P′′ 的 0 号格是右边界，R 无法继续向右。'; outcome = 'error';
        }
      }
    } else {
      const w = descriptor.width, orientation = descriptor.orientation ?? -1;
      const word = start => Array.from({ length: w }, (_, b) => bitAt(start + b)).reduce((sum, bit, b) => sum + bit * 2 ** (descriptor.bitOrder === 'msb-first' ? w - 1 - b : b), 0);
      const positions = new Set([0]);
      for (const position of view.cells.keys()) {
        if (descriptor.kind === 'numeric') positions.add(orientation * Math.floor(position / w));
        else {
          if (position < 0) throw new Error('输入输出纸带的位置无效。');
          const j = Math.floor(position / descriptor.stride);
          positions.add(j); positions.add(-j - 1);
        }
      }
      for (const position of positions) {
        const start = descriptor.kind === 'numeric' ? orientation * position * w
          : position >= 0 ? position * descriptor.stride : (-position - 1) * descriptor.stride + w;
        const value = word(start);
        if (value >= descriptor.modulus) throw new Error('目标程序产生了超出源语言范围的数值。');
        if (value) cells.set(position, value);
      }
      if (descriptor.kind === 'numeric') pointer = orientation * view.pointer / w || 0;
      else {
        const offset = view.pointer % descriptor.stride, j = Math.floor(view.pointer / descriptor.stride);
        if (offset !== 0 && offset !== w) throw new Error('目标程序尚未停在数据单元上。');
        pointer = offset ? -j - 1 : j;
        const cursor = column => {
          const matches = [...view.cells].filter(([p, value]) => p % descriptor.stride === column && (value === 1 || value === '1'));
          if (matches.length !== 1) throw new Error('输入输出游标无效。');
          return Math.floor(matches[0][0] / descriptor.stride);
        };
        const count = cursor(descriptor.outputCursor);
        if (count > LIMITS.output) throw new Error('转换后的输出超过显示上限。');
        inputAt = Math.min(cursor(descriptor.inputCursor), descriptor.inputLength);
        for (let i = 0; i < count; i++) {
          const value = word(i * descriptor.stride + descriptor.outputData);
          output.push(value % 256);
          numericOutput.push(descriptor.signedCells && value >= descriptor.modulus / 2 ? value - descriptor.modulus : value);
        }
      }
      if (!Number.isSafeInteger(pointer)) throw new Error('目标程序的指针位置无效。');
      if (!error && outcome === 'reject' && descriptor.language === 'pdouble') {
        error = 'P′′ 的 0 号格是右边界，R 无法继续向右。'; outcome = 'error';
      }
      blank = 0; language = descriptor.language;
      const c = descriptor.checkpoints;
      if (c) {
        if (outcome !== 'running') pc = c.length;
        else if (c.prefix) pc = Number(view.state.slice(c.prefix.length));
        else pc = checkpointCache(c).states.get(view.state);
      }
    }
    view = { cells, pointer, blank, language, outcome, error, output, numericOutput, inputAt, pc, state, done: outcome !== 'running' };
  }
  return {
    language: view.language, blank: view.blank, tape: [...view.cells].sort((a, b) => a[0] - b[0]),
    pointer: view.pointer || 0, outcome: view.outcome, error: view.error,
    output: view.output, numericOutput: view.numericOutput, inputAt: view.inputAt,
    ...(process ? { control: { pc: view.pc, state: view.state } } : {})
  };
}

export function hasProcessMapping(project) {
  for (let d = project.conversion; d; d = d.inner) if (!d.checkpoints) return false;
  return true;
}

export function processResult(machine) {
  return executionResult(machine, { process: true });
}

async function reachCheckpoint(machine, options, advance = false) {
  let work = 0;
  for (;;) {
    if (options.signal?.aborted) return { status: 'cancelled' };
    if (!advance) {
      const snapshot = processResult(machine);
      if (snapshot) return { status: 'checkpoint', snapshot };
    }
    if (machine.done || machine.error) return { status: 'different', error: machine.error ?? '目标程序在有效检查点之前结束。' };
    if (machine.steps >= options.maxSteps) return { status: 'incomplete' };
    if (!machine.step() && machine.waitingForInput) return { status: 'needs-input' };
    advance = false;
    if (++work % 20000 === 0) { options.onProgress?.(); await new Promise(resolve => setTimeout(resolve, 0)); }
  }
}

async function finishNative(machine, options) {
  let work = 0;
  while (!machine.done && !machine.error) {
    if (options.signal?.aborted) return { status: 'cancelled' };
    if (machine.steps >= options.maxSteps) return { status: 'incomplete' };
    if (!machine.step() && machine.waitingForInput) return { status: 'needs-input' };
    if (++work % 20000 === 0) { options.onProgress?.(); await new Promise(resolve => setTimeout(resolve, 0)); }
  }
  return { status: 'checkpoint', snapshot: processResult(machine) };
}

export async function stepConverted(machine, { maxSteps = 20_000_000, signal } = {}) {
  if (!machine.conversion || !hasProcessMapping(machine)) return { status: 'unsupported' };
  const start = machine.steps, options = { maxSteps: start + maxSteps, signal };
  const alreadyAtCheckpoint = Boolean(processResult(machine));
  const c = machine.conversion.checkpoints;
  const initializing = c.kind === 'binary-loop' && c.initial !== null && machine.pc <= c.initial;
  let result = await reachCheckpoint(machine, options);
  if (result.status === 'checkpoint' && result.snapshot.outcome === 'running' && (alreadyAtCheckpoint || initializing)) result = await reachCheckpoint(machine, options, true);
  if (result.status === 'checkpoint' && result.snapshot.outcome !== 'running') result = await finishNative(machine, options);
  return { ...result, nativeSteps: machine.steps - start };
}

function differencesBetween(before, after) {
  if (!after) return ['checkpoint'];
  return Object.keys(before).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}

function changesBetween(before, after) {
  const a = new Map(before.tape), b = new Map(after.tape), changes = [];
  for (const position of new Set([...a.keys(), ...b.keys()])) {
    const previous = a.get(position) ?? before.blank, next = b.get(position) ?? after.blank;
    if (previous !== next) changes.push([position, next]);
  }
  return changes;
}

function compactFrame(frame) {
  return { pointer: frame.pointer, control: frame.control, outcome: frame.outcome, inputAt: frame.inputAt, error: frame.error,
    value: frame.tape.find(([position]) => position === frame.pointer)?.[1] ?? frame.blank };
}

export async function verifyConversion(original, converted, { maxSteps = 20_000_000, signal, onProgress, traceLimit = 5000 } = {}) {
  if (!hasProcessMapping(original) || !converted.conversion || !hasProcessMapping(converted)) return { status: 'unsupported', comparedSteps: 0 };
  const source = new TapeMachine(original), target = new TapeMachine(converted), trace = [];
  let comparedSteps = 0;
  const observed = new Set();
  const progress = () => onProgress?.({ sourceSteps: source.steps, targetSteps: target.steps, comparedSteps });
  const options = { maxSteps, signal, onProgress: progress };
  let sourcePoint = await reachCheckpoint(source, options), targetPoint = await reachCheckpoint(target, options);
  const report = (status, before, after, differences = [], extra = {}) => ({ status, before, after, differences, sourceSteps: source.steps, targetSteps: target.steps, comparedSteps, trace, observed: [...observed], traceTruncated: comparedSteps > trace.length, ...extra });
  if (sourcePoint.status !== 'checkpoint' || targetPoint.status !== 'checkpoint') return report(sourcePoint.status !== 'checkpoint' ? sourcePoint.status : targetPoint.status);
  let before = sourcePoint.snapshot, after = targetPoint.snapshot;
  const initial = { source: before, target: after };
  observed.add(before.blank); before.tape.forEach(([, value]) => observed.add(value));
  let differences = differencesBetween(before, after);
  if (differences.length) return report('different', before, after, differences, { initial, mismatchStep: 0 });
  while (before.outcome === 'running') {
    const previousSource = before, previousTarget = after, targetStart = target.steps;
    const action = original.conversion ? `指令位置 ${before.control.pc + 1}` : source.program.ops[before.control.pc];
    sourcePoint = await reachCheckpoint(source, options, true);
    targetPoint = await reachCheckpoint(target, options, true);
    if (sourcePoint.status !== 'checkpoint' || targetPoint.status !== 'checkpoint') return report(sourcePoint.status !== 'checkpoint' ? sourcePoint.status : targetPoint.status, previousSource, previousTarget, [], { initial });
    before = sourcePoint.snapshot; after = targetPoint.snapshot;
    differences = differencesBetween(before, after);
    comparedSteps++;
    const sourceChanges = changesBetween(previousSource, before), targetChanges = changesBetween(previousTarget, after);
    sourceChanges.forEach(([, value]) => observed.add(value));
    if (trace.length < traceLimit) trace.push({ step: comparedSteps, action, nativeSteps: target.steps - targetStart, sourceSteps: source.steps, targetSteps: target.steps,
      sourceBefore: compactFrame(previousSource), targetBefore: compactFrame(previousTarget),
      source: compactFrame(before), target: compactFrame(after),
      sourceChanges, targetChanges,
      sourceOutput: before.output.slice(previousSource.output.length), targetOutput: after.output.slice(previousTarget.output.length),
      sourceNumbers: before.numericOutput.slice(previousSource.numericOutput.length), targetNumbers: after.numericOutput.slice(previousTarget.numericOutput.length), equal: !differences.length });
    if (differences.length) return report('different', before, after, differences, { initial, mismatchStep: comparedSteps });
    progress();
    if (comparedSteps % 100 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  const completed = await finishNative(target, options);
  if (completed.status !== 'checkpoint') return report(completed.status, before, after, [], { initial });
  after = completed.snapshot;
  differences = differencesBetween(before, after);
  return report(differences.length ? 'different' : 'equal', before, after, differences, { initial, mismatchStep: differences.length ? comparedSteps : null, traceTruncated: comparedSteps > trace.length });
}

export function conversionTraceFrame(report, index) {
  if (!report.initial || !Number.isInteger(index) || index < 0 || index > report.trace.length) throw new Error('请选择已记录的源步骤。');
  const result = {};
  for (const side of ['source', 'target']) {
    let frame = { ...report.initial[side], output: [...report.initial[side].output], numericOutput: [...report.initial[side].numericOutput] };
    const cells = new Map(frame.tape);
    for (let i = 0; i < index; i++) {
      const event = report.trace[i];
      for (const [position, value] of event[`${side}Changes`]) value === frame.blank ? cells.delete(position) : cells.set(position, value);
      frame = { ...frame, ...event[side], output: frame.output.concat(event[`${side}Output`]), numericOutput: frame.numericOutput.concat(event[`${side}Numbers`]) };
    }
    result[side] = { ...frame, tape: [...cells].sort((a, b) => a[0] - b[0]) };
  }
  return result;
}

export function conversionSymbols(project, { observed = [], limit = 256 } = {}) {
  const machine = new TapeMachine(project);
  let basis = project.conversion;
  while (basis?.inner) basis = basis.inner;
  if (basis?.kind === 'binary' || !basis && machine.language === 'tm') {
    const alphabet = basis ? basis.layout.symbols : [...machine.alphabet], width = widthOf(alphabet.length);
    return { total: alphabet.length, capacity: alphabet.length, width, entries: alphabet.slice(0, limit).map((symbol, id) => ({ symbol, id, bits: indices(width).map(i => bit(id, width - 1 - i)) })) };
  }
  const modulus = basis?.modulus ?? machine.modulus, width = widthOf(modulus);
  const values = modulus <= 256 ? indices(modulus) : [...new Set([0, ...observed, ...(basis ? [] : [...machine.cells.values(), ...machine.input])])].sort((a, b) => a - b);
  return { total: values.length, capacity: modulus, width, entries: values.slice(0, limit).map(id => ({ symbol: id, id, bits: indices(width).map(i => bit(id, width - 1 - i)) })) };
}
