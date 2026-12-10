export const CUBE_COLORS = Object.freeze([
  { id: 0, name: '白', color: '#f8fafc', ink: '#334155', face: 'U' },
  { id: 1, name: '橙', color: '#fb923c', ink: '#422006', face: 'L' },
  { id: 2, name: '绿', color: '#22c55e', ink: '#052e16', face: 'F' },
  { id: 3, name: '红', color: '#ef4444', ink: '#fff', face: 'R' },
  { id: 4, name: '蓝', color: '#3b82f6', ink: '#fff', face: 'B' },
  { id: 5, name: '黄', color: '#fde047', ink: '#422006', face: 'D' }
]);
export const CUBE_FACES = Object.freeze(['U', 'L', 'F', 'R', 'B', 'D']);
export const CUBE_LIMITS = Object.freeze({ moves: 10000, text: 50000, order: 12, depth: 32 });
const NORMALS = { U: [0,1,0], D: [0,-1,0], L: [-1,0,0], R: [1,0,0], F: [0,0,1], B: [0,0,-1] };
const geometryCache = new Map();
const key = (p, n) => `${p.join(',')}/${n.join(',')}`;
export function cubeOrder(order) {
  if (!Number.isInteger(order) || order < 2 || order > CUBE_LIMITS.order) throw new Error(`魔方阶数必须是 2～${CUBE_LIMITS.order} 的整数。`);
  return order;
}
function geometry(order) {
  if (geometryCache.has(order)) return geometryCache.get(order);
  const edge = order - 1;
  const stickers = CUBE_FACES.flatMap(face => Array.from({ length: order * order }, (_, i) => {
    const r = -edge + 2 * Math.floor(i / order), c = -edge + 2 * (i % order);
    const positions = { U:[c,edge,r],D:[c,-edge,-r],F:[c,-r,edge],B:[-c,-r,-edge],R:[edge,-r,-c],L:[-edge,-r,c] };
    return { position:positions[face],normal:NORMALS[face] };
  }));
  const model = { stickers, index:new Map(stickers.map((s,i)=>[key(s.position,s.normal),i])), permutations:new Map() };
  geometryCache.set(order,model);return model;
}
function rotate(vector, axis, direction) {
  const [x,y,z] = vector;
  if (axis === 0) return [x,-direction*z,direction*y];
  if (axis === 1) return [direction*z,y,-direction*x];
  return [-direction*y,direction*x,z];
}
export function cubeMove(move, order = 3) {
  cubeOrder(order);
  const match = /^(?:(\d+)?([ULFRBD])(w)?|([xyz]))(2|'|)?$/.exec(move);
  if (!match) throw new Error(`魔方转动指令“${move}”无效。`);
  const [,prefix,face,wide,whole,suffix] = match;
  const layer = prefix === undefined ? (wide ? 2 : 1) : Number(prefix);
  if (!whole && (layer < 1 || layer > order || wide && (layer < 2 || layer >= order))) throw new Error(`“${move}”超出 ${order} 阶魔方的层数；宽转层数须为 2～${order-1}，整体转动请用 x、y、z。`);
  const normal = whole ? NORMALS[{x:'R',y:'U',z:'F'}[whole]] : NORMALS[face];
  const axis=normal.findIndex(n=>n!==0),sign=normal[axis];
  const base=whole || `${wide ? layer===2?'':layer : layer===1?'':layer}${face}${wide?'w':''}`;
  return { token:base+(suffix??''),base,face,whole,wide:!!wide,layer,axis,sign,turns:suffix==='2'?2:suffix==="'"?3:1 };
}
function permutation(order, move) {
  const model=geometry(order);
  if(model.permutations.has(move.base))return model.permutations.get(move.base);
  const edge=order-1,positions=model.stickers.map((sticker,i)=>{
    const depth=(edge-sticker.position[move.axis]*move.sign)/2;
    if(!move.whole && (move.wide ? depth>=move.layer : depth!==move.layer-1))return i;
    return model.index.get(key(rotate(sticker.position,move.axis,-move.sign),rotate(sticker.normal,move.axis,-move.sign)));
  });
  if(new Set(positions).size!==model.stickers.length||positions.includes(undefined))throw new Error('魔方转动置换无效。');
  const result=Uint16Array.from(positions);model.permutations.set(move.base,result);return result;
}
export function solvedCube(order=3) {
  cubeOrder(order);
  return Uint8Array.from(CUBE_FACES.flatMap(face=>Array(order*order).fill(CUBE_COLORS.find(c=>c.face===face).id)));
}
export function compileCubeProgram(text, {order=3}={}) {
  cubeOrder(order);
  if (typeof text !== 'string' || text.length > CUBE_LIMITS.text) throw new Error('转动指令最多 50,000 个字符。');
  const normalized = text.replace(/[’′]/g, "'");
  const definitions=new Map(),definitionSources=[];let at=0;
  const skip=()=>{while(at<normalized.length){if(/[\s,，;]/u.test(normalized[at]))at++;else if(normalized[at]==='#'){while(at<normalized.length&&normalized[at]!=='\n')at++;}else break;}};
  const error=message=>new Error(`第 ${at+1} 个字符：${message}`);
  function identifier(){const name=/^[_\p{L}][_\p{L}\p{N}]*/u.exec(normalized.slice(at))?.[0];if(!name||name.length>64)throw error('函数名称无效。');at+=name.length;return name;}
  function block(end='',depth=0){
    if(depth>CUBE_LIMITS.depth)throw error('括号或函数最多嵌套 32 层。');
    const units=[];
    while(at<normalized.length){skip();if(at>=normalized.length)break;
      if(end&&normalized[at]===end){at++;return units;}
      const offset=at;
      if(/^fn\s/u.test(normalized.slice(at))){
        if(depth||end)throw error('函数只能定义在主程序中。');
        at+=2;skip();const name=identifier();skip();if(normalized[at]!=='{')throw error('函数请写成 fn 名称 { 指令 }。');
        if(definitions.has(name)||definitions.size>=256)throw error('函数名重复或超过 256 个函数。');
        at++;const body=block('}',depth+1);definitions.set(name,body);definitionSources.push(text.slice(offset,at));continue;
      }
      if(normalized[at]==='@'){at++;units.push({name:identifier(),offset});continue;}
      if(normalized[at]==='('){at++;const body=block(')',depth+1),match=/^\d+/.exec(normalized.slice(at));
        const count=match?Number(match[0]):1;if(count<1||count>1000)throw error('重复次数须为 1～1000。');if(match)at+=match[0].length;units.push({body,count,offset});continue;}
      const match=/^(?:(?:\d+)?[ULFRBD]w?|[xyz])(?:2'?|')?/.exec(normalized.slice(at));
      if(!match)throw error(`“${text[at]}”无法识别，请使用转动、fn 定义或 @函数名。`);
      const token=match[0].endsWith("2'")?match[0].slice(0,-1):match[0];
      units.push({move:cubeMove(token,order).token,offset});at+=match[0].length;
    }
    if(end)throw error(`缺少 ${end}。`);return units;
  }
  const main=block(),moves=[],contexts=[],offsets=[];let work=0;
  const visiting=new Set();
  function expand(units,chain=[]){
    if(chain.length>CUBE_LIMITS.depth)throw new Error('函数调用最多嵌套 32 层。');
    for(const unit of units){if(++work>50000)throw new Error('函数或重复展开过多。');
      if(unit.name){if(!definitions.has(unit.name))throw new Error(`未定义函数“${unit.name}”。`);if(visiting.has(unit.name))throw new Error(`函数不能递归调用：${[...chain,unit.name].join(' → ')}。`);
        visiting.add(unit.name);expand(definitions.get(unit.name),[...chain,unit.name]);visiting.delete(unit.name);
      }else if(unit.body){for(let i=0;i<unit.count;i++)expand(unit.body,chain);}
      else{if(moves.length>=CUBE_LIMITS.moves)throw new Error('一次最多展开 10,000 步转动。');moves.push(unit.move);contexts.push(chain.join(' → ')||'主程序');offsets.push(unit.offset);}
    }
  }
  expand(main);return {moves,contexts,offsets,functions:[...definitions.keys()],definitionsSource:definitionSources.join('\n')};
}
export function parseCubeMoves(text, options={}) {return compileCubeProgram(text,options).moves;}
function validCube(state) {
  if ((!Array.isArray(state) && !(state instanceof Uint8Array)) || !Array.from(state).every(n => Number.isInteger(n) && n >= 0 && n <= 5)) throw new Error('魔方颜色状态无效。');
  return cubeOrder(Math.sqrt(state.length/6));
}
export function turnCube(state, move) {
  const order=validCube(state),descriptor=cubeMove(move,order);
  let current = Uint8Array.from(state);
  const map=permutation(order,descriptor);
  for (let q = 0; q < descriptor.turns; q++) {
    const next = new Uint8Array(state.length);
    for (let i = 0; i < state.length; i++) next[map[i]] = current[i];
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
  return [...moves].reverse().map(move => move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0,-1) : `${move}'`);
}
export function cubeIsSolved(state) {
  const order=validCube(state),size=order*order;
  return CUBE_FACES.every((_,face)=>Array.from(state.slice(face*size,(face+1)*size)).every(value=>value===state[face*size]));
}
export function cubeFace(state, face) {
  const order=validCube(state),size=order*order,index=CUBE_FACES.indexOf(face);
  if (index < 0) throw new Error('魔方面无效。');
  return Array.from(state.slice(index*size,(index+1)*size));
}
export function scrambleCubeMoves(length = 25, random = Math.random, order=3) {
  cubeOrder(order);
  if (!Number.isInteger(length) || length < 1 || length > 100) throw new Error('打乱长度须为 1～100 步。');
  const result = [], suffixes = ['', "'", '2'];
  const pick = choices => {
    const sample = random();
    if (!(sample >= 0 && sample < 1)) throw new Error('随机数无效。');
    return choices[Math.floor(sample * choices.length)];
  };
  let previous='';
  for (let i = 0; i < length; i++) {
    const face=pick(CUBE_FACES.filter(face=>face!==previous));previous=face;
    const width=order>3?pick(Array.from({length:Math.floor(order/2)},(_,i)=>i+1)):1;
    result.push(`${width>1?width===2?'':width:''}${face}${width>1?'w':''}${pick(suffixes)}`);
  }
  return result;
}
export function validateCubeDraft(value) {
  if (!value || value.format !== 'cube-net-lab' || ![1,2].includes(value.version) || !['solved','scrambled'].includes(value.start)) throw new Error('这不是受支持的魔方实验文件。');
  const order=cubeOrder(value.version===1?3:value.order),moves=parseCubeMoves(value.moves,{order}),scramble=parseCubeMoves(value.scramble,{order});
  if (scramble.length > 100 || value.start === 'scrambled' && !scramble.length) throw new Error('打乱开局需要 1～100 步有效打乱指令。');
  if (typeof value.showNumbers !== 'boolean' || ![0.5,1,2,4,8].includes(value.speed)) throw new Error('魔方显示或播放设置无效。');
  if (!Number.isInteger(value.cursor) || value.cursor < 0 || value.cursor > moves.length) throw new Error('魔方步骤位置无效。');
  return { format:'cube-net-lab',version:2,order,start:value.start,scramble:scramble.join(' '),moves:value.moves,showNumbers:value.showNumbers,speed:value.speed,cursor:value.cursor };
}
