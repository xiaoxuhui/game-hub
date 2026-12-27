// Build two local test sites from an offline Pages shell. Never rewrites
// a source checkout, resource lock, signed catalog or existing output.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {longSession, migrateHub} from './lambda-preview-storage.mjs';

const [shell, source, output] = process.argv.slice(2);
if (!shell || !source || !output) throw Error('Expected shell, Lambda checkout, new output directory');
const revision = 'a81363161ceb0ddf0133fc92b8f1b5fe45152bb6';
const read = name => execFileSync('git', ['show', revision + ':' + name],
    {cwd:source, encoding:'utf8', maxBuffer:10_000_000});
const digest = data => createHash('sha256').update(data).digest('hex');
const game = 'games/lambda-diagram-game/';
const main = game + 'lambda-lab.html';
const raw = read('dist/lambda-lab.html');
if (digest(raw) !== '48e9a1f3a35d9cf1954d91ca27af3e2faf2abf87ac06685da445b384cdf62a76')
    throw Error('Unexpected standalone artifact');
const root = fileURLToPath(new URL('../', import.meta.url));
const pinned = JSON.parse(fs.readFileSync(path.join(root, 'dynamic-sources.lock.json')))
    .sources.find(item => item.id === 'lambda-diagram-game');
if (pinned.version !== '0.5.1' || pinned.contentCode !== 24)
    throw Error('Review the changed Lambda baseline before using this preview');

function replaceOnce(text, marker, replacement) {
    if (text.split(marker).length !== 2) throw Error('Unexpected integration marker: ' + marker.slice(0, 80));
    return text.replace(marker, () => replacement);
}
let candidate = raw;
function adapt(name, transform) {
    const original = read('src/' + name + '.js');
    candidate = replaceOnce(candidate, original, transform(original));
}
adapt('storage-scope', source => {
    const keys = replaceOnce(source,
        "auto:'lambda-lab-v2',checkpoint:'lambda-lab-checkpoint-v2',legacy:'lambda-lab-v1',previous:'lambda-lab-previous-v2',checkpointPrevious:'lambda-lab-checkpoint-previous-v2'",
        "auto:'lambda-lab-hub-v5',checkpoint:'lambda-lab-hub-checkpoint-v5',legacy:'lambda-lab-hub-legacy-v5',previous:'lambda-lab-hub-previous-v5',checkpointPrevious:'lambda-lab-hub-checkpoint-previous-v5'");
    return replaceOnce(keys, 'function migrate(storage){',
        `function migrate(storage){
          if(id===null)(${migrateHub})(storage,keys,${longSession});`);
});

// Keep the hall's run backup separate from autosave and manual checkpoints.
function saveBeforeRun() {
    if (readOnly || storageLocked || restoring || replacing) return;
    try {
        const ptr = 'lambda-lab-hub-before-run-latest-v1', rotate = 'lambda-hub-v5-rotate';
        const old = localStorage.getItem(ptr), prefix = 'lambda-lab-hub-before-run-v1.';
        const key = prefix + Date.now() + '-' + crypto.randomUUID();
        const value = S.encode(captured());
        localStorage.setItem(key, value);
        if (localStorage.getItem(key) !== value) throw Error('Backup verification failed');
        localStorage.setItem(ptr, key);
        if (old?.startsWith(prefix) && localStorage.getItem(rotate) === old) localStorage.removeItem(old);
        localStorage.setItem(rotate, key);
    } catch {
        feedback('没有足够空间写入运行前备份，请及时导出存档。', true);
    }
}
adapt('workspace-tools', source => replaceOnce(
    replaceOnce(source, 'if(scope.draftOnly){', `if(scope.draftOnly||(${longSession})(text)){`),
    'return {preview:snapshot=>', `${saveBeforeRun}\n    return {saveBeforeRun,preview:snapshot=>`));
adapt('app', source => replaceOnce(source, 'async function run(fast=false) {',
    'async function run(fast=false) {\n    if(!state.running&&state.term&&!state.dirty&&!rewindJob)workspace.saveBeforeRun();'));

const isolation = read('src/version-storage.js');
const adapted = replaceOnce(replaceOnce(isolation, 'Object.defineProperty(root,name,',
    "Object.defineProperty(root,'history_'+name,"), 'storageArea:nativeLocal', 'storageArea:null');
const manager = read('src/versions.js');
const fallback = replaceOnce(manager, String.raw`here.protocol==='file:'||/\/dist\/$/.test(base.pathname)?'lambda-lab.html':'index.html'`, "'lambda-lab.html'");
candidate = replaceOnce(candidate, manager, fallback);
const histories = new Map();
const scope = code => code.replace(/\b(localStorage|sessionStorage)\b/g, 'history_$1');
const names = execFileSync('git', ['ls-tree','--name-only',revision+':dist/versions'], {cwd:source,encoding:'utf8'}).trim().split(/\r?\n/);
if (names.length !== 13) throw Error('Expected all 13 historical pages');
for (const name of names) {
    if (!/^\d+\.\d+\.\d+\.html$/.test(name)) throw Error('Unexpected history path');
    const parts = replaceOnce(read('dist/versions/'+name), manager, fallback).split(isolation);
    if (parts.length !== 2) throw Error('Historical storage adapter missing: ' + name);
    histories.set(name, scope(parts[0]) + adapted + scope(parts[1]));
}
function fixture(output, entry, versions) {
    const manifest = JSON.parse(fs.readFileSync(path.join(shell, 'offline-manifest.json')));
    const files = new Map();
    for (const file of manifest.files) {
        const source = path.resolve(shell, file.path);
        if (!source.startsWith(path.resolve(shell) + path.sep)) throw Error('Unexpected file path');
        const bytes = fs.readFileSync(source);
        if (digest(bytes) !== file.sha256) throw Error('Bad shell fixture: ' + file.path);
        files.set(file.path, bytes);
    }
    if (!files.has(main)) throw Error('Lambda entry not found in shell');
    const decorate = (source, historical = false) => {
        const tag = '<script src="' + (historical ? '../../../' : '../../') +
            'storage-isolation.js?v=recovery-20261119" data-game="lambda-diagram-game"></script>';
        const html = source;
        if (!html.includes('<head>')) throw Error('No head');
        return Buffer.from(html.replace('<head>', () => '<head>' + tag));
    };
    files.set(main, decorate(entry));
    if (versions) {
        for (const [name, html] of versions) files.set(game + 'versions/' + name, decorate(html, true));
    }
    manifest.files = Array.from(files, ([path, data]) => ({path, bytes:data.length, sha256:digest(data)}));
    const body = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
    const worker = fs.readFileSync(path.join(shell,'sw.js'), 'utf8');
    const marker = /MANIFEST_SHA='[a-f0-9]{64}'/;
    if (!marker.test(worker)) throw Error('Unexpected worker');
    files.set('sw.js', worker.replace(marker, "MANIFEST_SHA='" + digest(body) + "'"));
    files.set('offline-manifest.json', body);
    fs.mkdirSync(output);
    for (const [name, data] of files) {
        const target = path.join(output, name);
        fs.mkdirSync(path.dirname(target), {recursive:true});
        fs.writeFileSync(target, data, {flag:'wx'});
    }
    console.log(output, digest(body), digest(files.get(main)));
}
fs.mkdirSync(output);
fixture(path.join(output, 'issued'), fs.readFileSync(path.join(root, pinned.directory, pinned.entryPage), 'utf8'));
fixture(path.join(output, 'candidate'), candidate, histories);
