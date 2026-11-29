const assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
try{const page=await browser.newPage(),errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().startsWith('http://127.0.0.1:')&&r.status()>=400&&!new URL(r.url()).pathname.startsWith('/icons/'))bad.push(`${r.status()} ${r.url()}`)});
 const port=Number(process.env.GAME_HUB_LOCAL_PORT||18428);
 await page.goto(`http://127.0.0.1:${port}/`);await page.getByRole('button',{name:'打开 魔方一步步'}).click();
 const frame=page.frameLocator('#frame');await frame.getByText('把混乱，转回整齐。').waitFor();await frame.locator('#demo').click();
 await page.waitForTimeout(1500);assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);
 const url=await page.locator('#frame').getAttribute('src');const target=new URL(url);const parent=new URL('./',target);const response=await page.request.get(parent.toString());assert.equal(response.status(),200);
 await page.locator('#back').click();
 for(const name of ['疆界 · 领土争夺','AI 2048','粒子之间']){await page.getByRole('button',{name:`打开 ${name}`}).click();await page.frameLocator('#frame').locator('body').waitFor();await page.waitForTimeout(1000);assert.ok((await page.frameLocator('#frame').locator('body').innerText()).trim().length>0,`${name}: blank page`);await page.locator('#back').click()}
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);
 console.log('PASS: four actual new games load; cube random action and directory link work');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
