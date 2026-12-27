// Set LAMBDA_OLD_SITE and LAMBDA_TEST_SITE to the old and updated offline hub builds.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { chromium } = require('playwright');
function site(key) {
    if (!process.env[key])
        throw Error('Set ' + key + ' to a built game hub directory');
    const dir = fs.realpathSync(process.env[key]);
    for (const name of ['index.html', 'offline-manifest.json']) {
        if (!fs.statSync(path.join(dir, name)).isFile())
            throw Error('Missing ' + name);
    }
    return dir;
}
const old = site('LAMBDA_OLD_SITE'), next = site('LAMBDA_TEST_SITE');
if (old === next)
    throw Error('Choose two distinct hub builds');
const preview = process.env.LAMBDA_PREVIEW_073 === '1';
const build = path.resolve(__dirname, '../.build');
fs.mkdirSync(build, { recursive: true });
const profile = fs.mkdtempSync(path.join(build, 'upgrade-profile-'));
let active = old;
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' }, server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname) || '/', file = path.resolve(active, '.' + (name === '/' ? '/index.html' : name));
    if (!file.startsWith(active + path.sep))
        return res.writeHead(403).end();
    fs.readFile(file, (e, b) => {
        if (e)
            return res.writeHead(404).end();
        res.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream');
        res.setHeader('cache-control', 'no-store');
        res.end(b);
    });
});
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const log = (message) => fs.appendFileSync(profile + '.log', message + '\n');
    const url = `http://127.0.0.1:${server.address().port}/`, opts = { headless: true, executablePath: process.env.CHROME_PATH || undefined };
    let ctx;
    try {
        ctx = await chromium.launchPersistentContext(profile, opts);
        let p = ctx.pages()[0] || await ctx.newPage();
        await p.goto(url);
        await p.waitForFunction(() => document.querySelector('#offline-state')?.textContent.includes('离线资源已就绪'), null, { timeout: 180000 });
        await p.waitForFunction(() => window.gameHubSaveGate?.ready);
        log('old cache ready');
        await p.getByRole('button', { name: '打开 Lambda 线路实验室', exact: true }).click();
        let f = p.frameLocator('#frame');
        await f.locator('#function-cancel').waitFor({ state: 'attached' });
        await f.locator('#expression').fill('(λx.x x) (λx.x x)');
        await f.locator('#convert').click();
        await f.locator('#step').click();
        await f.locator('#save-state').click();
        await f.locator('#expression').evaluate(() => new Promise((resolve,reject) => {
            const deadline = Date.now() + 15000;
            function saved() {
                const text = localStorage.getItem('lambda-lab-hub-v4');
                const checkpoint = localStorage.getItem('lambda-lab-hub-checkpoint-v4');
                if (text && checkpoint && JSON.parse(text).session.steps === 1) return resolve();
                if (Date.now() > deadline) return reject(Error('Old hub workspace did not persist'));
                setTimeout(saved, 50);
            }
            saved();
        }));
        await p.getByRole('button', { name: '← 返回大厅' }).click();
        await p.waitForFunction(() => document.getElementById('frame').src === 'about:blank');
        const original = await p.evaluate(() => {
            const key = 'game-hub-pages.v1.lambda-diagram-game.lambda-lab-hub-v4', s = JSON.parse(localStorage.getItem(key));
            s.session.steps = 50000000;
            delete s.session.paths;
            delete s.session.choices;
            const text = JSON.stringify(s);
            localStorage.setItem(key, text);
            return text;
        });
        log('seeded after exit');
        active = next;
        await p.evaluate(async () => {
            const r = await navigator.serviceWorker.getRegistration();
            await r.update();
        });
        // Await the new install before closing the last controlled tab.
        await p.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration();
            const deadline = Date.now() + 180000;
            while (registration.waiting?.state !== 'installed') {
                if (Date.now() > deadline || !registration.installing && !registration.waiting)
                    throw Error('Offline update did not install');
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        });
        log('update installed');
        const gamePath = 'games/lambda-diagram-game/lambda-lab.html';
        const installed = fs.readFileSync(path.join(next, gamePath), 'utf8');
        await ctx.close();
        ctx = null;
        ctx = await chromium.launchPersistentContext(profile, opts);
        await ctx.setOffline(true);
        p = ctx.pages()[0] || await ctx.newPage();
        await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const offline = await p.evaluate(async (file) => (await fetch(file)).text(), gamePath);
        if (offline !== installed)
            throw Error('Wrong Lambda build on offline restart');
        log('offline resource verified');
        await p.waitForFunction(() => window.gameHubSaveGate?.ready);
        await p.getByRole('button', { name: '打开 Lambda 线路实验室', exact: true }).click();
        f = p.frameLocator('#frame');
        log('offline new app entered');
        if (preview) {
            await f.locator('#expression').waitFor();
            const initial = await f.locator('#expression').evaluate(() => ({
                version:document.documentElement.dataset.gameVersion,
                auto:localStorage.getItem('lambda-lab-hub-v5'),
                checkpoint:localStorage.getItem('lambda-lab-hub-checkpoint-v5'),
                originalCheckpoint:localStorage.getItem('lambda-lab-hub-checkpoint-v4'),
                message:document.querySelector('#save-feedback').textContent
            }));
            assert.equal(initial.version, '0.7.3');
            assert.equal(initial.auto, original);
            assert.ok(initial.checkpoint);
            assert.equal(initial.checkpoint, initial.originalCheckpoint);
            assert.match(initial.message, /已打开草稿/);
            console.log('PASS offline v4 to v5 migration preserved 50,000,000 steps and checkpoint without replay');
        } else {
            await f.locator('#lambda-long-history').waitFor({ timeout: 15000 });
        }
        assert.equal(await f.locator('#expression').inputValue(), '(λx.x x) (λx.x x)');
        assert.equal(await f.locator('#expression').evaluate(() => localStorage.getItem('lambda-lab-hub-v4')), original);
        await f.locator('#expression').fill('λz.z');
        if (preview) {
            await f.locator('#expression').evaluate(() => new Promise((resolve,reject) => {
                const deadline = Date.now()+15000;
                function saved() {
                    if (JSON.parse(localStorage.getItem('lambda-lab-hub-v5'))?.draft === 'λz.z') return resolve();
                    if (Date.now() > deadline) return reject(Error('New draft did not persist'));
                    setTimeout(saved,50);
                }
                saved();
            }));
        } else await p.waitForTimeout(800);
        await p.getByRole('button', { name: '← 返回大厅' }).click();
        await ctx.close();
        ctx = null;
        ctx = await chromium.launchPersistentContext(profile, opts);
        await ctx.setOffline(true);
        p = ctx.pages()[0] || await ctx.newPage();
        await p.goto(url);
        await p.waitForFunction(() => window.gameHubSaveGate?.ready);
        await p.getByRole('button', { name: '打开 Lambda 线路实验室', exact: true }).click();
        f = p.frameLocator('#frame');
        if (!preview) await f.locator('#lambda-long-history').waitFor();
        await f.locator('#expression').evaluate(el => new Promise((resolve, reject) => {
            let n = 0;
            const tick = () => {
                if (el.value === 'λz.z')
                    return resolve();
                if (n++ > 100)
                    return reject(Error('new draft not restored'));
                setTimeout(tick, 50);
            };
            tick();
        }));
        if (preview) {
            const select = async version => {
                await f.locator('#mode-versions').click();
                const download = p.waitForEvent('download');
                await f.locator('[data-version-select="' + version + '"]').click();
                const backup = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
                await f.locator('html[data-game-version="' + version + '"]').waitFor({state:'attached'});
                await p.waitForFunction(version => {
                    const doc = document.querySelector('#frame').contentDocument;
                    return doc?.documentElement.dataset.gameVersion === version &&
                        doc.readyState === 'complete' && !doc.body.inert;
                }, version);
                return backup;
            };
            assert.equal((await select('0.5.1')).draft, 'λz.z');
            await f.locator('#expression').fill('historicDraft');
            assert.equal((await select('0.7.3')).draft, 'historicDraft');
            await f.locator('#expression').waitFor();
            console.log('Return state', await f.locator('#expression').evaluate(el => ({
                draft:el.value, saved:JSON.parse(localStorage.getItem('lambda-lab-hub-v5'))?.draft,
                feedback:document.querySelector('#save-feedback')?.textContent
            })));
            assert.equal(await f.locator('#expression').inputValue(),'λz.z');
            assert.equal(await f.locator('#expression').evaluate(() => localStorage.getItem('lambda-lab-hub-v4')), original);
            console.log('PASS offline 0.7.3 → 0.5.1 → 0.7.3, isolated drafts and both downloadable backups');
        }
        console.log('PASS existing offline install upgrades, preserves long Omega and keeps new edits');
    }
    finally {
        if (ctx)
            await ctx.close();
        server.closeAllConnections();
        server.close();
    }
})().catch(e => {
    console.error(e.stack);
    server.closeAllConnections();
    server.close();
    process.exitCode = 1;
});
