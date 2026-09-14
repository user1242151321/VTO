const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const FakeTimers = require('@sinonjs/fake-timers');
const source = name => fs.readFileSync(path.join(__dirname,'../extension',name),'utf8');
const card = (status='', button='<button>Accept VTO</button>', range='2:30pm–6:30pm') => `<article><span>${range}</span><span>${status}</span>${button}</article>`;
const confirmation = '<div role="dialog"><h2>Confirm VTO</h2><p>2:30pm–6:30pm</p><button id="confirm">Confirm</button></div>';
const success = '<p role="status">You have successfully accepted VTO 2:30pm–6:30pm</p>';
const nav = '<nav><button id="schedule">Schedule</button><button id="vto">VTO</button></nav>';
function setup(html, engine=false, options={}) {
  const dom = new JSDOM(`<main>${html}</main>`, {url:'https://atoz.amazon.work/voluntary_time_off',runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window;
  w.HTMLElement.prototype.getBoundingClientRect = function(){return {width:100,height:30,top:0,left:0};};
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent;}});
  const clock = FakeTimers.withGlobal(w).install({now:100000,toFake:['Date','setTimeout','clearTimeout','setInterval','clearInterval']});
  const stored = {armed:true,paused:false,autoConfirm:true,soundEnabled:false,notificationsEnabled:true,tabFlashEnabled:false,...options};
  const notices=[];
  w.chrome={runtime:{getManifest:()=>({version:'4.6.5'}),sendMessage:async m=>{notices.push(m);return {ok:true};}},storage:{local:{get:async defaults=>({...defaults,...stored}),set:async patch=>Object.assign(stored,patch)},onChanged:{addListener(){}}}};
  w.VTOLicense={waitForValid:async()=>true,startWatch(){},requireValid:async()=>({valid:true})};
  w.eval(source('reliability_465.js'));
  if(engine){w.eval(source('session_guard_464.js'));w.eval(source('vto_engine_450.js'));}
  return {w,R:w.VTOReliability,clock,stored,notices,close(){clock.uninstall();w.close();}};
}
test('filled, fresh, mixed and identical-time cards remain separate',()=>{
  const e=setup(card('VTO filled','<button disabled>Accept VTO</button>')+card());
  const offers=e.R.offers(); assert.equal(offers.length,2); assert.deepEqual(Array.from(offers,o=>o.classification),['OLD','LIVE']); e.close();
});
test('hidden filled labels do not contaminate fresh cards; contradictory visible state stays unknown',()=>{
  const e=setup(card('<span hidden>VTO filled</span>')+card('VTO filled'));
  assert.deepEqual(Array.from(e.R.offers(),o=>o.classification),['LIVE','UNKNOWN']);e.close();
});
test('accessible labels, role buttons, Unicode dashes, hour-only ranges and overnight durations',()=>{
  const e=setup(card('','<div role="button" aria-label="Claim VTO"></div>','10pm−2am'));
  const o=e.R.offers()[0];assert.equal(o.classification,'LIVE');assert.equal(o.hours,4);e.close();
});
test('disabled ancestors and misleading Cancel/Do not accept controls are excluded',()=>{
  const e=setup(card('','<div aria-disabled="true"><button>Accept VTO</button></div><button>Do not accept VTO</button>'));
  assert.equal(e.R.offers()[0].classification,'UNKNOWN'); e.close();
});
test('session continuation is scoped to modal; unrelated Continue is untouched',()=>{
  const e=setup('<button id="other">Continue</button><div role="dialog">Are you still there? You will automatically be logged out.<button id="stay">Stay logged in</button></div>');
  let other=0,stay=0;e.w.document.querySelector('#other').onclick=()=>other++;e.w.document.querySelector('#stay').onclick=()=>stay++;
  e.w.eval(source('session_guard_464.js'));assert.equal(stay,1);assert.equal(other,0);e.w.VTOSessionGuard.check();assert.equal(stay,1);e.close();
});
test('login required without session words alerts and never clicks',()=>{
  const e=setup('<h1>Sign in</h1><input type="password"><button>Continue</button>');
  let clicks=0;e.w.document.querySelector('button').onclick=()=>clicks++;e.w.eval(source('session_guard_464.js'));
  assert.equal(e.R.session().kind,'AUTH_REQUIRED');assert.equal(clicks,0);assert.equal(e.notices.length,1);e.close();
});
test('MFA and CAPTCHA block continuation, including open shadow roots',()=>{
  const e=setup('<div role="dialog">Stay logged in<button>Continue</button></div><div id="host"></div>');
  e.w.document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<input autocomplete="one-time-code">';
  assert.equal(e.R.session().kind,'AUTH_REQUIRED');e.close();
});
test('open shadow DOM session modal supported',()=>{
  const e=setup('<div id="host"></div>');e.w.document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<div role="dialog">Are you still there?<button>Stay signed in</button></div>';
  assert.equal(e.R.session().kind,'PROMPT');assert.equal(e.R.label(e.R.session().button),'stay signed in');e.close();
});
test('confirmation requires selected offer and matching VTO context',()=>{
  const e=setup(card()+'<button>Confirm</button>');const o=e.R.offers()[0];assert.equal(e.R.confirmation(o),null);assert.equal(e.R.confirmation(null),null);
  e.w.document.body.insertAdjacentHTML('beforeend',confirmation);assert.equal(e.R.confirmation(o).id,'confirm');
  e.w.document.querySelector('[role="dialog"] p').textContent='3:30pm–6:30pm';assert.equal(e.R.confirmation(o),null);e.close();
});
test('old/hidden success and filled state never verify a new acceptance',()=>{
  const e=setup(card()+success);const o=e.R.offers()[0];const baseline=new Set(e.R.successes().map(x=>x.text));assert.equal(e.R.freshSuccess(baseline,o),undefined);
  e.w.document.querySelector('[role="status"]').remove();e.w.document.body.insertAdjacentHTML('beforeend',success);assert.equal(e.R.freshSuccess(baseline,o),undefined);
  e.w.document.querySelector('[role="status"]').hidden=true;assert.equal(e.R.freshSuccess(new Set(),o),undefined);e.close();
});
test('real engine opens, confirms once, waits past refresh deadline, then verifies once',async()=>{
  const e=setup(nav+card(),true);let opens=0,confirms=0,refreshes=0;
  e.w.document.querySelector('article button').onclick=()=>{opens++;e.w.document.querySelector('main').insertAdjacentHTML('beforeend',confirmation);e.w.document.querySelector('#confirm').onclick=()=>confirms++;};
  e.w.document.querySelector('#schedule').onclick=()=>refreshes++;
  await e.clock.tickAsync(12000);assert.equal(opens,1);assert.equal(confirms,1);assert.equal(refreshes,0);assert.equal(e.stored.acceptedThisArm||0,0);
  e.w.document.querySelector('main').insertAdjacentHTML('beforeend',success);await e.clock.tickAsync(1500);assert.equal(e.stored.acceptedThisArm,1);assert.equal(e.stored.armed,false);
  await e.clock.tickAsync(3000);assert.equal(e.stored.acceptedThisArm,1);assert.ok(e.R.events.some(x=>x.reason==='ACCEPTED_FRESH_SUCCESS'));e.close();
});
test('confirmation timeout pauses without retry or refresh',async()=>{
  const e=setup(nav+card(),true);let confirms=0,refreshes=0;
  e.w.document.querySelector('article button').onclick=()=>{e.w.document.querySelector('main').insertAdjacentHTML('beforeend',confirmation);e.w.document.querySelector('#confirm').onclick=()=>confirms++;};
  e.w.document.querySelector('#schedule').onclick=()=>refreshes++;
  await e.clock.tickAsync(36000);assert.equal(confirms,1);assert.equal(refreshes,0);assert.equal(e.stored.paused,true);assert.equal(e.stored.acceptedThisArm||0,0);e.close();
});
test('Auto Confirm OFF and Test Mode do not submit',async()=>{
  for(const options of [{autoConfirm:false},{testMode:true}]){
    const e=setup(nav+card(),true,options);let opens=0,confirms=0;
    e.w.document.querySelector('article button').onclick=()=>{opens++;e.w.document.querySelector('main').insertAdjacentHTML('beforeend',confirmation);e.w.document.querySelector('#confirm').onclick=()=>confirms++;};
    await e.clock.tickAsync(6000);assert.equal(confirms,0);assert.equal(opens,options.testMode?0:1);e.close();
  }
});
test('5 second minimum refresh and session prompt during navigation cancels remaining navigation',async()=>{
  const e=setup(nav+'<p>No opportunities available</p>',true,{refreshSeconds:1});let schedule=0,vto=0;
  e.w.document.querySelector('#schedule').onclick=()=>{schedule++;e.w.document.querySelector('main').insertAdjacentHTML('beforeend','<div role="dialog">Are you still there?</div>');};
  e.w.document.querySelector('#vto').onclick=()=>vto++;
  await e.clock.tickAsync(4999);assert.equal(schedule,0);await e.clock.tickAsync(2000);assert.equal(schedule,1);assert.equal(vto,0);e.close();
});
test('diagnostic events have deterministic order and bounded history',()=>{
  const e=setup('');for(let i=0;i<205;i++) e.R.event('DETECT','NO_CARDS',2);assert.equal(e.R.events.length,200);assert.equal(e.R.events[0].seq,6);assert.equal(e.R.events[199].at,100000);e.close();
});
test('interrupted attempt survives reload and prevents reacceptance',async()=>{
  const e=setup(card(),true,{acceptancePending:true});let clicks=0;e.w.document.querySelector('article button').onclick=()=>clicks++;
  await e.clock.tickAsync(6000);assert.equal(clicks,0);assert.equal(e.stored.paused,true);assert.ok(e.R.events.some(x=>x.reason==='INTERRUPTED_ATTEMPT_CHECK_AMAZON'));e.close();
});
test('an existing confirmation modal cannot be mistaken for an offer',()=>{
  const e=setup(confirmation);assert.equal(e.R.offers().length,0);e.close();
});
test('direct offer acceptance can verify, while disappearance alone cannot',async()=>{
  for(const succeeds of [true,false]){
    const e=setup(card(),true);
    e.w.document.querySelector('article button').onclick=()=>{e.w.document.querySelector('article').remove();if(succeeds)e.w.document.querySelector('main').insertAdjacentHTML('beforeend',success);};
    await e.clock.tickAsync(1500);assert.equal(e.stored.acceptedThisArm||0,succeeds?1:0);e.close();
  }
});
test('session continuation is bounded and dismissal recorded only after modal disappears',async()=>{
  const e=setup('<div role="dialog">Are you still there?<button>Stay logged in</button></div>');let clicks=0;e.w.document.querySelector('button').onclick=()=>clicks++;
  e.w.eval(source('session_guard_464.js'));await e.clock.tickAsync(15000);assert.equal(clicks,3);assert.ok(!e.R.events.some(x=>x.reason==='PROMPT_DISMISSED'));
  e.w.document.querySelector('[role="dialog"]').remove();await e.clock.tickAsync(500);assert.ok(e.R.events.some(x=>x.reason==='PROMPT_DISMISSED'));e.close();
});
test('Next then Confirm may reuse the same DOM button without duplicate final submission',async()=>{
  const e=setup(card(),true);let next=0,final=0;
  e.w.document.querySelector('article button').onclick=()=>{
    e.w.document.querySelector('main').insertAdjacentHTML('beforeend',confirmation.replace('id="confirm">Confirm','id="confirm">Next'));
    const button=e.w.document.querySelector('#confirm');button.onclick=()=>{if(button.textContent==='Next'){next++;button.textContent='Confirm';}else{final++;e.w.document.querySelector('main').insertAdjacentHTML('beforeend',success);}};
  };
  await e.clock.tickAsync(4000);assert.equal(next,1);assert.equal(final,1);assert.equal(e.stored.acceptedThisArm,1);e.close();
});
test('open navigation drawer implemented as dialog refreshes repeatedly without manual close',async()=>{
  const e=setup('<div role="dialog"><button id="schedule">Schedule</button><button id="vto">VTO</button></div><p>No opportunities available</p>',true);
  let schedule=0,vto=0;e.w.document.querySelector('#schedule').onclick=()=>schedule++;e.w.document.querySelector('#vto').onclick=()=>vto++;
  await e.clock.tickAsync(14000);assert.ok(schedule>=2,'Schedule navigation must repeat with drawer open');assert.equal(vto,schedule);e.close();
});
test('refresh opens closed drawer, selects Schedule, reopens drawer, then selects VTO',async()=>{
  const e=setup('<button id="menu" aria-label="Open menu">☰</button><p>No opportunities available</p>',true);let opens=0,schedule=0,vto=0;
  e.w.document.querySelector('#menu').onclick=()=>{
    opens++;e.w.document.body.insertAdjacentHTML('beforeend','<div role="dialog" aria-label="Navigation menu"><nav><div role="menuitem" id="schedule">Schedule</div><div role="menuitem" id="vto">VTO</div></nav></div>');
    e.w.document.querySelector('#schedule').onclick=()=>{schedule++;e.w.document.querySelector('[role="dialog"]').remove();};
    e.w.document.querySelector('#vto').onclick=()=>{vto++;e.w.document.querySelector('[role="dialog"]').remove();};
  };
  await e.clock.tickAsync(14000);assert.ok(schedule>=2);assert.equal(vto,schedule);assert.equal(opens,2*schedule);e.close();
});
