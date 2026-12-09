export const CUBE_COLORS = Object.freeze([
  { id: 0, name: '白', color: '#f8fafc', ink: '#334155', face: 'U' },
  { id: 1, name: '橙', color: '#fb923c', ink: '#422006', face: 'L' },
  { id: 2, name: '绿', color: '#22c55e', ink: '#052e16', face: 'F' },
  { id: 3, name: '红', color: '#ef4444', ink: '#fff', face: 'R' },
  { id: 4, name: '蓝', color: '#3b82f6', ink: '#fff', face: 'B' },
  { id: 5, name: '黄', color: '#fde047', ink: '#422006', face: 'D' }
]);
export const CUBE_FACES = Object.freeze(['U', 'L', 'F', 'R', 'B', 'D']);
export const CUBE_LIMITS = Object.freeze({ moves: 10000, text: 50000 });
const NORMALS = { U: [0,1,0], D: [0,-1,0], L: [-1,0,0], R: [1,0,0], F: [0,0,1], B: [0,0,-1] };
const faceIndex = face => CUBE_FACES.indexOf(face);

// Each sticker has a position and outward normal. A turn rotates all stickers
// in the selected physical layer, including the adjacent four edge strips.
const stickers = CUBE_FACES.flatMap(face => Array.from({ length: 9 }, (_, i) => {
  const r = Math.floor(i / 3), c = i % 3;
  const positions = { U: [c-1,1,r-1], D: [c-1,-1,1-r], F: [c-1,1-r,1], B: [1-c,1-r,-1], R: [1,1-r,1-c], L: [-1,1-r,c-1] };
  return { position: positions[face], normal: NORMALS[face] };
}));
const key = (p, n) => `${p.join(',')}/${n.join(',')}`;
const indexByGeometry = new Map(stickers.map((s, i) => [key(s.position, s.normal), i]));
function rotate(vector, axis, direction) {
  const [x,y,z] = vector;
  if (axis === 0) return [x,-direction*z,direction*y];
  if (axis === 1) return [direction*z,y,-direction*x];
  return [-direction*y,direction*x,z];
}
const permutations = new Map(CUBE_FACES.map(face => {
  const normal = NORMALS[face], axis = normal.findIndex(n => n !== 0), sign = normal[axis];
  const permutation = stickers.map((sticker, i) => {
    if (sticker.position[axis] !== sign) return i;
    return indexByGeometry.get(key(rotate(sticker.position, axis, -sign), rotate(sticker.normal, axis, -sign)));
  });
  if (new Set(permutation).size !== 54 || permutation.includes(undefined)) throw new Error('魔方转动置换无效。');
  return [face, permutation];
}));

export function solvedCube() {
  return Uint8Array.from(CUBE_FACES.flatMap(face => Array(9).fill(CUBE_COLORS.find(c => c.face === face).id)));
}
export function parseCubeMoves(text) {
  if (typeof text !== 'string' || text.length > CUBE_LIMITS.text) throw new Error('转动指令最多 50,000 个字符。');
  const normalized = text.replace(/[’′]/g, "'");
  const moves = [];
  let at = 0;
  while (at < normalized.length) {
    if (/[\s,，;]/u.test(normalized[at])) { at++; continue; }
    const match = /^[ULFRBD](?:2'?|')?/.exec(normalized.slice(at));
    if (!match) throw new Error(`第 ${at + 1} 个字符“${text[at]}”无法识别。请使用 U D L R F B，后面可加 ' 或 2。`);
    moves.push(match[0].endsWith("2'") ? match[0].slice(0,-1) : match[0]);
    if (moves.length > CUBE_LIMITS.moves) throw new Error('一次最多载入 10,000 步转动。');
    at += match[0].length;
  }
  return moves;
}
function validCube(state) {
  if ((!Array.isArray(state) && !(state instanceof Uint8Array)) || state.length !== 54 || !Array.from(state).every(n => Number.isInteger(n) && n >= 0 && n <= 5)) throw new Error('魔方颜色状态无效。');
}
export function turnCube(state, move) {
  validCube(state);
  if (typeof move !== 'string' || !/^[ULFRBD](?:2|')?$/.test(move)) throw new Error('魔方转动指令无效。');
  const count = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1;
  let current = Uint8Array.from(state);
  const permutation = permutations.get(move[0]);
  for (let q = 0; q < count; q++) {
    const next = new Uint8Array(54);
    for (let i = 0; i < 54; i++) next[permutation[i]] = current[i];
    current = next;
  }
  return current;
}
export function cubeHistory(initial, moves) {
  validCube(initial);
  if (!Array.isArray(moves) || moves.length > CUBE_LIMITS.moves) throw new Error('转动步骤数量无效。');
  const frames = [Uint8Array.from(initial)];
  for (const move of moves) frames.push(turnCube(frames.at(-1), move));
  return frames;
}
export function inverseCubeMoves(moves) {
  return [...moves].reverse().map(move => move.endsWith('2') ? move : move.endsWith("'") ? move[0] : `${move}'`);
}
export function cubeIsSolved(state) {
  validCube(state);
  return CUBE_FACES.every((_, face) => Array.from(state.slice(face * 9, face * 9 + 9)).every(value => value === state[face * 9 + 4]));
}
export function cubeFace(state, face) {
  const index = faceIndex(face);
  if (index < 0) throw new Error('魔方面无效。');
  return Array.from(state.slice(index * 9, index * 9 + 9));
}
export function scrambleCubeMoves(length = 25, random = Math.random) {
  if (!Number.isInteger(length) || length < 1 || length > 100) throw new Error('打乱长度须为 1～100 步。');
  const result = [], suffixes = ['', "'", '2'];
  const pick = choices => {
    const sample = random();
    if (!(sample >= 0 && sample < 1)) throw new Error('随机数无效。');
    return choices[Math.floor(sample * choices.length)];
  };
  for (let i = 0; i < length; i++) {
    const faces = CUBE_FACES.filter(face => face !== result.at(-1)?.[0]);
    result.push(pick(faces) + pick(suffixes));
  }
  return result;
}
export function validateCubeDraft(value) {
  if (!value || value.format !== 'cube-net-lab' || value.version !== 1 || !['solved','scrambled'].includes(value.start)) throw new Error('这不是受支持的魔方实验文件。');
  const moves = parseCubeMoves(value.moves), scramble = parseCubeMoves(value.scramble);
  if (scramble.length > 100 || value.start === 'scrambled' && !scramble.length) throw new Error('打乱开局需要 1～100 步有效打乱指令。');
  if (typeof value.showNumbers !== 'boolean' || ![0.5,1,2,4,8].includes(value.speed)) throw new Error('魔方显示或播放设置无效。');
  if (!Number.isInteger(value.cursor) || value.cursor < 0 || value.cursor > moves.length) throw new Error('魔方步骤位置无效。');
  return { format: 'cube-net-lab', version: 1, start: value.start, scramble: scramble.join(' '), moves: moves.join(' '), showNumbers: value.showNumbers, speed: value.speed, cursor: value.cursor };
}
