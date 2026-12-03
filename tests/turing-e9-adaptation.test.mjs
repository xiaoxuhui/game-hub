import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adaptTuringTexts } from '../scripts/turing-resource-integration.mjs';

const fixtures = { 'index.html':'index.html.txt', 'src/main.ts':'main.ts.txt', 'src/campaign-main.ts':'campaign-main.ts.txt', 'src/styles.css':'styles.css.txt' };
const inputs = () => Object.fromEntries(Object.entries(fixtures).map(([path,name]) => [path,readFileSync(new URL('fixtures/turing/e9/'+name,import.meta.url))]));

test('new source restores exact rule text and guards all existing replacement routes', () => {
  const main=adaptTuringTexts(inputs()).sources['src/main.ts'].toString();
  assert.match(main,/value = project\[field\];/);
  assert.doesNotMatch(main,/value = field === "rules" \? compactRuleArrows/);
  assert.match(main,/if \(!hubCompatibility\.beforeReplace\(project\)\) return false/);
  assert.match(main,/if \(!fillProject\(target, false\)\) return/);
  assert.match(main,/if \(!fillProject\(project, false\)\) return false/);
  assert.match(main,/if \(!fillProject\(\{ \.\.\.previous, \.\.\.data,[^\n]+\)\) return/);
  assert.match(main,/await hubCompatibility\.importFile\(file\)/);
  assert.doesNotMatch(main,/\b(?:localStorage|loadProject|parseProjectJson|saveProject|STORAGE_KEY)\b/);
});

test('new source refuses input changes that have not been reviewed', () => {
  const source=inputs();
  for (const path of Object.keys(source)) assert.throws(()=>adaptTuringTexts({...source,[path]:Buffer.concat([source[path],Buffer.from('\n')])}),/Unreviewed/);
});
