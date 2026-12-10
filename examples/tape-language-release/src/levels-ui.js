import { LEVELS,LEVEL_KINDS,getLevel,judgeLevel } from './levels.js?v=20261211-levels';

export function mountLevels(root,banner,actions){
 const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const storage='tape-language-lab.levels.v1';
 let active=null,backup=null,catalog=false,filter=actions.kind(),loading=false,controller=null,run=0,testingSource='';
 let progress={},drafts={},savedSession=null;
 try{const saved=JSON.parse(localStorage.getItem(storage)||'null');if(saved?.version===1){progress=Object.fromEntries(Object.entries(saved.progress??{}).filter(([id,value])=>getLevel(id)&&value?.passed===true));drafts=Object.fromEntries(Object.entries(saved.drafts??{}).filter(([id,value])=>getLevel(id)&&typeof value==='string'&&value.length<=1000000));savedSession=saved.session;}}catch{}
 root.innerHTML='<div class="level-heading"><div><p class="eyebrow">关卡模式</p><h2>把指令变成一次次通关</h2><p id="level-total"></p></div><button id="level-close" type="button">返回实验</button></div><div id="level-filters" class="level-filters"></div><div id="level-cards" class="level-cards"></div>';
 banner.innerHTML='<div class="level-task-heading"><div><span id="level-badge"></span><h2 id="level-title"></h2></div><button id="level-exit" type="button">返回自由实验</button></div><p id="level-goal"></p><p id="level-fixed" class="level-note"></p><div class="level-task-actions"><button id="level-check" class="primary" type="button">运行并判定</button><button id="level-stop" type="button" hidden>停止判定</button><button id="level-retry" type="button">重新开始本关</button><button id="level-hint" type="button">提示</button><button id="level-next" type="button" hidden>下一关</button></div><p id="level-hint-text" hidden></p><p id="level-verdict" role="status"></p><div id="level-checks"></div>';
 const $=id=>root.querySelector(`#${id}`)||banner.querySelector(`#${id}`);
 function save(){try{localStorage.setItem(storage,JSON.stringify({version:1,progress,drafts,session:active?{id:active.id,backup}:null}));}catch{$('level-fixed').textContent+=' 本机保存不可用，关闭页面可能丢失进度。';}}
 function unlocked(item){const siblings=LEVELS.filter(l=>l.kind===item.kind),index=siblings.indexOf(item);return index===0||!!progress[siblings[index-1].id];}
 function nextLevel(){if(!active)return null;const siblings=LEVELS.filter(l=>l.kind===active.kind);return siblings[siblings.indexOf(active)+1];}
 function render(){
  const passed=Object.keys(progress).length;$('level-total').textContent=`五种实验，15 个关卡 · 已通关 ${passed} / 15。每种实验从第 1 关开始，通关后解锁下一关。`;
  $('level-filters').replaceChildren(...Object.entries({all:'全部',...LEVEL_KINDS}).map(([kind,label])=>{const b=make('button',label);b.type='button';b.setAttribute('aria-pressed',String(filter===kind));b.addEventListener('click',()=>{filter=kind;render();});return b;}));
  $('level-cards').replaceChildren(...LEVELS.filter(item=>filter==='all'||item.kind===filter).map(item=>{
   const card=make('article',undefined,'level-card'),siblings=LEVELS.filter(l=>l.kind===item.kind),passed=!!progress[item.id],open=unlocked(item);
   card.dataset.level=item.id;card.classList.toggle('passed',passed);card.classList.toggle('locked',!open);
   card.append(make('p',`${LEVEL_KINDS[item.kind]} · 第 ${siblings.indexOf(item)+1} 关`,'level-card-kind'),make('h3',item.title),make('p',item.goal));
   const status=make('span',passed?'已通关':open?'可挑战':'上一关通关后解锁','level-card-status'),button=make('button',active?.id===item.id?'继续本关':passed?'再次挑战':'开始挑战');button.type='button';button.disabled=!open;button.dataset.startLevel=item.id;button.addEventListener('click',()=>openLevel(item));card.append(status,button);return card;
  }));
  banner.hidden=!active;
  if(active){const siblings=LEVELS.filter(l=>l.kind===active.kind);$('level-badge').textContent=`${LEVEL_KINDS[active.kind]} · 第 ${siblings.indexOf(active)+1} / 3 关`;$('level-title').textContent=active.title;$('level-goal').textContent=active.goal;$('level-fixed').textContent=`开局、位宽与输入由本关规定。判定会从开局重新运行，共 ${active.cases.length} 组测试；画面显示第 1 组的实际结果。`;$('level-hint-text').textContent=active.hint;$('level-next').hidden=!progress[active.id]||!nextLevel();}
  $('level-check').disabled=!!controller;$('level-stop').hidden=!controller;$('level-retry').disabled=!!controller;
  actions.onCatalog(catalog);actions.onActive(active);
 }
 function showCatalog(){actions.pause();catalog=true;filter=active?.kind||actions.kind();render();}
 function closeCatalog(){catalog=false;render();}
 function captureDraft(){if(!active||loading)return;const source=actions.source(),changed=drafts[active.id]!==source;drafts[active.id]=source;if(controller&&source!==testingSource){controller.abort();run++;controller=null;delete $('level-verdict').dataset.passed;$('level-verdict').textContent='程序已修改，判定已取消，请重新运行。';render();}else if(!controller&&changed){delete $('level-verdict').dataset.passed;$('level-checks').replaceChildren();$('level-verdict').textContent='关卡草稿已更新，点击“运行并判定”检查。';}if(changed)save();}
 function exit(){
  if(!active){catalog=false;render();return;}
  captureDraft();controller?.abort();controller=null;run++;const previous=backup;active=null;backup=null;catalog=false;
  actions.onActive(null);loading=true;actions.restore(previous);loading=false;render();save();
 }
 function openLevel(item,session){
  if(!unlocked(item))return;
  if(active?.id===item.id){catalog=false;render();return;}
  if(active)exit();
  backup=session?.backup||actions.backup();active=item;catalog=false;controller=null;run++;loading=true;
  actions.onActive(item);actions.start(item,drafts[item.id]??'');loading=false;
  delete $('level-verdict').dataset.passed;$('level-verdict').textContent='完成任务后点击“运行并判定”，也可以进入观察模式单步查看。';$('level-checks').replaceChildren();$('level-hint-text').hidden=true;render();save();
 }
 async function check(){
  if(!active||controller)return;
  actions.pause();captureDraft();const item=active,source=actions.source(),token=++run;
  controller=new AbortController();testingSource=source;render();delete $('level-verdict').dataset.passed;$('level-verdict').textContent='正在从本关开局实际运行…';$('level-checks').replaceChildren();
  const result=await judgeLevel(item.id,source,{signal:controller.signal,onCase:(index,total)=>{if(token===run)$('level-verdict').textContent=`已检查 ${index} / ${total} 组。`;}});
  if(token!==run||active?.id!==item.id)return;
  controller=null;
  if(result.status==='cancelled'){$('level-verdict').textContent='判定已停止，没有记录通关。';render();return;}
  loading=true;actions.result(result,item,source);loading=false;
  if(result.status==='passed')progress[item.id]={passed:true,steps:result.totalSteps,at:new Date().toISOString()};
  $('level-verdict').textContent=result.status==='passed'?`通关！${result.checks.length} 组实际运行均达到目标。`:'尚未通关，请查看各组结果后修改程序。';
  $('level-verdict').dataset.passed=String(result.status==='passed');
  $('level-checks').replaceChildren(...result.checks.map((test,i)=>{const row=make('div',undefined,`level-check ${test.passed?'passed':'failed'}`);row.append(make('strong',`第 ${i+1} 组：${test.passed?'通过':'未通过'} · ${test.steps.toLocaleString()} 步`));for(const message of test.failures)row.append(make('p',message));return row;}));render();save();
 }
 $('level-close').addEventListener('click',closeCatalog);$('level-exit').addEventListener('click',exit);$('level-check').addEventListener('click',check);
 $('level-stop').addEventListener('click',()=>controller?.abort());
 $('level-hint').addEventListener('click',()=>{$('level-hint-text').hidden=!$('level-hint-text').hidden;});
 $('level-next').addEventListener('click',()=>{const item=nextLevel();if(item)openLevel(item);});
 $('level-retry').addEventListener('click',()=>{if(!active)return;loading=true;actions.start(active,'');drafts[active.id]='';loading=false;$('level-checks').replaceChildren();$('level-verdict').textContent='本关已回到开局，通关记录保留。';save();});
 render();
 return {showCatalog,closeCatalog,captureDraft,exit,check,beforeModeSwitch(kind){if(active&&active.kind!==kind)exit();if(catalog)closeCatalog();},restoreSession(preferredKind){const item=getLevel(savedSession?.id);if(item&&unlocked(item)){if(preferredKind&&preferredKind!==item.kind){savedSession=null;save();}else openLevel(item,savedSession);}},active:()=>active};
}
