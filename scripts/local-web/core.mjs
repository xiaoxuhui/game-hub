import {createHash} from 'node:crypto';
import {LIMITS, safePath} from '../resource-protocol.mjs';
import {readStoredZip} from './web-zip.mjs';

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function verifyArchive(game,archive){
  if(archive.length!==game.archiveBytes || archive.length>LIMITS.archive || digest(archive)!==game.archiveSha256)throw Error(`${game.id}: ZIP 摘要不符`);
  const entries=readStoredZip(archive), expected=new Map(game.files.map(file=>[file.path,file]));
  if(entries.length!==expected.size)throw Error(`${game.id}: 文件数量不符`);
  for(const item of entries){safePath(item.path);const meta=expected.get(item.path);if(!meta||item.data.length!==meta.bytes||digest(item.data)!==meta.sha256)throw Error(`${game.id}: 文件校验失败 ${item.path}`)}
  return entries;
}

export function validateLocalManifest(manifest){
  if(manifest?.schemaVersion!==1 || manifest.app!=='game-hub-local-web' || typeof manifest.installationId!=='string' || !Array.isArray(manifest.games))throw Error('本机游戏清单无效');
  const ids=new Set(),ports=new Set();
  for(const game of manifest.games){
    if(!/^[a-z][a-z0-9-]{0,31}$/.test(game.id)||ids.has(game.id)||!Number.isInteger(game.port)||game.port<18500||game.port>19499||ports.has(game.port)||!Array.isArray(game.files)||!Number.isSafeInteger(game.contentCode)||!/^\w/.test(game.entry)||!/^[a-f0-9]{64}$/.test(game.archiveSha256))throw Error('本机游戏身份、端口或清单无效');
    ids.add(game.id);ports.add(game.port);safePath(game.entry);game.files.forEach(safePath);
    if(game.legacyFiles!==undefined){if(!Array.isArray(game.legacyFiles))throw Error('旧版文件清单无效');game.legacyFiles.forEach(safePath)}
    if(game.versions!==undefined){if(!Array.isArray(game.versions))throw Error('历史版本无效');for(const version of game.versions){if(!/^[a-f0-9]{64}$/.test(version.sha)||!Array.isArray(version.files))throw Error('历史版本无效');version.files.forEach(safePath)}}
  }
  return manifest;
}

export function chooseChanges(manifest, catalogs){
  validateLocalManifest(manifest);
  const installed=new Map(manifest.games.map(g=>[g.id,g])),seen=new Set(),result=[];
  for(const catalog of catalogs){
    const before=String(manifest.sequences?.[catalog.channel==='game-hub-resources-v1'?'v1':'v2']||'0');
    if(!/^\d+$/.test(before)||BigInt(catalog.catalogSequence)<BigInt(before))throw Error('签名目录版本回退，停止同步');
    for(const game of catalog.games){
      if(seen.has(game.id))throw Error('签名目录游戏重复');seen.add(game.id);
      if(game.available===false)continue;
      const existing=installed.get(game.id);
      if(existing && game.contentCode<existing.contentCode)continue;
      if(existing && game.contentCode===existing.contentCode){if(game.archiveSha256!==existing.archiveSha256)throw Error(`${game.id}: 同一版本资源发生冲突`);continue}
      result.push({game,existing,channel:catalog.channel});
    }
  }
  return result;
}

export function nextManifestGame(existing,game,port,name){
  const versions=existing?.versions?structuredClone(existing.versions):[];
  const current={sha:game.archiveSha256,files:game.files.map(f=>f.path)};
  if(!versions.some(v=>v.sha===current.sha))versions.push(current);
  return {...(existing||{}),id:game.id,name:name||game.displayName||existing?.name||game.id,version:game.version,contentCode:game.contentCode,port:existing?.port??port,
    entry:`_versions/${game.archiveSha256}/${game.entryPage}`,resourceEntry:game.entryPage,archiveSha256:game.archiveSha256,
    files:game.files.map(f=>f.path),legacyFiles:existing?.legacyFiles??existing?.files??[],versions};
}
