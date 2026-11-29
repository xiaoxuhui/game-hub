import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {join,resolve,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPublicKey,randomUUID} from 'node:crypto';
import net from 'node:net';
import {captureReleaseSnapshot,validateReleaseSnapshot} from '../resource-catalog.mjs';
import {LIMITS,sha256,verifyEnvelope,validateCatalog} from '../resource-protocol.mjs';
import {validateDynamicCatalog} from '../dynamic-protocol.mjs';
import {chooseChanges,nextManifestGame,validateLocalManifest,verifyArchive} from './core.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const localKey=join(here,'../resource_public_key.der'),localSources=join(here,'../sources.lock.json');
const key=createPublicKey({key:readFileSync(existsSync(localKey)?localKey:join(here,'../../android/app/src/main/res/raw/resource_public_key.der')),format:'der',type:'spki'});
const sources=JSON.parse(readFileSync(existsSync(localSources)?localSources:join(here,'../../sources.lock.json'),'utf8')).sources;
const names=Object.fromEntries(sources.map(s=>[s.id,s.displayName]));

async function download(asset,tag,limit){
  if(!Number.isSafeInteger(asset.id)||asset.id<1||asset.state!=='uploaded'||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>limit||!/^sha256:[a-f0-9]{64}$/.test(asset.digest||''))throw Error('发布资产身份或大小无效');
  const url=new URL(asset.browser_download_url);
  if(url.origin!=='https://github.com'||url.pathname!==`/xiaoxuhui/game-hub/releases/download/${tag}/${asset.name}`||url.username||url.password)throw Error('发布资产地址无效');
  url.searchParams.set('verified_asset_id',String(asset.id));
  const response=await fetch(url,{headers:{'User-Agent':'game-hub-local-sync','Cache-Control':'no-cache'},signal:AbortSignal.timeout(90000)});
  if(!response.ok)throw Error(`下载失败 HTTP ${response.status}`);
  const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>limit||size>asset.size)throw Error('下载超过声明大小');chunks.push(Buffer.from(chunk))}
  const bytes=Buffer.concat(chunks);if(bytes.length!==asset.size||`sha256:${sha256(bytes)}`!==asset.digest)throw Error('发布资产摘要不符');return bytes;
}
async function channel(tag,catalogName,dynamic){
  const snapshot=await captureReleaseSnapshot(fetch,tag),assets=snapshot.assetPages.flatMap(page=>page.assets);
  const selected=assets.filter(a=>a.name===catalogName);if(selected.length!==1)throw Error(`${tag}: 签名目录不唯一`);
  const bytes=await download(selected[0],tag,LIMITS.envelope),verified=verifyEnvelope(bytes,key,'resources-20261008');
  if(dynamic)validateDynamicCatalog(verified.catalog);else validateCatalog(verified.catalog,sources);
  validateReleaseSnapshot(verified.catalog,snapshot,tag);
  return {catalog:verified.catalog,bytes,assets,tag};
}
function atomicWrite(path,data){const tmp=path+'.pending-'+randomUUID();writeFileSync(tmp,data,{flag:'wx'});try{renameSync(tmp,path)}catch(error){try{rmSync(tmp)}catch{}throw error}}
function assertOrdinary(path){const p=resolve(path);if(realpathSync(p)!==p||lstatSync(p).isSymbolicLink())throw Error(`目录不是普通路径：${p}`)}
async function freePort(port){return await new Promise(ok=>{const server=net.createServer();server.once('error',()=>ok(false));server.listen(port,'127.0.0.1',()=>server.close(()=>ok(true)))})}
function gameAsset(info,game){const found=info.assets.filter(a=>a.id===game.assetId);if(found.length!==1)throw Error(`${game.id}: 缺少资源资产`);return found[0]}

export async function applyCatalogs(root,manifest,channels,{getArchive=download,isFree=freePort,notify=console.log}={}){
  root=resolve(root);assertOrdinary(root);validateLocalManifest(manifest);
  const changes=chooseChanges(manifest,channels.map(c=>c.catalog)),used=new Set(manifest.games.map(g=>g.port)),result={added:[],updated:[],failed:[]};
  const stageRoot=join(root,'.sync-staging');mkdirSync(stageRoot,{recursive:true});assertOrdinary(stageRoot);
  for(const {game,existing,channel:channelName} of changes){
    let staging=null;
    try{
      const info=channels.find(c=>c.catalog.channel===channelName);let port=existing?.port;
      if(!port){for(let p=18500;p<=19499;p++)if(!used.has(p)&&await isFree(p)){port=p;break}if(!port)throw Error('没有可用的游戏端口');used.add(port)}
      const archive=await getArchive(gameAsset(info,game),info.tag,LIMITS.archive),entries=verifyArchive(game,archive);
      const gamesRoot=join(root,'games');assertOrdinary(gamesRoot);const gameDir=join(gamesRoot,game.id);mkdirSync(gameDir,{recursive:true});assertOrdinary(gameDir);
      const versions=join(gameDir,'.versions');mkdirSync(versions,{recursive:true});assertOrdinary(versions);
      const target=join(versions,game.archiveSha256);
      if(existsSync(target)){
        assertOrdinary(target);
        for(const entry of entries){const file=join(target,...entry.path.split('/'));if(realpathSync(file)!==file||sha256(readFileSync(file))!==sha256(entry.data))throw Error('已存在版本的内容不符')}
      }else{
        staging=join(stageRoot,randomUUID());mkdirSync(staging);assertOrdinary(staging);
        for(const entry of entries){const file=join(staging,...entry.path.split('/'));if(!file.startsWith(staging+sep))throw Error('文件路径越界');mkdirSync(dirname(file),{recursive:true});assertOrdinary(dirname(file));writeFileSync(file,entry.data,{flag:'wx'})}
        renameSync(staging,target);staging=null;
      }
      const next=nextManifestGame(existing,game,port,names[game.id]);
      if(existing)manifest.games[manifest.games.findIndex(g=>g.id===game.id)]=next;else manifest.games.push(next);
      (existing?result.updated:result.added).push(game.id);notify(`${existing?'更新':'新增'} ${game.id} #${game.contentCode}`);
    }catch(error){result.failed.push({id:game.id,error:String(error.message||error)});notify(`跳过 ${game.id}：${error.message||error}`)}
    finally{if(staging&&staging.startsWith(stageRoot+sep)&&existsSync(staging))rmSync(staging,{recursive:true,force:true})}
  }
  manifest.games.sort((a,b)=>a.id.localeCompare(b.id));
  manifest.sequences??={};
  for(const info of channels){const part=info.catalog.channel==='game-hub-resources-v1'?'v1':'v2';manifest.sequences[part]=info.catalog.catalogSequence;manifest.catalogDigests??={};manifest.catalogDigests[part]=sha256(info.bytes)}
  validateLocalManifest(manifest);atomicWrite(join(root,'games.json'),JSON.stringify(manifest,null,2)+'\n');
  return result;
}

async function run(root){
  root=resolve(root);assertOrdinary(root);
  atomicWrite(join(root,'sync-status.json'),JSON.stringify({state:'running',message:'正在检查已发布的游戏资源',time:new Date().toISOString()}));
  const manifest=validateLocalManifest(JSON.parse(readFileSync(join(root,'games.json'),'utf8')));
  const channels=[];
  for(const [tag,name,dynamic] of [['game-resources-v1','catalog.signed.json',false],['game-resources-v2','catalog-expanded.signed.json',true]]){
    try{channels.push(await channel(tag,name,dynamic))}catch(error){console.error(`暂时跳过 ${tag}：${error.message||error}`);process.exitCode=1}
  }
  if(!channels.length)throw Error('所有资源目录均不可用，保留原有游戏');
  for(const info of channels){
    const part=info.catalog.channel==='game-hub-resources-v1'?'v1':'v2',previous=String(manifest.sequences?.[part]||'0');
    if(BigInt(info.catalog.catalogSequence)<BigInt(previous))throw Error(`${part}: 拒绝目录回退`);
    let oldHash=manifest.catalogDigests?.[part];
    if(!oldHash){const oldPath=join(root,'catalogs',part+'.signed.json');if(existsSync(oldPath)){const bytes=readFileSync(oldPath);const old=verifyEnvelope(bytes,key,'resources-20261008').catalog;if(String(old.catalogSequence)===previous)oldHash=sha256(bytes)}}
    if(BigInt(info.catalog.catalogSequence)===BigInt(previous)&&oldHash&&oldHash!==sha256(info.bytes))throw Error(`${part}: 同一目录序号内容冲突`);
  }
  const result=await applyCatalogs(root,manifest,channels);
  console.log(`同步完成：新增 ${result.added.length}，更新 ${result.updated.length}，失败 ${result.failed.length}`);
  const partial=result.failed.length>0||process.exitCode===1;
  atomicWrite(join(root,'sync-status.json'),JSON.stringify({state:partial?'partial':'success',message:`同步完成：新增 ${result.added.length}，更新 ${result.updated.length}，${partial?'部分游戏或目录未完成，请查看日志':'全部检查成功'}`,time:new Date().toISOString(),failed:result.failed}));
  if(result.failed.length)process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=process.argv[2];if(!root)throw Error('Usage: node sync.mjs <local-hub-root>');
  // A local TCP mutex is automatically released by Windows even after a crash.
  const lock=net.createServer();lock.once('error',()=>{console.error('已有本地同步任务运行，跳过本次');process.exitCode=1});
  lock.listen(18426,'127.0.0.1',()=>run(root).catch(error=>{console.error(`同步未完成：${error.message||error}`);try{atomicWrite(join(resolve(root),'sync-status.json'),JSON.stringify({state:'error',message:`同步未完成：${error.message||error}`,time:new Date().toISOString()}))}catch{}process.exitCode=1}).finally(()=>lock.close()));
}
