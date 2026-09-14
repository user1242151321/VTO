const {chromium}=require('playwright');
const fs=require('fs');const path=require('path');const assert=require('assert/strict');
const root=path.resolve(__dirname,'..');
const read=n=>fs.readFileSync(path.join(root,'extension',n),'utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.VTO_CHROME_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1100}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://atoz.amazon.work/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><main><p>No VTO currently available</p></main></body></html>'}));
 async function boot(old=false,armed=false){
   await page.goto('https://atoz.amazon.work/voluntary_time_off');
   await page.addStyleTag({content:read('content.css')+'\n'+read('content_450.css')});
   await page.evaluate(armed=>{
     window.stored={armed,autoConfirm:true,soundEnabled:false,notificationsEnabled:false,tabFlashEnabled:false};
     window.chrome={runtime:{getManifest:()=>({version:'4.6.5'}),sendMessage:async()=>({ok:true})},storage:{local:{get:async d=>({...d,...stored}),set:async p=>Object.assign(stored,p)},onChanged:{addListener(){}}}};
     window.VTOLicense={waitForValid:async()=>true,requireValid:async()=>({valid:true}),startWatch(){}};
   },armed);
   if(!old){await page.addScriptTag({content:read('reliability_465.js')});await page.addScriptTag({content:read('session_guard_464.js')});}
   const baseline=()=>require('child_process').execFileSync('git',['show','d31896c42ef4d0911ed469d41c6ea775d43f5613:extension/vto_engine_450.js'],{cwd:root,encoding:'utf8'});
   await page.addScriptTag({content:old?baseline():read('vto_engine_450.js')});
   await page.waitForSelector('#vto-v4-panel');
 }
 const geometry=()=>page.evaluate(()=>[...document.querySelectorAll('#vto-v4-panel, #vto-v4-panel .vto-section, #vto-v4-panel button, #vto-v4-panel select')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return [e.id,r.x,r.y,r.width,r.height,s.backgroundColor,s.borderRadius,s.fontSize];}));
 await boot(true);const before=await geometry();await boot();const after=await geometry();assert.deepEqual(after,before);
 await page.screenshot({path:path.join(root,'../panel-465.png')});
 await boot(false,true);
 await page.evaluate(()=>{
   window.openCount=0;window.confirmCount=0;
   document.querySelector('main').innerHTML='<article><span>2:30pm–6:30pm</span><p>VTO filled</p><button disabled>Accept VTO</button></article><article><span>2:30pm–6:30pm</span><button id="offer">Accept VTO</button></article>';
   document.querySelector('#offer').onclick=()=>{openCount++;document.querySelector('main').insertAdjacentHTML('beforeend','<div role="dialog"><h2>Confirm VTO</h2><p>2:30pm–6:30pm</p><button id="confirm">Confirm</button></div>');document.querySelector('#confirm').onclick=()=>{confirmCount++;document.querySelector('[role="dialog"]').remove();document.querySelector('main').insertAdjacentHTML('beforeend','<p role="status">Successfully accepted VTO 2:30pm–6:30pm</p>');};};
 });
 await page.waitForFunction(()=>stored.acceptedThisArm===1);assert.deepEqual(await page.evaluate(()=>[openCount,confirmCount,stored.armed]),[1,1,false]);
 await boot(false,true);
 await page.evaluate(()=>{
   window.refreshCount=0;window.scheduleCount=0;
   const draw=()=>{
     document.querySelector('main').setAttribute('aria-hidden','true');
     document.body.insertAdjacentHTML('beforeend','<div role="dialog" aria-label="Navigation menu"><nav><a id="schedule" role="menuitem">Schedule</a><a id="vto" role="menuitem">VTO</a></nav></div>');
     document.querySelector('#schedule').onclick=()=>{scheduleCount++;document.querySelector('[role="dialog"]').remove();document.querySelector('main').removeAttribute('aria-hidden');};
     document.querySelector('#vto').onclick=()=>{refreshCount++;document.querySelector('[role="dialog"]').remove();document.querySelector('main').removeAttribute('aria-hidden');};
   };
   document.body.insertAdjacentHTML('afterbegin','<button id="menu" aria-label="Open menu">Menu</button>');document.querySelector('#menu').onclick=draw;draw();
 });
 await page.waitForFunction(()=>refreshCount>=2,null,{timeout:20000});
 assert.equal(await page.evaluate(()=>scheduleCount),2);
 assert.deepEqual(errors,[]);console.log('Chromium passed: unchanged panel; mixed-card acceptance; repeated refresh through modal navigation drawer with auto-close/reopen; no page errors.');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
