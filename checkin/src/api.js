import {checkPassword, sessionCookie, clearCookie, currentRole} from './auth.js';
import {qrSvg} from './qr.js';
import {DATA_KEYS, FIELDS, REFUND_AMOUNT, cleanField, classLabel, isCashRefund, nameMatches, normalizeName, phoneDigits} from '../public/fields.js';

const now = () => new Date().toISOString();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers}});
class HttpError extends Error { constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const fail = (message, status, extra) => { throw new HttpError(message, status, extra); };

async function readJson(request, maxBytes = 2 * 1024 * 1024) {
  const raw = await request.text();
  if (raw.length > maxBytes) fail('資料量超過上限', 413);
  try { return JSON.parse(raw || '{}'); } catch { fail('資料格式不正確'); }
}

async function rateLimit(env, request, name, max, seconds) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const t = Math.floor(Date.now() / 1000);
  const bucket = `${name}:${ip}:${Math.floor(t / seconds)}`;
  await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(t).run();
  const r = await env.DB.prepare('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').bind(bucket, t + seconds).first();
  if (r.count > max) fail('操作過於頻繁，請稍後再試', 429);
}

const audit = (env, actor, action, personId, detail = {}) =>
  env.DB.prepare('INSERT INTO audit(person_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)').bind(personId, actor, action, JSON.stringify(detail), now());

const GIFT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function giftCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => GIFT_ALPHABET[b % GIFT_ALPHABET.length]).join('');
}
const numberPart = s => Number(String(s ?? '').replace(/^\D+/, '')) || 0;
const formatId = n => 'P' + String(n).padStart(4, '0');
const formatRefund = n => 'R' + n;

async function counters(env) {
  return env.DB.prepare(`SELECT
    (SELECT MAX(CAST(substr(id,2) AS INTEGER)) FROM people) AS max_id,
    (SELECT MAX(seq) FROM people) AS max_seq,
    (SELECT MAX(CAST(substr(refund_no,2) AS INTEGER)) FROM people) AS max_refund`).first();
}

// ---------- 前台 ----------
function publicSummary(p) {
  return {id: p.id, class: classLabel(p) || '（未填級別組別）'};
}
function completion(p, origin) {
  const giftUrl = `${origin}/staff.html#g=${p.gift_code}`;
  return {
    id: p.id,
    name: p.name,
    class: classLabel(p),
    table_no: p.table_no || '',
    checked_in_at: p.checked_in_at,
    gift: {code: p.gift_code, svg: qrSvg(giftUrl), redeemed_at: p.gift_redeemed_at},
    refund: isCashRefund(p) && p.refund_no ? {no: p.refund_no, amount: REFUND_AMOUNT, refunded_at: p.refunded_at} : (p.refunded_at ? {no: p.refund_no, amount: REFUND_AMOUNT, refunded_at: p.refunded_at} : null),
  };
}

async function lookup(request, env) {
  await rateLimit(env, request, 'lookup', 40, 60);
  const {name} = await readJson(request, 4096);
  if (!normalizeName(name)) fail('請輸入姓名');
  const {results} = await env.DB.prepare('SELECT id,name,identity,level,group_name FROM people ORDER BY seq').all();
  return json({matches: results.filter(p => nameMatches(name, p.name)).map(publicSummary)});
}

async function checkin(request, env) {
  await rateLimit(env, request, 'checkin', 40, 60);
  const {id, name} = await readJson(request, 4096);
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(String(id ?? '')).first();
  if (!p || !nameMatches(name, p.name)) fail('查無資料，請洽報到服務台', 404);
  if (!p.checked_in_at) {
    const t = now();
    const updated = await env.DB.prepare('UPDATE people SET checked_in_at=? WHERE id=? AND checked_in_at IS NULL RETURNING *').bind(t, p.id).first();
    if (updated) {
      await audit(env, 'public', 'checkin', p.id).run();
      return json(completion(updated, new URL(request.url).origin));
    }
    return json(completion(await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(p.id).first(), new URL(request.url).origin));
  }
  return json(completion(p, new URL(request.url).origin));
}

// ---------- 工作人員 ----------
function staffSummary(p) {
  return {id: p.id, name: p.name, class: classLabel(p), table_no: p.table_no, checked_in_at: p.checked_in_at};
}
const cleanCode = s => String(s ?? '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function giftInfo(env, code) {
  const p = await env.DB.prepare('SELECT * FROM people WHERE gift_code=?').bind(cleanCode(code)).first();
  if (!p) fail('查無此贈品 QR Code', 404);
  return p;
}
async function giftGet(env, code) {
  const p = await giftInfo(env, code);
  return json({...staffSummary(p), gift_redeemed_at: p.gift_redeemed_at});
}
async function giftRedeem(env, role, code) {
  const p = await giftInfo(env, code);
  const r = await env.DB.prepare('UPDATE people SET gift_redeemed_at=? WHERE id=? AND gift_redeemed_at IS NULL RETURNING *').bind(now(), p.id).first();
  if (!r) {
    const cur = await env.DB.prepare('SELECT gift_redeemed_at FROM people WHERE id=?').bind(p.id).first();
    fail('此贈品已兌換過', 409, {...staffSummary(p), gift_redeemed_at: cur.gift_redeemed_at});
  }
  await audit(env, role, 'gift', p.id).run();
  return json({...staffSummary(r), gift_redeemed_at: r.gift_redeemed_at});
}

const cleanRefundNo = s => {
  const v = String(s ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');
  return /^\d+$/.test(v) ? 'R' + v : v;
};
async function refundInfo(env, no) {
  const p = await env.DB.prepare('SELECT * FROM people WHERE refund_no=?').bind(cleanRefundNo(no)).first();
  if (!p) fail('查無此退款編號', 404);
  return p;
}
const refundView = p => ({...staffSummary(p), refund_no: p.refund_no, amount: REFUND_AMOUNT, eligible: isCashRefund(p), refunded_at: p.refunded_at});
async function refundGet(env, no) {
  return json(refundView(await refundInfo(env, no)));
}
async function refundConfirm(env, role, no) {
  const p = await refundInfo(env, no);
  if (!isCashRefund(p) && !p.refunded_at) fail('此人保證金處理方式不是現場退還現金，不可退款', 409, refundView(p));
  const r = await env.DB.prepare('UPDATE people SET refunded_at=? WHERE id=? AND refunded_at IS NULL RETURNING *').bind(now(), p.id).first();
  if (!r) fail('此退款編號已退款', 409, refundView(await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(p.id).first()));
  await audit(env, role, 'refund', p.id, {refund_no: p.refund_no, amount: REFUND_AMOUNT}).run();
  return json(refundView(r));
}

// ---------- 後台 ----------
function cleanData(input, keys = DATA_KEYS) {
  const out = {};
  for (const k of keys) if (k in input) out[k] = cleanField(k, input[k]);
  return out;
}

async function listPeople(env) {
  const {results} = await env.DB.prepare('SELECT * FROM people ORDER BY seq').all();
  return json({people: results});
}

async function createPerson(request, env) {
  const body = await readJson(request, 65536);
  const data = cleanData(body.data || {});
  if (!data.name) fail('姓名必填');
  const c = await counters(env);
  const record = {...Object.fromEntries(DATA_KEYS.map(k => [k, k === 'companions' ? 0 : ''])), ...data};
  const id = formatId((c.max_id || 0) + 1);
  const refundNo = isCashRefund(record) ? formatRefund(Math.max(1000, c.max_refund || 0) + 1) : null;
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO people(id,seq,${DATA_KEYS.join(',')},gift_code,refund_no,created_at,updated_at) VALUES(?,?,${DATA_KEYS.map(() => '?').join(',')},?,?,?,?)`)
      .bind(id, (c.max_seq || 0) + 1, ...DATA_KEYS.map(k => record[k]), giftCode(), refundNo, t, t),
    audit(env, 'admin', 'create', id, data),
  ]);
  return json({person: await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(id).first()});
}

async function updatePerson(request, env, id) {
  const body = await readJson(request, 65536);
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(id).first();
  if (!p) fail('找不到此人員', 404);
  if (Number(body.version) !== p.version) fail('資料已被其他人修改，請重新載入後再編輯', 409);
  const data = cleanData(body.data || {});
  if ('name' in data && !data.name) fail('姓名必填');
  const next = {...p, ...data};
  const t = now();
  const status = body.status || {};
  for (const [flag, col] of [['checked_in', 'checked_in_at'], ['gift_redeemed', 'gift_redeemed_at'], ['refunded', 'refunded_at']]) {
    if (!(flag in status)) continue;
    if (status[flag] && !p[col]) next[col] = t;
    if (!status[flag]) next[col] = null;
  }
  if (isCashRefund(next) && !next.refund_no) {
    const c = await counters(env);
    next.refund_no = formatRefund(Math.max(1000, c.max_refund || 0) + 1);
  }
  const changes = {};
  for (const k of [...DATA_KEYS, 'checked_in_at', 'gift_redeemed_at', 'refunded_at', 'refund_no']) if ((p[k] ?? null) !== (next[k] ?? null)) changes[k] = [p[k], next[k]];
  if (!Object.keys(changes).length) return json({person: p});
  const cols = Object.keys(changes);
  const [res] = await env.DB.batch([
    env.DB.prepare(`UPDATE people SET ${cols.map(c => c + '=?').join(',')},version=version+1,updated_at=? WHERE id=? AND version=? RETURNING *`)
      .bind(...cols.map(c => next[c]), t, id, p.version),
    audit(env, 'admin', 'edit', id, changes),
  ]);
  if (!res.results?.length) fail('資料已被其他人修改，請重新載入後再編輯', 409);
  return json({person: res.results[0]});
}

async function deletePerson(env, id) {
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=?').bind(id).first();
  if (!p) fail('找不到此人員', 404);
  if (p.checked_in_at || p.gift_redeemed_at || p.refunded_at) fail('此人已有報到／贈品／退款紀錄，請先清除狀態再刪除', 409);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM people WHERE id=?').bind(id),
    audit(env, 'admin', 'delete', id, Object.fromEntries(DATA_KEYS.map(k => [k, p[k]]))),
  ]);
  return json({ok: true});
}

// Excel 上傳：依人員編號比對；無編號者視為新增；只更新上傳檔中有的資料欄位
export function planImport(existing, rows, columns, {includeSuspected = false} = {}) {
  const keys = DATA_KEYS.filter(k => columns.includes(k));
  const byId = new Map(existing.map(p => [p.id, p]));
  const seenIds = new Set();
  const plan = {updates: [], creates: [], unchanged: 0, unknown: [], suspected: [], invalid: []};
  rows.forEach((raw, i) => {
    const rowNo = raw.__row ?? i + 2;
    const id = String(raw.id ?? '').trim().toUpperCase();
    const data = cleanData(raw, keys);
    if (!id && !Object.values(data).some(v => v !== '' && v !== 0)) return;
    if (!data.name && (!id || keys.includes('name'))) { plan.invalid.push({row: rowNo, id, reason: '缺姓名'}); return; }
    if (id) {
      if (seenIds.has(id)) { plan.invalid.push({row: rowNo, id, reason: '人員編號重複'}); return; }
      seenIds.add(id);
      const cur = byId.get(id);
      if (!cur) { plan.unknown.push({row: rowNo, id, name: data.name}); return; }
      const changes = {};
      for (const k of keys) if (String(cur[k] ?? '') !== String(data[k] ?? '')) changes[k] = [cur[k], data[k]];
      if (Object.keys(changes).length) plan.updates.push({row: rowNo, id, name: data.name || cur.name, changes, record: {...cur, ...data}});
      else plan.unchanged++;
      return;
    }
    const record = {...Object.fromEntries(DATA_KEYS.map(k => [k, k === 'companions' ? 0 : ''])), ...data};
    // 疑似已存在：同姓名，且 Email、電話或級別＋組別相同
    const twin = existing.find(p => normalizeName(p.name) === normalizeName(record.name) &&
      ((record.email && p.email === record.email) || (phoneDigits(record.phone) && phoneDigits(p.phone) === phoneDigits(record.phone)) ||
       (p.level === record.level && p.group_name === record.group_name)));
    const entry = {row: rowNo, name: record.name, class: classLabel(record), record};
    if (twin) {
      entry.match = {id: twin.id, name: twin.name, class: classLabel(twin)};
      plan.suspected.push(entry);
      if (!includeSuspected) return;
    }
    plan.creates.push(entry);
  });
  return plan;
}

async function importRows(request, env) {
  const body = await readJson(request, 4 * 1024 * 1024);
  const rows = Array.isArray(body.rows) ? body.rows : fail('沒有資料列');
  const columns = Array.isArray(body.columns) ? body.columns.filter(c => FIELDS.some(f => f.key === c)) : [];
  if (!columns.includes('name') && !columns.includes('id')) fail('找不到「姓名」或「人員編號」欄位，請確認表頭');
  const {results: existing} = await env.DB.prepare('SELECT * FROM people ORDER BY seq').all();
  const plan = planImport(existing, rows, columns, {includeSuspected: !!body.includeSuspected});
  const summary = {
    columns,
    updates: plan.updates.map(({row, id, name, changes}) => ({row, id, name, changes})),
    creates: plan.creates.map(({row, name, class: cls}) => ({row, name, class: cls})),
    unchanged: plan.unchanged, unknown: plan.unknown, invalid: plan.invalid,
    suspected: plan.suspected.map(({row, name, class: cls, match}) => ({row, name, class: cls, match})),
  };
  if (!body.commit) return json({preview: true, ...summary});

  const c = await counters(env);
  let nextId = (c.max_id || 0) + 1, nextSeq = (c.max_seq || 0) + 1, nextRefund = Math.max(1000, c.max_refund || 0) + 1;
  const t = now();
  const records = [];
  for (const u of plan.updates) records.push({...u.record, refund_no: u.record.refund_no || (isCashRefund(u.record) ? formatRefund(nextRefund++) : null)});
  for (const n of plan.creates) records.push({...n.record, id: formatId(nextId++), seq: nextSeq++, gift_code: giftCode(),
    refund_no: isCashRefund(n.record) ? formatRefund(nextRefund++) : null});
  if (records.length) {
    const cols = ['id', 'seq', ...DATA_KEYS, 'gift_code', 'refund_no'];
    const payload = JSON.stringify(records.map(r => Object.fromEntries(cols.map(k => [k, r[k] ?? null]))));
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO people(${cols.join(',')},created_at,updated_at)
        SELECT ${cols.map(k => `json_extract(j.value,'$.${k}')`).join(',')},?2,?2 FROM json_each(?1) j WHERE true
        ON CONFLICT(id) DO UPDATE SET ${DATA_KEYS.map(k => `${k}=excluded.${k}`).join(',')},
          refund_no=COALESCE(people.refund_no,excluded.refund_no), version=people.version+1, updated_at=excluded.updated_at`).bind(payload, t),
      audit(env, 'admin', 'import', null, {updated: plan.updates.length, created: plan.creates.length, unchanged: plan.unchanged,
        unknown: plan.unknown.length, invalid: plan.invalid.length, suspected: plan.suspected.length, includeSuspected: !!body.includeSuspected}),
    ]);
  }
  return json({committed: true, ...summary});
}

export function duplicateGroups(people) {
  const groups = new Map();
  const add = (kind, value, p) => {
    if (!value) return;
    const k = kind + ':' + value;
    if (!groups.has(k)) groups.set(k, {kind, value, people: []});
    groups.get(k).people.push(p);
  };
  for (const p of people) {
    add('email', p.email, p);
    const d = phoneDigits(p.phone);
    if (d.length >= 8) add('phone', d, p);
  }
  // 同一組人同時重複 email 與電話時合併顯示
  const merged = new Map();
  for (const g of groups.values()) {
    if (g.people.length < 2) continue;
    const key = g.people.map(p => p.id).sort().join(',');
    if (merged.has(key)) merged.get(key).reasons.push(g.kind === 'email' ? 'Email' : '電話');
    else merged.set(key, {reasons: [g.kind === 'email' ? 'Email' : '電話'], people: g.people.map(p => ({id: p.id, name: p.name, class: classLabel(p), phone: p.phone, email: p.email, checked_in_at: p.checked_in_at}))});
  }
  return [...merged.values()];
}

async function report(env) {
  const {results: people} = await env.DB.prepare('SELECT * FROM people ORDER BY seq').all();
  const due = people.filter(isCashRefund);
  const unclaimed = due.filter(p => p.checked_in_at && !p.refunded_at);
  const brief = p => ({id: p.id, name: p.name, class: classLabel(p), table_no: p.table_no, refund_no: p.refund_no, checked_in_at: p.checked_in_at});
  return json({
    total: people.length,
    companions: people.reduce((s, p) => s + (p.companions || 0), 0),
    checked_in: people.filter(p => p.checked_in_at).length,
    gifts: people.filter(p => p.gift_redeemed_at).length,
    refund_due: due.length,
    refunded: people.filter(p => p.refunded_at).length,
    unclaimed: unclaimed.map(brief),
    not_checked_in_due: due.filter(p => !p.checked_in_at).length,
    duplicates: duplicateGroups(people),
  });
}

async function auditLog(env, url) {
  const person = url.searchParams.get('person');
  const q = person
    ? env.DB.prepare('SELECT * FROM audit WHERE person_id=? ORDER BY id DESC LIMIT 200').bind(person)
    : env.DB.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200');
  return json({audit: (await q.all()).results});
}

// ---------- 路由 ----------
export async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  try {
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) fail('來源不符', 403);
      if (!(request.headers.get('content-type') || '').includes('application/json') && method !== 'DELETE') fail('需使用 JSON', 415);
    }
    if (path === '/api/lookup' && method === 'POST') return await lookup(request, env);
    if (path === '/api/checkin' && method === 'POST') return await checkin(request, env);
    if (path === '/api/login' && method === 'POST') {
      await rateLimit(env, request, 'login', 10, 600);
      const {role, password} = await readJson(request, 4096);
      if (!['admin', 'staff'].includes(role) || !(await checkPassword(env, role, password))) fail('密碼錯誤', 401);
      return json({role}, 200, {'Set-Cookie': await sessionCookie(env, role)});
    }
    if (path === '/api/logout' && method === 'POST') return json({ok: true}, 200, {'Set-Cookie': clearCookie});

    const role = await currentRole(request, env);
    if (path === '/api/me') return json({role});
    if (path.startsWith('/api/staff/')) {
      if (!role) fail('請先登入', 401);
      const [, , , kind, code] = path.split('/');
      const key = decodeURIComponent(code || '');
      if (kind === 'gift' && method === 'GET') return await giftGet(env, key);
      if (kind === 'gift' && method === 'POST') return await giftRedeem(env, role, key);
      if (kind === 'refund' && method === 'GET') return await refundGet(env, key);
      if (kind === 'refund' && method === 'POST') return await refundConfirm(env, role, key);
    }
    if (path.startsWith('/api/admin/')) {
      if (role !== 'admin') fail(role ? '需要後台密碼' : '請先登入', 401);
      const parts = path.split('/');
      if (path === '/api/admin/people' && method === 'GET') return await listPeople(env);
      if (path === '/api/admin/people' && method === 'POST') return await createPerson(request, env);
      if (parts[3] === 'people' && parts[4] && method === 'PUT') return await updatePerson(request, env, decodeURIComponent(parts[4]));
      if (parts[3] === 'people' && parts[4] && method === 'DELETE') return await deletePerson(env, decodeURIComponent(parts[4]));
      if (path === '/api/admin/import' && method === 'POST') return await importRows(request, env);
      if (path === '/api/admin/report' && method === 'GET') return await report(env);
      if (path === '/api/admin/audit' && method === 'GET') return await auditLog(env, url);
    }
    return json({error: '找不到此功能'}, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({error: e.message, ...e.extra}, e.status);
    console.error(e);
    return json({error: '系統錯誤，請稍後再試'}, 500);
  }
}
