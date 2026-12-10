import { CUBE_FACES,CUBE_COLORS,cubeIsSolved } from './cube.js?v=20261211-observe';

export function mountObservation(root,getState,actions) {
  const make=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
  root.innerHTML='<div class="obs-heading"><div><p class="eyebrow">观察模式</p><h2 id="obs-title"></h2><p id="obs-subtitle"></p></div><button id="obs-close" type="button">返回编辑</button></div><div class="obs-toolbar"><button id="obs-run" class="primary" type="button">运行</button><button id="obs-pause" type="button">暂停</button><button id="obs-previous" type="button">上一步</button><button id="obs-step" type="button">单步</button><button id="obs-logical" type="button" hidden>源步骤</button><button id="obs-reset" type="button">回到开局</button><span id="obs-progress"></span></div><p id="obs-error" role="alert"></p><div id="obs-content"></div>';
  const $=id=>root.querySelector(`#${id}`);
  for(const [id,action] of Object.entries({'obs-close':'close','obs-run':'run','obs-pause':'pause','obs-step':'step','obs-previous':'previous','obs-reset':'reset','obs-logical':'logical'}))$(id).addEventListener('click',()=>actions[action]());
  let kind='',follow=true,camX=0,camY=0,drag=null,cubeSize=0,cubeTiles=[];
  function card(title,id,className=''){
    const panel=make('section',undefined,`obs-card ${className}`);panel.append(make('h3',title));
    const body=make('div');body.id=id;panel.append(body);return panel;
  }
  function code(machine){
    const node=make('div',undefined,'obs-code');
    if(!machine){node.textContent='请返回编辑器填写有效程序。';return node;}
    const pc=machine.pc,ops=machine.program.ops,from=Math.max(0,pc-30),to=Math.min(ops.length,pc+50);
    if(machine.language==='tm')node.textContent=ops[pc]||'机器已停止，没有下一条规则。';
    else for(let i=from;i<to;i++)node.append(make(i===pc?'mark':'span',ops[i]));
    return node;
  }
  function tape(machine,count=17){
    const node=make('div',undefined,'obs-tape');
    const pointer=machine?.pointer??0,half=Math.floor(count/2),edge=Number.MAX_SAFE_INTEGER-half,center=Math.max(-edge,Math.min(edge,pointer));
    for(let i=0;i<count;i++){
      const x=center+i-half,cell=make('div',undefined,`obs-cell${x===pointer?' current':''}`);
      cell.append(make('strong',String(machine?machine.display(machine.read(x)):0)),make('small',String(x)));node.append(cell);
    }
    return node;
  }
  function instructionContext(machine){
    const chain=[];for(let c=machine?.program.contexts[machine.pc];c;c=c.parent)chain.unshift(c.name);
    return chain.length?`主程序 → ${chain.join(' → ')}`:'主程序';
  }
  function changeKind(next){
    kind=next;follow=true;cubeSize=0;cubeTiles=[];root.dataset.kind=kind;
    const content=$('obs-content');content.className=`obs-layout obs-layout-${kind}`;content.replaceChildren();
    if(kind==='bf')content.append(card('线性纸带','obs-bf-tape','obs-wide'),card('当前指令与函数','obs-bf-code'),card('输出与输入队列','obs-bf-output'));
    if(kind==='pdouble')content.append(card('符号改写与移动','obs-p-action'),card('字母表中的当前位置','obs-p-wheel'),card('P′′ 纸带','obs-p-tape','obs-wide'),card('循环与函数','obs-p-code','obs-wide'));
    if(kind==='bf2d'){
      content.append(card('四向网格','obs-plane-wrap'),card('坐标与执行','obs-plane-info'));
      const tools=make('div',undefined,'obs-plane-tools');
      const following=make('button','跟随读写头');following.type='button';following.id='obs-plane-follow';following.addEventListener('click',()=>{follow=!follow;render();});tools.append(following,make('span','拖动或按四个方向键平移，只改变观察位置。'));
      const plane=make('div',undefined,'obs-plane');plane.id='obs-plane';plane.tabIndex=0;plane.setAttribute('aria-label','二维网格观察窗，可拖动或按方向键平移');
      $('obs-plane-wrap').append(tools,plane);
      plane.addEventListener('keydown',event=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];if(!d)return;event.preventDefault();follow=false;camX+=d[0];camY+=d[1];render();});
      plane.addEventListener('pointerdown',event=>{if(!event.isPrimary||event.button!==0)return;const cell=plane.firstElementChild;if(!cell)return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,camX,camY,pitch:cell.getBoundingClientRect().width+4,row:cell.getBoundingClientRect().height+4};plane.setPointerCapture(event.pointerId);});
      plane.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.id)return;if(Math.abs(event.clientX-drag.x)+Math.abs(event.clientY-drag.y)<4)return;follow=false;camX=drag.camX-Math.round((event.clientX-drag.x)/drag.pitch);camY=drag.camY-Math.round((event.clientY-drag.y)/drag.row);render();});
      for(const event of ['pointerup','pointercancel','lostpointercapture'])plane.addEventListener(event,()=>{drag=null;});
    }
    if(kind==='tm')content.append(card('当前状态附近的转移','obs-tm-graph'),card('下一条转移规则','obs-tm-rule'),card('图灵机纸带','obs-tm-tape','obs-wide'));
    if(kind==='cube'){
      content.append(card('高阶魔方 · 六面观察','obs-cube-wrap'),card('步骤、函数与整体转动','obs-cube-info'));
      const net=make('div',undefined,'cube-net');net.id='obs-cube-net';net.setAttribute('aria-label','六面展开图，高阶时可左右滑动');$('obs-cube-wrap').append(net,make('p','高阶展开图较宽时，可左右滑动查看六个面。','obs-note'));
      const buttons=make('div',undefined,'cube-actions');
      for(const [token,label] of [['x','上翻'],["x'",'下翻'],['y','左转'],["y'",'右转'],['z','顺时针'],["z'",'逆时针']]){
        const button=make('button',`${label} ${token}`);button.type='button';button.dataset.obsRotation=token;button.addEventListener('click',()=>actions.rotate(token));buttons.append(button);
      }
      const info=make('div');info.id='obs-cube-text';$('obs-cube-info').append(info,buttons,make('p','整体转动从当前步骤继续，替换后续未执行步骤；函数定义保留。','obs-note'));
    }
  }
  function renderTm(machine){
    const graph=$('obs-tm-graph');graph.replaceChildren();
    if(!machine)return;
    const p=machine.program,current=machine.tmState,next=p.rules[machine.pc];
    const take=(iterable,n)=>{const result=[];for(const value of iterable){result.push(value);if(result.length===n)break;}return result;};
    const names=[...new Set([current,...take(p.transitions.get(current)?.values()??[],7).map(i=>p.rules[i].nextState),...(next?[next.nextState]:[])])].slice(0,9);
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 660 360');svg.setAttribute('role','img');svg.setAttribute('aria-label',`当前状态 ${current} 的转移图`);
    const points=new Map(names.map((name,i)=>[name,names.length===1?[330,180]:[330+230*Math.cos(2*Math.PI*i/names.length),180+120*Math.sin(2*Math.PI*i/names.length)]]));
    function shape(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e;}
    const defs=shape('defs',{}),marker=document.createElementNS(ns,'marker');for(const [k,v]of Object.entries({id:'obs-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto-start-reverse'}))marker.setAttribute(k,v);const arrow=document.createElementNS(ns,'path');arrow.setAttribute('d','M 0 0 L 10 5 L 0 10 z');arrow.setAttribute('fill','#7691bc');marker.append(arrow);defs.append(marker);
    for(const from of names){const entries=take(p.transitions.get(from)??[],8);if(from===current&&next&&!entries.some(([,i])=>i===machine.pc))entries.push([machine.value,machine.pc]);for(const [read,index]of entries){
      const rule=p.rules[index];if(!points.has(rule.nextState))continue;const [x,y]=points.get(from),[tx,ty]=points.get(rule.nextState);
      const active=from===current&&index===machine.pc,stroke=active?'#4361d7':'#a7b5cc';
      if(from===rule.nextState)shape('path',{d:`M ${x-20} ${y-22} C ${x-100} ${y-110},${x+100} ${y-110},${x+20} ${y-22}`,fill:'none',stroke,'stroke-width':active?3:1.5,'marker-end':'url(#obs-arrow)'});
      else{const dx=tx-x,dy=ty-y,len=Math.hypot(dx,dy);shape('line',{x1:x+dx/len*38,y1:y+dy/len*30,x2:tx-dx/len*42,y2:ty-dy/len*30,stroke,'stroke-width':active?3:1.5,'marker-end':'url(#obs-arrow)'});}
      if(active)shape('text',{x:(x+tx)/2,y:(y+ty)/2-38,'text-anchor':'middle',class:'obs-edge-label'},`${read} / ${rule.write} ${rule.direction}`);
    }}
    for(const name of names){const [x,y]=points.get(name);shape('ellipse',{cx:x,cy:y,rx:44,ry:27,fill:name===current?'#e8edff':'#f8faff',stroke:name===current?'#4361d7':'#a9b8d1','stroke-width':2});const label=shape('text',{x,y:y+5,'text-anchor':'middle',class:'obs-state-label'},name.length>12?name.slice(0,11)+'…':name);const title=document.createElementNS(ns,'title');title.textContent=name;label.append(title);}
    graph.append(svg);
    const rule=$('obs-tm-rule');rule.replaceChildren(make('p',`当前状态：${current}`,'obs-big'),make('p',`读入：${machine.value}`),code(machine),make('p',next?`写入 ${next.write}，${{L:'左移',R:'右移',N:'原地'}[next.direction]}，进入 ${next.nextState}`:`停止：${machine.error||machine.tmStop}`,'obs-note'));
  }
  function renderCube(cube){
    if(!cube)return;
    const {order,state,previous,cursor,moves,program}=cube,net=$('obs-cube-net');
    if(cubeSize!==order){cubeSize=order;cubeTiles=[];net.replaceChildren();net.style.setProperty('--cube-order',order);net.classList.toggle('dense-cube',order>=7);
      for(const [f,face]of CUBE_FACES.entries()){
        const section=make('section',undefined,`cube-face cube-face-${face}`);section.append(make('h3',face));const grid=make('div',undefined,'cube-face-grid');
        for(let i=0;i<order*order;i++){const tile=make('div',undefined,'cube-sticker');tile.dataset.face=face;tile.dataset.cell=i;grid.append(tile);cubeTiles.push({tile,index:f*order*order+i});}section.append(grid);net.append(section);
      }
    }
    for(const {tile,index}of cubeTiles){const color=CUBE_COLORS[state[index]];tile.textContent=color.id;tile.style.background=color.color;tile.style.color=color.ink;tile.dataset.color=color.id;tile.classList.toggle('changed',cursor>0&&state[index]!==previous[index]);tile.setAttribute('aria-label',`${color.id} ${color.name}`);}
    $('obs-cube-text').replaceChildren(make('p',`${order} 阶 · ${cubeIsSolved(state)?'已复原':'未复原'}`,'obs-big'),make('p',`步骤 ${cursor} / ${moves.length}`),make('p',`函数：${program.contexts[Math.max(0,cursor-1)]||'主程序'}`),make('p',`下一步：${moves[cursor]||'无'}`),make('pre',moves.slice(Math.max(0,cursor-4),cursor+8).join(' '),'obs-code'));
    root.querySelectorAll('[data-obs-rotation]').forEach(button=>button.disabled=cube.invalid);
  }
  function render(){
    if(root.hidden)return;
    const model=getState(),next=model.cubeMode?'cube':model.language;if(next!==kind)changeKind(next);
    const m=model.machine,cube=model.cube;
    const names={bf:'BF · 线性纸带',bf2d:'BF 2D · 四向网格',pdouble:'P′′ · 符号改写',tm:'TM · 状态转移',cube:'高阶魔方 · 转动与函数'};
    $('obs-title').textContent=names[kind];$('obs-subtitle').textContent={bf:'同时观察指针、单元值与输出。',bf2d:'在二维坐标中跟踪读写头，拖动网格可查看其他位置。',pdouble:'观察 λ 的改写加左移，以及 R 的纯右移。',tm:'状态图、匹配规则与纸带同步变化。',cube:'按真实转动步骤观察任意面、函数与整体朝向。'}[kind];
    const isCube=kind==='cube',done=isCube?cube?.cursor>=cube?.moves.length:m?.done;
    $('obs-run').disabled=isCube?!cube||cube.invalid||cube.playing||done:!m||m.done||m.error||model.running;
    $('obs-pause').disabled=isCube?!cube?.playing:!model.running;
    $('obs-step').disabled=isCube?!cube||cube.invalid||done:!m||m.done||m.error||model.running;
    $('obs-previous').hidden=!isCube;$('obs-previous').disabled=!cube||cube.cursor===0||cube.invalid;
    $('obs-logical').hidden=isCube||!model.logical;
    $('obs-logical').disabled=!m||m.done||m.error||model.running;
    $('obs-progress').textContent=isCube?`${cube?.cursor??0} / ${cube?.moves.length??0} 步`:`已执行 ${(m?.steps??0).toLocaleString()} 步 · ${m?.cells.size??0} 个已记录单元`;
    $('obs-error').textContent=isCube?cube?.invalid?'输入有误，请返回编辑器修正。':'':m?.error||model.syntaxError||'';
    if(isCube){renderCube(cube);return;}
    if(kind==='bf'){
      $('obs-bf-tape').replaceChildren(tape(m));$('obs-bf-code').replaceChildren(code(m),make('p',instructionContext(m),'obs-note'));
      $('obs-bf-output').replaceChildren(make('pre',new TextDecoder().decode(Uint8Array.from(m?.output??[]))||'（还没有输出）','obs-output'),make('p',`十进制：${m?.numericOutput.join(' ')||'（空）'}`),make('p',`输入：已读 ${m?.inputAt??0} / ${m?.input.length??0}`,'obs-note'));
    }
    if(kind==='pdouble'){
      const op=m?.program.ops[m.pc]??'结束',value=m?.value??0,mod=m?.modulus??2;
      $('obs-p-action').replaceChildren(make('div',op,'obs-op'),make('p',op==='λ'?`${value} → ${(value+1)%mod}，然后左移一格`:op==='R'?'保持格值，右移一格':op==='('?`当前格 ${value===0?'为空白，跳过循环':'非空白，进入循环'}`:op===')'?`当前格 ${value===0?'为空白，退出循环':'非空白，重复循环'}`:op===','?'把下一个输入值写入当前格':'程序已结束','obs-big'));
      const wheel=make('div',undefined,'obs-wheel');for(let i=-2;i<=2;i++){const slot=make('span',String((value+i+mod)%mod),i===0?'active':'');wheel.append(slot);}$('obs-p-wheel').replaceChildren(wheel,make('p',`字母表大小 ${mod}；当前格 ${value}。0 是空白。`,'obs-note'));
      $('obs-p-tape').replaceChildren(tape(m,13));$('obs-p-code').replaceChildren(code(m),make('p',instructionContext(m),'obs-note'));
    }
    if(kind==='bf2d'){
      if(follow){camX=m?.pointer??0;camY=m?.pointerY??0;}
      const limit=Number.MAX_SAFE_INTEGER-8;camX=Math.max(-limit,Math.min(limit,camX));camY=Math.max(-limit,Math.min(limit,camY));
      const columns=matchMedia('(max-width:650px)').matches?7:13,rows=9,plane=$('obs-plane'),cells=[];
      plane.style.gridTemplateColumns=`repeat(${columns},minmax(0,1fr))`;plane.dataset.centerX=camX;plane.dataset.centerY=camY;
      for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
        const x=camX+col-Math.floor(columns/2),y=camY+row-4,current=x===(m?.pointer??0)&&y===(m?.pointerY??0);
        const cell=make('div',undefined,`obs-cell${current?' current':''}`);cell.dataset.x=x;cell.dataset.y=y;
        cell.append(make('strong',String(m?m.display(m.read(x,y)):0)),make('small',`${x},${y}`));cells.push(cell);
      }
      plane.replaceChildren(...cells);$('obs-plane-follow').setAttribute('aria-pressed',String(follow));
      $('obs-plane-info').replaceChildren(make('p',`读写头 (${m?.pointer??0},${m?.pointerY??0})`,'obs-big'),make('p',`当前值 ${m?m.display(m.value):0}`),code(m),make('p',instructionContext(m),'obs-note'),make('pre',`输出：${m?.numericOutput.join(' ')||'（空）'}`,'obs-output'));
    }
    if(kind==='tm'){renderTm(m);$('obs-tm-tape').replaceChildren(tape(m,13));}
  }
  return {render};
}
