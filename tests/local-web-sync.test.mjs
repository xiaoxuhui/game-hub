import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createZip} from '../scripts/local-web/web-zip.mjs';
import {chooseChanges,digest,nextManifestGame,verifyArchive} from '../scripts/local-web/core.mjs';
import {applyCatalogs} from '../scripts/local-web/sync.mjs';

const entries=[{path:'LICENSE',data:Buffer.from('MIT License')},{path:'index.html',data:Buffer.from('<h1>hello</h1>')}];
function game(id,code,bytes=createZip(entries)){return {id,displayName:id,version:'1.0.0',contentCode:code,entryPage:'index.html',archiveBytes:bytes.length,archiveSha256:digest(bytes),assetId:code,files:entries.map(e=>({path:e.path,bytes:e.data.length,sha256:digest(e.data)}))}}
function manifest(games=[]){return {schemaVersion:1,app:'game-hub-local-web',installationId:'fixture',sequences:{v1:'10',v2:'70'},games}}
function local(id,code,sha){return {id,name:id,version:'1',contentCode:code,port:18767,entry:'index.html',archiveSha256:sha,files:['index.html','LICENSE']}}

test('ZIP hashes, exact file closure and same-code conflicts are enforced',()=>{
 const bytes=createZip(entries),g=game('demo',2,bytes);assert.equal(verifyArchive(g,bytes).length,2);
 const altered=Buffer.from(bytes);altered[35]^=1;assert.throws(()=>verifyArchive(g,altered),/摘要/);
 assert.throws(()=>verifyArchive({...g,files:g.files.slice(0,1)},bytes),/文件数量/);
 assert.throws(()=>chooseChanges(manifest([local('demo',2,'a'.repeat(64))]),[{channel:'game-hub-resources-v2',catalogSequence:'71',games:[g]}]),/冲突/);
 assert.throws(()=>chooseChanges(manifest(),[{channel:'game-hub-resources-v2',catalogSequence:'69',games:[]}]),/回退/);
});

test('updates preserve port and old files; a failed game does not block other games',async()=>{
 const root=mkdtempSync(join(tmpdir(),'local-hub-sync-'));
 try{
  mkdirSync(join(root,'games','old'),{recursive:true});writeFileSync(join(root,'games','old','index.html'),'old running page');
  const previous=local('old',1,'b'.repeat(64)),state=manifest([previous]),bytes=createZip(entries),old=game('old',2,bytes),added=game('new-game',3,bytes),bad=game('bad-game',4,bytes);
  const info={tag:'test',bytes:Buffer.from('catalog'),assets:[{id:2},{id:3},{id:4}],catalog:{channel:'game-hub-resources-v2',catalogSequence:'71',games:[old,added,bad]}};
  const result=await applyCatalogs(root,state,[info],{getArchive:async asset=>asset.id===4?Buffer.from('bad'):bytes,isFree:async()=>true,notify:()=>{}});
  assert.deepEqual(result.updated,['old']);assert.deepEqual(result.added,['new-game']);assert.equal(result.failed[0].id,'bad-game');
  const saved=JSON.parse(readFileSync(join(root,'games.json'))),updated=saved.games.find(g=>g.id==='old');
  assert.equal(updated.port,18767);assert.equal(readFileSync(join(root,'games','old','index.html'),'utf8'),'old running page');
  assert.equal(updated.entry,`_versions/${old.archiveSha256}/index.html`);assert.deepEqual(updated.legacyFiles,previous.files);
  assert.equal(readFileSync(join(root,'games','old','.versions',old.archiveSha256,'index.html'),'utf8'),'<h1>hello</h1>');
  assert.equal(saved.games.find(g=>g.id==='new-game').port,18500);assert.equal(saved.sequences.v2,'71');
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('an installed version retains every prior immutable version',()=>{
 const original=local('demo',1,'a'.repeat(64));const one=nextManifestGame(original,game('demo',2),null);
 const newer=game('demo',3,createZip([{path:'LICENSE',data:Buffer.from('MIT License')},{path:'index.html',data:Buffer.from('next')}]));
 const two=nextManifestGame(one,newer,null);assert.equal(two.port,18767);assert.equal(two.versions.length,2);assert.deepEqual(two.legacyFiles,original.files);
});
