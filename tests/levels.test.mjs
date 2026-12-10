import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS,judgeLevel,levelProject } from '../examples/tape-language-release/src/levels.js';
export const SOLUTIONS={
 'bf-1':'+++.', 'bf-2':'[->+<]>', 'bf-3':',>,[<+>-]<.',
 'bf2d-1':'+>++v+++<++++^', 'bf2d-2':'[-v+^]v', 'bf2d-3':',v,v,v,^^^.v.v.v.',
 'pdouble-1':'λRλRλR', 'pdouble-2':'(λ)λR', 'pdouble-3':',λR',
 'tm-1':'q0 1 -> q0 1 R\nq0 _ -> halt 1 N',
 'tm-2':'q0 0 -> q0 1 R\nq0 1 -> q0 0 R\nq0 _ -> halt _ N',
 'tm-3':'q0 1 -> odd 1 R\nodd 1 -> q0 1 R\nq0 _ -> accept _ N\nodd _ -> reject _ N',
 'cube-1':'x', 'cube-2':"Rw F2 U' Rw'", 'cube-3':"fn f { 3Rw U2 3Rw' }\n@f"
};
test('fifteen levels cover all five experiments with three each',()=>{
 assert.equal(LEVELS.length,15);for(const kind of ['bf','bf2d','pdouble','tm','cube'])assert.equal(LEVELS.filter(l=>l.kind===kind).length,3);
});
for(const level of LEVELS)test(`${level.id} accepts an actual working solution and rejects an empty program`,async()=>{
 const correct=await judgeLevel(level.id,SOLUTIONS[level.id]);assert.equal(correct.status,'passed',JSON.stringify(correct));
 assert.equal(correct.checks.length,level.cases.length);assert.ok(correct.totalSteps>0);
 const empty=await judgeLevel(level.id,'');assert.equal(empty.status,'failed');
});
test('cube orientation is checked exactly, so the opposite whole rotation cannot pass',async()=>{
 const wrong=await judgeLevel('cube-1',"x'");assert.equal(wrong.status,'failed');assert.match(wrong.checks[0].failures.join(''),/朝向/);
});
test('function task rejects equivalent inline moves or an unused definition',async()=>{
 for(const source of ["3Rw U2 3Rw'","fn f { R }\n3Rw U2 3Rw'"]){const result=await judgeLevel('cube-3',source);assert.equal(result.status,'failed');assert.match(result.checks[0].failures.join(''),/实际调用/);}
});
test('multi-input tasks reject hardcoded answers and use their prescribed data',async()=>{
 const result=await judgeLevel('bf-3','++++++.');assert.equal(result.status,'failed');assert.equal(result.checks.length,3);
 assert.equal(levelProject(LEVELS.find(l=>l.id==='bf-3'),'',1).input,'0,7');
});
test('nontermination, syntax errors and cancellation never count as completed',async()=>{
 const infinite=await judgeLevel('bf-1','+[]',{maxSteps:100});assert.equal(infinite.status,'failed');assert.equal(infinite.firstMachine.done,false);
 assert.equal((await judgeLevel('bf-1','[')).status,'failed');
 const controller=new AbortController();controller.abort();assert.equal((await judgeLevel('bf-1','+++.',{signal:controller.signal})).status,'cancelled');
});
