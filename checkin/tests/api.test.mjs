import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handle} from '../src/api.js';
import {mapHeaders, cleanPhone, cleanDate, nameMatches} from '../public/fields.js';

// 以 node:sqlite 模擬 D1
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const stmt = (sql, params = []) => ({
    bind: (...p) => stmt(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({results: db.prepare(sql).all(...params)}),
    run: async () => { db.prepare(sql).run(...params); return {success: true}; },
    _exec: () => ({results: /returning/i.test(sql) || /^\s*select/i.test(sql) ? db.prepare(sql).all(...params) : (db.prepare(sql).run(...params), [])}),
  });
  return {
    prepare: sql => stmt(sql),
    batch: async list => { db.exec('BEGIN'); try { const r = list.map(s => s._exec()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}

const ORIGIN = 'https://emback.bcb.com.tw';
function client(env) {
  let cookie = '';
  return async (method, path, body) => {
    const headers = {cookie, 'cf-connecting-ip': '1.2.3.4'};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await handle(new Request(ORIGIN + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)}), env);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return {status: res.status, body: await res.json()};
  };
}

// 原始報名表的表頭（含錯誤欄名與第二個「桌次」）
const HEAD = ['報名方式', '報名身分', '姓名', '級別', '組別', '桌次', '聯絡電話', '電子郵件', '餐食選擇', '攜眷人數', '退款狀態', '保證金退款金額', '桌次', '備註', '贈品領取狀態'];
const CASH = '全額現場退還（現金）';
const SOURCE = [
  ['貴賓／師長報名', '師長', '王老師', null, null, '主1', '04-22840311 轉 923', 't@x.edu.tw', '葷食', 0, null, null, '9', null, null],
  ['校友／在校生報名', '校友／在校生', '陳怡安', 96, '企業管理組', 12, "'0923364631", 'a@x.com', '葷食', 1, new Date(2026, 10, 25), CASH, null, null, null],
  ['校友／在校生報名', '校友／在校生', '陳怡安', 113, '企業管理組', null, '0911-111111', 'b@x.com', '素食', 0, '0115-10-16', CASH, null, null, null],
  ['校友／在校生報名', '校友／在校生', '鄭宏章 亨利', 110, '行銷組', 3, '0937-775-813', 'c@x.com', '葷食', 0, null, '轉作公益愛心（全數代捐至社福公益團體）', null, null, null],
  ['認桌贊助方案（1 桌）', '校友／在校生', '林大同', 110, '企業領袖組', null, '0912345678', 'd@x.com', '葷食', 0, null, CASH, null, null, null],
  ['校友／在校生報名', '校友／在校生', '免收者', 115, '財務金融組', 5, '0900000001', 'e@x.com', '葷食', 0, null, '免收保證金', null, null, null],
];
function toRows(head, data) {
  const map = mapHeaders(head);
  return {columns: [...new Set(map.filter(Boolean))], rows: data.map((r, i) => {
    const o = {__row: i + 2};
    map.forEach((k, c) => { if (k) o[k] = k === 'paid_date' ? cleanDate(r[c]) : r[c]; });
    return o;
  })};
}

const env = () => ({DB: d1(), ADMIN_PASSWORD: 'admin-pass-123', STAFF_PASSWORD: 'staff-pass-123', SESSION_SECRET: 's'});

async function seeded() {
  const e = env();
  const admin = client(e);
  assert.equal((await admin('POST', '/api/login', {role: 'admin', password: 'admin-pass-123'})).status, 200);
  const r = await admin('POST', '/api/admin/import', {...toRows(HEAD, SOURCE), commit: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const {body: {people}} = await admin('GET', '/api/admin/people');
  return {e, admin, people};
}

test('欄位清理', () => {
  assert.deepEqual(mapHeaders(HEAD), ['reg_method', 'identity', 'name', 'level', 'group_name', 'table_no', 'phone', 'email', 'meal', 'companions', 'paid_date', 'deposit_method', null, 'note', null]);
  assert.equal(cleanPhone("'0932638785"), '0932-638785');
  assert.equal(cleanPhone('0937-775-813'), '0937-775813');
  assert.equal(cleanPhone('04-22840571 ext. 611'), '04-22840571 轉 611');
  assert.equal(cleanPhone("'0423447306"), '04-23447306');
  assert.equal(cleanPhone(932638785), '0932-638785');
  assert.equal(cleanDate('0115-10-16'), '2026-10-16');
  assert.ok(nameMatches('鄭宏章', '鄭宏章 亨利'));
  assert.ok(nameMatches(' 陳 怡安 ', '陳怡安'));
  assert.ok(!nameMatches('陳怡', '陳怡安'));
});

test('匯入：編號、退款編號、欄位改名、電話清理', async () => {
  const {people} = await seeded();
  assert.equal(people.length, 6);
  assert.deepEqual(people.map(p => p.id), ['P0001', 'P0002', 'P0003', 'P0004', 'P0005', 'P0006']);
  assert.deepEqual(people.map(p => p.refund_no), [null, 'R1001', 'R1002', null, 'R1003', null]);
  const p2 = people[1];
  assert.equal(p2.paid_date, '2026-11-25');
  assert.equal(p2.deposit_method, CASH);
  assert.equal(p2.phone, '0923-364631');
  assert.equal(p2.level, '96');
  assert.equal(p2.table_no, '12');
  assert.equal(people[0].table_no, '主1', '第二個桌次欄應捨棄');
  assert.equal(people[0].phone, '04-22840311 轉 923');
  assert.equal(people[2].paid_date, '2026-10-16');
  assert.equal(new Set(people.map(p => p.gift_code)).size, 6);
});

test('前台：同名讓使用者選、查無資料、報到完成頁', async () => {
  const {e} = await seeded();
  const pub = client(e);
  let r = await pub('POST', '/api/lookup', {name: '陳怡安'});
  assert.deepEqual(r.body.matches, [{id: 'P0002', class: '96 級 企業管理組'}, {id: 'P0003', class: '113 級 企業管理組'}]);
  r = await pub('POST', '/api/lookup', {name: '王老師'});
  assert.deepEqual(r.body.matches, [{id: 'P0001', class: '師長'}]);
  assert.deepEqual((await pub('POST', '/api/lookup', {name: '不存在'})).body.matches, []);
  // 姓名與編號不符不可報到
  assert.equal((await pub('POST', '/api/checkin', {id: 'P0002', name: '王老師'})).status, 404);

  r = await pub('POST', '/api/checkin', {id: 'P0002', name: '陳怡安'});
  assert.equal(r.status, 200);
  assert.equal(r.body.table_no, '12');
  assert.deepEqual({no: r.body.refund.no, amount: r.body.refund.amount}, {no: 'R1001', amount: 1000});
  assert.match(r.body.gift.svg, /^<svg/);
  const first = r.body.checked_in_at;
  // 再查一次：同一完成頁、報到時間不變
  r = await pub('POST', '/api/checkin', {id: 'P0002', name: '陳怡安'});
  assert.equal(r.body.checked_in_at, first);

  r = await pub('POST', '/api/checkin', {id: 'P0003', name: '陳怡安'});
  assert.equal(r.body.table_no, '', '未排桌次');
  r = await pub('POST', '/api/checkin', {id: 'P0004', name: '鄭宏章'});
  assert.equal(r.body.refund, null, '轉公益不顯示退款');
  r = await pub('POST', '/api/checkin', {id: 'P0006', name: '免收者'});
  assert.equal(r.body.refund, null, '免收不顯示退款');
});

test('工作人員：贈品重複兌換擋下、退款', async () => {
  const {e, people} = await seeded();
  const pub = client(e), staff = client(e);
  assert.equal((await staff('GET', '/api/staff/gift/' + people[1].gift_code)).status, 401);
  assert.equal((await staff('POST', '/api/login', {role: 'staff', password: 'wrong'})).status, 401);
  assert.equal((await staff('POST', '/api/login', {role: 'staff', password: 'staff-pass-123'})).status, 200);
  assert.equal((await staff('GET', '/api/admin/people')).status, 401, '工作人員不可進後台');

  await pub('POST', '/api/checkin', {id: 'P0002', name: '陳怡安'});
  let r = await staff('GET', '/api/staff/gift/' + people[1].gift_code.toLowerCase());
  assert.equal(r.body.name, '陳怡安');
  assert.equal(r.body.gift_redeemed_at, null);
  r = await staff('POST', '/api/staff/gift/' + people[1].gift_code, {});
  assert.equal(r.status, 200);
  const t = r.body.gift_redeemed_at;
  r = await staff('POST', '/api/staff/gift/' + people[1].gift_code, {});
  assert.equal(r.status, 409);
  assert.equal(r.body.gift_redeemed_at, t);
  assert.equal((await staff('GET', '/api/staff/gift/NOPE')).status, 404);

  r = await staff('GET', '/api/staff/refund/r1001');
  assert.deepEqual([r.body.name, r.body.class, r.body.amount, r.body.eligible], ['陳怡安', '96 級 企業管理組', 1000, true]);
  r = await staff('POST', '/api/staff/refund/1001', {});
  assert.equal(r.status, 200);
  assert.ok(r.body.refunded_at);
  r = await staff('POST', '/api/staff/refund/R1001', {});
  assert.equal(r.status, 409);
  assert.equal((await staff('GET', '/api/staff/refund/R9999')).status, 404);

  // 已退款後前台顯示已退款
  r = await pub('POST', '/api/checkin', {id: 'P0002', name: '陳怡安'});
  assert.ok(r.body.refund.refunded_at);
});

test('後台：報表與未領款名單', async () => {
  const {e, admin} = await seeded();
  const pub = client(e), staff = client(e);
  await staff('POST', '/api/login', {role: 'staff', password: 'staff-pass-123'});
  await pub('POST', '/api/checkin', {id: 'P0002', name: '陳怡安'});
  await pub('POST', '/api/checkin', {id: 'P0003', name: '陳怡安'});
  await pub('POST', '/api/checkin', {id: 'P0004', name: '鄭宏章'});
  await staff('POST', '/api/staff/refund/R1002', {});
  const {body} = await admin('GET', '/api/admin/report');
  assert.deepEqual([body.total, body.companions, body.checked_in, body.gifts, body.refund_due, body.refunded], [6, 1, 3, 0, 3, 1]);
  assert.deepEqual(body.unclaimed.map(p => p.refund_no), ['R1001']);
});

test('重新上傳 Excel：依編號更新資料、不覆蓋狀態、疑似重複不新增', async () => {
  const {e, admin, people} = await seeded();
  const pub = client(e);
  await pub('POST', '/api/checkin', {id: 'P0005', name: '林大同'});
  const head = ['人員編號', '姓名', '桌次', '保證金處理方式', '報到時間'];
  const data = [
    ['P0005', '林大同', 8, '轉作公益愛心（全數代捐至社福公益團體）', ''],
    ['P0004', '鄭宏章 亨利', 3, CASH, ''],       // 改成現金 → 發新退款編號
    ['P0006', '免收者', 5, '免收保證金', ''],    // 無變更
    ['P0999', '查無此人', 1, '', ''],
    ['', '新朋友', '', CASH, ''],
  ];
  let r = await admin('POST', '/api/admin/import', {...toRows(head, data), commit: false});
  assert.deepEqual([r.body.updates.length, r.body.creates.length, r.body.unchanged, r.body.unknown.length], [2, 1, 1, 1]);
  assert.deepEqual(r.body.columns, ['id', 'name', 'table_no', 'deposit_method']);
  r = await admin('POST', '/api/admin/import', {...toRows(head, data), commit: true});
  assert.equal(r.status, 200);
  const after = Object.fromEntries((await admin('GET', '/api/admin/people')).body.people.map(p => [p.id, p]));
  assert.equal(after.P0005.table_no, '8');
  assert.ok(after.P0005.checked_in_at, '報到狀態保留');
  assert.equal(after.P0005.refund_no, 'R1003', '退款編號不回收');
  assert.equal(after.P0005.email, 'd@x.com', '未上傳欄位保留');
  assert.equal(after.P0005.gift_code, people[4].gift_code);
  assert.equal(after.P0004.refund_no, 'R1004');
  assert.equal(after.P0007.name, '新朋友');
  assert.equal(after.P0007.refund_no, 'R1005');
  // 前台：改為轉公益後不再顯示退款
  assert.equal((await pub('POST', '/api/checkin', {id: 'P0005', name: '林大同'})).body.refund, null);

  // 再上傳一次原始表（無編號）→ 全部判為疑似已存在，不新增
  r = await admin('POST', '/api/admin/import', {...toRows(HEAD, SOURCE), commit: true});
  assert.equal(r.body.creates.length, 0);
  assert.equal(r.body.suspected.length, 6);
  assert.equal((await admin('GET', '/api/admin/people')).body.people.length, 7);
});

test('後台編輯：所有欄位、狀態、版本衝突、刪除限制、重複檢查', async () => {
  const {e, admin, people} = await seeded();
  const p = people[5];
  let r = await admin('PUT', '/api/admin/people/' + p.id, {version: p.version, data: {table_no: '20', deposit_method: CASH, phone: '0900000001'}, status: {checked_in: true}});
  assert.equal(r.status, 200);
  assert.equal(r.body.person.table_no, '20');
  assert.equal(r.body.person.refund_no, 'R1004');
  assert.ok(r.body.person.checked_in_at);
  r = await admin('PUT', '/api/admin/people/' + p.id, {version: p.version, data: {table_no: '21'}});
  assert.equal(r.status, 409);
  assert.equal((await admin('DELETE', '/api/admin/people/' + p.id)).status, 409);
  assert.equal((await admin('DELETE', '/api/admin/people/P0001')).status, 200);

  r = await admin('POST', '/api/admin/people', {data: {name: '現場加入', phone: '0923364631', deposit_method: CASH}});
  assert.equal(r.body.person.id, 'P0007');
  assert.equal(r.body.person.refund_no, 'R1005');
  const {body} = await admin('GET', '/api/admin/report');
  assert.equal(body.duplicates.length, 1);
  assert.deepEqual(body.duplicates[0].people.map(x => x.id).sort(), ['P0002', 'P0007']);
  const log = await admin('GET', '/api/admin/audit?person=' + p.id);
  assert.equal(log.body.audit[0].action, 'edit');
});

test('跨站請求與登入限制', async () => {
  const e = env();
  const res = await handle(new Request(ORIGIN + '/api/login', {method: 'POST', headers: {origin: 'https://evil.example', 'content-type': 'application/json'}, body: '{}'}), e);
  assert.equal(res.status, 403);
  const c = client(e);
  for (let i = 0; i < 10; i++) await c('POST', '/api/login', {role: 'admin', password: 'x'});
  assert.equal((await c('POST', '/api/login', {role: 'admin', password: 'admin-pass-123'})).status, 429);
  // 未設密碼的角色不可登入
  const e2 = {...env(), STAFF_PASSWORD: ''};
  assert.equal((await client(e2)('POST', '/api/login', {role: 'staff', password: ''})).status, 401);
});
