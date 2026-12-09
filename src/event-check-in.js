import QRCode from 'qrcode/lib/server.js';
import { attendeeTypeLabels, fees, needsCashRefund } from '../public/fees.js';

const nameExpression = "lower(replace(replace(trim(json_extract(data,'$.name')), ' ', ''), '　', ''))";
const passQuery = `SELECT r.*, p.gift_code, p.refund_code, p.gift_redeemed_at
  FROM event_passes p JOIN registrations r ON r.id=p.registration_id`;
const normalizeCode = (value) => String(value ?? '').trim().toUpperCase().replace(/[\s-]/g, '');
const newCode = () => crypto.randomUUID().replaceAll('-', '').toUpperCase();

function identity(data) {
  return {
    grade: (data.grade === '其他' ? data.gradeOther : data.grade) || '',
    group: (data.group === '其他' ? data.groupOther : data.group) || attendeeTypeLabels[data.attendeeType] || '',
  };
}

function phoneSuffix(phone) {
  const digits = String(phone ?? '').normalize('NFKC').replace(/(?:分機|ext\.?|[#x])\s*\d+$/i, '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-4) : '';
}

function cashStatus(row, data) {
  if (!needsCashRefund(data) || row.payment_status !== 'confirmed') return 'none';
  if (row.deposit_status === 'cash') return 'refunded';
  return row.deposit_status === 'pending' ? 'pending' : 'none';
}

function guestPass(row) {
  const data = JSON.parse(row.data);
  const refundStatus = cashStatus(row, data);
  return {
    name: data.name,
    ...identity(data),
    table: row.table_number,
    gift: {
      code: row.gift_code,
      manualCode: 'G-' + row.gift_code.slice(0, 10),
      qr: '/api/event/gift-qr/' + row.gift_code + '.svg',
      redeemed: Boolean(row.gift_redeemed_at),
    },
    refund: {
      status: refundStatus,
      code: refundStatus === 'pending' ? row.refund_code : null,
      amount: refundStatus === 'none' ? 0 : fees(data).deposit,
    },
  };
}

function auditChange(env, id, actor, action, detail, timestamp) {
  return env.DB.prepare(`INSERT INTO audit(registration_id,actor,action,detail,created_at)
    SELECT ?,?,?,?,? WHERE changes()=1`).bind(id, actor, action, JSON.stringify(detail), timestamp);
}

async function checkIn(env, row, issueRefundNumber, now) {
  // Retried requests keep the original codes, including after a staff-assisted check-in.
  const timestamp = now();
  const statements = [
    env.DB.prepare(`UPDATE registrations SET checked_in=1,updated_at=?,revision=revision+1
      WHERE id=? AND revision=? AND checked_in=0`).bind(timestamp, row.id, row.revision),
    auditChange(env, row.id, 'self-service', 'event-check-in', {}, timestamp),
    env.DB.prepare(`INSERT INTO event_passes(registration_id,gift_code,issued_at)
      SELECT id,?,? FROM registrations WHERE id=? AND checked_in=1 AND revision IN (?,?)
      ON CONFLICT(registration_id) DO NOTHING`)
      .bind(newCode(), timestamp, row.id, row.revision, row.revision + 1),
  ];
  if (issueRefundNumber) {
    // Allocate once in the same transaction as check-in. Older test passes get a numeric code on their next visit.
    statements.push(
      env.DB.prepare(`UPDATE event_passes
        SET refund_code=(SELECT 'R' || next_number FROM event_refund_sequence WHERE id=1)
        WHERE registration_id=? AND (refund_code IS NULL OR refund_code LIKE 'R-%')
        AND EXISTS (SELECT 1 FROM event_refund_sequence WHERE id=1 AND next_number<=99999)
        AND EXISTS (SELECT 1 FROM registrations WHERE id=? AND checked_in=1 AND payment_status='confirmed'
          AND deposit_status='pending' AND revision IN (?,?) AND data=?)`)
        .bind(row.id, row.id, row.revision, row.revision + 1, row.data),
      env.DB.prepare('UPDATE event_refund_sequence SET next_number=next_number+1 WHERE id=1 AND changes()=1'),
    );
  }
  await env.DB.batch(statements);
  return env.DB.prepare(passQuery + ' WHERE r.id=? AND r.checked_in=1').bind(row.id).first();
}

async function qrImage(text) {
  return new Response(await QRCode.toString(text, { type: 'svg', margin: 3, errorCorrectionLevel: 'M' }), {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function publicEvent(req, env, { body, fail, hash, json, limit, now }) {
  const { origin, pathname } = new URL(req.url);
  if (pathname === '/api/event/entry-qr.svg' && req.method === 'GET') {
    return qrImage(origin + '/check-in');
  }
  const giftQR = pathname.match(/^\/api\/event\/gift-qr\/([A-F0-9]{32})\.svg$/);
  if (giftQR && req.method === 'GET') {
    const pass = await env.DB.prepare('SELECT gift_code FROM event_passes WHERE gift_code=?').bind(giftQR[1]).first();
    if (!pass) fail('找不到此贈品 QR Code', 404);
    return qrImage(origin + '/service-desk?gift=' + pass.gift_code);
  }
  if (req.method !== 'POST' || !['/api/event/find', '/api/event/check-in'].includes(pathname)) {
    fail('找不到此功能', 404);
  }
  if (env.CHECKIN_OPENS_AT && Date.now() < Date.parse(env.CHECKIN_OPENS_AT)) {
    fail('現場報到尚未開放', 409);
  }

  const input = await body(req);
  const name = typeof input?.name === 'string' ? input.name.trim().replace(/[ 　]/g, '').toLowerCase() : '';
  if (!name || name.length > 80) fail('請輸入完整姓名');
  const ip = await hash(req.headers.get('cf-connecting-ip') || 'local');
  await limit(env, 'event-ip:' + ip, 120, 60);
  const result = await env.DB.prepare(`SELECT * FROM registrations WHERE ${nameExpression}=? LIMIT 30`).bind(name).all();
  const candidates = result.results.map((row) => ({ row, data: JSON.parse(row.data) }));
  if (pathname === '/api/event/find') {
    if (!candidates.length) fail('找不到此姓名，請確認姓名或洽現場報到櫃台', 404);
    const options = [...new Map(candidates.map(({ data }) => {
      const info = identity(data);
      return [JSON.stringify(info), info];
    })).values()];
    return json({ options, multiple: candidates.length > 1 });
  }

  if (typeof input.grade !== 'string' || typeof input.group !== 'string') fail('請確認級別和組別');
  await limit(env, 'event-verify:' + await hash(name), 10, 900);
  const matches = candidates.filter(({ data }) => {
    const info = identity(data);
    return info.grade === input.grade && info.group === input.group;
  });
  if (!matches.length) fail('找不到該級別與組別的報名，請重新查詢或洽現場報到櫃台', 404);
  if (matches.length !== 1) fail('有多筆報名的姓名、級別與組別都相同，請由現場工作人員核對', 409);
  const [{ row, data }] = matches;
  if (row.payment_status !== 'confirmed' && !(row.payment_status === 'pending' && fees(data).total === 0)) {
    fail('這筆報名仍需核對款項，請至現場報到櫃台', 409);
  }

  const checked = await checkIn(env, row, cashStatus(row, data) === 'pending', now);
  if (!checked || checked.data !== row.data || checked.payment_status !== row.payment_status || (checked.revision !== row.revision && checked.revision !== row.revision + 1)) {
    fail('報名資料已更新，請重新查詢', 409);
  }
  if (cashStatus(checked, data) === 'pending' && !/^R\d{5}$/.test(checked.refund_code ?? '')) {
    fail('目前無法產生退費編號，請洽現場工作人員', 409);
  }
  return json(guestPass(checked));
}

async function findGiftPass(env, code, fail) {
  if (/^G[A-F0-9]{10}$/.test(code)) {
    const matches = await env.DB.prepare(
      passQuery + ' WHERE substr(p.gift_code,1,10)=? AND r.checked_in=1 LIMIT 2',
    ).bind(code.slice(1)).all();
    if (matches.results.length > 1) fail('有人使用相同的人工兌換代碼，請掃描贈品 QR Code', 409);
    return matches.results[0];
  }
  if (!/^[A-F0-9]{32}$/.test(code)) fail('請掃描贈品 QR Code 或輸入人工兌換代碼');
  return env.DB.prepare(passQuery + ' WHERE p.gift_code=? AND r.checked_in=1').bind(code).first();
}

async function findRefundPass(env, code, fail) {
  const match = code.match(/^R?(\d{5})$/);
  if (!match || Number(match[1]) < 12001) fail('請輸入五位數退費編號，例如 R12001');
  return env.DB.prepare(passQuery + ' WHERE p.refund_code=? AND r.checked_in=1')
    .bind('R' + match[1]).first();
}

function deskResult(row, mode) {
  const data = JSON.parse(row.data);
  const refundStatus = cashStatus(row, data);
  return {
    name: data.name,
    ...identity(data),
    table: row.table_number,
    revision: row.revision,
    phoneLast4: phoneSuffix(data.phone),
    code: mode === 'gift' ? row.gift_code : row.refund_code,
    status: mode === 'gift' ? (row.gift_redeemed_at ? 'completed' : 'pending') : refundStatus,
    amount: mode === 'refund' && refundStatus !== 'none' ? fees(data).deposit : 0,
  };
}

export async function staffEvent(req, env, actor, { body, fail, json, now }) {
  const { pathname } = new URL(req.url);
  const match = pathname.match(/^\/api\/admin\/event\/(gift|refund)\/(lookup|confirm)$/);
  if (!match || req.method !== 'POST') fail('找不到此功能', 404);
  const [, mode, action] = match;
  const input = await body(req);
  const code = normalizeCode(input?.code);
  const row = mode === 'gift' ? await findGiftPass(env, code, fail) : await findRefundPass(env, code, fail);
  if (!row) fail('找不到此編號，請確認來賓已完成報到', 404);
  const details = deskResult(row, mode);
  if (mode === 'refund' && details.status === 'none') fail('此報名資料沒有可辦理的現金退費', 404);
  if (action === 'lookup') return json(details);
  if (details.status !== 'pending') fail(mode === 'gift' ? '這份贈品已兌換' : '這筆保證金已退還', 409);
  if (input.revision !== row.revision) fail('報名資料已更新，請重新查詢', 409);

  const timestamp = now();
  const write = mode === 'gift'
    ? env.DB.prepare(`UPDATE event_passes SET gift_redeemed_at=?,gift_redeemed_by=?
        WHERE registration_id=? AND gift_redeemed_at IS NULL
        AND EXISTS (SELECT 1 FROM registrations WHERE id=? AND revision=? AND checked_in=1)
        RETURNING registration_id`).bind(timestamp, actor.email, row.id, row.id, row.revision)
    : env.DB.prepare(`UPDATE registrations SET deposit_status='cash',revision=revision+1,updated_at=?
        WHERE id=? AND revision=? AND payment_status='confirmed' AND checked_in=1 AND deposit_status='pending'
        RETURNING id`).bind(timestamp, row.id, row.revision);
  const [result] = await env.DB.batch([
    write,
    auditChange(env, row.id, actor.email, mode === 'gift' ? 'event-gift-redeemed' : 'event-refund-confirmed',
      mode === 'refund' ? { amount: details.amount, refundCode: details.code } : {}, timestamp),
  ]);
  if (!result.results.length) fail('這筆資料已由其他人員處理，請重新查詢', 409);
  return json({ ...details, status: mode === 'gift' ? 'completed' : 'refunded' });
}
