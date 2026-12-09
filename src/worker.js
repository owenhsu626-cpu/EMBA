import {passwordHash,verifyPassword,validPassword} from './passwords.js';
import {fees,needsCashRefund,requiresDeposit,attendeeTypeLabels} from '../public/fees.js';
import QRCode from 'qrcode/lib/server.js';
import {timingSafeEqual} from 'node:crypto';
import {publicEvent,staffEvent} from './event-check-in.js';
import {seatingImport} from './seating-import.js';
import {groups,plans,depositChoices,validateData,registrationState} from './catalog.js';
const now=()=>new Date().toISOString();
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const token=()=>crypto.randomUUID()+crypto.randomUUID();
const json=(d,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const stageCookie='emba_stage';
const stageHeaders={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
function safeStageNext(value){
 return typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!value.includes('\\')&&!value.startsWith('/stage-login')?value:'/';
}
async function stageSignature(password,value){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value)));
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
}
async function validStageCookie(req,password){
 const cookie=req.headers.get('cookie')?.match(/(?:^|;\s*)emba_stage=([^;]+)/)?.[1];
 if(!cookie)return false;
 const parts=cookie.split('.');
 if(parts.length!==3||!/^\d{13}$/.test(parts[0])||!/^[-\w]{36}$/.test(parts[1])||!/^[-\w]{43}$/.test(parts[2]))return false;
 if(Number(parts[0])<=Date.now()||Number(parts[0])>Date.now()+28800000)return false;
 const expected=await stageSignature(password,parts[0]+'.'+parts[1]);
 return timingSafeEqual(new TextEncoder().encode(parts[2]),new TextEncoder().encode(expected));
}
function stageLoginPage(next,error=''){
 return new Response(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>登入測試站｜EMBA 校友回娘家</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f1f5f2;color:#17352a;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}.card{width:min(100%,430px);padding:36px;background:#fff;border-radius:20px;box-shadow:0 18px 50px #17352a1a}.eyebrow{font-size:13px;font-weight:700;letter-spacing:.12em;color:#43745b}h1{font-size:28px;margin:12px 0}.intro{color:#53675b;line-height:1.7;margin:0 0 26px}label{display:block;font-weight:650;margin:16px 0 7px}input{width:100%;padding:13px 14px;border:1px solid #bdcec2;border-radius:10px;font:inherit}input:focus{outline:3px solid #a5dbc0;outline-offset:1px}button{width:100%;margin-top:26px;padding:14px;border:0;border-radius:10px;background:#176744;color:#fff;font:inherit;font-weight:700;cursor:pointer}button:hover{background:#105334}.error{color:#a43131;margin:18px 0 0;line-height:1.5}.note{font-size:13px;color:#607468;margin:22px 0 0;line-height:1.6}</style></head><body><main class="card"><div class="eyebrow">EMBA · TEST SITE</div><h1>登入活動測試站</h1><p class="intro">請輸入測試站存取帳號與密碼。進入管理後台後，還需使用工作人員帳號登入。</p><form action="/stage-login" method="post"><input type="hidden" name="next" value="${esc(next)}"><label for="username">存取帳號</label><input id="username" name="username" autocomplete="username" required value="emba-stage"><label for="password">存取密碼</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">進入測試站</button></form>${error?`<p class="error" role="alert">${esc(error)}</p>`:''}<p class="note">這是測試環境。請勿在此使用正式站的工作人員密碼。</p></main></body></html>`,{status:error?401:200,headers:{...stageHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
}
async function stagingAccess(req,env,u){
 const password=env.STAGING_ACCESS_PASSWORD;
 if(!password)return json({error:'測試站存取尚未設定'},503);
 const next=safeStageNext(u.searchParams.get('next'));
 if(u.pathname==='/stage-login'&&req.method==='GET'){
  if(await validStageCookie(req,password))return Response.redirect(u.origin+next,303);
  return stageLoginPage(next);
 }
 if(u.pathname==='/stage-login'&&req.method==='POST'){
  const origin=req.headers.get('origin');
  if(origin&&origin!==u.origin&&origin!=='null')return json({error:'來源驗證失敗'},403);
  if(Number(req.headers.get('content-length'))>4096)return json({error:'資料量超過上限'},413);
  const raw=await req.text();
  if(raw.length>4096)return json({error:'資料量超過上限'},413);
  const form=new URLSearchParams(raw),destination=safeStageNext(form.get('next'));
  await limit(env,'stage-login:'+await hash(req.headers.get('cf-connecting-ip')||'local'),20,600);
  const supplied=''+(form.get('username')||'')+':'+(form.get('password')||'');
  const expected='emba-stage:'+password;
  const [actualDigest,expectedDigest]=await Promise.all([hash(supplied),hash(expected)]);
  if(!timingSafeEqual(new TextEncoder().encode(actualDigest),new TextEncoder().encode(expectedDigest)))return stageLoginPage(destination,'帳號或密碼錯誤，請再試一次。');
  const value=(Date.now()+28800000)+'.'+crypto.randomUUID();
  const signed=value+'.'+await stageSignature(password,value);
  return new Response(null,{status:303,headers:{...stageHeaders,'Location':u.origin+destination,'Set-Cookie':stageCookie+'='+signed+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800'}});
 }
 if(await validStageCookie(req,password))return null;
 const supplied=req.headers.get('Authorization')||'';
 const expected='Basic '+btoa('emba-stage:'+password);
 if(supplied.length===expected.length){
  const [actualDigest,expectedDigest]=await Promise.all([hash(supplied),hash(expected)]);
  if(timingSafeEqual(new TextEncoder().encode(actualDigest),new TextEncoder().encode(expectedDigest)))return null;
 }
 if(req.method==='GET'&&!u.pathname.startsWith('/api/')&&(!u.pathname.includes('.')||u.pathname.endsWith('.html'))){
  const destination=safeStageNext(u.pathname+u.search);
  return new Response(null,{status:302,headers:{...stageHeaders,'Location':u.origin+'/stage-login?next='+encodeURIComponent(destination)}});
 }
 return json({error:'請先登入測試站'},401);
}
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function body(req){if(Number(req.headers.get('content-length'))>1048576)fail('資料量超過上限',413);const raw=await req.text();if(new TextEncoder().encode(raw).length>1048576)fail('資料量超過上限',413);try{return JSON.parse(raw);}catch{fail('資料格式不正確');}}
async function audit(env,actor,action,id,detail={}){await env.DB.prepare('INSERT INTO audit(registration_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)').bind(id,actor,action,JSON.stringify(detail),now()).run();}
async function limit(env,key,max,seconds){const t=Math.floor(Date.now()/1000);const bucket=key+':'+Math.floor(t/seconds);await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(t).run();const r=await env.DB.prepare('INSERT INTO rate_limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').bind(bucket,t+seconds).first();if(r.count>max)fail('操作過於頻繁，請稍後再試',429);}
async function auth(req,env){const value=req.headers.get('cookie')?.match(/(?:^|;\s*)emba_session=([^;]+)/)?.[1];if(!value)fail('請先登入',401);const r=await env.DB.prepare('SELECT s.email,a.role FROM sessions s JOIN admins a ON a.email=s.email WHERE s.digest=? AND s.expires_at>? AND a.active=1').bind(await hash(value),Date.now()).first();if(!r)fail('登入已過期，請重新登入',401);const isSuper=r.email===env.SUPER_ADMIN_EMAIL.toLowerCase();return {email:r.email,super:isSuper,role:isSuper?'manager':(r.role||'manager')};}
async function send(env,to,subject,html,key){if(!env.RESEND_API_KEY||!env.EMAIL_FROM)throw Error('寄信服務尚未設定');const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify({from:env.EMAIL_FROM_NAME+' <'+env.EMAIL_FROM+'>',to:[to],subject,html})});if(!r.ok)throw Error('寄信服務回應 '+r.status);}
async function deliver(env,id){const e=await env.DB.prepare('SELECT * FROM emails WHERE id=?').bind(id).first();if(!e||e.status==='sent')return;const p=JSON.parse(e.payload);try{await send(env,e.recipient,p.subject,p.html,e.id);await env.DB.prepare("UPDATE emails SET status='sent',error=NULL,sent_at=? WHERE id=?").bind(now(),id).run();}catch(err){await env.DB.prepare("UPDATE emails SET status='failed',error=? WHERE id=?").bind(err.message,id).run();}}
function mailPayload(env,r,confirmed){const d=JSON.parse(r.data),p=plans.find(p=>p.id===d.sponsorPlan);const ticket=env.SITE_ORIGIN+'/ticket/'+r.ticket;const noPayment=fees(d).total===0;
 const roster=d.registrationType==='table'?(d.rosterStatus==='complete'?d.participants.map((m,i)=>(i+1)+'. '+m.name+'／'+m.phone+'／'+(attendeeTypeLabels[m.role]||(m.role==='alumni_association'?'貴賓':m.role))+(m.grade?'／'+m.grade+'／'+m.group:'')+(m.unitName?'／'+m.unitName:'')).join('；'):'名單待補：由主辦單位後續聯絡收取'):'';
 const registrationLabel=d.registrationType==='table'?'認桌贊助方案（'+(d.tableCount||1)+' 桌／'+(10*(d.tableCount||1))+' 人／NT$'+fees(d).table.toLocaleString()+'）':d.registrationType==='guest'?'貴賓／師長報名':'校友／在校生報名';
 const attendee=attendeeTypeLabels[d.attendeeType]||(d.attendeeType==='alumni_association'||d.group==='校友會貴賓'?'貴賓':d.group||'校友／在校生');
 const rows=[['報名方式',registrationLabel],['報名身分',attendee],['職稱',d.title||'不適用'],['單位名稱',d.unitName||'不適用'],['名單提供狀態',d.registrationType==='table'?(d.rosterStatus==='complete'?'名單已提供':'名單待補'):'不適用'],['認桌名單',roster||'不適用'],['姓名／聯絡人',d.name],['級別',d.grade?(d.grade==='其他'?d.gradeOther:d.grade):'不適用'],['組別',d.group?(d.group==='其他'?d.groupOther:d.group):'不適用'],['聯絡電話',d.phone],['電子郵件',d.email],['餐食選擇',d.diet],['攜眷人數',d.companionCount],['匯款帳號後五碼',d.remittance],['匯款日期',d.transferDate],['出席保證金',fees(d).deposit?'NT$1,000':'免收保證金'],['應匯款金額','NT$'+fees(d).total.toLocaleString()],['保證金處理方式',requiresDeposit(d)?d.depositChoice:'免收保證金'],['贊助方案',p?.name||'無'],['贊助金額／商品價值',d.sponsorAmount?('NT$'+d.sponsorAmount.toLocaleString()):'無'],['備註',d.note||'無']];
 return {subject:confirmed?(noPayment?'報名已確認｜2026 中興大學 EMBA 校友回娘家':'匯款已確認｜2026 中興大學 EMBA 校友回娘家'):(noPayment?'報名資料已收到｜待主辦單位確認':'報名資料已收到｜匯款待核對'),html:'<h1>興情相聚・2026 中興大學 EMBA 校友回娘家</h1><p>'+esc(d.name)+' 您好：</p><p>'+(confirmed?(noPayment?'您的報名已確認。請保留以下報到 QR Code。':'您的匯款已確認，報名完成。請保留以下報到 QR Code。'):(noPayment?'已收到您的報名資料，本次無須匯款，尚待主辦單位確認。':'已收到您的報名資料，匯款尚待主辦單位核對。'))+'</p><p>報名編號：'+esc(r.id)+'</p><p>2026/12/12（六）18:00–20:30<br>潮港城 3 樓<br>臺中市南屯區環中路四段 2 號</p><table>'+rows.map(([k,v])=>'<tr><th style="text-align:left;padding:8px">'+esc(k)+'</th><td>'+esc(v)+'</td></tr>').join('')+'</table>'+(confirmed?'<p><img width="240" height="240" src="'+ticket+'.png" alt="報到 QR Code"></p><p><a href="'+ticket+'">開啟報到碼</a></p>':'')+(env.CONTACT?'<p>聯絡窗口：'+esc(env.CONTACT)+'</p>':'')};
}
async function queue(env,r,kind,key){const id=key||crypto.randomUUID();await env.DB.prepare('INSERT OR IGNORE INTO emails(id,registration_id,kind,recipient,payload,created_at) VALUES(?,?,?,?,?,?)').bind(id,r.id,kind,JSON.parse(r.data).email,JSON.stringify(mailPayload(env,r,kind==='confirmed')),now()).run();return id;}
async function createAdminRegistrations(env,actor,entries,sendReceived,ctx){
 const timestamp=now(),records=entries.map(entry=>({id:'EMBA-'+crypto.randomUUID().slice(0,8).toUpperCase()+'-'+crypto.randomUUID().slice(0,4).toUpperCase(),submissionKey:entry.submissionKey||'admin-manual-'+token(),data:JSON.stringify(entry.data),ticket:token()}));
 const statements=[];
 for(let i=0;i<records.length;i++){
  const r=records[i],d=entries[i].data;
  statements.push(env.DB.prepare('INSERT INTO registrations(id,submission_key,data,created_at,updated_at,ticket) VALUES(?,?,?,?,?,?)').bind(r.id,r.submissionKey,r.data,timestamp,timestamp,r.ticket));
  statements.push(env.DB.prepare('INSERT INTO audit(registration_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)').bind(r.id,actor,'registration-create',JSON.stringify({source:entries[i].source||'manual',row:entries[i].row||null}),timestamp));
  if(sendReceived){const payload=JSON.stringify(mailPayload(env,r,false));statements.push(env.DB.prepare('INSERT INTO emails(id,registration_id,kind,recipient,payload,created_at) VALUES(?,?,?,?,?,?)').bind(r.id+'-received',r.id,'received',d.email,payload,timestamp));}
 }
 await env.DB.batch(statements);
 if(sendReceived)ctx.waitUntil(Promise.all(records.map(r=>deliver(env,r.id+'-received'))));
 return records.map(r=>({id:r.id}));
}
export default {async fetch(req,env,ctx){try{
 const u=new URL(req.url),path=u.pathname;
 if(env.STAGING_ACCESS_REQUIRED==='true'){
  const denied=await stagingAccess(req,env,u);
  if(denied)return denied;
 }
 if(!path.startsWith('/api/')&&!path.startsWith('/ticket/'))return env.ASSETS.fetch(req);
 if(req.method!=='GET'&&req.headers.get('origin')!==u.origin)fail('來源驗證失敗',403);
 if(path.startsWith('/api/event/'))return await publicEvent(req,env,{body,fail,hash,json,limit,now});
 if(path==='/api/config'&&req.method==='GET'){const s=await env.DB.prepare('SELECT * FROM settings WHERE id=1').first();return json({settings:s,state:registrationState(s),groups,plans,depositChoices});}
 if(path==='/api/register'&&req.method==='POST'){
  await limit(env,'register:'+await hash(req.headers.get('cf-connecting-ip')||'local'),600,3600);
  const s=await env.DB.prepare('SELECT * FROM settings WHERE id=1').first();if(registrationState(s)!=='open')fail('目前未開放報名',409);
  const b=await body(req);if(b.website)fail('無法送出');if(typeof b.submissionKey!=='string'||!/^[-a-f0-9]{36}$/.test(b.submissionKey))fail('送出識別碼錯誤');
  const d=validateData(b.data),existing=await env.DB.prepare('SELECT * FROM registrations WHERE submission_key=?').bind(b.submissionKey).first();if(existing){if(existing.data!==JSON.stringify(d))fail('送出識別碼已使用',409);env.CONTACT=s.contact;const e=await queue(env,existing,'received',existing.id+'-received');ctx.waitUntil(deliver(env,e));return json({id:existing.id,duplicate:true,paymentRequired:fees(d).total>0});}
  const r={id:'EMBA-'+crypto.randomUUID().slice(0,8).toUpperCase()+'-'+crypto.randomUUID().slice(0,4).toUpperCase(),data:JSON.stringify(d),ticket:token()};const t=now();
  try{await env.DB.prepare('INSERT INTO registrations(id,submission_key,data,created_at,updated_at,ticket) VALUES(?,?,?,?,?,?)').bind(r.id,b.submissionKey,r.data,t,t,r.ticket).run();}catch(err){const old=await env.DB.prepare('SELECT * FROM registrations WHERE submission_key=?').bind(b.submissionKey).first();if(old&&old.data===r.data)return json({id:old.id,duplicate:true,paymentRequired:fees(d).total>0});throw err;}
  env.CONTACT=s.contact;const id=await queue(env,r,'received',r.id+'-received');ctx.waitUntil(deliver(env,id));return json({id:r.id,paymentRequired:fees(d).total>0},201);
 }
 if((path==='/api/login/request'||path==='/api/login/verify')&&req.method==='POST')return json({error:'已改為帳號與密碼登入'},404);
 if(path==='/api/login'&&req.method==='POST'){
  const b=await body(req),email=String(b.email||'').trim().toLowerCase();
  await limit(env,'password-ip:'+await hash(req.headers.get('cf-connecting-ip')||'local'),30,600);
  await limit(env,'password-email:'+await hash(email),10,600);
  let a=await env.DB.prepare('SELECT email,password_hash FROM admins WHERE email=? AND active=1').bind(email).first();
  if(a&&!a.password_hash&&email===env.SUPER_ADMIN_EMAIL.toLowerCase()){
   if(!validPassword(env.ADMIN_INITIAL_PASSWORD))fail('主管理者初始密碼尚未設定，請由帳號持有人完成安全設定',503);
   const initial=await passwordHash(env.ADMIN_INITIAL_PASSWORD);
   if(!await verifyPassword(b.password,initial))fail('帳號或密碼錯誤',401);
   await env.DB.prepare('UPDATE admins SET password_hash=? WHERE email=? AND password_hash IS NULL').bind(initial,email).run();
   a=await env.DB.prepare('SELECT email,password_hash FROM admins WHERE email=? AND active=1').bind(email).first();
  }
  if(!a||!a.password_hash){await passwordHash(typeof b.password==='string'?b.password.slice(0,128):'');fail('帳號或密碼錯誤',401);}
  if(!await verifyPassword(b.password,a.password_hash))fail('帳號或密碼錯誤',401);
  const key=token();await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await hash(key),email,Date.now()+28800000).run();
  return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','Set-Cookie':'emba_session='+key+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800'}});
 }
 if(path.startsWith('/ticket/')&&req.method==='GET'){
  const raw=path.slice(8),id=raw.replace(/\.(?:svg|png)$/,'');const r=await env.DB.prepare("SELECT ticket FROM registrations WHERE ticket=? AND payment_status='confirmed'").bind(id).first();if(!r)fail('報到碼不存在或尚未啟用',404);const url=env.SITE_ORIGIN+'/admin.html?ticket='+id;
  if(raw.endsWith('.png'))return new Response(await QRCode.toBuffer(url,{type:'png',width:560,margin:4,errorCorrectionLevel:'M'}),{headers:{'Content-Type':'image/png','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  if(raw.endsWith('.svg'))return new Response(await QRCode.toString(url,{type:'svg',margin:2}),{headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  return new Response('<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width"><title>活動報到碼</title><body style="font-family:sans-serif;text-align:center;padding:40px"><h1>活動報到碼</h1><p>請於現場出示給工作人員掃描。</p><img width="280" src="'+esc(path)+'.png" alt="報到 QR Code"><p>2026/12/12（六）18:00–20:30・潮港城 3 樓<br>臺中市南屯區環中路四段 2 號</p></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 const a=await auth(req,env);
 if(path==='/api/me'&&req.method==='GET')return json(a);
 if(path==='/api/logout'&&req.method==='POST'){const key=req.headers.get('cookie')?.match(/emba_session=([^;]+)/)?.[1];if(key)await env.DB.prepare('DELETE FROM sessions WHERE digest=?').bind(await hash(key)).run();return new Response('{}',{headers:{'Set-Cookie':'emba_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0','Content-Type':'application/json'}});}
 if(a.role==='reconciliation'){
  const allowed=path==='/api/admin/reconciliations'&&req.method==='GET'||path.startsWith('/api/admin/reconciliation/')&&req.method==='PUT';
  if(!allowed)fail('此帳號僅能使用匯款對帳功能',403);
 }
 if(path.startsWith('/api/admin/seating-import/'))return await seatingImport(req,env,a,{body,fail,hash,json,now});
 if(path.startsWith('/api/admin/event/'))return await staffEvent(req,env,a,{body,fail,json,now});
 if(path==='/api/admin/registrations'&&req.method==='GET'){const rows=(await env.DB.prepare('SELECT * FROM registrations ORDER BY created_at DESC').all()).results;return json(rows.map(r=>({...r,data:JSON.parse(r.data)})));}
 if(path==='/api/admin/registrations/manual'&&req.method==='POST'){
  const b=await body(req),data=validateData(b.data);if(typeof b.sendReceived!=='boolean')fail('請設定是否寄送報名通知');
  const [created]=await createAdminRegistrations(env,a.email,[{data,source:'manual'}],b.sendReceived,ctx);return json({...created,created:1},201);
 }
 if(path==='/api/admin/registrations/import'&&req.method==='POST'){
  const b=await body(req);if(!Array.isArray(b.rows)||!b.rows.length)fail('CSV 檔案沒有可匯入的報名資料');if(b.rows.length>50)fail('單次最多匯入 50 筆，請分批處理');if(typeof b.sendReceived!=='boolean')fail('請設定是否寄送報名通知');
  const entries=[],keys=new Set();for(let i=0;i<b.rows.length;i++){let data;try{data=validateData(b.rows[i]);}catch(err){fail('CSV 第 '+(i+2)+' 列：'+err.message);}const key='admin-import-'+await hash(JSON.stringify(data));if(keys.has(key))fail('CSV 第 '+(i+2)+' 列與本次其他資料完全相同');keys.add(key);if(await env.DB.prepare('SELECT id FROM registrations WHERE submission_key=?').bind(key).first())fail('CSV 第 '+(i+2)+' 列已匯入過，為避免重複未匯入任何資料');entries.push({data,submissionKey:key,source:'csv',row:i+2});}
  const created=await createAdminRegistrations(env,a.email,entries,b.sendReceived,ctx);return json({created:created.length,ids:created.map(x=>x.id)},201);
 }
 if(path==='/api/admin/settings'){
  if(req.method==='GET')return json(await env.DB.prepare('SELECT * FROM settings WHERE id=1').first());
  if(req.method==='PUT'){const b=await body(req);const open=b.opens_at||null,close=b.closes_at||null;for(const d of [open,close])if(d&&Number.isNaN(Date.parse(d)))fail('時間格式錯誤');if(open&&close&&Date.parse(close)<=Date.parse(open))fail('截止時間須晚於開始時間');await env.DB.prepare('UPDATE settings SET opens_at=?,closes_at=?,contact=? WHERE id=1').bind(open,close,String(b.contact||'')).run();await audit(env,a.email,'settings',null,b);return json({ok:true});}
 }
 if(path==='/api/admin/accounts'){
  if(!a.super)fail('只有主管理者可管理帳號',403);
  if(req.method==='GET')return json((await env.DB.prepare('SELECT email,active,role,created_at,CASE WHEN password_hash IS NULL THEN 0 ELSE 1 END AS has_password FROM admins ORDER BY email').all()).results);
  if(req.method==='POST'){
   const b=await body(req),email=String(b.email||'').trim().toLowerCase();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Email 格式錯誤');
   if(email===env.SUPER_ADMIN_EMAIL.toLowerCase()&&(b.active===false||b.role==='reconciliation'))fail('無法停用或變更主管理者權限');
   const role=b.role===undefined?null:b.role;if(role!==null&&!['manager','reconciliation'].includes(role))fail('帳號角色不正確');
   const old=await env.DB.prepare('SELECT email,password_hash,role FROM admins WHERE email=?').bind(email).first();
   const changingPassword=b.password!==undefined&&b.password!=='';
   if(changingPassword&&!validPassword(b.password))fail('密碼須為 12 至 128 個字元');
   if(b.active!==false&&!old?.password_hash&&!changingPassword)fail('請為此帳號設定密碼');
   const digest=changingPassword?await passwordHash(b.password):old?.password_hash||null;
   const nextRole=role||old?.role||'manager';
   await env.DB.prepare('INSERT INTO admins(email,active,created_at,password_hash,role) VALUES(?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET active=excluded.active,password_hash=excluded.password_hash,role=excluded.role').bind(email,b.active===false?0:1,now(),digest,nextRole).run();
   if(b.active===false||changingPassword||(old&&old.role!==nextRole))await env.DB.prepare('DELETE FROM sessions WHERE email=?').bind(email).run();
   await audit(env,a.email,'account',null,{email,active:b.active!==false,passwordChanged:changingPassword,role:nextRole});return json({ok:true});
  }
 }
 if(path==='/api/admin/reconciliations'&&req.method==='GET'){
  const rs=(await env.DB.prepare('SELECT id,data,created_at,revision,payment_status FROM registrations ORDER BY created_at DESC').all()).results;
  return json(rs.map(r=>{const d=JSON.parse(r.data),amount=fees(d);return {id:r.id,name:d.name,registrationType:d.registrationType,tableCount:d.tableCount||1,remittance:d.remittance,transferDate:d.transferDate,amount:amount.total,payment_status:r.payment_status,revision:r.revision,created_at:r.created_at};}));
 }
 if(path.startsWith('/api/admin/reconciliation/')&&req.method==='PUT'){
  const id=decodeURIComponent(path.split('/').pop()),b=await body(req);
  if(Object.keys(b).some(k=>!['revision','payment_status'].includes(k)))fail('對帳操作僅可更新匯款狀態');
  if(!['pending','confirmed','problem'].includes(b.payment_status))fail('匯款狀態不正確');
  const old=await env.DB.prepare('SELECT * FROM registrations WHERE id=?').bind(id).first();if(!old)fail('找不到報名資料',404);
  if(!Number.isSafeInteger(b.revision)||b.revision!==old.revision)fail('資料已被更新，請重新載入後再核對',409);
  const r=await env.DB.prepare('UPDATE registrations SET payment_status=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? RETURNING *').bind(b.payment_status,now(),id,b.revision).first();if(!r)fail('資料已被更新，請重新載入後再核對',409);
  await audit(env,a.email,'payment-reconcile',id,{before:old.payment_status,after:b.payment_status});
  if(b.payment_status==='confirmed'&&old.payment_status!=='confirmed'){const s=await env.DB.prepare('SELECT contact FROM settings WHERE id=1').first();env.CONTACT=s.contact;const e=await queue(env,r,'confirmed',id+'-confirmed-'+r.revision);ctx.waitUntil(deliver(env,e));}
  return json({ok:true});
 }
 if(path==='/api/admin/emails'&&req.method==='GET')return json((await env.DB.prepare('SELECT id,registration_id,kind,recipient,status,error,created_at,sent_at FROM emails ORDER BY created_at DESC LIMIT 300').all()).results);
 if(path==='/api/admin/email-retry'&&req.method==='POST'){const b=await body(req);await deliver(env,b.id);await audit(env,a.email,'email-retry',null,{id:b.id});return json({ok:true});}
 if(path==='/api/admin/audit'&&req.method==='GET')return json((await env.DB.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 300').all()).results);
 if(path==='/api/admin/ticket'&&req.method==='POST'){const b=await body(req);const r=await env.DB.prepare('SELECT id FROM registrations WHERE ticket=?').bind(b.ticket).first();if(!r)fail('找不到報到碼',404);return json(r);}
 if(path.startsWith('/api/admin/registration/')&&req.method==='DELETE'){
  const id=decodeURIComponent(path.split('/').pop()),b=await body(req);
  const old=await env.DB.prepare('SELECT revision FROM registrations WHERE id=?').bind(id).first();
  if(!old)fail('找不到報名資料',404);
  if(!Number.isSafeInteger(b.revision)||b.revision!==old.revision)fail('資料已被更新，請重新載入後再刪除',409);
  const results=await env.DB.batch([
   env.DB.prepare('INSERT INTO audit(registration_id,actor,action,detail,created_at) SELECT id,?,?,?,? FROM registrations WHERE id=? AND revision=?').bind(a.email,'registration-delete',JSON.stringify({revision:b.revision}),now(),id,b.revision),
   env.DB.prepare('DELETE FROM emails WHERE registration_id=? AND EXISTS(SELECT 1 FROM registrations WHERE id=? AND revision=?)').bind(id,id,b.revision),
   env.DB.prepare('DELETE FROM registrations WHERE id=? AND revision=? RETURNING id').bind(id,b.revision)
  ]);
  if(!results[2].results?.length)fail('資料已被更新，請重新載入後再刪除',409);
  return json({ok:true});
 }
 if(path.startsWith('/api/admin/registration/')&&req.method==='PUT'){
  const id=decodeURIComponent(path.split('/').pop()),b=await body(req);const old=await env.DB.prepare('SELECT * FROM registrations WHERE id=?').bind(id).first();if(!old)fail('找不到報名資料',404);
  if(b.revision!==old.revision)fail('其他工作人員已更新此筆資料，請重新載入',409);
  const data=b.data?JSON.stringify(validateData(b.data)):old.data,payment=b.payment_status??old.payment_status,check=b.checked_in??old.checked_in,deposit=b.deposit_status??old.deposit_status,tableNumber=b.table_number===undefined?old.table_number:String(b.table_number).trim();
  if(tableNumber.length>50)fail('桌次最多 50 個字元');
  if(!['pending','confirmed','problem'].includes(payment)||![0,1].includes(check)||!['pending','cash','charity','association'].includes(deposit))fail('狀態錯誤');
  if(deposit==='cash'&&!needsCashRefund(JSON.parse(data)))fail('此筆報名選擇免退還保證金');
  if(!requiresDeposit(JSON.parse(data))&&deposit!=='pending')fail('免收保證金者無須辦理保證金退款或捐贈');
  if(check&&payment!=='confirmed'&&!(payment==='pending'&&fees(JSON.parse(data)).total===0))fail('匯款確認後才能報到');if(deposit!=='pending'&&!check)fail('完成報到後才能處理保證金');
  const r=await env.DB.prepare('UPDATE registrations SET data=?,payment_status=?,checked_in=?,deposit_status=?,table_number=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? RETURNING *').bind(data,payment,check,deposit,tableNumber,now(),id,b.revision).first();if(!r)fail('資料已被更新，請重新載入',409);
  await audit(env,a.email,'registration-update',id,{before:{data:JSON.parse(old.data),payment:old.payment_status,check:old.checked_in,deposit:old.deposit_status,tableNumber:old.table_number},after:{data:JSON.parse(data),payment,check,deposit,tableNumber}});
  if(payment==='confirmed'&&old.payment_status!=='confirmed'){const s=await env.DB.prepare('SELECT contact FROM settings WHERE id=1').first();env.CONTACT=s.contact;const e=await queue(env,r,'confirmed',id+'-confirmed-'+r.revision);ctx.waitUntil(deliver(env,e));}return json({ok:true});
 }
 return json({error:'找不到此功能'},404);
 }catch(err){return json({error:err.status?err.message:(err.message?.startsWith('請')||err.message?.includes('格式')||err.message?.includes('人數')||err.message?.includes('金額')?err.message:'目前無法完成操作，請稍後重試')},err.status||400);}}};
