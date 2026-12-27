import test from 'node:test';
import assert from 'node:assert/strict';
import {longSession, migrateHub} from '../scripts/lambda-preview-storage.mjs';

const keys = {auto:'lambda-lab-hub-v5', checkpoint:'lambda-lab-hub-checkpoint-v5', legacy:'lambda-lab-hub-legacy-v5'};
const old = 'lambda-lab-hub-v4', cp = 'lambda-lab-hub-checkpoint-v4';
const tombstone = 'lambda-lab-hub-c5-checkpoint-tombstone-v1';
const slot = 'lambda-hub-safe-workspace-v1.0.';
const omega = JSON.stringify({draft:'omega', session:{steps:50000000}});
function fixture(seed) {
  const entries = new Map(Object.entries(seed));
  const storage = {
    getItem:key => entries.get(key) ?? null,
    setItem:(key, value) => entries.set(key, value),
    removeItem:key => entries.delete(key)
  };
  return {storage, entries, migrate:()=>migrateHub(storage, keys, longSession)};
}

test('hub v4 wins over a truncated mirror and is copied byte for byte only once', () => {
  const {migrate, entries} = fixture({[old]:omega, [cp]:'checkpoint', 'lambda-lab-v2':'short'});
  migrate();
  assert.equal(entries.get(keys.auto), omega);
  assert.equal(entries.get(keys.checkpoint), 'checkpoint');
  entries.set(keys.auto, 'new draft');
  migrate();
  assert.equal(entries.get(keys.auto), 'new draft');
  assert.equal(entries.get(old), omega);
  assert.equal(entries.get(cp), 'checkpoint');
});
test('active recovery draft wins over the long session, stale slots do not win', () => {
  for (const primary of [omega, 'short']) {
    const {migrate, entries} = fixture({[old]:primary, [slot+old]:'later', [slot+cp]:'later checkpoint'});
    migrate();
    assert.equal(entries.get(keys.auto), primary === omega ? 'later' : primary);
    assert.equal(entries.get(old), primary);
  }
});
test('deleted checkpoints and existing v5 workspaces stay protected', () => {
  const {migrate, entries} = fixture({[cp]:'stale', [tombstone]:'1', [old]:omega});
  migrate();
  assert.equal(entries.has(keys.checkpoint), false);
  for (const kind of [keys.auto, keys.legacy]) {
    const f = fixture({[kind]:'', [old]:omega, [cp]:'stale'});
    f.migrate();
    assert.equal(f.entries.get(kind), '');
    assert.equal(f.entries.size, 3);
  }
});
test('quota failure rolls back the new checkpoint without touching source records', () => {
  const {storage, migrate, entries} = fixture({[old]:omega, [cp]:'checkpoint'});
  const original = new Map(entries), set = storage.setItem;
  storage.setItem = (key, value) => { if (key === keys.auto) throw Error('quota'); set(key, value); };
  assert.throws(migrate, /quota/);
  assert.deepEqual(entries, original);
});
test('defer replay only for long histories and keep invalid input for the upstream decoder', () => {
  assert.ok(longSession(omega));
  assert.ok(longSession(JSON.stringify({checkpoint:JSON.parse(omega)})));
  for (const text of [null, 'bad', '{"session":{"steps":256}}']) assert.equal(longSession(text), false);
});
