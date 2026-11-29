import http from 'node:http';
import {readFileSync,readFile,existsSync,realpathSync} from 'node:fs';
import {dirname,resolve,join,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateLocalManifest} from './core.mjs';

const root=resolve(process.env.GAME_HUB_LOCAL_ROOT||join(dirname(fileURLToPath(import.meta.url)),'../..'));
const host='127.0.0.1',mainPort=Number(process.env.GAME_HUB_LOCAL_PORT||18427),servers=new Map(),retryAfter=new Map();
let manifest=null,reconciling=false;
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8','.wasm':'application/wasm','.woff2':'font/woff2'};
function serve(res,base,path,method){
  try{
    const absolute=resolve(base,...path.split('/'));
    if(!absolute.startsWith(resolve(base)+sep) || realpathSync(absolute)!==absolute)throw Error('unsafe path');
    readFile(absolute,(error,data)=>{if(error){res.writeHead(404).end();return}res.writeHead(200,{'Content-Type':mime[extname(path).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});res.end(method==='HEAD'?undefined:data)});
  }catch{res.writeHead(404).end()}
}
function requestPath(req,port){
  if(req.method!=='GET'&&req.method!=='HEAD')return null;
  if(req.headers.host!==`${host}:${port}`)return null;
  try{let path=decodeURIComponent(new URL(req.url,`http://${host}:${port}`).pathname).replace(/^\/+/, '');if(!path||path.endsWith('/'))path+='index.html';if(path.includes('\\')||path.split('/').some(x=>!x||x==='.'||x==='..'))return null;return path}catch{return null}
}
function gameRequest(id,port,req,res){
  let path=requestPath(req,port);if(!path){res.writeHead(403).end();return}
  const game=manifest?.games.find(g=>g.id===id);if(!game){res.writeHead(404).end();return}
  const gameRoot=join(root,'games',id);let base=gameRoot,allowed=game.legacyFiles??game.files;
  const version=/^_versions\/([a-f0-9]{64})\/(.+)$/.exec(path);
  if(version){const info=game.versions?.find(v=>v.sha===version[1]);if(!info){res.writeHead(404).end();return}base=join(gameRoot,'.versions',info.sha);allowed=info.files;path=version[2]}
  // Root-relative assets from a versioned page follow its immutable version.
  else if(req.headers.referer){try{const ref=new URL(req.headers.referer);const match=/^\/_versions\/([a-f0-9]{64})\//.exec(ref.pathname);const info=ref.hostname===host&&Number(ref.port)===port&&match&&game.versions?.find(v=>v.sha===match[1]);if(info&&info.files.includes(path)){base=join(gameRoot,'.versions',info.sha);allowed=info.files}}catch{}}
  if(!allowed.includes(path)){res.writeHead(404).end();return}serve(res,base,path,req.method);
}
function mainRequest(req,res){
  const path=requestPath(req,mainPort);if(!path){res.writeHead(403).end();return}
  if(path==='games.json'){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:JSON.stringify(manifest));return}
  if(path==='hub-health.json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});res.end(JSON.stringify({app:'game-hub-local-web',installationId:manifest.installationId,serverVersion:2}));return}
  if(path==='sync-status.json'){const file=join(root,path);if(!existsSync(file)){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-cache'});res.end('{"state":"idle","message":"打开大厅时自动检查已发布资源"}');return}serve(res,root,path,req.method);return}
  const match=/^icons\/([a-z][a-z0-9-]{0,31})\.png$/.exec(path);
  if(match){const game=manifest.games.find(g=>g.id===match[1]);if(!game){res.writeHead(404).end();return}const version=game.versions?.find(v=>v.sha===game.archiveSha256);const icon=version&&version.files.includes('hub-icon.png')?join(root,'games',game.id,'.versions',version.sha,'hub-icon.png'):join(root,'icons',game.id+'.png');if(!existsSync(icon)){res.writeHead(404).end();return}serve(res,dirname(icon),icon.split(/[\\/]/).pop(),req.method);return}
  if(!['index.html','client.js','style.css'].includes(path)){res.writeHead(404).end();return}serve(res,root,path,req.method);
}
function listen(server,port){return new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,host,()=>{server.removeListener('error',fail);ok()})})}
async function reconcile(){
  if(reconciling)return;reconciling=true;
  try{
    const next=validateLocalManifest(JSON.parse(readFileSync(join(root,'games.json'),'utf8'))),previous=new Map((manifest?.games||[]).map(g=>[g.id,g]));
    if(manifest&&next.installationId!==manifest.installationId)throw Error('安装身份发生变化');
    const accepted=[];
    for(const game of next.games){
      const old=previous.get(game.id);if(old&&old.port!==game.port){console.error(`拒绝修改已有端口 ${game.id}`);accepted.push(old);continue}
      if(!servers.has(game.id)){
        if((retryAfter.get(game.id)||0)>Date.now()){if(old)accepted.push(old);continue}
        const server=http.createServer((req,res)=>gameRequest(game.id,game.port,req,res));
        try{await listen(server,game.port);servers.set(game.id,server);retryAfter.delete(game.id)}catch(error){retryAfter.set(game.id,Date.now()+30000);console.error(`跳过 ${game.id}：端口 ${game.port} 不可用：${error.message}`);if(old)accepted.push(old);continue}
      }
      accepted.push(game);
    }
    // A removed listing never stops an existing server or discards an old session.
    for(const old of previous.values())if(!accepted.some(g=>g.id===old.id))accepted.push(old);
    manifest={...next,games:accepted};
  }catch(error){console.error(`清单更新未应用：${error.message}`)}finally{reconciling=false}
}
await reconcile();if(!manifest)throw Error('无法读取本地清单');
await listen(http.createServer(mainRequest),mainPort);
setInterval(reconcile,1500).unref();
console.log(`游戏大厅 http://${host}:${mainPort}/ · ${manifest.games.length} 款游戏`);
