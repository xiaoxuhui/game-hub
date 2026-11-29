const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),{spawn}=require('node:child_process'),{chromium}=require('playwright');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'local-hub-browser-'));
async function free(start){for(let p=start;p<start+90;p++){const ok=await new Promise(r=>{const s=net.createServer();s.once('error',()=>r(false));s.listen(p,'127.0.0.1',()=>s.close(()=>r(true)))});if(ok)return p}throw Error('No free port')}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const main=await free(18000),port=await free(19000),second=await free(port+1),oldSha='a'.repeat(64),newSha='b'.repeat(64);
 const game={id:'demo',name:'Demo',version:'1',contentCode:1,port,entry:'index.html',archiveSha256:oldSha,files:['index.html','asset.js']};
 const manifest={schemaVersion:1,app:'game-hub-local-web',installationId:'fixture',sequences:{v1:'1',v2:'1'},games:[game]};
 fs.mkdirSync(path.join(root,'games/demo'),{recursive:true});fs.mkdirSync(path.join(root,'icons'));
 fs.writeFileSync(path.join(root,'index.html'),'<div id="count"></div><div id="status"></div><div id="lobby"><input id="search"><section id="games"></section><p id="empty" hidden></p></div><section id="player" hidden><button id="back"></button><b id="title"></b><a id="new-tab"></a><iframe id="frame"></iframe></section><script type="module" src="client.js"></script>');
 fs.copyFileSync('scripts/local-web/client.js',path.join(root,'client.js'));fs.writeFileSync(path.join(root,'style.css'),'');
 fs.writeFileSync(path.join(root,'games/demo/index.html'),'<h1>old page</h1><script src="asset.js"></script>');fs.writeFileSync(path.join(root,'games/demo/asset.js'),'window.loadedVersion="old"');fs.writeFileSync(path.join(root,'games.json'),JSON.stringify(manifest));
 const child=spawn(process.execPath,['scripts/local-web/server.mjs'],{env:{...process.env,GAME_HUB_LOCAL_ROOT:root,GAME_HUB_LOCAL_PORT:String(main)},stdio:['ignore','pipe','pipe']});let output='';child.stderr.on('data',b=>output+=b);let browser;
 try{
  for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${main}/hub-health.json`);if(r.ok)break}catch{}await delay(100)}
  browser=await chromium.launch({headless:true,...(process.platform==='win32'?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});const context=await browser.newContext(),oldPage=await context.newPage(),lobby=await context.newPage();
  await oldPage.goto(`http://127.0.0.1:${port}/index.html`);await oldPage.evaluate(()=>localStorage.setItem('important-save','preserved'));assert.equal(await oldPage.evaluate(()=>window.loadedVersion),'old');
  const versionDir=path.join(root,'games/demo/.versions',newSha);fs.mkdirSync(versionDir,{recursive:true});fs.writeFileSync(path.join(versionDir,'index.html'),'<h1>new page</h1><script src="/asset.js"></script>');fs.writeFileSync(path.join(versionDir,'asset.js'),'window.loadedVersion="new"');
  fs.mkdirSync(path.join(root,'games/added'),{recursive:true});fs.writeFileSync(path.join(root,'games/added/index.html'),'<h1>new game</h1>');
  manifest.games=[{...game,version:'2',contentCode:2,entry:`_versions/${newSha}/index.html`,archiveSha256:newSha,legacyFiles:game.files,versions:[{sha:newSha,files:game.files}]},{id:'added',name:'Added',version:'1',contentCode:1,port:second,entry:'index.html',archiveSha256:'c'.repeat(64),files:['index.html']}];
  fs.writeFileSync(path.join(root,'games.json.tmp'),JSON.stringify(manifest));fs.renameSync(path.join(root,'games.json.tmp'),path.join(root,'games.json'));await delay(2500);
  assert.equal(await oldPage.evaluate(()=>localStorage.getItem('important-save')),'preserved');assert.equal(await oldPage.evaluate(()=>window.loadedVersion),'old');
  assert.match(await(await fetch(`http://127.0.0.1:${port}/index.html`)).text(),/old page/);
  const newer=await context.newPage();await newer.goto(`http://127.0.0.1:${port}/_versions/${newSha}/index.html`);assert.equal(await newer.evaluate(()=>localStorage.getItem('important-save')),'preserved');assert.equal(await newer.evaluate(()=>window.loadedVersion),'new');
  await lobby.goto(`http://127.0.0.1:${main}/`);await lobby.getByRole('button',{name:'打开 Added'}).click();await lobby.frameLocator('#frame').getByText('new game').waitFor();
  console.log('PASS: old session and same-origin save survive a live update; a new game becomes playable');await context.close();
 }finally{if(browser)await browser.close();child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(root,{recursive:true,force:true});if(output.trim())console.log(output.trim())}
})().catch(e=>{console.error(e);process.exitCode=1});
