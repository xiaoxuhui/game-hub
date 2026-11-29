const {chromium}=require('playwright');
(async()=>{const port=Number(process.env.GAME_HUB_LOCAL_PORT||18427),r=await fetch(`http://127.0.0.1:${port}/games.json`);if(!r.ok)throw Error('local manifest unavailable');const {games}=await r.json();
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});const context=await browser.newContext();const failures=[];
 try{for(const game of games){const page=await context.newPage(),issues=[];page.on('pageerror',error=>issues.push(`pageerror: ${error.message}`));page.on('response',response=>{try{const u=new URL(response.url());if(u.hostname==='127.0.0.1'&&Number(u.port)===game.port&&response.status()>=400&&u.pathname!=='/favicon.ico')issues.push(`HTTP ${response.status()}: ${u.pathname}`)}catch{}});
  try{const response=await page.goto(`http://127.0.0.1:${game.port}/${game.entry}`,{waitUntil:'domcontentloaded',timeout:25000});if(!response||response.status()!==200)throw Error(`entry HTTP ${response?.status()}`);await page.waitForTimeout(700);if(!(await page.locator('body').count()))throw Error('missing body')}catch(error){issues.push(error.message)}
  if(issues.length){failures.push({id:game.id,issues});console.log(`FAIL ${game.id}: ${issues.join('; ')}`)}else console.log(`PASS ${game.id}`);await page.close();
 }}finally{await context.close();await browser.close()}
 console.log(`Checked ${games.length} games; ${failures.length} with errors`);if(failures.length)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1});
