import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.js';
import {PNG} from 'pngjs';
import jsQR from 'jsqr';
import {validateData,registrationState,depositChoices,groups} from '../src/catalog.js';
import {fees,individualAttendeeTypes,tableAttendeeTypes} from '../public/fees.js';
const origin='https://emba.bcb.com.tw';
const testPassword='test-only-long-password';
const sample=()=>({name:'測試校友',grade:'91',group:'企業管理組',phone:'0912345678',email:'test@example.org',remittance:'00123 extra',transferDate:'2026-10-14',diet:'葷食',companion:false,companionCount:0,depositChoice:depositChoices[0],sponsor:false,agree:true});
const preassignMigration='0007_preassign_event_refund_numbers.sql';
const migrationFiles=['0001_initial.sql','0002_password_login.sql','0003_table_number.sql','0004_reconciliation_role.sql','0005_event_check_in.sql','0006_event_refund_numbers.sql',preassignMigration];
function setup(migrations=migrationFiles){const db=new DatabaseSync(':memory:');for(const f of migrations)db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));const DB={async batch(statements){db.exec('BEGIN');try{const results=[];for(const stmt of statements)results.push(await stmt.all());db.exec('COMMIT');return results;}catch(err){db.exec('ROLLBACK');throw err;}},prepare(sql){const stmt=db.prepare(sql);let args=[];return {bind(...a){args=a;return this;},async first(){return stmt.get(...args)||null;},async all(){return {results:stmt.all(...args)};},async run(){return stmt.run(...args);}};}};const env={DB,SITE_ORIGIN:origin,SUPER_ADMIN_EMAIL:'owenhsu626@gmail.com',ADMIN_INITIAL_PASSWORD:testPassword,EMAIL_FROM_NAME:'活動小組',EMAIL_FROM:'test@example.org',RESEND_API_KEY:'test',ASSETS:{fetch:()=>new Response('static')}};const pending=[];const ctx={waitUntil(p){pending.push(p);}};async function call(path,method='GET',data,cookie){const r=await worker.fetch(new Request(origin+path,{method,headers:{...(method!=='GET'?{origin,'Content-Type':'application/json'}:{}),...(cookie?{cookie}:{})},body:data?JSON.stringify(data):undefined}),env,ctx);await Promise.all(pending.splice(0));return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')};}return {db,env,call};}
test('資料驗證保留不限制字数匯款欄位、級別與攜伴條件',()=>{assert.equal(validateData(sample()).remittance,'00123 extra');assert.throws(()=>validateData({...sample(),grade:'90'}));assert.throws(()=>validateData({...sample(),companion:true,companionCount:0}));assert.throws(()=>validateData({...sample(),transferDate:'2026-02-30'}));assert.throws(()=>validateData({...sample(),agree:false}));assert.equal(validateData({...sample(),sponsor:true,sponsorPlan:'gold',sponsorAmount:1}).sponsorAmount,200000);});
test('事業經營組可用於校友報名及認桌名單',()=>{assert.ok(groups.includes('事業經營組'));assert.equal(validateData({...sample(),group:'事業經營組'}).group,'事業經營組');});
test('時間邊界及空白截止',()=>{assert.equal(registrationState({}), 'open');assert.equal(registrationState({opens_at:'2030-01-01'},0),'upcoming');assert.equal(registrationState({closes_at:'2026-01-01'},Date.parse('2026-01-01')),'closed');});
test('報名儲存、同一 Email 多次報名、送出重試不產生重複與截止',async()=>{const s=setup();const old=globalThis.fetch;globalThis.fetch=async()=>new Response('{}');try{const key=crypto.randomUUID();let r=await s.call('/api/register','POST',{data:sample(),submissionKey:key});assert.equal(r.status,201);r=await s.call('/api/register','POST',{data:sample(),submissionKey:key});assert.equal(r.body.duplicate,true);r=await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()});assert.equal(r.status,201);assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,2);assert.equal(s.db.prepare("SELECT count(*) c FROM emails WHERE status='sent'").get().c,2);s.db.exec("UPDATE settings SET closes_at='2000-01-01T00:00:00Z'");assert.equal((await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()})).status,409);}finally{globalThis.fetch=old;}});
test('密碼登入、後台授權、匯款確認通知、報到、保證金、並行修改及帳號停用',async()=>{const s=setup();let code,confirmedMail;const old=globalThis.fetch;globalThis.fetch=async(url,options)=>{const b=JSON.parse(options.body);if(b.subject==='後台登入驗證碼')code=b.html.match(/<strong>(\d{6})/)[1];if(b.subject.startsWith('匯款已確認'))confirmedMail=b.html;return new Response('{}');};try{
 assert.equal((await s.call('/api/admin/registrations')).status,401);
 let r=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});assert.equal(r.status,200);const cookie=r.cookie.split(';')[0];assert.equal((await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:'wrong-password'})).status,401);
 await s.call('/api/admin/accounts','POST',{email:'staff@example.org',password:testPassword},cookie);r=await s.call('/api/login','POST',{email:'staff@example.org',password:testPassword});const staffCookie=r.cookie.split(';')[0];assert.equal((await s.call('/api/admin/accounts','GET',undefined,staffCookie)).status,403);
 const reg=await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()});const path='/api/admin/registration/'+reg.body.id;
 assert.equal((await s.call(path,'PUT',{revision:1,checked_in:1},staffCookie)).status,400);
 assert.equal((await s.call(path,'PUT',{revision:1,payment_status:'confirmed'},staffCookie)).status,200);
 assert.equal(s.db.prepare("SELECT count(*) c FROM emails WHERE kind='confirmed' AND status='sent'").get().c,1);
 assert.equal((await s.call(path,'PUT',{revision:1,checked_in:1},staffCookie)).status,409);
 assert.equal((await s.call(path,'PUT',{revision:2,checked_in:1,deposit_status:'cash'},staffCookie)).status,200);
 const entry=s.db.prepare('SELECT * FROM registrations').get();assert.equal(entry.deposit_status,'cash');assert.equal(s.db.prepare('SELECT count(*) c FROM audit').get().c,3);
 const qr=await worker.fetch(new Request(origin+'/ticket/'+entry.ticket+'.svg'),s.env,{waitUntil(){}});assert.equal(qr.status,200);assert.match(await qr.text(),/<svg/);
 const pngResponse=await worker.fetch(new Request(origin+'/ticket/'+entry.ticket+'.png'),s.env,{waitUntil(){}});assert.equal(pngResponse.status,200);assert.equal(pngResponse.headers.get('content-type'),'image/png');const png=PNG.sync.read(Buffer.from(await pngResponse.arrayBuffer()));const decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height);assert.equal(decoded.data,origin+'/admin.html?ticket='+entry.ticket);assert.ok(confirmedMail.includes('/ticket/'+entry.ticket+'.png'));assert.ok(!confirmedMail.includes('.svg'));
 const ticketPage=await worker.fetch(new Request(origin+'/ticket/'+entry.ticket),s.env,{waitUntil(){}});assert.ok((await ticketPage.text()).includes(entry.ticket+'.png'));
 assert.equal((await worker.fetch(new Request(origin+'/ticket/missing.png'),s.env,{waitUntil(){}})).status,404);
 await s.call('/api/admin/accounts','POST',{email:'staff@example.org',active:false},cookie);assert.equal((await s.call('/api/admin/registrations','GET',undefined,staffCookie)).status,401);
 }finally{globalThis.fetch=old;}});
test('寄信失敗保存通知紀錄、未知登入信箱無寄信與跨站寫入拒絕',async()=>{const s=setup();const old=globalThis.fetch;globalThis.fetch=async()=>new Response('',{status:500});try{await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()});assert.equal(s.db.prepare('SELECT status FROM emails').get().status,'failed');assert.equal((await s.call('/api/login','POST',{email:'outsider@example.org',password:testPassword})).status,401);const r=await worker.fetch(new Request(origin+'/api/register',{method:'POST',headers:{origin:'https://evil.example'},body:'{}'}),s.env,{waitUntil(){}});assert.equal(r.status,403);}finally{globalThis.fetch=old;}});

test('師長與貴賓免保證金，攜伴與現金贊助仍須匯款',()=>{for(const group of ['師長','貴賓']){const d={...sample(),group,depositChoice:undefined,remittance:'',transferDate:''};assert.equal(validateData(d).depositChoice,'免收保證金');assert.throws(()=>validateData({...d,companion:true,companionCount:1}));assert.throws(()=>validateData({...d,sponsor:true,sponsorPlan:'gold'}));assert.equal(validateData({...d,sponsor:true,sponsorPlan:'product'}).sponsorAmount,100000);}assert.throws(()=>validateData({...sample(),remittance:'',transferDate:''}));});

test('三種報名類型的身分欄位與保證金規則',()=>{
 const alumni=validateData({...sample(),registrationType:'individual',attendeeType:'alumni'});assert.equal(alumni.grade,'91');assert.equal(alumni.group,'企業管理組');assert.equal(alumni.attendeeType,'alumni');assert.equal(alumni.depositChoice,depositChoices[0]);
 for(const attendeeType of ['teacher','guest']){const d=validateData({...sample(),registrationType:'guest',attendeeType,unitName:'測試單位',title:'院長',grade:'',group:'',remittance:'',transferDate:'',depositChoice:undefined});assert.equal(d.grade,'');assert.equal(d.group,'');assert.equal(d.depositChoice,'免收保證金');assert.equal(fees(d).total,0);assert.equal(d.title,'院長');const withFamily=validateData({...d,companion:true,companionCount:1,remittance:'123',transferDate:'2026-10-14'});assert.equal(fees(withFamily).total,2500);assert.throws(()=>validateData({...d,title:''}));}
 assert.deepEqual(individualAttendeeTypes,['teacher','guest']);assert.deepEqual(tableAttendeeTypes,['guest','alumni','teacher']);
 assert.throws(()=>validateData({...sample(),registrationType:'guest',attendeeType:'alumni_association',unitName:'測試單位',title:'理事長'}));assert.throws(()=>validateData({...sample(),registrationType:'table',attendeeType:'alumni_association',unitName:'測試單位',tableCount:1,rosterStatus:'pending',participants:[]}));
 for(const attendeeType of ['guest','teacher']){const table=validateData({...sample(),registrationType:'table',attendeeType,unitName:attendeeType==='teacher'?'測試單位':'',grade:'',group:'',tableCount:1,rosterStatus:'pending',participants:[],depositChoice:undefined,remittance:'123',transferDate:'2026-10-14'});assert.equal(fees(table).total,20000);}
 const otherOrganizer=validateData({...sample(),registrationType:'table',attendeeType:'alumni',group:'其他',groupOther:'',unitName:'其他單位',tableCount:1,rosterStatus:'pending',participants:[],depositChoice:undefined});assert.equal(otherOrganizer.unitName,'其他單位');
 assert.throws(()=>validateData({...sample(),registrationType:'table',attendeeType:'alumni',grade:'',group:'',tableCount:1,rosterStatus:'pending',participants:[]}));
});

test('密碼雜湊、寄信獨立、密碼重設與初始設定防護',async()=>{
 const s=setup();delete s.env.RESEND_API_KEY;delete s.env.EMAIL_FROM;
 let r=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});assert.equal(r.status,200);const cookie=r.cookie.split(';')[0];
 const digest=s.db.prepare('SELECT password_hash FROM admins').get().password_hash;assert.notEqual(digest,testPassword);assert.match(digest,/^pbkdf2-sha256\$100000\$/);
 assert.equal((await s.call('/api/login/request','POST',{email:'owenhsu626@gmail.com'})).status,404);assert.equal((await s.call('/api/login/verify','POST',{})).status,404);
 const accounts=await s.call('/api/admin/accounts','GET',undefined,cookie);assert.equal(accounts.body[0].has_password,1);assert.equal('password_hash' in accounts.body[0],false);
 assert.equal((await s.call('/api/admin/accounts','POST',{email:'new@example.org'},cookie)).status,400);
 assert.equal((await s.call('/api/admin/accounts','POST',{email:'staff@example.org',password:testPassword},cookie)).status,200);
 const staff=await s.call('/api/login','POST',{email:'staff@example.org',password:testPassword});const staffCookie=staff.cookie.split(';')[0];
 assert.equal((await s.call('/api/admin/accounts','POST',{email:'staff@example.org',password:'different-test-password'},cookie)).status,200);
 assert.equal((await s.call('/api/me','GET',undefined,staffCookie)).status,401);
 assert.equal((await s.call('/api/login','POST',{email:'staff@example.org',password:testPassword})).status,401);
 assert.equal((await s.call('/api/login','POST',{email:'staff@example.org',password:'different-test-password'})).status,200);
 assert.ok(!JSON.stringify(s.db.prepare('SELECT detail FROM audit').all()).includes(testPassword));
 const fresh=setup();delete fresh.env.ADMIN_INITIAL_PASSWORD;assert.equal((await fresh.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword})).status,503);
 // A stored password cannot be replaced by changing the initial-password secret.
 s.env.ADMIN_INITIAL_PASSWORD='replacement-initial-password';assert.equal((await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:s.env.ADMIN_INITIAL_PASSWORD})).status,401);
 assert.equal((await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword})).status,200);
});

test('認桌保存、名單待補、10 人完整姓名電話與身分名單',async()=>{
 const s=setup();const old=globalThis.fetch;let mail;globalThis.fetch=async(_,opts)=>{mail=JSON.parse(opts.body);return new Response('{}');};
 const table={...sample(),registrationType:'table',attendeeType:'alumni',grade:'91',group:'企業管理組',tableCount:1,depositChoice:undefined,rosterStatus:'pending',participants:[],companion:false};
 try{
  const r=await s.call('/api/register','POST',{data:table,submissionKey:crypto.randomUUID()});assert.equal(r.status,201);assert.equal(r.body.paymentRequired,true);
  const saved=JSON.parse(s.db.prepare('SELECT data FROM registrations').get().data);assert.equal(saved.depositChoice,'免收保證金');assert.equal(saved.group,'企業管理組');assert.equal(saved.grade,'91');assert.equal(saved.tableCount,1);assert.equal(saved.rosterStatus,'pending');assert.ok(mail.html.includes('名單待補'));assert.ok(mail.html.includes('認桌贊助方案'));assert.ok(mail.html.includes('NT$20,000'));
  const people=Array.from({length:10},(_,i)=>({role:['alumni','guest','teacher'][i%3],name:'出席者'+i,phone:'091234567'+i,grade:i%3===0?'91':'',group:i%3===0?'企業管理組':'',unitName:i%3===2?'測試單位':''}));
  const full=validateData({...table,rosterStatus:'complete',participants:people});assert.equal(full.participants.length,10);assert.equal(full.participants[0].role,'alumni');assert.equal(full.participants[1].role,'guest');assert.equal(full.participants[2].unitName,'測試單位');
  assert.equal(validateData({...table,tableCount:2,rosterStatus:'complete',participants:[...people,...people]}).participants.length,20);assert.equal(validateData({...table,tableCount:2,rosterStatus:'pending',participants:[]}).tableCount,2);assert.throws(()=>validateData({...table,tableCount:2,rosterStatus:'complete',participants:people}));assert.throws(()=>validateData({...table,rosterStatus:'complete',participants:people.slice(0,9)}));assert.throws(()=>validateData({...table,tableCount:51}));assert.throws(()=>validateData({...table,grade:''}));assert.throws(()=>validateData({...table,rosterStatus:'complete',participants:people.map((m,i)=>i===0?{...m,grade:''}:m)}));assert.throws(()=>validateData({...table,rosterStatus:'complete',participants:people.map((m,i)=>i===0?{...m,phone:''}:m)}));assert.throws(()=>validateData({...table,rosterStatus:'complete',participants:people.map((m,i)=>i===2?{...m,unitName:''}:m)}));assert.throws(()=>validateData({...table,remittance:'',transferDate:''}));
 }finally{globalThis.fetch=old;}
});

test('工作人員刪除報名：權限、版本衝突、通知清理、QR 失效與稽核',async()=>{
 const s=setup();const previous=globalThis.fetch;globalThis.fetch=async()=>new Response('{}');
 try{
  const login=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});const admin=login.cookie.split(';')[0];
  await s.call('/api/admin/accounts','POST',{email:'delete-staff@example.org',password:testPassword},admin);
  const staffLogin=await s.call('/api/login','POST',{email:'delete-staff@example.org',password:testPassword});const staff=staffLogin.cookie.split(';')[0];
  const reg=await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()});const id=reg.body.id,path='/api/admin/registration/'+id;
  const record=s.db.prepare('SELECT ticket FROM registrations WHERE id=?').get(id);s.db.prepare("UPDATE registrations SET payment_status='confirmed' WHERE id=?").run(id);
  assert.equal((await s.call(path,'DELETE',{revision:1})).status,401);
  assert.equal((await s.call(path,'DELETE',{revision:0},staff)).status,409);assert.equal(s.db.prepare('SELECT count(*) c FROM emails').get().c,1);
  assert.equal((await s.call(path,'DELETE',{revision:1},staff)).status,200);
  assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,0);assert.equal(s.db.prepare('SELECT count(*) c FROM emails').get().c,0);
  const log=s.db.prepare("SELECT actor,detail FROM audit WHERE action='registration-delete'").get();assert.equal(log.actor,'delete-staff@example.org');assert.deepEqual(JSON.parse(log.detail),{revision:1});
  const qr=await worker.fetch(new Request(origin+'/ticket/'+record.ticket+'.png'),s.env,{waitUntil(){}});assert.equal(qr.status,404);
  assert.equal((await s.call(path,'DELETE',{revision:1},staff)).status,404);
 }finally{globalThis.fetch=previous;}
});

test('保證金退還資格與桌次預留欄位',async()=>{
 const s=setup();const old=globalThis.fetch;globalThis.fetch=async()=>new Response('{}');
 try{
  const login=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});const cookie=login.cookie.split(';')[0];
  const reg=await s.call('/api/register','POST',{data:{...sample(),depositChoice:depositChoices[1]},submissionKey:crypto.randomUUID()});const path='/api/admin/registration/'+reg.body.id;
  assert.equal((await s.call(path,'PUT',{revision:1,payment_status:'confirmed',checked_in:1},cookie)).status,200);
  assert.equal((await s.call(path,'PUT',{revision:2,deposit_status:'cash'},cookie)).status,400);
  assert.equal((await s.call(path,'PUT',{revision:2,table_number:'A01'},cookie)).status,200);assert.equal(s.db.prepare('SELECT table_number FROM registrations').get().table_number,'A01');
  assert.equal((await s.call(path,'PUT',{revision:3,table_number:'A'.repeat(51)},cookie)).status,400);
  assert.ok(s.db.prepare('SELECT detail FROM audit').all().some(x=>JSON.parse(x.detail).after?.tableNumber==='A01'));
 }finally{globalThis.fetch=old;}
});

test('對帳人員只讀取必要欄位且僅能更新匯款狀態',async()=>{
 const s=setup(),previous=globalThis.fetch;globalThis.fetch=async()=>new Response('{}');
 try{
  const admin=(await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword})).cookie.split(';')[0];
  assert.equal((await s.call('/api/admin/accounts','POST',{email:'recon@example.org',password:testPassword,role:'reconciliation'},admin)).status,200);
  const login=await s.call('/api/login','POST',{email:'recon@example.org',password:testPassword}),cookie=login.cookie.split(';')[0];
  assert.deepEqual((await s.call('/api/me','GET',undefined,cookie)).body,{email:'recon@example.org',super:false,role:'reconciliation'});
  const reg=await s.call('/api/register','POST',{data:sample(),submissionKey:crypto.randomUUID()}),id=reg.body.id;
  const list=await s.call('/api/admin/reconciliations','GET',undefined,cookie);assert.equal(list.status,200);assert.equal(list.body[0].name,'測試校友');assert.equal(list.body[0].remittance,'00123 extra');assert.equal(list.body[0].amount,1000);assert.equal('email' in list.body[0],false);assert.equal('phone' in list.body[0],false);assert.equal('data' in list.body[0],false);
  assert.equal((await s.call('/api/admin/registrations','GET',undefined,cookie)).status,403);
  assert.equal((await s.call('/api/admin/registrations/manual','POST',{data:sample(),sendReceived:false},cookie)).status,403);
  assert.equal((await s.call('/api/admin/settings','GET',undefined,cookie)).status,403);
  assert.equal((await s.call('/api/admin/reconciliation/'+id,'PUT',{revision:1,checked_in:1,payment_status:'confirmed'},cookie)).status,400);
  assert.equal((await s.call('/api/admin/reconciliation/'+id,'PUT',{revision:1,payment_status:'confirmed'},cookie)).status,200);
  assert.equal(s.db.prepare("SELECT count(*) c FROM emails WHERE kind='confirmed'").get().c,1);
  assert.equal((await s.call('/api/admin/reconciliation/'+id,'PUT',{revision:1,payment_status:'problem'},cookie)).status,409);
  const accounts=await s.call('/api/admin/accounts','GET',undefined,admin);assert.equal(accounts.body.find(a=>a.email==='recon@example.org').role,'reconciliation');
  assert.equal((await s.call('/api/admin/accounts','POST',{email:'recon@example.org',role:'manager'},admin)).status,200);
  assert.equal((await s.call('/api/me','GET',undefined,cookie)).status,401);
 }finally{globalThis.fetch=previous;}
});

test('後台手動新增與 CSV 批次匯入：驗證、稽核與重複保護',async()=>{
 const s=setup(),previous=globalThis.fetch;globalThis.fetch=async()=>new Response('{}');
 try{
  const admin=(await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword})).cookie.split(';')[0];
  assert.equal((await s.call('/api/admin/registrations/manual','POST',{data:sample(),sendReceived:false},admin)).status,201);
  assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,1);
  assert.equal(s.db.prepare("SELECT count(*) c FROM audit WHERE action='registration-create'").get().c,1);
  const rows=[{...sample(),name:'批次甲'},{...sample(),name:'批次乙',email:'second@example.org'}];
  const bad=await s.call('/api/admin/registrations/import','POST',{rows:[rows[0],{...rows[1],diet:'不吃'}],sendReceived:false},admin);assert.equal(bad.status,400);assert.match(bad.body.error,/第 3 列/);assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,1);
  const imported=await s.call('/api/admin/registrations/import','POST',{rows,sendReceived:false},admin);assert.equal(imported.status,201);assert.equal(imported.body.created,2);assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,3);
  const duplicate=await s.call('/api/admin/registrations/import','POST',{rows,sendReceived:false},admin);assert.equal(duplicate.status,400);assert.match(duplicate.body.error,/已匯入過/);assert.equal(s.db.prepare('SELECT count(*) c FROM registrations').get().c,3);
  assert.ok(s.db.prepare("SELECT detail FROM audit WHERE action='registration-create' AND detail LIKE '%csv%'").get());
 }finally{globalThis.fetch=previous;}
});

test('姓名同名驗證、桌次、贈品 QR 和退款編號在自助報到後可重複查看', async () => {
 const s=setup();
 s.env.EVENT_SEATING_MAP='/assets/seating-map-demo.png';
 const cash={...sample(),name:'陳同名',attendeeType:'alumni',phone:'0912001234'};
 const noRefund={...cash,grade:'92',group:'行銷組',phone:'0912009876',depositChoice:depositChoices[1]};
 const now=new Date().toISOString();
 const row=s.db.prepare("INSERT INTO registrations(id,submission_key,data,created_at,updated_at,ticket,payment_status,table_number) VALUES(?,?,?,?,?,?,'confirmed',?)");
 row.run('cash','cash',JSON.stringify(cash),now,now,'cash-ticket','A12');
 row.run('no-refund','no-refund',JSON.stringify(noRefund),now,now,'no-refund-ticket','B02');
 assert.equal(s.db.prepare("SELECT number FROM event_refund_assignments WHERE registration_id='cash'").get().number,12001);
 assert.equal(s.db.prepare('SELECT count(*) c FROM event_passes').get().c,0);
 const options=await s.call('/api/event/find','POST',{name:' 陳同名 '});
 assert.equal(options.status,200);
 assert.equal(options.body.multiple,true);
 assert.deepEqual(options.body.options,[{grade:'91',group:'企業管理組'},{grade:'92',group:'行銷組'}]);
 const check={name:'陳同名',grade:'91',group:'企業管理組'};
 assert.equal((await s.call('/api/event/check-in','POST',{...check,group:'財務金融組'})).status,404);
 const first=await s.call('/api/event/check-in','POST',check);
 assert.equal(first.status,200);
 assert.equal(first.body.table,'A12');
 assert.equal(first.body.seatingMap,'/assets/seating-map-demo.png');
 assert.equal(first.body.refund.code,'R12001');
 assert.equal(first.body.refund.amount,1000);
 assert.equal(first.body.refund.status,'pending');
 assert.match(first.body.gift.manualCode,/^G-[A-F0-9]{10}$/);
 assert.deepEqual((await s.call('/api/event/check-in','POST',check)).body,first.body);
 assert.equal(s.db.prepare('SELECT next_number FROM event_refund_sequence').get().next_number,12002);
 assert.equal(s.db.prepare("SELECT count(*) c FROM audit WHERE action='event-check-in'").get().c,1);
 const gift=await worker.fetch(new Request(origin+first.body.gift.qr),s.env,{waitUntil(){}});
 assert.equal(gift.status,200);
 assert.match(await gift.text(),/<svg/);
 const other=await s.call('/api/event/check-in','POST',{name:'陳同名',grade:'92',group:'行銷組'});
 assert.deepEqual(other.body.refund,{status:'none',code:null,amount:0});
 assert.equal(s.db.prepare("SELECT number FROM event_refund_assignments WHERE registration_id='no-refund'").get(),undefined);
 row.run('older-pass','older-pass',JSON.stringify({...cash,name:'測試舊票'}),now,now,'old-ticket','A13');
 s.db.exec("UPDATE registrations SET checked_in=1 WHERE id='older-pass'");
 s.db.prepare("INSERT INTO event_passes(registration_id,gift_code,refund_code,issued_at) VALUES(?,?,?,?)")
  .run('older-pass','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','R-ABCD123456',now);
 const older=await s.call('/api/event/check-in','POST',{...check,name:'測試舊票'});
 assert.equal(older.body.refund.code,'R12002');
 assert.equal(older.body.gift.code,'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
 assert.equal(s.db.prepare('SELECT next_number FROM event_refund_sequence').get().next_number,12003);
 row.run('same-class','same-class',JSON.stringify({...cash,phone:'0912005555'}),now,now,'same-class-ticket','A15');
 const ambiguous=await s.call('/api/event/check-in','POST',check);
 assert.equal(ambiguous.status,409);
 assert.match(ambiguous.body.error,/現場工作人員/);
 assert.equal(s.db.prepare("SELECT checked_in FROM registrations WHERE id='same-class'").get().checked_in,0);
});

test('櫃台需授權、兌換與退款各記一次，報到狀態與原後台同步', async () => {
 const s=setup();
 const timestamp=new Date().toISOString();
 const insert=s.db.prepare("INSERT INTO registrations(id,submission_key,data,created_at,updated_at,ticket,payment_status) VALUES(?,?,?,?,?,?,?)");
 insert.run('confirmed','confirmed',JSON.stringify(sample()),timestamp,timestamp,'ticket-a','confirmed');
 const paidCheck={name:'測試校友',grade:'91',group:'企業管理組'};
 const login=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});
 const manager=login.cookie.split(';')[0];
 const reserved=await s.call('/api/admin/event/refund/lookup','POST',{code:'R12001'},manager);
 assert.equal(reserved.body.status,'not_checked_in');
 assert.equal((await s.call('/api/admin/event/refund/confirm','POST',{code:'R12001',revision:reserved.body.revision},manager)).status,409);
 const pass=(await s.call('/api/event/check-in','POST',paidCheck)).body;
 assert.equal(pass.refund.code,reserved.body.code);
 await s.call('/api/admin/accounts','POST',{email:'counter@example.invalid',password:testPassword,role:'reconciliation'},manager);
 const recon=(await s.call('/api/login','POST',{email:'counter@example.invalid',password:testPassword})).cookie.split(';')[0];

 for (const mode of ['gift','refund']) {
  const code=mode==='gift'?pass.gift.manualCode.toLowerCase():pass.refund.code.slice(1);
  const base='/api/admin/event/'+mode;
  assert.equal((await s.call(base+'/lookup','POST',{code})).status,401);
  assert.equal((await s.call(base+'/lookup','POST',{code},recon)).status,403);
  const result=await s.call(base+'/lookup','POST',{code},manager);
  assert.equal(result.body.name,'測試校友');
  assert.equal(result.body.status,'pending');
  if(mode==='refund'){
   assert.equal(result.body.amount,1000);
   assert.equal(result.body.code,'R12001');
  }
  const input={code,revision:result.body.revision};
  assert.equal((await s.call(base+'/confirm','POST',input,manager)).status,200);
  assert.equal((await s.call(base+'/confirm','POST',{...input,code:pass[mode].code},manager)).status,409);
 }
 const updated=await s.call('/api/event/check-in','POST',paidCheck);
 assert.equal(updated.body.gift.redeemed,true);
 assert.equal(updated.body.refund.status,'refunded');
 assert.equal(s.db.prepare("SELECT deposit_status FROM registrations WHERE id='confirmed'").get().deposit_status,'cash');
 for (const action of ['event-gift-redeemed','event-refund-confirmed']) {
  assert.equal(s.db.prepare('SELECT count(*) c FROM audit WHERE action=?').get(action).c,1);
 }
 assert.equal(s.db.prepare('SELECT count(*) c FROM emails').get().c,0);

 insert.run('pending','pending',JSON.stringify({...sample(),name:'待對帳同學'}),timestamp,timestamp,'ticket-b','pending');
 assert.equal((await s.call('/api/event/check-in','POST',{...paidCheck,name:'待對帳同學'})).status,409);
 assert.equal(s.db.prepare("SELECT number FROM event_refund_assignments WHERE registration_id='pending'").get(),undefined);
 s.db.exec("UPDATE registrations SET payment_status='confirmed' WHERE id='pending'");
 assert.equal(s.db.prepare("SELECT number FROM event_refund_assignments WHERE registration_id='pending'").get().number,12002);
 insert.run('teacher','teacher',JSON.stringify({...sample(),name:'測試老師',registrationType:'guest',attendeeType:'teacher',grade:'',group:''}),timestamp,timestamp,'ticket-c','pending');
 const teacher=await s.call('/api/event/check-in','POST',{name:'測試老師',grade:'',group:'師長'});
 assert.equal(teacher.status,200);
 assert.equal(teacher.body.refund.status,'none');
 assert.equal((await s.call('/api/admin/registration/teacher','PUT',{revision:2,table_number:'T01'},manager)).status,200);
});

test('既有退費名單依報名時間預配，保留已發出的編號', () => {
 const {db}=setup(migrationFiles.slice(0,-1));
 const insert=db.prepare("INSERT INTO registrations(id,submission_key,data,created_at,updated_at,ticket,payment_status) VALUES(?,?,?,?,?,?,'confirmed')");
 const entries=[
  ['late','2026-10-20T09:00:00Z',sample()],
  ['early','2026-10-20T08:45:00Z',sample()],
  ['existing','2026-10-20T08:00:00Z',sample()],
  ['donation','2026-10-20T07:00:00Z',{...sample(),depositChoice:depositChoices[1]}],
 ];
 for(const [id,time,data] of entries) insert.run(id,id,JSON.stringify(data),time,time,id);
 db.exec("INSERT INTO event_passes(registration_id,gift_code,refund_code,issued_at) VALUES('existing','gift','R12001','2026-12-12T03:00:00Z')");
 db.exec(readFileSync(new URL('../migrations/'+preassignMigration,import.meta.url),'utf8'));
 const numbers=db.prepare('SELECT registration_id,number FROM event_refund_assignments ORDER BY number').all();
 assert.deepEqual(numbers.map(row=>[row.registration_id,row.number]),[
  ['existing',12001],['early',12002],['late',12003],
 ]);
 assert.equal(db.prepare('SELECT next_number FROM event_refund_sequence').get().next_number,12004);
 assert.equal(db.prepare('SELECT sum(checked_in) c FROM registrations').get().c,0);
});

test('桌次匯入比對缺少報名、同名與無座位，預覽後才套用新桌次', async () => {
 const s=setup();
 const time=new Date().toISOString();
 const row=s.db.prepare('INSERT INTO registrations(id,submission_key,data,created_at,updated_at,table_number,ticket) VALUES(?,?,?,?,?,?,?)');
 const records=[
  ['first',{name:'測試同名',grade:'113',group:'企業管理組'},'B02'],
  ['second',{name:'測試同名',grade:'112',group:'科技創新健康管理組'},''],
  ['third',{name:'測試未排桌',grade:'113',group:'行銷組'},''],
  ['fourth',{name:'測試原座',grade:'112',group:'財務金融組'},'C01'],
 ];
 for(const [id,data,table] of records) row.run(id,id,JSON.stringify(data),time,time,table,id);
 const login=await s.call('/api/login','POST',{email:'owenhsu626@gmail.com',password:testPassword});
 const manager=login.cookie.split(';')[0];
 const rows=[
  {line:2,name:'測試同名',grade:'113級',group:'企管',table:'A12'},
  {line:3,name:'測試同名',table:'B11'},
  {line:4,name:'尚未報名',table:'C09'},
  {line:5,id:'second',table:'B08'},
  {line:6,id:'fourth',table:'A01'},
  {line:7,id:'fourth',table:'A02'},
 ];
 const preview='/api/admin/seating-import/preview', apply='/api/admin/seating-import/apply';
 assert.equal((await s.call(preview,'POST',{rows})).status,401);
 const review=await s.call(preview,'POST',{rows},manager);
 assert.equal(review.status,200);
 assert.equal(review.body.changed,2);
 assert.deepEqual(review.body.missing.map((r)=>r.name),['尚未報名']);
 assert.deepEqual(review.body.issues.map((r)=>r.line).sort((a,b)=>a-b),[3,6,7]);
 assert.deepEqual(review.body.unseated.map((r)=>r.id),['third']);
 assert.equal(s.db.prepare("SELECT table_number FROM registrations WHERE id='first'").get().table_number,'B02');
 s.db.exec("UPDATE registrations SET revision=revision+1 WHERE id='second'");
 assert.equal((await s.call(apply,'POST',{rows,version:review.body.version},manager)).status,409);
 assert.equal(s.db.prepare("SELECT count(*) c FROM audit WHERE action='table-import'").get().c,0);
 const latest=(await s.call(preview,'POST',{rows},manager)).body;
 const result=await s.call(apply,'POST',{rows,version:latest.version},manager);
 assert.equal(result.status,200);
 assert.equal(result.body.updated,2);
 assert.deepEqual(result.body.unseated.map((r)=>r.id),['third']);
 assert.deepEqual(s.db.prepare('SELECT table_number FROM registrations ORDER BY id').all().map((r)=>r.table_number),['A12','C01','B08','']);
 assert.equal(s.db.prepare("SELECT count(*) c FROM audit WHERE action='table-import'").get().c,2);
 assert.equal((await s.call(preview,'POST',{rows},manager)).body.changed,0);
});

test('測試站登入頁保護頁面、檔案和 API', async () => {
 const {env}=setup();
 env.STAGING_ACCESS_REQUIRED='true';
 const get=(path,headers)=>worker.fetch(new Request(origin+path,{headers}),env,{});
 assert.equal((await get('/check-in')).status,503);
 env.STAGING_ACCESS_PASSWORD='test-only-staging-secret';
 const redirected=await get('/admin.html?tab=seating');
 assert.equal(redirected.status,302);
 assert.equal(redirected.headers.get('location'),origin+'/stage-login?next=%2Fadmin.html%3Ftab%3Dseating');
 const login=await get('/stage-login?next=%2Fadmin.html%3Ftab%3Dseating');
 assert.equal(login.status,200);
 assert.match(await login.text(),/登入活動測試站/);
 assert.equal((await get('/api/config')).status,401);
 assert.equal((await get('/templates/seating-import.xlsx')).status,401);
 const submit=(username,password,next='/admin.html?tab=seating',headers={})=>worker.fetch(new Request(origin+'/stage-login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams({username,password,next})}),env,{});
 const wrong=await submit('emba-stage','incorrect');
 assert.equal(wrong.status,401);
 assert.match(await wrong.text(),/帳號或密碼錯誤/);
 assert.equal((await submit('emba-stage',env.STAGING_ACCESS_PASSWORD,'/',{Origin:'https://other.example'})).status,403);
 assert.equal((await submit('emba-stage',env.STAGING_ACCESS_PASSWORD,'/',{Origin:'null'})).status,303);
 assert.equal((await submit('emba-stage',env.STAGING_ACCESS_PASSWORD,'//elsewhere')).headers.get('location'),origin+'/');
 const accepted=await submit('emba-stage',env.STAGING_ACCESS_PASSWORD);
 assert.equal(accepted.status,303);
 assert.equal(accepted.headers.get('location'),origin+'/admin.html?tab=seating');
 assert.match(accepted.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
 const cookie=accepted.headers.get('set-cookie').split(';')[0];
 assert.equal((await get('/admin.html?tab=seating',{cookie})).status,200);
 assert.equal((await get('/api/config',{cookie})).status,200);
 assert.equal((await get('/templates/seating-import.xlsx',{cookie})).status,200);
 assert.equal((await get('/api/config',{cookie:cookie.slice(0,-1)+'x'})).status,401);
 assert.equal((await get('/stage-login?next=%2Fadmin.html',{cookie})).headers.get('location'),origin+'/admin.html');
 assert.equal((await get('/check-in',{Authorization:'Basic '+btoa('emba-stage:test-only-staging-secret')})).status,200);
});
