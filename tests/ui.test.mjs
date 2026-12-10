import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {groups,plans,depositChoices} from '../src/catalog.js';
const file=p=>{const source=readFileSync(new URL('../public/'+p,import.meta.url),'utf8');return p==='shared.js'?readFileSync(new URL('../public/fees.js',import.meta.url),'utf8').replaceAll('export ','')+'\n'+source.replace(/^import[^\n]*\n/gm,'').replace(/^\{[^}]+\};$/m,''):source;};
function page(html){const dom=new JSDOM(html,{url:'https://emba.bcb.com.tw',runScripts:'outside-only'});const w=dom.window;w.HTMLElement.prototype.scrollIntoView=()=>{};return {dom,w};}
const config={groups,plans,depositChoices,state:'open',settings:{contact:'',opens_at:null,closes_at:null}};
const tick=()=>new Promise(r=>setTimeout(r,30));

test('首頁報名查詢以姓名級別組別查詢且只顯示有無紀錄',async()=>{
 const {w}=page(file('index.html'));
 let query;
 w.fetch=async(path,options)=>({ok:true,json:async()=>path==='/api/config'?config:(query=JSON.parse(options.body),{registered:true})});
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('registration-lookup.js').replace(/^import[^\n]*\n/gm,''));
 await tick();
 const form=w.document.querySelector('#registration-lookup-form');
 assert.equal(w.document.querySelector('.hero').nextElementSibling.id,'registration-lookup');
 assert.equal(w.document.querySelector('.lookup-entry').getAttribute('href'),'/lookup.html');
 assert.equal(w.document.querySelector('nav a[href="/lookup.html"]').textContent,'報名查詢');
 assert.equal(form.querySelector('button').disabled,false);
 assert.ok([...form.elements.group.options].some(option=>option.value==='企業管理組'));
 form.elements.name.value='測試校友';form.elements.grade.value='91';form.elements.group.value='企業管理組';
 form.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
 assert.deepEqual(query,{name:'測試校友',grade:'91',group:'企業管理組'});
 assert.equal(w.document.querySelector('#registration-lookup-result').textContent,'已查到報名資料');
 assert.equal(w.document.querySelector('#registration-lookup-result').textContent.includes('0912345678'),false);
});
test('獨立報名查詢頁開啟即顯示表單並可查詢',async()=>{
 const {w}=page(file('lookup.html'));
 w.fetch=async(path)=>({ok:true,json:async()=>path==='/api/config'?config:{registered:false}});
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('registration-lookup.js').replace(/^import[^\n]*\n/gm,''));
 await tick();
 const form=w.document.querySelector('#registration-lookup-form');
 assert.equal(form.querySelector('button').disabled,false);
 assert.equal(form.closest('section').hasAttribute('data-reveal'),false);
 form.elements.name.value='不存在的來賓';form.elements.grade.value='113';form.elements.group.value='企業管理組';
 form.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
 assert.equal(w.document.querySelector('#registration-lookup-result').textContent,'未查到報名資料');
});
test('報名頁動態欄位、贊助金額及送出確認',async()=>{const {w}=page(file('index.html'));let sent;w.fetch=async(path,opts)=>({ok:true,json:async()=>path==='/api/config'?config:(sent=JSON.parse(opts.body),{id:'TEST-001'})});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('app.js').replace(/^import[^\n]*\n/gm,''));await tick();const form=w.document.querySelector('#form');assert.equal(form.hidden,false);assert.ok(w.document.querySelector('.fee-grid').textContent.includes('校友/在校生報名'));assert.equal(w.document.querySelector('#fees h2').textContent,'報名費用及退費機制說明');assert.match(w.document.querySelector('#fees').textContent,/活動當日完成報到後至晚上 20:30 止/);assert.match(w.document.querySelector('#fees').textContent,/認桌費用屬贊助性質，不予退還/);const groupInfo=w.document.querySelector('#site-header .group-signup-top');assert.match(groupInfo.textContent,/歡迎班上團體報名/);assert.equal(groupInfo.href,'https://lin.ee/VlPM8ui');const registrationInfo=w.document.querySelector('#registration .registration-group-note');assert.match(registrationInfo.textContent,/歡迎班上團體報名/);assert.equal(registrationInfo.querySelector('a').href,'https://lin.ee/VlPM8ui');
 const change=(name,value)=>{form.elements[name].value=value;form.dispatchEvent(new w.Event('change'));};assert.equal(form.elements.title.closest('.field').hidden,true);change('grade','其他');assert.equal(form.elements.gradeOther.required,true);change('grade','91');assert.equal(form.elements.gradeOther.required,false);
 form.querySelector('[name=companion][value=yes]').checked=true;change('countSelect','2');form.querySelector('[name=sponsor][value=yes]').checked=true;form.querySelector('[name=sponsorPlan][value=gold]').checked=true;form.dispatchEvent(new w.Event('change'));assert.equal(w.document.querySelector('#total').textContent,'NT$206,000');
 form.querySelector('[name=sponsorPlan][value=product]').checked=true;form.dispatchEvent(new w.Event('change'));assert.equal(w.document.querySelector('#total').textContent,'NT$6,000');
 form.querySelector('[name=sponsorPlan][value=custom]').checked=true;change('sponsorAmount','500');assert.equal(form.elements.sponsorAmount.required,true);assert.equal(w.document.querySelector('#total').textContent,'NT$6,500');
 form.querySelector('[name=sponsor][value=no]').checked=true;form.dispatchEvent(new w.Event('change'));assert.equal(form.elements.sponsorAmount.required,false);form.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(sent.data.companionCount,2);assert.equal(sent.data.sponsor,false);assert.match(w.document.querySelector('#confirmation').textContent,/TEST-001/);
});
test('截止頁不顯示表單',async()=>{const {w}=page(file('index.html'));w.fetch=async()=>({ok:true,json:async()=>({...config,state:'closed'})});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('app.js').replace(/^import[^\n]*\n/gm,''));await tick();assert.equal(w.document.querySelector('#form').hidden,true);assert.match(w.document.querySelector('#availability').textContent,/報名已截止/);});
test('後台同權限工作人員看不到帳號管理、資料開啟與送出',async()=>{const {w}=page(file('admin.html'));const d={name:'測試',grade:'91',group:'企業管理組',phone:'0912345678',email:'a@example.org',diet:'葷食',companion:false,companionCount:0,remittance:'123',transferDate:'2026-10-14',depositChoice:depositChoices[0],sponsor:false,sponsorAmount:0,sponsorPlan:'',note:'',agree:true};const r={id:'TEST-001',data:d,payment_status:'pending',checked_in:0,deposit_status:'pending',revision:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};let saved;w.fetch=async(path,opts)=>({ok:true,json:async()=>path==='/api/me'?{email:'staff@example.org',super:false}:path==='/api/config'?config:path==='/api/admin/registrations'?[r]:(saved=JSON.parse(opts.body),{ok:true})});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();assert.equal(w.document.querySelector('#accounts-tab').hidden,true);w.document.querySelector('[data-id]').click();await tick();const f=w.document.querySelector('#edit');assert.ok(f);f.elements.payment_status.value='confirmed';f.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(saved.payment_status,'confirmed');assert.equal(saved.data.agree,true);});

test('管理者可用既有欄位手動新增報名資料',async()=>{
 const {w}=page(file('admin.html'));let saved;
 w.fetch=async(path,opts)=>{let value;if(path==='/api/me')value={email:'staff@example.org',super:false};else if(path==='/api/config')value=config;else if(path==='/api/admin/registrations')value=[];else if(path==='/api/admin/registrations/manual'){saved=JSON.parse(opts.body);value={id:'MANUAL-001',created:1};}else value={ok:true};return {ok:true,json:async()=>value};};
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();w.document.querySelector('[data-tab="add-registration"]').click();await tick();
 const f=w.document.querySelector('#manual-registration');assert.ok(f);f.elements.name.value='手動報名';f.elements.phone.value='0912345678';f.elements.email.value='manual@example.org';f.elements.grade.value='91';f.elements.group.value='企業管理組';f.querySelector('[name=diet][value="葷食"]').checked=true;f.querySelector('[name=companion][value="no"]').checked=true;f.querySelector('[name=sponsor][value="no"]').checked=true;f.querySelector('[name=depositChoice]').checked=true;f.elements.remittance.value='00123';f.elements.transferDate.value='2026-11-12';f.elements.agree.checked=true;f.querySelector('button[type=submit]').click();await tick();assert.equal(saved.data.name,'手動報名');assert.equal(saved.data.remittance,'00123');assert.equal(saved.sendReceived,false);
});

test('CSV 匯入保留匯款前導零並轉換欄位',async()=>{
 const {w}=page(file('admin.html'));let imported;w.confirm=()=>true;const headers=['報名方式','報名身分','姓名','聯絡電話','電子郵件','級別','其他級別','組別','其他組別','單位名稱','職稱','餐食選擇','是否攜眷','攜眷人數','匯款帳號後五碼','匯款日期','保證金處理方式','認桌桌數','名單提供方式','認桌名單 JSON','是否贊助','贊助方案','自行填寫贊助金額','同意收費及退款規定','備註'];const values=['individual','alumni','CSV校友','0912345678','csv@example.org','91','','企業管理組','','','','葷食','否','0','00123','2026-11-12',depositChoices[0],'1','','','否','','','是','電話確認, 已同意'];
 w.fetch=async(path,opts)=>{let value;if(path==='/api/me')value={email:'staff@example.org',super:false};else if(path==='/api/config')value=config;else if(path==='/api/admin/registrations/import'){imported=JSON.parse(opts.body);value={created:1,ids:['CSV-001']};}else if(path==='/api/admin/registrations')value=[];else value={ok:true};return {ok:true,json:async()=>value};};
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();w.document.querySelector('[data-tab="add-registration"]').click();await tick();const f=w.document.querySelector('#csv-registration'),csvCell=x=>'"'+x.replaceAll('"','""')+'"',csv=headers.map(csvCell).join(',')+'\r\n'+values.map(csvCell).join(',')+'\r\n';Object.defineProperty(f.elements.csv,'files',{value:[{size:csv.length,text:async()=>csv}]});f.onsubmit({preventDefault(){},currentTarget:f,submitter:f.querySelector('button[type=submit]')});await tick();assert.equal(imported.rows.length,1);assert.equal(imported.rows[0].remittance,'00123');assert.equal(imported.rows[0].note,'電話確認, 已同意');assert.equal(imported.rows[0].attendeeType,'alumni');
});

test('對帳人員只看到對帳導覽並可確認匯款',async()=>{const {w}=page(file('admin.html'));const r={id:'RECON-001',name:'對帳測試',registrationType:'individual',tableCount:1,remittance:'01234',transferDate:'2026-10-15',amount:1000,payment_status:'pending',revision:4,created_at:new Date().toISOString()};let saved;w.confirm=()=>true;w.fetch=async(path,opts)=>({ok:true,json:async()=>path==='/api/me'?{email:'recon@example.org',super:false,role:'reconciliation'}:path==='/api/config'?config:path==='/api/admin/reconciliations'?[r]:(saved={path,body:JSON.parse(opts.body)},{ok:true})});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();assert.equal(w.document.querySelector('[data-tab="reconciliation"]').hidden,false);assert.equal(w.document.querySelector('[data-tab="registrations"]').hidden,true);assert.equal(w.document.querySelector('[data-tab="accounts"]').hidden,true);const list=w.document.querySelector('#reconcile-list');assert.match(list.textContent,/對帳測試/);assert.match(list.textContent,/01234/);assert.match(list.textContent,/NT\$1,000/);list.querySelector('[data-status]').value='confirmed';list.querySelector('[data-save-reconcile]').click();await tick();assert.equal(saved.path,'/api/admin/reconciliation/RECON-001');assert.deepEqual(saved.body,{revision:4,payment_status:'confirmed'});});

test('貴賓師長免本人保證金、攜眷收費並要求職稱',async()=>{const {w}=page(file('index.html'));w.fetch=async()=>({ok:true,json:async()=>config});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('app.js').replace(/^import[^\n]*\n/gm,''));await tick();const f=w.document.querySelector('#form'),change=()=>f.dispatchEvent(new w.Event('change'));f.querySelector('[name=registrationType][value=guest]').checked=true;change();assert.equal(f.elements.title.closest('.field').hidden,false);assert.equal(f.elements.title.required,true);assert.deepEqual(Array.from(f.elements.attendeeType.options,o=>o.value),['teacher','guest']);f.elements.attendeeType.value='teacher';change();assert.equal(w.document.querySelector('#total').textContent,'NT$0');assert.equal(f.elements.remittance.required,false);f.querySelector('[name=companion][value=yes]').checked=true;f.elements.countSelect.value='1';change();assert.equal(w.document.querySelector('#total').textContent,'NT$2,500');});

test('報名方式三選項、認桌名單身分欄位與稍後提供名單',async()=>{
 const {w}=page(file('index.html'));let sent;w.fetch=async(path,opts)=>({ok:true,json:async()=>path==='/api/config'?config:(sent=JSON.parse(opts.body),{id:'TABLE-TEST',paymentRequired:true})});w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('app.js').replace(/^import[^\n]*\n/gm,''));await tick();const f=w.document.querySelector('#form');
 const change=()=>f.dispatchEvent(new w.Event('change'));f.querySelector('[name=registrationType][value=table]').checked=true;f.elements.grade.value='91';f.elements.group.value='企業管理組';change();assert.equal(w.document.querySelector('#total').textContent,'NT$20,000');assert.equal(f.elements.grade.required,true);assert.equal(f.elements.remittance.required,true);assert.equal(f.querySelector('[name=depositChoice]').disabled,true);assert.match(f.querySelector('[name=diet]').closest('fieldset').textContent,/整桌餐食/);
 assert.ok(f.querySelector('.registration-type').textContent.includes('校友/在校生報名'));assert.ok(f.querySelector('.registration-type').textContent.includes('貴賓/師長報名'));assert.ok(f.querySelector('.registration-type').textContent.includes('認桌贊助方案'));
 f.elements.rosterStatus.value='complete';f.elements.tableCount.value='2';change();assert.equal(f.querySelectorAll('[data-member=name]:required').length,20);assert.equal(f.querySelectorAll('[data-member=phone]:required').length,20);const last=f.querySelectorAll('.roster-member')[19];last.querySelector('[data-member=role]').value='teacher';change();assert.equal(last.querySelector('[data-member=grade]').required,false);assert.equal(last.querySelector('[data-member=unitName]').required,true);
 f.elements.rosterStatus.value='pending';change();f.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(sent.data.rosterStatus,'pending');assert.deepEqual(Array.from(sent.data.participants),[]);assert.equal(sent.data.companionCount,0);assert.equal(sent.data.tableCount,2);assert.equal(sent.data.grade,'91');assert.equal(sent.data.group,'企業管理組');
});

test('刪除報名前確認，可取消並傳送資料版本',async()=>{
 const {w}=page(file('admin.html'));const d={name:'刪除測試',grade:'91',group:'企業管理組',phone:'0900000000',email:'delete@example.invalid',diet:'葷食',companion:false,companionCount:0,remittance:'123',transferDate:'2026-10-14',depositChoice:depositChoices[0],sponsor:false,sponsorAmount:0,note:'',agree:true};
 const row={id:'DELETE-TEST',data:d,payment_status:'pending',checked_in:0,deposit_status:'pending',revision:3,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};let removed=false,request;
 w.fetch=async(path,opts)=>({ok:true,json:async()=>{if(opts?.method==='DELETE'){request={path,...opts};removed=true;return {ok:true};}return path==='/api/me'?{email:'staff@example.org',super:false}:path==='/api/config'?config:path==='/api/admin/registrations'?(removed?[]:[row]):{};}});
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();w.document.querySelector('[data-id]').click();await tick();
 w.confirm=()=>false;w.document.querySelector('#delete-registration').click();await tick();assert.equal(request,undefined);
 w.confirm=message=>{assert.match(message,/DELETE-TEST/);assert.match(message,/無法復原/);return true;};w.document.querySelector('#delete-registration').click();await tick();
 assert.equal(request.method,'DELETE');assert.deepEqual(JSON.parse(request.body),{revision:3});assert.equal(w.document.querySelector('[data-id]'),null);
});

test('保證金名單狀態與快速退還按鈕',async()=>{
 const {w}=page(file('admin.html'));const base={name:'退款測試',grade:'91',group:'企業管理組',phone:'0900000000',email:'refund@example.invalid',diet:'葷食',companion:false,companionCount:0,remittance:'123',transferDate:'2026-10-14',depositChoice:depositChoices[0],sponsor:false,sponsorAmount:0,note:'',agree:true};
 const records=[{id:'REFUND',data:base,payment_status:'confirmed',checked_in:1,deposit_status:'pending',revision:2,table_number:'A01',created_at:new Date().toISOString()}, {id:'DONATE',data:{...base,depositChoice:depositChoices[1]},payment_status:'confirmed',checked_in:1,deposit_status:'pending',revision:1,created_at:new Date().toISOString()}, {id:'PAID',data:base,payment_status:'confirmed',checked_in:1,deposit_status:'cash',revision:1,created_at:new Date().toISOString()}];let saved;
 w.fetch=async(path,opts)=>({ok:true,json:async()=>{if(opts?.method==='PUT'){saved=JSON.parse(opts.body);records[0].deposit_status='cash';return {ok:true};}return path==='/api/me'?{email:'staff@example.org',super:false}:path==='/api/config'?config:records;}});
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();const list=w.document.querySelector('#list');assert.match(list.textContent,/未退還/);assert.match(list.textContent,/免退還/);assert.match(list.textContent,/已退還/);assert.match(list.textContent,/A01/);assert.equal(list.querySelectorAll('[data-refund]').length,1);
 w.confirm=()=>true;list.querySelector('[data-refund]').click();await tick();assert.deepEqual(saved,{revision:2,deposit_status:'cash'});assert.equal(w.document.querySelector('[data-refund]'),null);assert.ok(w.document.querySelector('button[disabled]').textContent.includes('CSV'));
});

test('後台總覽清楚顯示單位及認桌成員姓名電話身分',async()=>{
 const {w}=page(file('admin.html')),d={registrationType:'table',attendeeType:'alumni',name:'認桌負責人',grade:'91',group:'企業管理組',unitName:'主辦單位',phone:'0911111111',email:'table@example.org',diet:'葷食',companion:false,companionCount:0,tableCount:1,rosterStatus:'complete',participants:[{name:'名單成員甲',phone:'0922222222',role:'teacher',unitName:'中興大學'}],depositChoice:'免收保證金',sponsor:false,sponsorAmount:0,sponsorPlan:'',note:'',agree:true};
 const r={id:'TABLE-ADMIN',data:d,payment_status:'pending',checked_in:0,deposit_status:'pending',revision:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
 w.fetch=async path=>({ok:true,json:async()=>path==='/api/me'?{email:'staff@example.org',super:false}:path==='/api/config'?config:[r]});
 w.eval(file('shared.js').replaceAll('export ','')+'\n'+file('admin.js').replace(/^import[^\n]*\n/gm,''));await tick();const list=w.document.querySelector('#list');
 assert.match(list.textContent,/單位：主辦單位/);assert.match(list.textContent,/查看認桌名單（1 人）/);list.querySelector('summary').click();assert.match(list.textContent,/名單成員甲/);assert.match(list.textContent,/0922222222/);assert.match(list.textContent,/中興大學/);
 const search=w.document.querySelector('#search');search.value='名單成員甲';search.dispatchEvent(new w.Event('input'));assert.equal(w.document.querySelectorAll('#list tr').length,1);assert.match(list.textContent,/認桌負責人/);
});
