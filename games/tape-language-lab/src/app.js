import { TapeMachine, LANGUAGES, DEFAULT_TM_STATES, LIMITS, compile, validateProject, cellModulus, valueRange, nativeCode, convertProgram, conversionBinding, executionResult, verifyConversion, processResult, stepConverted, conversionSymbols, conversionTraceFrame, hasProcessMapping } from './machine.js?v=20261211-levels';
import { EXAMPLES } from './examples.js?v=20261211-levels';
import { mountCubeLab } from './cube-ui.js?v=20261211-levels';
import { mountObservation } from './observation.js?v=20261211-levels';
import { mountLevels } from './levels-ui.js?v=20261211-levels';
import { levelProject,levelCubeDraft } from './levels.js?v=20261211-levels';

const $ = id => document.getElementById(id);
const STORAGE = 'tape-language-lab.projects.v1';
const initialViewHash=location.hash;
const conversionLanguages = { bf: 'BF', pdouble: 'P′′', tm: 'TM' };
const defaults = language => ({
  format: 'tape-language-lab', version: 1, language, source: EXAMPLES[language][0].source,
  input: '', inputMode: 'text', inputPolicy: 'ask', initialTape: EXAMPLES[language][0].initialTape,
  cellBits: 8, speed: language === 'tm' ? '2' : 'turbo', symbols: EXAMPLES[language][0].symbols ?? 2,
  blankSymbol: EXAMPLES[language][0].blankSymbol
});
const projects = Object.fromEntries(Object.keys(LANGUAGES).map(name => [name, defaults(name)]));
const savedProjects = { ...projects };
let language = 'bf', machine = null, running = false, frame = 0, lastTime = 0, credit = 0;
let follow = true, center = 0, outputMode = 'text', state = 'ready', syntaxError = null, outputSize = -1;
let saveIssue = '';
let resumeAfterInput = 'step';
let askInputMode = 'decimal';
let convertedCode = null;
let crossConversion = null;
let activeConversion = null, conversionController = null, resultViewMachine = null;
let processReport = null, logicalStepController = null;
let logicalStepBusy = false;
let viewCenter = 0, tapeFrame = 0, tapeTime = 0, drag = null;
let centerY = 0;
const isBf = () => language === 'bf' || language === 'bf2d';
let cubeMode = false, cubeLab;
let observing=false,observer;
let levels,activeLevel=null,levelCatalog=false;
function updateViewHash(){
  try{history.replaceState(null,'',location.pathname+location.search+(levelCatalog?'#levels':observing?`#observe-${cubeMode?'cube':language}`:cubeMode?'#cube':''));}catch{}
}
function syncView(){
  document.body.classList.toggle('observing',observing&&!levelCatalog);
  for(const selector of ['.workspace','.cell-settings','.reference','footer','.file-actions'])document.querySelector(selector).hidden=cubeMode||observing||levelCatalog;
  $('cube-lab').hidden=!cubeMode||observing||levelCatalog;$('observation-screen').hidden=!observing||levelCatalog;
  $('levels-screen').hidden=!levelCatalog;
  $('observation-toggle').textContent=observing?'返回编辑':'进入观察模式';$('observation-toggle').setAttribute('aria-pressed',String(observing));
  observer?.render();
}
function setObservation(show){pause();cubeLab?.pause();if(levelCatalog)levels?.closeCatalog();observing=show;syncView();render();updateViewHash();}
function setCubeMode(show) {
  if (show) { pause(); conversionController?.abort(); logicalStepController?.abort(); render(); } else cubeLab?.pause();
  cubeMode = show;
  if(show)$('message').hidden=true;
  syncView();
  $('lang-cube').setAttribute('aria-pressed',String(show));
  document.querySelectorAll('[data-language]').forEach(button=>button.setAttribute('aria-pressed',String(!show && button.dataset.language===language)));
  if (show) $('language-summary').textContent = '高阶魔方 · 2～12 阶 · 函数与整体转动';
  else render();
  updateViewHash();
  try { localStorage.setItem('tape-language-lab.active-view',show ? 'cube' : 'language'); } catch {}
}
let tapeCells = new Map();
let instructionProgram = null, instructionPc = -1;
let instructionText = '', instructionWindowStart = 0, instructionWindowEnd = 0;
let lastRenderTime = 0;
let speedSetting = 'turbo';
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
  if (saved?.version === 1) {
    for (const name of Object.keys(LANGUAGES)) {
      if (saved.projects?.[name]) savedProjects[name] = projects[name] = validateProject(saved.projects[name]);
    }
    if (Object.hasOwn(LANGUAGES, saved.language)) language = saved.language;
  }
} catch { saveIssue = '未能读取旧草稿；可导入之前导出的实验。'; }

function project() {
  const settings = { format: 'tape-language-lab', version: 1, language, source: $('source').value, input: $('input').value, inputMode: $('input-mode').value, inputPolicy: $('input-policy').value, initialTape: $('initial-tape').value, cellBits: Number($('cell-bits').value), signedCells: $('signed-cells').checked, functionsEnabled: $('functions-enabled').checked, speed: speedSetting, symbols: Number($('symbols').value) };
  if (language === 'tm') {
    delete settings.symbols;
    settings.tmStates = Object.fromEntries(Object.keys(DEFAULT_TM_STATES).map(role => [role, $(`tm-${role}`).value.trim()]));
    settings.blankSymbol = $('tm-blank').value.trim();
  }
  if (language === 'pdouble') settings.askInputMode = askInputMode;
  if (language === 'bf2d') settings.initialTapeRow = Number($('initial-tape-row').value);
  if ($('initial-tape-start').value.trim() !== '') settings.initialTapeStart = Number($('initial-tape-start').value);
  if (activeConversion?.binding === conversionBinding(settings)) settings.conversion = activeConversion;
  return settings;
}
function applyTmStates(names = DEFAULT_TM_STATES) {
  for (const role of Object.keys(DEFAULT_TM_STATES)) $(`tm-${role}`).value = names[role];
}
function persist() {
  if(activeLevel){levels?.captureDraft();return;}
  projects[language] = project();
  try {
    const validated = validateProject(projects[language]);
    localStorage.setItem(STORAGE, JSON.stringify({ version: 1, language, projects: { ...savedProjects, [language]: validated } }));
    savedProjects[language] = validated;
    $('save-state').textContent = '✓ 草稿已保存在本机';
  } catch { $('save-state').textContent = '草稿未保存，请检查设置或导出备份'; }
}
function message(text = '', error = false) {
  $('message').hidden = !text;
  $('message').textContent = text;
  $('message').dataset.error = String(error);
}
function encodingStatus(text = '', error = false) {
  const status = $('encoding-status');
  status.textContent = text;
  status.hidden = !text;
  status.dataset.error = String(error);
}
async function copyField(field) {
  try { await navigator.clipboard.writeText(field.value); return true; }
  catch { field.focus(); field.select(); return false; }
}
function pause() { running = false; cancelAnimationFrame(frame); if (state === 'running') state = 'paused'; }
function createMachine(report = false) {
  conversionController?.abort();
  logicalStepController?.abort(); logicalStepBusy = false; processReport = null;
  resultViewMachine = null;
  crossConversion = null;
  $('conversion-result').hidden = true;
  convertedCode = null; $('native-panel').hidden = true;
  if ($('input-dialog').open) $('input-dialog').close();
  pause(); machine = null; syntaxError = null; outputSize = -1; state = 'ready';
  try { machine = new TapeMachine(project()); }
  catch (error) {
    syntaxError = error; state = 'error';
    if (report) {
      message(error.message, true);
      if (Number.isInteger(error.offset)) { $('source').focus(); $('source').setSelectionRange(error.offset, error.offset + 1); }
    }
  }
  if (language === 'tm') {
    const alphabet = machine?.alphabet;
    $('tm-alphabet-count').textContent = alphabet ? `字母表 · ${alphabet.size.toLocaleString()} 个符号` : '字母表';
    $('tm-alphabet-symbols').textContent = alphabet ? [...alphabet].join('  ') : '检查规则、初始纸带和空白符号后可查看字母表。';
  }
  if (follow) { center = 0; centerY = 0; }
  $('step-converted').hidden = !(machine?.conversion && hasProcessMapping(machine));
  $('step').textContent = machine?.conversion ? '底层单步' : '单步';
  render();
  return !!machine;
}
const bfCommands = [
  ['>', '向右移动', '指针右移一格'], ['<', '向左移动', '指针左移一格'], ['+', '当前格加一', '按所选位宽回绕'], ['-', '当前格减一', '按所选位宽回绕'],
  ['.', '输出当前格', '十进制显示完整数值'], [',', '读入一个数值', '没有待用数字时询问'], ['[', '进入循环', '当前格为 0 则跳过'], [']', '继续或退出', '当前格非 0 则重复']
];
const pCommands = [
  ['λ', '改写并左移', '当前格加一回绕，再左移'], ['R', '向右移动', '可越过 0 号格，按需扩展纸带'], ['(', '进入循环', '当前格为 0 则跳过'], [')', '继续或退出', '当前格非 0 则重复'], [',', '输入扩展', '询问并写入当前格']
];
const bf2dCommands = [...bfCommands.slice(0, 2), ['^', '向上移动', 'y 减一；英文键盘 Shift+6'], ['v', '向下移动', 'y 加一；小写英文字母 v'], ...bfCommands.slice(2)];
const tmCommands = [
  ['L', '左移', '写入后向左移动一格'], ['R', '右移', '写入后向右移动一格'],
  ['N', '停在原格', '只写入并切换状态'], ['空白', '默认纸带符号', '未写入的格读取所设空白符号']
];
const tmOutcomes = { halt: '停机', accept: '接受', reject: '拒绝', 'no-rule': '无匹配规则' };
function applyProject(value) {
  language = value.language;
  askInputMode = language === 'pdouble' ? value.askInputMode ?? 'decimal' : 'decimal';
  activeConversion = value.conversion ?? null;
  $('step-converted').hidden = !(activeConversion && hasProcessMapping({conversion:activeConversion}));
  $('step').textContent = activeConversion ? '底层单步' : '单步';
  const target = $('conversion-target'), previousTarget = target.value;
  target.replaceChildren(...Object.entries(conversionLanguages)
    .filter(([name]) => name !== language).map(([name, label]) => new Option(label, name)));
  if ([...target.options].some(option => option.value === previousTarget)) target.value = previousTarget;
  $('source').value = value.source; $('input').value = value.input; $('initial-tape').value = value.initialTape;
  $('initial-tape-start').value = value.initialTapeStart ?? '';
  $('initial-tape-row').value = value.initialTapeRow ?? 0;
  $('input-mode').value = value.inputMode; $('symbols').value = value.symbols ?? 2;
  $('cell-bits').value = String(value.cellBits ?? 8);
  $('signed-cells').checked = value.signedCells ?? false;
  $('functions-enabled').checked = value.functionsEnabled ?? false;
  speedSetting = value.speed ?? 'turbo';
  $('speed-unlimited').checked = speedSetting === 'turbo';
  $('speed').value = speedSetting === 'turbo' ? '20000' : speedSetting;
  $('speed').setAttribute('aria-invalid', 'false');
  $('speed-hint').textContent = '填写每秒步数，按 Enter 或移开焦点生效。';
  $('input-policy').value = value.inputPolicy ?? 'ask';
  const isP = language === 'pdouble', isTm = language === 'tm', is2d = language === 'bf2d';
  centerY = 0; drag = null; tapeCells.clear(); stopTapeAnimation();
  $('bf2d-help').hidden = !is2d;
  $('bf2d-conversion-note').hidden = !is2d;
  $('project-encoding').hidden = is2d;
  $('initial-tape-row-label').hidden = !is2d;
  $('tape-title').lastChild.textContent = is2d ? '二维网格观察窗' : '纸带观察窗';
  $('tape-viewport').classList.toggle('plane-viewport', is2d);
  $('tape').classList.toggle('plane', is2d);
  $('tape-viewport').setAttribute('aria-label', is2d ? '二维网格，可拖动或用四个方向键平移' : '纸带窗口，可按住左键拖动或用左右方向键平移');
  $('tape-drag-hint').textContent = is2d ? '拖动网格 · 四个方向键平移' : '按住左键拖动 · 触屏左右滑动';
  if (isTm) applyTmStates(value.tmStates);
  $('tm-blank').value = value.blankSymbol ?? '0';
  $('tm-blank-label').hidden = !isTm;
  $('tm-alphabet').hidden = !isTm;
  $('cell-range').hidden = isTm;
  document.querySelectorAll('[data-language]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.language === language)));
  $('language-summary').textContent = isP ? 'λ · R · ( ) · 双向纸带扩展 · 输入扩展 ,' : '8 位单元 · 双向无限纸带';
  $('file-name').textContent = isTm ? 'program.tm' : isP ? 'program.pdouble' : is2d ? 'program.bf2d' : 'program.b';
  $('insert-lambda').hidden = !isP; $('symbols-label').hidden = !isP;
  $('cell-bits-label').hidden = !isBf();
  $('signed-cells-label').hidden = !isBf();
  $('function-controls').hidden = isTm;
  $('function-help').hidden = isTm;
  $('tm-help').hidden = !isTm;
  $('tm-settings').hidden = !isTm;
  $('editor-hint').textContent = isTm ? '每行一条规则，字段可用空格或逗号分隔。行首或规则写完后的 # 开始注释。' : isP ? '使用 λ R ( )；输入扩展为 ,；可点上方插入 λ。' : is2d ? '执行 > < ^ v + - . , [ ]；^ 上、v 下，v 为小写英文字母。' : '仅执行 > < + - . , [ ]，其余字符忽略。';
  $('initial-tape').placeholder = isTm ? '例如 红蓝, A01 🔴🔵' : '例如 1 0 1 或 1,0,1';
  $('tape-direction').textContent = is2d ? 'x 向右增加 · y 向下增加 · 四向延伸' : '← 向两侧按需延伸 →';
  $('bf-io').hidden = !isBf(); $('pdouble-result').hidden = isBf();
  $('pdouble-result-note').hidden = !isP;
  $('tape-result-intro').textContent = isTm ? '输出留在纸带上。' : 'P′′ 的计算结果留在纸带上。';
  $('tape-result').setAttribute('aria-label', isTm ? '非空白纸带格' : '非零纸带格');
  $('input-policy-row').hidden = isTm; $('io-progress').hidden = isTm;
  $('tm-state-row').hidden = !isTm;
  $('io-name').textContent = isBf() ? '输入与输出' : '纸带结果';
  $('instruction-heading').textContent = isTm ? '转移规则 · 蓝色标记下一条' : '展开后的代码 · 蓝色标记执行位置';
  $('instruction').setAttribute('aria-label', isTm ? '完整转移规则，蓝色标记下一条' : '展开后的完整代码，蓝色标记下一条执行指令');
  $('reference-subtitle').textContent = isTm ? '每步读取、改写、移动并切换状态。' : isP ? '四个符号，组合出计算。' : is2d ? 'BF 八条指令，加上 ^ 和 v。' : '八个符号，完成整个程序。';
  $('example').replaceChildren(new Option('选择一个示例…', ''), ...EXAMPLES[language].map((example, index) => new Option(example.name, String(index))));
  $('example-note').textContent = '选择示例会替换本语言的代码与初始数据；可先导出保存。';
  $('commands').replaceChildren(...(isTm ? tmCommands : isP ? pCommands : is2d ? bf2dCommands : bfCommands).map(([op, title, detail]) => {
    const div = document.createElement('div'); div.className = 'command';
    const dt = document.createElement('dt'); dt.textContent = op;
    const dd = document.createElement('dd'), b = document.createElement('b'); b.textContent = title;
    dd.append(b, document.createTextNode(detail)); div.append(dt, dd); return div;
  }));
  message(); createMachine();updateViewHash();
}
function loadProject(value) {
  projects[language] = project();
  projects[value.language] = value;
  applyProject(value);
  persist();
}
function statusText() {
  return { ready: '准备就绪', running: '运行中', paused: '已暂停', waiting: '等待输入', done: '执行完成', error: '请检查程序' }[state];
}
function stopTapeAnimation() { cancelAnimationFrame(tapeFrame); tapeFrame = 0; tapeTime = 0; }
function drawTape() {
  if (language === 'bf2d') { drawPlane(); return; }
  const pointer = machine?.pointer ?? 0;
  const blank = machine?.blankSymbol ?? 0;
  const track = $('tape'), viewport = $('tape-viewport');
  const padding = getComputedStyle(viewport), gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
  const width = viewport.clientWidth - Number.parseFloat(padding.paddingLeft) - Number.parseFloat(padding.paddingRight);
  const pitch = (width + gap) / 9;
  if (pitch <= 0) return;
  const anchor = Math.floor(viewCenter), nextCells = new Map();
  const cells = Array.from({ length: 13 }, (_, offset) => {
    const index = anchor - 6 + offset, value = machine ? machine.display(machine.read(index)) : 0;
    let cell = tapeCells.get(index);
    if (!cell) {
      cell = document.createElement('div'); cell.dataset.index = String(index);
      const number = document.createElement('span'); number.className = 'value';
      const digits = document.createElement('span'); digits.className = 'cell-digits'; number.append(digits);
      cell.append(number, document.createElement('small'));
    }
    cell.className = `cell${index === pointer ? ' current' : ''}${value !== blank ? ' nonzero' : ''}`;
    cell.firstElementChild.className = `value${String(value).length > 3 ? ' large-number' : ''}`;
    cell.querySelector('.cell-digits').textContent = value;
    cell.lastElementChild.textContent = index;
    cell.setAttribute('aria-label', `${index} 号格：${value}${index === pointer ? '，当前指针' : ''}`);
    nextCells.set(index, cell);
    return cell;
  });
  if (track.firstElementChild !== cells[0] || track.childElementCount !== cells.length) track.replaceChildren(...cells);
  tapeCells = nextCells;
  track.style.gridTemplateColumns = `repeat(13, ${pitch - gap}px)`;
  track.style.width = `${13 * pitch - gap}px`;
  track.style.transform = `translate3d(${(-2 - (viewCenter - anchor)) * pitch}px, 0, 0)`;
  viewport.dataset.viewCenter = String(viewCenter); viewport.dataset.targetCenter = String(center);
  $('tape-range').textContent = `${Math.floor(viewCenter - 4)} … ${Math.ceil(viewCenter + 4)}`;
  $('follow').setAttribute('aria-pressed', String(follow));
}
function drawPlane() {
  const track = $('tape'), edge = Number.MAX_SAFE_INTEGER;
  const xCenter = Math.max(-edge + 3, Math.min(edge - 3, Math.round(center)));
  const yCenter = Math.max(-edge + 2, Math.min(edge - 2, Math.round(centerY)));
  const nodes = [], next = new Map();
  for (let row = -2; row <= 2; row++) for (let col = -3; col <= 3; col++) {
    const x = xCenter + col, y = yCenter + row, key = `${x},${y}`;
    const value = machine ? machine.display(machine.read(x, y)) : 0;
    const current = x === (machine?.pointer ?? 0) && y === (machine?.pointerY ?? 0);
    let cell = tapeCells.get(key);
    if (!cell) {
      cell = document.createElement('div');
      const valueNode = document.createElement('span'); valueNode.className = 'value';
      const digits = document.createElement('span'); digits.className = 'cell-digits'; valueNode.append(digits);
      cell.append(valueNode, document.createElement('small'));
    }
    cell.dataset.x = x; cell.dataset.y = y;
    cell.className = `cell${current ? ' current' : ''}${value !== 0 ? ' nonzero' : ''}${x === 0 && y === 0 ? ' origin' : ''}`;
    cell.firstElementChild.className = `value${String(value).length > 3 ? ' large-number' : ''}`;
    cell.querySelector('.cell-digits').textContent = value;
    cell.lastElementChild.textContent = `${x},${y}`;
    cell.setAttribute('aria-label', `坐标 (${x},${y})：${value}${current ? '，当前指针' : ''}`);
    nodes.push(cell); next.set(key, cell);
  }
  track.replaceChildren(...nodes); tapeCells = next;
  track.style.gridTemplateColumns = 'repeat(7, minmax(0, 1fr))';
  track.style.width = '100%'; track.style.transform = 'none';
  $('tape-range').textContent = `x ${xCenter - 3}…${xCenter + 3} · y ${yCenter - 2}…${yCenter + 2}`;
  $('tape-viewport').dataset.viewCenter = String(xCenter);
  $('tape-viewport').dataset.viewRow = String(yCenter);
  $('follow').setAttribute('aria-pressed', String(follow));
}
function animateTape(time) {
  const elapsed = tapeTime ? Math.min(64, time - tapeTime) : 16;
  tapeTime = time;
  viewCenter += (center - viewCenter) * (1 - Math.exp(-elapsed / 65));
  if (Math.abs(center - viewCenter) < .001) {
    viewCenter = center; stopTapeAnimation(); drawTape(); return;
  }
  drawTape(); tapeFrame = requestAnimationFrame(animateTape);
}
function renderTape({ smooth = false } = {}) {
  if (language === 'bf2d') {
    stopTapeAnimation();
    if (follow && !drag) { center = machine?.pointer ?? 0; centerY = machine?.pointerY ?? 0; }
    viewCenter = center; drawPlane(); return;
  }
  if (drag && !drag.active) center = drag.center;
  else if (follow) center = machine?.pointer ?? 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (drag || reducedMotion || !(follow || smooth || tapeFrame)) {
    stopTapeAnimation(); viewCenter = center;
  } else if (Math.abs(center - viewCenter) >= .001 && !tapeFrame) tapeFrame = requestAnimationFrame(animateTape);
  drawTape();
}
function paintInstructionCursor({ scroll = true } = {}) {
  const viewer = $('instruction'), code = $('instruction-code'), cursor = $('instruction-cursor');
  const program = machine?.program, pc = machine?.pc ?? 0;
  cursor.hidden = !program || machine.done || !program.ops.length;
  if (cursor.hidden || !code.firstChild) return;
  const range = document.createRange();
  const markerOffset = (program.listingOffsets?.[pc] ?? pc) - instructionWindowStart;
  if (markerOffset < 0 || markerOffset >= code.firstChild.length) { cursor.hidden = true; return; }
  range.setStart(code.firstChild, markerOffset); range.setEnd(code.firstChild, markerOffset + 1);
  const glyph = range.getBoundingClientRect(), content = $('instruction-content'), bounds = content.getBoundingClientRect();
  const x = glyph.left - bounds.left, y = glyph.top - bounds.top;
  cursor.textContent = program.ops[pc][0]; cursor.dataset.pc = String(pc);
  cursor.style.transform = `translate(${x}px, ${y}px)`;
  cursor.style.width = `${Math.max(glyph.width, 8)}px`; cursor.style.height = `${Math.max(glyph.height, 18)}px`;
  if (scroll) {
    const top = content.offsetTop + y, bottom = top + Math.max(glyph.height, 18);
    if (top < viewer.scrollTop + 6) viewer.scrollTop = Math.max(0, top - 6);
    else if (bottom > viewer.scrollTop + viewer.clientHeight - 6) viewer.scrollTop = bottom - viewer.clientHeight + 6;
  }
}
function renderInstruction() {
  const program = machine?.program;
  const pc = machine?.pc ?? 0;
  const isTm = language === 'tm';
  let total = program?.ops.length;
  if (total === undefined) {
    const settings = project();
    try { total = compile(settings.source, language, settings).ops.length; }
    catch { total = 0; }
  }
  $('code-count').textContent = `${total.toLocaleString()} 条${isTm ? '规则' : '指令'}${program?.functions.length ? ` · ${program.functions.length} 个函数` : ''}`;
  const offset = program?.offsets[pc] ?? syntaxError?.offset ?? $('source').value.length;
  const prefix = $('source').value.slice(0, offset).split('\n');
  $('source-location').textContent = isTm && machine?.done ? '无下一条规则' : `${program && !machine.done ? `${isTm ? '规则' : '指令'} ${pc + 1}/${total} · ` : ''}第 ${prefix.length} 行 · 第 ${prefix.at(-1).length + 1} 列`;
  const context = program?.contexts[pc], chain = [];
  for (let at = context; at; at = at.parent) chain.unshift(at.name);
  $('function-context').hidden = isTm || !$('functions-enabled').checked;
  $('function-context').textContent = chain.length ? `主程序 → ${chain.join(' → ')} · 调用于第 ${$('source').value.slice(0, context.callOffset).split('\n').length} 行` : '主程序';
  const changedProgram = program !== instructionProgram;
  if (changedProgram) {
    instructionProgram = program;
    instructionText = program?.ops.join(isTm ? '\n' : '') || '—';
    instructionWindowStart = 0; instructionWindowEnd = 0;
    $('instruction').scrollTop = 0;
    instructionPc = -1;
  }
  const marker = program?.listingOffsets?.[pc] ?? (machine?.done ? instructionText.length - 1 : pc);
  const shiftWindow = changedProgram || !instructionWindowEnd || marker < instructionWindowStart || marker >= instructionWindowEnd ||
    (instructionText.length > 4000 && (marker < instructionWindowStart + 200 && instructionWindowStart > 0 || marker > instructionWindowEnd - 200 && instructionWindowEnd < instructionText.length));
  if (shiftWindow) {
    instructionWindowStart = instructionText.length > 4000 ? Math.max(0, marker - 1000) : 0;
    instructionWindowEnd = Math.min(instructionText.length, instructionWindowStart + 4000);
    $('instruction-code').textContent = instructionText.slice(instructionWindowStart, instructionWindowEnd);
    $('instruction').scrollTop = 0;
  }
  $('instruction-heading').textContent = instructionText.length > 4000 ? '执行位置附近的代码 · 完整代码在编辑器中' : isTm ? '转移规则 · 蓝色标记下一条' : '展开后的代码 · 蓝色标记执行位置';
  $('instruction').setAttribute('aria-label', instructionText.length > 4000 ? '执行位置附近的代码，完整代码保留在编辑器中' : isTm ? '完整转移规则，蓝色标记下一条' : '展开后的完整代码，蓝色标记下一条');
  if (instructionPc !== pc || changedProgram || shiftWindow) { paintInstructionCursor(); instructionPc = pc; }
  if (isTm) {
    let help = syntaxError?.message ?? machine?.error ?? '填写状态转移规则后即可运行。';
    if (machine && !machine.error) {
      help = machine.tmStop === 'no-rule'
        ? `状态 ${machine.tmState} 读到 ${machine.value}，没有匹配规则，机器停止。`
        : machine.done ? `进入 ${machine.tmState}，结果为「${tmOutcomes[machine.tmStop]}」。` : program.ops[pc];
    }
    $('instruction-help').textContent = help;
    return;
  }
  if (!program || !total) {
    $('instruction-help').textContent = syntaxError?.message || '写下几条指令，点“单步”开始。'; return;
  }
  if (machine.done) {
    $('instruction-help').textContent = '所有指令已执行。可查看结果，或点“重置”重新运行。'; return;
  }
  const entry = (language === 'bf2d' ? bf2dCommands : isBf() ? bfCommands : pCommands).find(item => item[0] === program.ops[pc]);
  $('instruction-help').textContent = machine.error || `${program.ops[pc]}  ${entry[1]} · ${entry[2]}`;
}
function renderOutput() {
  $('converted-result').hidden = !machine?.conversion;
  if (machine?.conversion && (resultViewMachine !== machine || !machine.done)) {
    if (machine.done || machine.error) {
      try { $('converted-result-value').textContent = formatExecution(executionResult(machine, {process:hasProcessMapping(machine)})); }
      catch (error) { $('converted-result-value').textContent = `无法读取结果：${error.message}`; }
      resultViewMachine = machine;
    } else {
      const supported = hasProcessMapping(machine);
      const snapshot = !running && supported ? processResult(machine) : null;
      $('converted-result-value').textContent = snapshot ? formatExecution(snapshot) : supported ? '目标程序正在执行内部指令，尚未到达源步骤检查点。可使用“按源步骤单步”查看对应状态。' : '此旧转换文件没有过程检查点，仍可按底层单步运行；从原始程序重新转换后即可启用逐步过程对照。';
    }
  }
  const remaining = Math.max(0, (machine?.input.length ?? 0) - (machine?.inputAt ?? 0));
  $('io-progress').textContent = `已读取 ${machine?.inputAt ?? 0} 个数值，队列剩余 ${remaining} 个。${$('input-policy').value === 'ask' ? (machine?.inputEnded ? '已结束输入，之后读入 0。' : '队列用完时暂停询问。') : '预先输入耗尽后读入 0。'}`;
  if (!isBf()) {
    const count = machine?.cells.size ?? 0;
    const cells = [];
    // A growing TM tape can exceed the original storage limit. Avoid sorting all of it for a preview.
    const sample = count > LIMITS.cells ? 100 : count;
    for (const cell of machine?.cells ?? []) {
      cells.push(cell);
      if (cells.length === sample) break;
    }
    cells.sort((a, b) => a[0] - b[0]);
    const cellType = language === 'tm' ? '非空白格' : '非零格';
    $('io-count').textContent = `${count.toLocaleString()} 个${cellType}`;
    $('tape-result').textContent = count ? cells.slice(0, 100).map(([index, value]) => `[${index}] = ${value}`).join('    ') + (count > 100 ? '\n…其余请在纸带观察窗中查看' : '') : `全部为空白 ${machine?.blankSymbol ?? (language === 'tm' ? '—' : 0)}`;
    return;
  }
  const output = machine?.output ?? [];
  $('io-count').textContent = outputMode === 'decimal' ? `${output.length.toLocaleString()} 个数值输出` : `${output.length.toLocaleString()} 字节输出`;
  if (output.length === outputSize) return;
  outputSize = output.length;
  if (!output.length) {
    const span = document.createElement('span'); span.className = 'placeholder'; span.textContent = '运行程序，等待第一声问候。'; $('output').replaceChildren(span);
  } else {
    $('output').textContent = outputMode === 'decimal' ? machine.numericOutput.join(' ') : outputMode === 'hex' ? output.map(value => value.toString(16).padStart(2, '0').toUpperCase()).join(' ') : new TextDecoder().decode(Uint8Array.from(output));
  }
}
function render() {
  if (cubeMode) {observer?.render();return;}
  const start = $('initial-tape-start').value.trim();
  const is2d = language === 'bf2d';
  const positionHint = start !== '' ? `第一项放在 ${start} 号格，后续项按编号递增。` : language === 'tm' || is2d ? '默认第一项放在 0 号格。' : '默认最后一项放在 0 号格。';
  $('initial-tape-hint').textContent = is2d ? `数字用空格或逗号分隔。从 x=${start || 0}、y=${$('initial-tape-row').value || 0} 开始向右填入，读写头从 (0,0) 出发。` : `用空格或逗号分隔${language === 'tm' ? '符号' : '数字'}，可以混用。${positionHint}读写头从 0 号格出发。`;
  const bits = Number($('cell-bits').value), symbols = Number($('symbols').value);
  const isTm = language === 'tm';
  const signed = isBf() && $('signed-cells').checked;
  let inputMaximum = null, inputMinimum;
  if (!isTm) {
    try {
      const range = valueRange(cellModulus(language, symbols, bits), signed);
      inputMaximum = range.maximum;
      inputMinimum = range.minimum;
    } catch { /* Invalid numeric settings are reported by the machine. */ }
  }
  const rangeText = inputMaximum === null ? '请检查单元设置' : `${inputMinimum}～${inputMaximum}`;
  $('language-summary').textContent = isTm ? '确定性状态转移 · 双向无限纸带' : isBf() ? `${bits} 位${signed ? '有符号' : '无符号'}单元 · ${is2d ? '二维网格 · ^ 上 / v 下' : '双向无限纸带'}` : 'λ · R · ( ) · 双向纸带扩展 · 输入扩展 ,';
  $('cell-range').textContent = inputMaximum === null ? rangeText : `有效范围：${rangeText}`;
  $('model-note').textContent = isTm ? `TM 的空白符号为 ${machine?.blankSymbol ?? '—'}。` : isBf() ? `${is2d ? 'BF 2D：四向网格，^ 上、v 下；' : 'BF：'}${bits} 位回绕，十进制输出完整值，文本/HEX 取低 8 位。` : 'P′′：有限字母表，0 表示空白；双向纸带为本实验扩展。';
  const inputHints = {
    text: ['在这里输入程序要读取的内容…', '文字会转换成 UTF-8 字节，例如数字 3 会读成字符编码 51。'],
    hex: ['例如 48 69 0A', '每项为两位十六进制字节，用空格或换行分隔。'],
    decimal: [signed ? '例如 -3,0,10' : '例如 72,105,10', `每项为 ${rangeText} 的整数，多个数字用逗号分隔；输入 3 就读入数值 3。`]
  };
  const hint = inputHints[$('input-mode').value];
  $('input').placeholder = hint[0]; $('input-format-hint').textContent = hint[1];
  const asking = $('input-policy').value === 'ask';
  $('preset-input').hidden = isTm || asking; $('ask-input-note').hidden = isTm || !asking;
  $('ask-input-note').textContent = `执行到 , 时询问 ${is2d ? 'BF 2D' : isBf() ? 'BF' : 'P′′'} 输入，多个十进制数字用逗号分隔。${inputMaximum === null ? '请检查单元设置。' : `有效范围：${rangeText}。`}`;
  if (machine?.error) state = 'error';
  else if (machine?.waitingForInput) state = 'waiting';
  else if (machine?.done && (isTm || machine.program.ops.length)) state = 'done';
  $('status').textContent = isTm && state === 'done' ? tmOutcomes[machine.tmStop] : statusText();
  $('status').dataset.state = state;
  $('tm-state').textContent = machine?.tmState ?? ($('tm-start').value.trim() || '—');
  const displayedValue = machine ? machine.display(machine.value) : 0;
  $('pointer').textContent = is2d ? `(${machine?.pointer ?? 0},${machine?.pointerY ?? 0})` : machine?.pointer ?? 0; $('cell-value').textContent = displayedValue;
  $('pointer').classList.toggle('large-number', $('pointer').textContent.length > 9);
  $('cell-value').classList.toggle('large-number', String(displayedValue).length > 6);
  const displayedSteps = (machine?.steps ?? 0).toLocaleString();
  $('steps').replaceChildren(document.createTextNode(displayedSteps), Object.assign(document.createElement('small'), { textContent: ' 步' }));
  $('steps').classList.toggle('large-number', displayedSteps.length > 8);
  $('steps').classList.toggle('very-large-number', displayedSteps.length > 10);
  $('run').disabled = running || logicalStepBusy || !!machine?.done || !!machine?.error;
  $('step').disabled = running || logicalStepBusy || !!machine?.done || !!machine?.error;
  $('step-converted').disabled = running || logicalStepBusy || !!machine?.done || !!machine?.error;
  $('pause').disabled = !running && !logicalStepBusy;
  renderTape(); renderInstruction(); renderOutput();observer?.render();
}
function ensureMachine() {
  if (!machine && !createMachine(true)) return false;
  return !machine.done && !machine.error;
}
function tick(time) {
  if (!running) return;
  const elapsed = Math.max(0, Math.min(time - lastTime, 100)); lastTime = time;
  const turbo = speedSetting === 'turbo', rate = turbo ? 0 : Number(speedSetting);
  if (!turbo) credit = Math.min(credit + elapsed * rate / 1000, Math.max(1, rate / 10));
  const limit = turbo ? Infinity : Math.floor(credit), deadline = performance.now() + 8;
  let executed = 0, stopped = false;
  while (executed < limit && !stopped) {
    const batch = Math.min(1024, limit - executed);
    for (let index = 0; index < batch; index++) {
      const advanced = machine.step();
      if (advanced) executed++;
      if (!advanced || machine.done || machine.error) { stopped = true; break; }
    }
    if (performance.now() >= deadline) break;
  }
  if (!turbo) credit -= executed;
  if (machine.done || machine.error) {
    pause(); state = machine.error ? 'error' : 'done';
    if (machine.error) message(machine.error, true);
  }
  if (machine.waitingForInput) { requestInput('run'); return; }
  if (!running || !(turbo || rate > 200) || time - lastRenderTime >= 50) { render(); lastRenderTime = time; }
  if (running) frame = requestAnimationFrame(tick);
}
function startRunning() {
  message(); if (!ensureMachine()) return;
  if (machine.waitingForInput) { requestInput('run'); return; }
  state = 'running'; running = true; credit = 0; lastTime = performance.now(); lastRenderTime = lastTime; render(); frame = requestAnimationFrame(tick);
}
function commitSpeed(value) {
  speedSetting = value; credit = 0; lastTime = performance.now(); lastRenderTime = 0; persist();
}
function commitTypedSpeed() {
  const text = $('speed').value.trim(), value = Number(text);
  const valid = text !== '' && Number.isSafeInteger(value) && value > 0;
  $('speed').setAttribute('aria-invalid', String(!valid));
  if (!valid) { $('speed-hint').textContent = '请输入大于 0 的整数；当前继续使用原来的速度。'; return false; }
  $('speed-unlimited').checked = false;
  $('speed-hint').textContent = '填写每秒步数，按 Enter 或移开焦点生效。';
  commitSpeed(String(value)); return true;
}
$('speed').addEventListener('change', commitTypedSpeed);
$('speed').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commitTypedSpeed(); } });
$('speed').addEventListener('input', () => { $('speed').setAttribute('aria-invalid', 'false'); });
$('speed-unlimited').addEventListener('change', () => {
  if ($('speed-unlimited').checked) { $('speed').setAttribute('aria-invalid', 'false'); $('speed-hint').textContent = '不限速运行。填写数字并确认，可切回指定速度。'; commitSpeed('turbo'); }
  else if (!commitTypedSpeed()) $('speed-unlimited').checked = speedSetting === 'turbo';
});
function renderInputRequest() {
  const mode = language === 'pdouble' ? askInputMode : 'decimal';
  const { minimum, maximum } = valueRange(machine.modulus, machine.signedCells);
  $('input-request-mode-label').hidden = language !== 'pdouble';
  $('input-request-mode').value = mode;
  const formats = {
    decimal: ['输入数字', machine.signedCells ? '例如 -3,0,10' : maximum >= 255 ? '例如 3,72,255' : maximum >= 3 ? '例如 1,2,3' : '例如 1,0,1', `请输入 ${minimum}～${maximum} 的整数，多个数字用逗号或空格分隔。`],
    text: ['输入文字', '例如 你好，纸带！🙂', '文字按 UTF-8 字节读取，例如“你”是 228、189、160，需要三次输入指令。字母表大小为 256 时可容纳任意字节。'],
    hex: ['输入 HEX 字节', '例如 E4 BD A0', '每个字节写两位十六进制，用空格分隔；E4 BD A0 与 UTF-8 文字“你”的字节相同。']
  };
  const [label, placeholder, note] = formats[mode];
  $('input-request-label').textContent = label; $('input-request').placeholder = placeholder;
  $('input-request-encoding-note').textContent = note;
  $('input-dialog-hint').textContent = `输入队列中的值将由后续 , 指令依次读取，用完后再次询问。当前可写入范围：${minimum}～${maximum}。`;
}
function requestInput(resume) {
  pause(); resumeAfterInput = resume; state = 'waiting';
  $('input-dialog-title').textContent = `${language === 'bf2d' ? 'BF 2D' : isBf() ? 'BF' : 'P′′'} 等待输入`;
  renderInputRequest();
  $('input-request').value = '';
  $('input-error').textContent = '';
  render(); if (!$('input-dialog').open) $('input-dialog').showModal(); $('input-request').focus();
}
function resumeInput() {
  $('input-dialog').close();
  if (resumeAfterInput === 'run') startRunning();
  else {
    machine.step(); state = machine.done ? 'done' : 'paused';
    if (machine.error) message(machine.error, true);
    render();
  }
}
$('input-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!machine?.waitingForInput) return;
  try { machine.provideInput($('input-request').value, language === 'pdouble' ? askInputMode : 'decimal'); resumeInput(); }
  catch (error) { $('input-error').textContent = error.message; }
});
$('input-request-mode').addEventListener('change', () => {
  if (language !== 'pdouble' || !machine?.waitingForInput) return;
  askInputMode = $('input-request-mode').value;
  $('input-error').textContent = ''; renderInputRequest(); persist();
});
$('input-end').addEventListener('click', () => { if (machine?.waitingForInput) { machine.finishInput(); resumeInput(); } });
$('input-cancel').addEventListener('click', () => { $('input-dialog').close(); render(); });
$('input-dialog').addEventListener('cancel', () => { pause(); render(); });
$('run').addEventListener('click', startRunning);
$('pause').addEventListener('click', () => { logicalStepController?.abort(); logicalStepBusy = false; pause(); render(); });
$('step').addEventListener('click', () => {
  message(); if (!ensureMachine()) return;
  machine.step(); state = machine.done ? 'done' : 'paused';
  if (machine.waitingForInput) { requestInput('step'); return; }
  if (machine.error) message(machine.error, true);
  render();
});
$('step-converted').addEventListener('click', async () => {
  if (!machine?.conversion || machine.done) return;
  pause();
  const current = machine, controller = new AbortController(); logicalStepController = controller;
  logicalStepBusy = true; render();
  try {
    const result = await stepConverted(current, {signal:controller.signal});
    if (controller.signal.aborted || machine !== current) return;
    state = current.error ? 'error' : current.done ? 'done' : 'paused';
    if (result.status === 'checkpoint') message(`已到达源步骤检查点，本次实际执行 ${result.nativeSteps.toLocaleString()} 条目标指令。`);
    else message('尚未到达有效的源步骤检查点，没有判定这一步一致。', true);
    render();
  } catch (error) { message(error.message, true); }
  finally { if (logicalStepController === controller) { logicalStepBusy = false; render(); } }
});
$('reset').addEventListener('click', () => { message(); createMachine(true); });
for (const id of ['source', 'input', 'initial-tape', 'initial-tape-start', 'initial-tape-row', 'symbols', 'tm-blank', 'cell-bits', 'signed-cells', 'functions-enabled', 'input-mode', 'input-policy']) $(id).addEventListener(['input-mode', 'input-policy', 'cell-bits', 'signed-cells', 'functions-enabled'].includes(id) ? 'change' : 'input', () => { message(); createMachine(); persist(); });
$('show-initial-tape').addEventListener('click', () => {
  if (!machine) { message('请先检查初始纸带与输入起始格。', true); return; }
  follow = false; center = machine.initialTapeStart; centerY = machine.initialTapeRow; renderTape({ smooth: true });
});
$('tm-settings').addEventListener('input', () => { message(); createMachine(); persist(); });
document.querySelectorAll('[data-language]').forEach(button => button.addEventListener('click', () => {
  levels?.beforeModeSwitch(button.dataset.language);
  setCubeMode(false);
  if (language === button.dataset.language) return;
  projects[language] = project(); applyProject(projects[button.dataset.language]); persist();
}));
$('example').addEventListener('change', () => {
  if ($('example').value === '') return;
  const example = EXAMPLES[language][Number($('example').value)];
  $('source').value = example.source; $('input').value = example.input; $('initial-tape').value = example.initialTape;
  $('initial-tape-start').value = example.initialTapeStart ?? '';
  $('initial-tape-row').value = example.initialTapeRow ?? 0;
  $('input-mode').value = example.inputMode ?? 'text';
  $('symbols').value = example.symbols ?? 2;
  $('cell-bits').value = String(example.cellBits ?? 8);
  $('signed-cells').checked = example.signedCells ?? false;
  outputMode = example.outputMode ?? 'text'; outputSize = -1;
  for (const mode of ['text', 'hex', 'decimal']) {
    $(`output-${mode}`).classList.toggle('selected', mode === outputMode);
    $(`output-${mode}`).setAttribute('aria-pressed', String(mode === outputMode));
  }
  if (language === 'tm') {
    applyTmStates(example.tmStates);
    $('tm-blank').value = example.blankSymbol ?? '0';
  }
  $('input-policy').value = example.inputPolicy ?? 'ask';
  $('functions-enabled').checked = example.functionsEnabled ?? false;
  $('example-note').textContent = example.description;
  message(); createMachine(); persist();
});
$('insert-lambda').addEventListener('click', () => {
  const editor = $('source');
  if (editor.value.length >= LIMITS.source) { message('代码最多 1,000,000 个字符。', true); return; }
  editor.setRangeText('λ', editor.selectionStart, editor.selectionEnd, 'end'); editor.focus(); editor.dispatchEvent(new Event('input', { bubbles: true }));
});
$('insert-function').addEventListener('click', () => {
  const template = isBf() ? 'fn add3 { +++ }\n@add3\n' : 'fn inc { λR }\n@inc\n';
  const editor = $('source');
  const separator = editor.selectionStart && editor.value[editor.selectionStart - 1] !== '\n' ? '\n' : '';
  if (editor.value.length - (editor.selectionEnd - editor.selectionStart) + separator.length + template.length > LIMITS.source) { message('代码最多 1,000,000 个字符。', true); return; }
  editor.setRangeText(separator + template, editor.selectionStart, editor.selectionEnd, 'end');
  $('functions-enabled').checked = true; editor.focus(); editor.dispatchEvent(new Event('input', { bubbles: true }));
});
$('convert-native').addEventListener('click', () => {
  try {
    const code = nativeCode($('source').value, language, { functionsEnabled: $('functions-enabled').checked });
    pause(); render(); convertedCode = code;
    $('native-source').value = code;
    $('native-note').textContent = `已转换为 ${language === 'bf2d' ? '二维 BF 十条指令' : isBf() ? 'BF 八条原始指令' : 'P′′ 四个原始符号'}，共 ${code.length.toLocaleString()} 条指令。位宽、初始纸带和输入设置保持相同即可得到相同结果。`;
    $('native-panel').hidden = false; message();
  } catch (error) {
    convertedCode = null; $('native-panel').hidden = true; message(error.message, true);
    if (Number.isInteger(error.offset)) { $('source').focus(); $('source').setSelectionRange(error.offset, error.offset + 1); }
  }
});
$('copy-native').addEventListener('click', async () => {
  if (convertedCode === null) return;
  message(await copyField($('native-source')) ? '已复制原始代码。' : '已选中原始代码，可手动复制。');
});
$('use-native').addEventListener('click', () => {
  if (convertedCode === null) return;
  $('source').value = convertedCode; $('functions-enabled').checked = false;
  createMachine(); persist(); message('已将编辑器替换为原始代码，函数扩展已关闭。');
});
function formatExecution(result) {
  const outcomes = { running: '运行中', halt: '正常结束', accept: '接受', reject: '拒绝', 'no-rule': '没有匹配规则', error: '执行错误' };
  const text = new TextDecoder().decode(Uint8Array.from(result.output));
  const tape = result.tape.slice(0, 200).map(([position, value]) => `[${position}] = ${typeof value === 'string' ? JSON.stringify(value) : value}`).join('    ');
  return [`结束状态：${outcomes[result.outcome] ?? result.outcome}`, `指针位置：${result.pointer}`,
    result.control?.state !== null && result.control?.state !== undefined ? `源状态：${result.control.state}` : result.control ? `源指令位置：${result.outcome === 'running' ? result.control.pc + 1 : '已结束'}` : '',
    `文字输出：${JSON.stringify(text)}`, `数值输出：${result.numericOutput.join(' ') || '（无）'}`,
    `已读取输入：${result.inputAt} 项`, `纸带：${tape || `全部为空白 ${JSON.stringify(result.blank)}`}${result.tape.length > 200 ? '\n…显示前 200 格，对照时比较了全部格子。' : ''}`,
    result.error ? `错误：${result.error}` : ''].filter(Boolean).join('\n');
}
function renderSymbolMapping(original, observed = []) {
  const mapping = conversionSymbols(original, {observed});
  $('conversion-symbols-note').textContent = mapping.capacity > 256
    ? `字母表容量 ${mapping.capacity.toLocaleString()}，每个编号使用 ${mapping.width} 位。按实际出现的数值预览；其余数值也按同一规则自动转换。`
    : `自动识别 ${mapping.total} 种符号或数值，每个编号使用 ${mapping.width} 位。中文、emoji 和多字符符号保持完整，不限于 0、1、2。`;
  if (mapping.total > mapping.entries.length) $('conversion-symbols-note').textContent += ` 此处显示前 ${mapping.entries.length} 项，全部符号均参与转换。`;
  $('conversion-symbols-note').textContent += ' 二进制按高位在前排列，固定宽度不足时在左侧补 0。编号只用于编码，原符号会完整还原；空白与字符“0”不会混为一谈。';
  $('conversion-symbols').replaceChildren(...mapping.entries.map(entry => {
    const row = document.createElement('tr');
    for (const text of [typeof entry.symbol === 'string' ? JSON.stringify(entry.symbol) : String(entry.symbol), String(entry.id), entry.bits.join(' ')]) {
      const cell = document.createElement('td'); cell.textContent = text; row.append(cell);
    }
    return row;
  }));
}
function renderProcessFrame(value) {
  if (!processReport?.initial) return;
  const index = Math.max(0, Math.min(processReport.trace.length, Number(value) || 0));
  $('process-index').value = index; $('process-slider').value = index;
  const frame = conversionTraceFrame(processReport, index), event = processReport.trace[index - 1];
  $('process-source').textContent = formatExecution(frame.source); $('process-target').textContent = formatExecution(frame.target);
  const writes = values => values.length ? values.map(([position, value]) => `[${position}]=${JSON.stringify(value)}`).join('，') : '无';
  $('process-action').textContent = event ? `源第 ${event.step} 步：${event.action}。源指针 ${event.sourceBefore.pointer}→${event.source.pointer}，目标指针 ${event.targetBefore.pointer}→${event.target.pointer}；源写入 ${writes(event.sourceChanges)}，目标写入 ${writes(event.targetChanges)}。目标实际执行 ${event.nativeSteps.toLocaleString()} 条底层指令；${event.equal ? '此步一致' : '此步不同'}。` : '初始状态：目标程序完成数据准备后，再与源程序比较。';
  $('process-previous').disabled = index === 0; $('process-next').disabled = index === processReport.trace.length;
}
for (const id of ['process-index','process-slider']) $(id).addEventListener('input', () => renderProcessFrame($(id).value));
$('process-previous').addEventListener('click', () => renderProcessFrame(Number($('process-index').value)-1));
$('process-next').addEventListener('click', () => renderProcessFrame(Number($('process-index').value)+1));
$('project-encoding').addEventListener('input', () => encodingStatus());
$('conversion-target').addEventListener('change', () => {
  conversionController?.abort(); crossConversion = null; $('conversion-result').hidden = true;
});
$('cancel-conversion').addEventListener('click', () => conversionController?.abort());
$('convert-program').addEventListener('click', async () => {
  conversionController?.abort();
  const controller = new AbortController(); conversionController = controller;
  crossConversion = null;
  $('conversion-result').hidden = true;
  $('convert-program').disabled = true; $('cancel-conversion').hidden = false;
  $('load-converted-program').disabled = true; $('download-converted-program').disabled = true;
  pause(); render();
  try {
    const original = project();
    const target = $('conversion-target').value;
    const result = convertProgram(original, target);
    const converted = result.project, targetLabel = conversionLanguages[target];
    renderSymbolMapping(original);
    $('conversion-process').hidden = true;
    $('converted-program').value = converted.source;
    $('conversion-initial').value = converted.initialTape;
    $('conversion-initial-placement').textContent = `从 ${converted.initialTapeStart ?? 0} 号格开始填入，读写头从 0 号格出发。`;
    $('conversion-initial-label').hidden = target !== 'tm';
    const settings = target === 'tm'
      ? `初始状态 ${converted.tmStates.start} · 空白符号 ${converted.blankSymbol} · 停机 ${converted.tmStates.halt}${converted.tmStates.reject ? ` · 拒绝 ${converted.tmStates.reject}` : ''}`
      : `${target === 'bf' ? '8 位单元' : '二元字母表'} · 从空白纸带运行，源码会写入初始内容`;
    $('conversion-settings').textContent = `${conversionLanguages[language]} → ${targetLabel} · ${settings}`;
    $('conversion-result').hidden = false;
    $('conversion-before').textContent = '正在实际执行源程序…';
    $('conversion-after').textContent = '正在实际执行目标程序…';
    $('conversion-verdict').textContent = '正在逐步核对过程，尚未判定通过。';
    const checked = await verifyConversion(original, converted, {
      signal: controller.signal,
      onProgress: ({sourceSteps, targetSteps, comparedSteps}) => encodingStatus(`已核对 ${comparedSteps.toLocaleString()} 个源步骤；源实际执行 ${sourceSteps.toLocaleString()} 条指令，目标 ${targetSteps.toLocaleString()} 条。`)
    });
    if (controller.signal.aborted) { encodingStatus('对照已取消，没有判定结果相同。'); return; }
    if (checked.before) $('conversion-before').textContent = formatExecution(checked.before);
    if (checked.after) $('conversion-after').textContent = formatExecution(checked.after);
    renderSymbolMapping(original, checked.observed ?? []);
    processReport = checked;
    if (checked.initial) {
      $('conversion-process').hidden = false;
      $('process-index').max = checked.trace.length; $('process-slider').max = checked.trace.length;
      $('conversion-process-note').textContent = `已逐步核对 ${checked.comparedSteps.toLocaleString()} 个源步骤。底层指令数可以不同，但每个对应检查点的过程和输出必须一致。${checked.traceTruncated ? `这里只回放前 ${checked.trace.length} 步，后续步骤同样参与了核对。` : '可回放每一步的实际状态。'}`;
      renderProcessFrame(checked.trace.length);
    }
    if (checked.status === 'equal' && !checked.before.error) {
      crossConversion = converted;
      $('load-converted-program').disabled = false; $('download-converted-program').disabled = false;
      $('conversion-verdict').textContent = `本次逐步过程与最终结果均一致：已核对 ${checked.comparedSteps} 个源步骤的符号、全部纸带、指针、程序位置或状态、输出及输入读取数量。`;
      encodingStatus(`已通过过程和输出核对。源实际执行 ${checked.sourceSteps.toLocaleString()} 条指令，目标执行 ${checked.targetSteps.toLocaleString()} 条。`);
    } else {
      const problem = checked.status === 'different' ? `源第 ${checked.mismatchStep ?? checked.comparedSteps} 步出现不同：${checked.differences.join('、')}。即使最后答案相同也不能作为成功转换使用。`
        : checked.status === 'unsupported' ? '旧转换文件没有过程检查点，不能判定过程一致。请从原始程序重新转换。'
        : checked.status === 'needs-input' ? '缺少实际输入，未完成对照。'
        : checked.before?.error ? '源程序执行出错，不能作为成功转换使用。'
        : '对照尚未跑完，不能判定结果相同。可缩小程序或数据后重试。';
      $('conversion-verdict').textContent = problem; encodingStatus(problem, true);
    }
  } catch (error) {
    crossConversion = null;
    $('conversion-result').hidden = true;
    encodingStatus(error.message, true);
  } finally {
    if (conversionController === controller) {
      $('convert-program').disabled = false; $('cancel-conversion').hidden = true;
    }
  }
});
for (const [button, field] of [['copy-converted-program', 'converted-program']]) {
  $(button).addEventListener('click', async () => {
    encodingStatus(await copyField($(field)) ? '已复制。' : '已选中结果，可手动复制。');
  });
}
$('load-converted-program').addEventListener('click', () => {
  if (!crossConversion) return;
  const converted = crossConversion;
  loadProject(converted);
  encodingStatus(`已载入 ${conversionLanguages[converted.language]}，可运行或单步执行。`);
});
$('download-converted-program').addEventListener('click', () => {
  if (!crossConversion) return;
  const blob = new Blob([JSON.stringify(validateProject(crossConversion), null, 2)], {type:'application/json'});
  const link = document.createElement('a'), url = URL.createObjectURL(blob);
  link.href = url; link.download = `tape-lab-converted-${crossConversion.language}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const tapeViewport = $('tape-viewport');
tapeViewport.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  const cell = $('tape').firstElementChild;
  if (!cell) return;
  const gap = Number.parseFloat(getComputedStyle($('tape')).columnGap) || 0;
  const rowGap = Number.parseFloat(getComputedStyle($('tape')).rowGap) || 0;
  drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, center: viewCenter, centerY, pitch: cell.getBoundingClientRect().width + gap, rowPitch: cell.getBoundingClientRect().height + rowGap, active: false };
  center = viewCenter; stopTapeAnimation();
  tapeViewport.setPointerCapture(event.pointerId);
});
tapeViewport.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.active && Math.abs(dx) < 2 && (language !== 'bf2d' || Math.abs(dy) < 2)) return;
  drag.active = true; follow = false;
  tapeViewport.classList.add('dragging');
  center = Math.max(-Number.MAX_SAFE_INTEGER + 8, Math.min(Number.MAX_SAFE_INTEGER - 8, drag.center - dx / drag.pitch));
  if (language === 'bf2d') centerY = Math.max(-Number.MAX_SAFE_INTEGER + 8, Math.min(Number.MAX_SAFE_INTEGER - 8, drag.centerY - dy / drag.rowPitch));
  renderTape();
});
function endTapeDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag = null; tapeViewport.classList.remove('dragging');
  if (tapeViewport.hasPointerCapture(event.pointerId)) tapeViewport.releasePointerCapture(event.pointerId);
  renderTape();
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) tapeViewport.addEventListener(event, endTapeDrag);
tapeViewport.addEventListener('keydown', event => {
  const vertical = language === 'bf2d' && ['ArrowUp', 'ArrowDown'].includes(event.key);
  if (!vertical && !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault(); follow = false;
  const edge = Number.MAX_SAFE_INTEGER - 8;
  if (vertical) centerY = Math.max(-edge, Math.min(edge, centerY + (event.key === 'ArrowUp' ? -1 : 1)));
  else center = Math.max(-edge, Math.min(edge, center + (event.key === 'ArrowLeft' ? -1 : 1)));
  renderTape({ smooth: true });
});
$('follow').addEventListener('click', () => {
  follow = !follow;
  if (!follow) { center = viewCenter; stopTapeAnimation(); }
  renderTape();
});
if ('ResizeObserver' in window) new ResizeObserver(() => renderTape()).observe(tapeViewport);
else window.addEventListener('resize', () => renderTape());
if ('ResizeObserver' in window) new ResizeObserver(() => paintInstructionCursor()).observe($('instruction'));
else window.addEventListener('resize', () => paintInstructionCursor());
for (const mode of ['text', 'hex', 'decimal']) $(`output-${mode}`).addEventListener('click', () => {
  outputMode = mode; outputSize = -1;
  for (const name of ['text', 'hex', 'decimal']) { $(`output-${name}`).classList.toggle('selected', name === mode); $(`output-${name}`).setAttribute('aria-pressed', String(name === mode)); }
  renderOutput();
});
$('export').addEventListener('click', () => {
  try {
    const value = validateProject(project()), blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
    const link = document.createElement('a'), url = URL.createObjectURL(blob);
    link.href = url; link.download = `tape-lab-${language}.json`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    message('已导出代码与初始设置；执行进度不包含在实验文件中。');
  } catch (error) { message(error.message, true); }
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0]; $('file').value = ''; if (!file) return;
  try {
    if (file.size > 2000000) throw new Error('实验文件不能超过 2 MB。');
    const imported = validateProject(JSON.parse(await file.text()));
    // Validate before changing any current draft or execution state.
    loadProject(imported); message('已导入实验，纸带已恢复到初始设置。');
  } catch (error) { message(`导入失败：${error.message}`, true); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) { pause(); render(); message('页面进入后台，运行已暂停。'); }
});
applyProject(projects[language]);
if (saveIssue) message(saveIssue, true);
observer=mountObservation($('observation-screen'),()=>({language,cubeMode,machine,running:running||logicalStepBusy,syntaxError:syntaxError?.message,logical:!!machine?.conversion&&hasProcessMapping(machine),cube:cubeLab?.snapshot()}),{
  close:()=>setObservation(false),run:()=>$(cubeMode?'cube-play':'run').click(),pause:()=>$(cubeMode?'cube-pause':'pause').click(),step:()=>$(cubeMode?'cube-next-step':'step').click(),previous:()=>$('cube-previous').click(),reset:()=>$(cubeMode?'cube-restart':'reset').click(),logical:()=>$('step-converted').click(),rotate:token=>cubeLab.rotate(token)
});
cubeLab = mountCubeLab($('cube-lab'),{onChange:()=>{observer?.render();if(activeLevel?.kind==='cube')levels?.captureDraft();}});
$('lang-cube').addEventListener('click',()=>{levels?.beforeModeSwitch('cube');setCubeMode(true);});
$('observation-toggle').addEventListener('click',()=>setObservation(!observing));
const observationRoute=/^#observe-(bf|bf2d|pdouble|tm|cube)$/.exec(initialViewHash);
if(observationRoute&&observationRoute[1]!=='cube')applyProject(projects[observationRoute[1]]);
try { if(initialViewHash==='#cube'||observationRoute?.[1]==='cube'||!observationRoute&&localStorage.getItem('tape-language-lab.active-view')==='cube')setCubeMode(true); } catch {}
if(observationRoute)setObservation(true);
function lockLevelSettings(locked){
  for(const id of ['example','input','input-mode','input-policy','cell-bits','symbols','signed-cells','functions-enabled','tm-blank','initial-tape','initial-tape-start','initial-tape-row','import','cube-order','cube-start','cube-scramble','cube-solve-start','cube-replay-scramble','cube-inverse-scramble','cube-example','cube-import'])$(id).disabled=locked;
  $('tm-settings').querySelectorAll('input').forEach(input=>input.disabled=locked);
  if(locked)$('project-encoding').hidden=true;
}
levels=mountLevels($('levels-screen'),$('level-task'),{
  kind:()=>cubeMode?'cube':language,source:()=>activeLevel?.kind==='cube'?cubeLab.draft().moves:$('source').value,
  pause:()=>{pause();cubeLab.pause();render();},
  backup:()=>{const value={kind:cubeMode?'cube':language,project:project(),cube:cubeLab.draft()};Object.defineProperty(value,'runtime',{value:{machine,state,outputMode,follow,center,centerY}});return value;},
  start:(item,source)=>{
    pause();cubeLab.pause();observing=false;cubeLab.setChallenge(item.kind==='cube');
    if(item.kind==='cube'){setCubeMode(true);cubeLab.loadDraft(levelCubeDraft(item,source));}
    else{setCubeMode(false);applyProject(levelProject(item,source));}
    lockLevelSettings(true);syncView();
  },
  restore:previous=>{
    cubeLab.setChallenge(false);lockLevelSettings(false);observing=false;
    if(previous?.project)applyProject(previous.project);
    cubeLab.restoreDraft(previous?.cube||cubeLab.draft());
    if(previous?.runtime){({machine,state,outputMode,follow,center,centerY}=previous.runtime);outputSize=-1;render();}
    setCubeMode(previous?.kind==='cube');persist();syncView();
  },
  result:(report,item)=>{
    if(item.kind==='cube'){if(report.cubeDraft)cubeLab.loadDraft(report.cubeDraft);}
    else if(report.firstMachine){pause();machine=report.firstMachine;state=machine.error?'error':machine.done?'done':'paused';outputSize=-1;render();}
  },
  onCatalog:show=>{levelCatalog=show;syncView();updateViewHash();},
  onActive:item=>{activeLevel=item;lockLevelSettings(!!item);$('levels-toggle').textContent=item?'关卡列表':'关卡模式';}
});
$('levels-toggle').addEventListener('click',()=>levels.showCatalog());
levels.restoreSession(observationRoute?.[1]||(initialViewHash==='#cube'?'cube':null));
if(observationRoute)setObservation(true);
if(initialViewHash==='#levels')levels.showCatalog();
window.addEventListener('hashchange',()=>{
  const route=location.hash,match=/^#observe-(bf|bf2d|pdouble|tm|cube)$/.exec(route);
  if(route==='#levels'){levels.showCatalog();return;}
  const kind=match?.[1]||(route==='#cube'?'cube':null);
  if(!kind)return;
  levels.beforeModeSwitch(kind);
  if(kind==='cube')setCubeMode(true);
  else{setCubeMode(false);if(language!==kind){projects[language]=project();applyProject(projects[kind]);persist();}}
  setObservation(!!match);
});

