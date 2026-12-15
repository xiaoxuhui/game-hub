import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createTuringFormat,parseTuringJSON} from '../scripts/turing-compatibility.mjs';
import {createTuringPreservation} from '../scripts/turing-preservation.mjs';
const require=createRequire(import.meta.url);
const current=require('./fixtures/turing/new/project-codec.cjs');
const core=require('./fixtures/turing/new/core.cjs');
const old=require('./fixtures/turing/old/project-codec.cjs');
const oldCore=require('./fixtures/turing/old/core.cjs');
const publishedCore=require('./fixtures/turing/published-e9/core.cjs');
const F=createTuringFormat({...current,...core,requireLegacySemantics:true},{...old,...oldCore,publishedCore},parseTuringJSON);
const project={format:'turing-machine-simulator',version:1,name:'symbol',description:'',input:'1',blankSymbol:'_',initialState:'q0',acceptStates:'qa',rejectStates:'',haltStates:'',rules:'q0,* -> qa,*,N',maxSteps:100,speed:5};
test('new full project and draft maintain both special symbol modes',()=>{
 for(const specialSymbols of [false,true]){
  const input={...project,rules:'q0,1 -> qa,1,N',specialSymbols},raw=JSON.stringify(input),wrapped=F.wrap(raw),reopened=F.read(wrapped);
  assert.equal(reopened.ok,true);assert.equal(reopened.fullText,raw);assert.equal(reopened.state.specialSymbols,specialSymbols);
  assert.equal(core.parseTransitions(reopened.state.rules,{specialSymbols:reopened.state.specialSymbols}).transitions[0].readSymbol,'1');
 }
});
test('legacy projection cannot silently change wildcard semantics',()=>{
 const input={...project,specialSymbols:true};
 assert.throws(()=>F.wrap(JSON.stringify(input)),/特殊符号.*含义不同/);
 const safe={...input,rules:'q0,1 -> qa,1,N'};
 assert.equal(F.read(F.wrap(JSON.stringify(safe))).state.specialSymbols,true);
});
test('legacy projection checks escaped rules, input and parser availability',()=>{
 const safe={...project,specialSymbols:true,rules:'q0,1 -> qa,1,N'};
 assert.equal(F.read(F.wrap(JSON.stringify(safe))).state.specialSymbols,true);
 assert.throws(()=>F.wrap(JSON.stringify({...safe,rules:'q0,** -> qa,**,N'})),/特殊符号.*含义不同/);
 assert.throws(()=>F.wrap(JSON.stringify({...safe,input:'a#(note)'})),/特殊符号.*含义不同/);
 const missing=createTuringFormat({...current,requireLegacySemantics:true},old,parseTuringJSON);
 assert.throws(()=>missing.wrap(JSON.stringify(safe)),/语义校验不可用/);
});
test('unsafe legacy projection does not overwrite the existing project',()=>{
 const previous=JSON.stringify({...project,rules:'q0,1 -> qa,1,N',specialSymbols:false});
 const data=new Map([['turing-machine-simulator.project.v1',previous]]),writes=[];
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>{writes.push(k);data.set(k,v)},removeItem:k=>data.delete(k)};
 const protection=createTuringPreservation(storage,F,previous,parseTuringJSON);
 protection.inspect();
 assert.throws(()=>protection.save(JSON.stringify({...project,specialSymbols:true})),/特殊符号.*含义不同/);
 assert.equal(data.get('turing-machine-simulator.project.v1'),previous);
 assert.deepEqual(writes,[]);
});
test('an already wrapped ambiguous project remains exportable without writes',()=>{
 const unguarded=createTuringFormat(current,old,parseTuringJSON);
 const original=unguarded.wrap(JSON.stringify({...project,specialSymbols:true}));
 const safe=JSON.stringify({...project,rules:'q0,1 -> qa,1,N',specialSymbols:false});
 const data=new Map([['turing-machine-simulator.project.v1',original]]),writes=[];
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>{writes.push(k);data.set(k,v)},removeItem:k=>data.delete(k)};
 const protection=createTuringPreservation(storage,F,safe,parseTuringJSON);
 assert.equal(protection.inspect().kind,'invalid-legacy');
 assert.equal(protection.exportLegacy(),original);assert.deepEqual(writes,[]);
});

test('literal star cannot be projected to the published e9 parser as a wildcard',()=>{
 const input={...project,specialSymbols:false};
 assert.equal(core.parseTransitions(input.rules,{specialSymbols:false}).transitions[0].readSymbol,'*');
 assert.equal(oldCore.parseTransitions(input.rules).transitions[0].readSymbol,'*');
 assert.equal(publishedCore.parseTransitions(input.rules).transitions[0].readSymbol,'');
 assert.throws(()=>F.wrap(JSON.stringify(input)),/特殊符号.*含义不同/);
});
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {turingLegacyRuntime,turingReaderProof} from '../scripts/turing-legacy-reader.mjs';
import {sha256} from '../scripts/resource-protocol.mjs';
test('published parser runtime preserves the reviewed e9 reader and fixture identities',()=>{
 const proof=turingReaderProof();assert.equal(proof.publishedSources.length,6);
 for(const x of proof.publishedSources){assert.equal(x.revision,'e9cf247ef6b6a745f7ca1b133c06e8993c2ddce9');assert.equal(sha256(readFileSync(new URL('./fixtures/turing/'+x.sourceFixture,import.meta.url))),x.sourceSha256);assert.equal(sha256(readFileSync(new URL('./fixtures/turing/'+x.fixture,import.meta.url))),x.compiledSha256);}
 const root={};runInNewContext(turingLegacyRuntime().toString(),{globalThis:root});
 assert.equal(root.TuringHubLegacy.publishedCore.parseTransitions('q0,* -> qa,*,N').transitions[0].readSymbol,'');
 assert.equal(root.TuringHubLegacy.core.parseTransitions('q0,* -> qa,*,N').transitions[0].readSymbol,'*');
});
