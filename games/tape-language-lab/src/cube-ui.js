import { CUBE_COLORS, CUBE_FACES, solvedCube, parseCubeMoves, compileCubeProgram, cubeMove, cubeHistory, inverseCubeMoves, cubeIsSolved, scrambleCubeMoves, validateCubeDraft } from './cube.js?v=20261211-levels';

export function mountCubeLab(root, {onChange=()=>{}}={}) {
  const $ = id => root.querySelector(`#${id}`), storage = 'tape-language-lab.cube.v1';
  const faceNames = { U: '上', D: '下', L: '左', R: '右', F: '前', B: '后' };
  let order=4,start='solved',scramble=[],moves=[],frames=[solvedCube(order)],cursor=0,timer=null,invalid=false;
  let program={moves:[],contexts:[],functions:[],definitionsSource:''};
  let challenge=false;
  const tiles = [];
  const make = (tag, text, className) => {
    const node = document.createElement(tag); if (text !== undefined) node.textContent = text;
    if (className) node.className = className; return node;
  };
  for (const color of CUBE_COLORS) {
    const item = make('span', undefined, 'cube-legend-item'), swatch = make('i');
    swatch.style.background = color.color; swatch.setAttribute('aria-hidden','true');
    item.append(swatch, make('span', `${color.id} ${color.name}`)); $('cube-legend').append(item);
  }
  function buildNet() {
  tiles.length=0;$('cube-net').replaceChildren();$('cube-net').style.setProperty('--cube-order',String(order));
  $('cube-net').classList.toggle('dense-cube',order>=7);
  for (const [index, face] of CUBE_FACES.entries()) {
    const panel = make('section', undefined, `cube-face cube-face-${face}`);
    panel.setAttribute('aria-label',`${face} ${faceNames[face]}面`);
    panel.append(make('h3', `${face} ${faceNames[face]}`));
    const grid = make('div', undefined, 'cube-face-grid');
    for (let cell = 0; cell < order*order; cell++) {
      const tile = make('div', undefined, 'cube-sticker');
      tile.dataset.face = face; tile.dataset.cell = cell; tile.dataset.index = index * order*order + cell;
      const label = make('span', undefined, 'cube-digit'); tile.append(label);
      tiles.push({ tile, label, face, cell }); grid.append(tile);
    }
    panel.append(grid); $('cube-net').append(panel);
  }
  }
  buildNet();
  for (const face of ['U','D','L','R','F','B']) for (const suffix of ['',"'",'2']) {
    const token = face + suffix, button = make('button', token);
    button.type = 'button'; button.title = `将 ${token} 添加到输入末尾`;
    button.addEventListener('click', () => {
      const text = $('cube-moves'); text.value = `${text.value.trim()} ${token}`.trim(); prepare();
    });
    $('cube-quick-input').append(button);
  }
  function initial() { return start === 'scrambled' ? cubeHistory(solvedCube(order),scramble).at(-1) : solvedCube(order); }
  function data() {
    return { format:'cube-net-lab',version:2,order,start,scramble:scramble.join(' '),moves:$('cube-moves').value,showNumbers:$('cube-numbers').checked,speed:Number($('cube-speed').value),cursor };
  }
  function save() {
    if(challenge){$('cube-save').textContent='关卡练习中；自由实验保持不变';return;}
    if (invalid) { $('cube-save').textContent = '输入有误，未覆盖已保存实验'; return; }
    try { localStorage.setItem(storage,JSON.stringify(data())); $('cube-save').textContent = '实验已自动保存在本机'; }
    catch { $('cube-save').textContent = '自动保存不可用，可导出实验'; }
  }
  function pause() { if (timer !== null) clearInterval(timer); timer = null; render(); }
  function render() {
    const state = frames[cursor], before = frames[Math.max(0,cursor-1)];
    for (let i = 0; i < tiles.length; i++) {
      const {tile,label,face,cell} = tiles[i], color = CUBE_COLORS[state[i]];
      tile.style.background = color.color; tile.style.color = color.ink;
      tile.dataset.color = color.id; label.textContent = color.id;
      tile.classList.toggle('changed',cursor > 0 && state[i] !== before[i]);
      tile.setAttribute('aria-label',`${face} 面第 ${Math.floor(cell/order)+1} 行第 ${cell%order+1} 列：数字 ${color.id}，${color.name}色`);
    }
    $('cube-net').classList.toggle('without-numbers',!$('cube-numbers').checked);
    const solved = cubeIsSolved(state);
    $('cube-state').textContent = solved ? '已复原' : '未复原'; $('cube-state').dataset.state = solved ? 'done' : 'ready';
    $('cube-position').textContent = `${cursor} / ${moves.length}`;
    $('cube-order').value=String(order);$('cube-title').textContent=`高阶魔方 · ${order} 阶展开图`;
    $('cube-context').textContent=program.contexts[Math.max(0,cursor-1)]||'主程序';
    $('cube-current').textContent = cursor ? `刚执行 ${moves[cursor-1]}` : '当前为开局状态';
    const next = moves[cursor];
    const description=next?cubeMove(next,order):null;
    $('cube-next').textContent=invalid?'请先修正输入中的错误。':next?`下一步 ${next}：${description.whole?'整体转动':description.wide?`${faceNames[description.face]}侧 ${description.layer} 层一起转动`:description.layer>1?`${faceNames[description.face]}侧第 ${description.layer} 层转动`:`${faceNames[description.face]}面转动`}，${next.endsWith('2')?'180°':next.endsWith("'")?'逆时针 90°':'顺时针 90°'}。`:moves.length?'全部指令已执行，可回到任一步查看。':'输入转动或定义函数，再点“下一步”或“播放”。';
    $('cube-slider').max = String(moves.length); $('cube-slider').value = String(cursor);
    $('cube-slider').disabled = invalid || !moves.length;
    $('cube-previous').disabled = invalid || cursor === 0;
    $('cube-next-step').disabled = invalid || cursor >= moves.length;
    $('cube-restart').disabled = cursor === 0;
    $('cube-play').disabled = invalid || timer !== null || cursor >= moves.length;
    $('cube-pause').disabled = timer === null;
    $('cube-export').disabled = invalid;
    root.querySelectorAll('[data-cube-rotation]').forEach(button=>button.disabled=invalid);
    $('cube-start').value = start;
    $('cube-scramble-panel').hidden = !scramble.length;
    $('cube-scramble-text').textContent = scramble.join(' ');
    const begin = Math.max(0,cursor-30), end = Math.min(moves.length,begin+80);
    $('cube-move-list').replaceChildren(...moves.slice(begin,end).map((move,i) => {
      const step = begin+i+1, button = make('button', `${step}. ${move}`);
      button.type='button';button.dataset.step=step;button.classList.toggle('active',step===cursor);
      button.setAttribute('aria-label',`查看第 ${step} 步 ${move} 执行后的状态`);
      if(step===cursor)button.setAttribute('aria-current','step');
      button.addEventListener('click',()=>{pause();cursor=step;render();save();});return button;
    }));
    $('cube-list-note').textContent = moves.length > 80 ? `显示第 ${begin+1}～${end} 步，拖动进度条可查看全部 ${moves.length} 步。` : moves.length ? '点击任意步骤，查看该步执行后的展开图。描边标出此步颜色改变的格子。' : '';
    onChange();
  }
  function prepare(position=0) {
    if(timer!==null)clearInterval(timer);timer=null;
    invalid=false;cursor=0;moves=[];frames=[initial()];$('cube-error').textContent='';
    program={moves:[],contexts:[],functions:[],definitionsSource:''};
    try { program=compileCubeProgram($('cube-moves').value,{order});moves=program.moves;frames=cubeHistory(frames[0],moves);cursor=Math.max(0,Math.min(moves.length,position)); }
    catch(error) { invalid=true;$('cube-error').textContent=error.message; }
    render();save();
  }
  function play() {
    if(invalid||cursor>=moves.length)return;
    timer=setInterval(()=>{
      cursor++;if(cursor===moves.length){clearInterval(timer);timer=null;}
      render();save();
    },1000/Number($('cube-speed').value));render();
  }
  function newScramble() {
    scramble=scrambleCubeMoves(order===3?25:Math.min(100,order*10),Math.random,order);
    if(cubeIsSolved(cubeHistory(solvedCube(order),scramble).at(-1)))scramble.push('U');
    start='scrambled';prepare();
  }
  function applyDraft(value) {
    const valid=validateCubeDraft(value);
    // Validate and construct everything before replacing the current experiment.
    const parsedScramble=parseCubeMoves(valid.scramble,{order:valid.order}),compiled=compileCubeProgram(valid.moves,{order:valid.order}),parsedMoves=compiled.moves;
    const base=valid.start==='scrambled'?cubeHistory(solvedCube(valid.order),parsedScramble).at(-1):solvedCube(valid.order);
    const history=cubeHistory(base,parsedMoves);
    if(timer!==null)clearInterval(timer);timer=null;
    order=valid.order;program=compiled;start=valid.start;scramble=parsedScramble;moves=parsedMoves;frames=history;cursor=valid.cursor;invalid=false;buildNet();
    $('cube-moves').value=valid.moves;$('cube-numbers').checked=valid.showNumbers;$('cube-speed').value=String(valid.speed);$('cube-error').textContent='';
    render();save();
  }
  $('cube-moves').addEventListener('input',()=>prepare());
  $('cube-order').addEventListener('change',()=>{order=Number($('cube-order').value);scramble=[];start='solved';buildNet();prepare();});
  function rotateWhole(token){
    if(invalid)return;
    const position=cursor+1,prefix=moves.slice(0,cursor);
    $('cube-moves').value=[program.definitionsSource,prefix.concat(token).join(' ')].filter(Boolean).join('\n');prepare(position);
  }
  root.querySelectorAll('[data-cube-rotation]').forEach(button=>button.addEventListener('click',()=>rotateWhole(button.dataset.cubeRotation)));
  $('cube-insert-function').addEventListener('click',()=>{
    let name='转角',n=1;while(program.functions.includes(name))name=`转角${n++}`;
    $('cube-moves').value+=`\nfn ${name} { R U R' U' }\n@${name}`;prepare();
  });
  $('cube-previous').addEventListener('click',()=>{pause();if(cursor>0)cursor--;render();save();});
  $('cube-next-step').addEventListener('click',()=>{pause();if(cursor<moves.length)cursor++;render();save();});
  $('cube-restart').addEventListener('click',()=>{pause();cursor=0;render();save();});
  $('cube-play').addEventListener('click',play);$('cube-pause').addEventListener('click',pause);
  $('cube-slider').addEventListener('input',()=>{const position=Number($('cube-slider').value);pause();cursor=position;render();save();});
  $('cube-speed').addEventListener('change',()=>{const playing=timer!==null;pause();if(playing)play();save();});
  $('cube-numbers').addEventListener('change',()=>{render();save();});
  $('cube-start').addEventListener('change',()=>{start=$('cube-start').value;if(start==='scrambled'&&!scramble.length)newScramble();else prepare();});
  $('cube-scramble').addEventListener('click',newScramble);
  $('cube-solve-start').addEventListener('click',()=>{start='solved';prepare();});
  $('cube-replay-scramble').addEventListener('click',()=>{start='solved';$('cube-moves').value=scramble.join(' ');prepare();});
  $('cube-inverse-scramble').addEventListener('click',()=>{start='scrambled';$('cube-moves').value=inverseCubeMoves(scramble).join(' ');prepare();});
  $('cube-example').addEventListener('click',()=>{start='solved';$('cube-moves').value="R U R' U'";prepare();});
  $('cube-clear').addEventListener('click',()=>{$('cube-moves').value='';prepare();});
  $('cube-export').addEventListener('click',()=>{
    const value=validateCubeDraft(data()),url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
    const link=make('a');link.href=url;link.download='cube-net-lab.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $('cube-import').addEventListener('click',()=>$('cube-file').click());
  $('cube-file').addEventListener('change',async()=>{
    const file=$('cube-file').files[0];$('cube-file').value='';if(!file)return;
    try{if(file.size>200000)throw new Error('魔方实验文件不能超过 200 KB。');applyDraft(JSON.parse(await file.text()));}
    catch(error){$('cube-error').textContent=`导入失败：${error.message}`;}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  try{const saved=JSON.parse(localStorage.getItem(storage)||'null');if(saved)applyDraft(saved);else prepare();}
  catch{prepare();$('cube-save').textContent='旧实验无法读取，已从复原状态开始。';}
  function restoreDraft(value){const previous=challenge;challenge=true;try{try{applyDraft(value);}catch{applyDraft({...value,moves:'',cursor:0});$('cube-moves').value=value.moves;prepare();}}finally{challenge=previous;}save();}
  return {pause,rotate:rotateWhole,loadDraft:applyDraft,draft:data,setChallenge:value=>{challenge=value;},restoreDraft,snapshot:()=>({order,start,moves,cursor,program,state:frames[cursor],previous:frames[Math.max(0,cursor-1)],playing:timer!==null,invalid})};
}
