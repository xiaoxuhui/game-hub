import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{createRequire}from'node:module';import{sha256}from'../scripts/resource-protocol.mjs';import{turingBuildInputs}from'../scripts/turing-resource-integration.mjs';
const require=createRequire(import.meta.url),old=require('./fixtures/turing/old/campaign.cjs'),current=require('./fixtures/turing/new/campaign.cjs'),backup=require('./fixtures/turing/new/campaign-backup.cjs');
// 0.7.0 起关卡草稿会压缩规则箭头空白（语义不变）；逐字段等价由去空白比对保证，其余差异仍会暴露。
const tight=value=>JSON.stringify(value).replace(/\s+/g,'');
test('legacy campaign progress and draft text survive automatic saves, including retired levels',()=>{
 const proof=JSON.parse(readFileSync(new URL('fixtures/turing/campaign-proof.json',import.meta.url))),inputs=turingBuildInputs();
 assert.equal(proof.inputs.length,4);
 for(const item of proof.inputs){assert.equal(sha256(readFileSync(new URL('fixtures/turing/'+item.fixture,import.meta.url))),item.compiledSha256);if(item.kind==='new')assert.equal(item.sourceSha256,inputs.find(input=>input.path===item.path).sha256);}
 assert.equal(proof.inputs[0].sourceSha256,'24d36f62d6448906637b325972277ba41f4a6081af806abe0e68817726cfd4ec');
 for(const item of proof.closure)assert.equal(sha256(readFileSync(new URL('fixtures/turing/'+item.fixture,import.meta.url))),item.sha256);
 const {preserveLegacyCampaign}=require('./fixtures/turing/new/campaign-preservation.cjs');
 const {MAX_CAMPAIGN_DRAFT_LENGTH}=require('./fixtures/turing/new/campaign-limits.cjs');
 const currentIds=new Set(current.campaignLevels.map(level=>level.id));
 for(const level of old.campaignLevels){
  const original={version:1,completedLevelIds:[level.id],drafts:{[level.id]:level.starter.rules+'\n# preserved old/new draft'}};
  const legacy=old.normalizeCampaignProgress(original),next=current.normalizeCampaignProgress(legacy);
  const saved=preserveLegacyCampaign(JSON.stringify(legacy),next,currentIds,MAX_CAMPAIGN_DRAFT_LENGTH);
  assert.equal(saved.drafts[level.id],legacy.drafts[level.id],level.id+' draft');
  assert.ok(saved.completedLevelIds.includes(level.id),level.id+' completion');
 }
});
test('new campaign manual backup carries the unchanged legacy-readable progress object and rejects malformed file versions',()=>{const progress=old.normalizeCampaignProgress({version:1,completedLevelIds:['write-one'],drafts:{'write-one':'q0,□ -> HALT,1,N'}}),file=backup.encodeCampaignBackup(progress,new Date(0)),restored=backup.parseCampaignBackup(file);assert.deepEqual(restored,progress);assert.equal(tight(old.normalizeCampaignProgress(restored)),tight(current.normalizeCampaignProgress(restored)));assert.throws(()=>backup.parseCampaignBackup(file.replace('"version": 1','"version": 2')));assert.throws(()=>backup.parseCampaignBackup('{bad'));});
