import {api, esc, twTime, money, show} from './common.js';

const $ = s => document.querySelector(s);
let pendingCode = new URLSearchParams(location.hash.slice(1)).get('g');

async function init() {
  const {role} = await api('/api/me');
  $('#login-view').hidden = !!role;
  $('#work-view').hidden = !role;
  $('#logout').hidden = !role;
  if (role && pendingCode) { const c = pendingCode; pendingCode = null; history.replaceState(null, '', location.pathname); lookupGift(c); }
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api('/api/login', {method: 'POST', body: {role: 'staff', password: e.target.password.value}});
    e.target.reset();
    show($('#login-msg'), '');
    await init();
  } catch (err) { show($('#login-msg'), err.message, 'err'); }
});
$('#logout').addEventListener('click', async () => { await api('/api/logout', {method: 'POST', body: {}}); stopScan(); init(); });

function onAuthError(err) {
  if (err.status === 401) { init(); return true; }
  return false;
}

// 分頁
function tab(which) {
  $('#tab-gift').setAttribute('aria-selected', which === 'gift');
  $('#tab-refund').setAttribute('aria-selected', which === 'refund');
  $('#gift-pane').hidden = which !== 'gift';
  $('#refund-pane').hidden = which !== 'refund';
  if (which !== 'gift') stopScan();
}
$('#tab-gift').addEventListener('click', () => tab('gift'));
$('#tab-refund').addEventListener('click', () => tab('refund'));

// ---------- 贈品 ----------
const codeFrom = text => {
  const s = String(text || '').trim();
  const m = s.match(/[#&?]g=([A-Za-z0-9]+)/);
  return (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
};
const personHtml = p => `<h3>${esc(p.name)}</h3><p>${esc(p.class || '')}</p><p class="muted">${p.table_no ? '桌次 ' + esc(p.table_no) + '・' : ''}${p.checked_in_at ? '已報到' : '<span class="tag warn">尚未報到</span>'}</p>`;

async function lookupGift(raw) {
  const code = codeFrom(raw);
  const box = $('#gift-result');
  if (!code) return;
  stopScan();
  box.innerHTML = '<p class="muted">查詢中…</p>';
  try {
    const p = await api('/api/staff/gift/' + encodeURIComponent(code));
    if (p.gift_redeemed_at) return giftDuplicate(p);
    box.innerHTML = `<div class="result">${personHtml(p)}<div class="actions"><button type="button" id="redeem">確認兌換贈品</button><button type="button" class="ghost" id="gift-cancel">取消</button></div></div>`;
    $('#redeem').onclick = async () => {
      $('#redeem').disabled = true;
      try {
        const r = await api('/api/staff/gift/' + encodeURIComponent(code), {method: 'POST', body: {}});
        box.innerHTML = `<div class="result ok">${personHtml(r)}<p class="big">✓ 兌換完成</p><p class="muted">${esc(twTime(r.gift_redeemed_at))}</p><div class="actions"><button type="button" id="next-gift">掃描下一位</button></div></div>`;
        $('#next-gift').onclick = () => { box.innerHTML = ''; startScan(); };
      } catch (err) {
        if (onAuthError(err)) return;
        if (err.status === 409) giftDuplicate(err.data); else box.innerHTML = `<p class="notice err">${esc(err.message)}</p>`;
      }
    };
    $('#gift-cancel').onclick = () => { box.innerHTML = ''; };
  } catch (err) {
    if (onAuthError(err)) return;
    box.innerHTML = `<p class="notice err">${esc(err.message)}</p>`;
  }
}
function giftDuplicate(p) {
  const box = $('#gift-result');
  box.innerHTML = `<div class="result err">${personHtml(p)}<p class="big">✕ 已兌換過，不可重複領取</p><p>兌換時間：${esc(twTime(p.gift_redeemed_at))}</p><div class="actions"><button type="button" id="next-gift">掃描下一位</button></div></div>`;
  if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
  $('#next-gift').onclick = () => { box.innerHTML = ''; startScan(); };
}
$('#gift-form').addEventListener('submit', e => { e.preventDefault(); lookupGift(e.target.code.value); e.target.reset(); });

// 相機掃描（jsQR）
let stream = null, timer = null;
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', {willReadFrequently: true});
async function startScan() {
  if (stream) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false});
  } catch {
    $('#gift-result').innerHTML = '<p class="notice warn">無法開啟相機，請確認已允許相機權限，或改用手動輸入代碼。</p>';
    return;
  }
  const video = $('#video');
  video.srcObject = stream;
  await video.play();
  $('#scanner').hidden = false; $('#scan-btn').hidden = true; $('#scan-stop').hidden = false;
  timer = setInterval(() => {
    if (video.readyState < 2) return;
    const w = Math.min(640, video.videoWidth), h = Math.round(video.videoHeight * w / video.videoWidth);
    canvas.width = w; canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const hit = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, {inversionAttempts: 'dontInvert'});
    if (hit?.data) { if (navigator.vibrate) navigator.vibrate(60); lookupGift(hit.data); }
  }, 180);
}
function stopScan() {
  clearInterval(timer); timer = null;
  stream?.getTracks().forEach(t => t.stop()); stream = null;
  $('#scanner').hidden = true; $('#scan-btn').hidden = false; $('#scan-stop').hidden = true;
}
$('#scan-btn').addEventListener('click', () => { $('#gift-result').innerHTML = ''; startScan(); });
$('#scan-stop').addEventListener('click', stopScan);

// ---------- 退款 ----------
const refundHtml = p => `${personHtml(p)}<p>退款編號 <strong>${esc(p.refund_no)}</strong>・金額 <strong>${money(p.amount)}</strong></p>`;
$('#refund-form').addEventListener('submit', async e => {
  e.preventDefault();
  const no = e.target.no.value.trim();
  const box = $('#refund-result');
  box.innerHTML = '<p class="muted">查詢中…</p>';
  try {
    const p = await api('/api/staff/refund/' + encodeURIComponent(no));
    if (p.refunded_at) { box.innerHTML = `<div class="result err">${refundHtml(p)}<p class="big">✕ 已退款，不可重複退款</p><p>退款時間：${esc(twTime(p.refunded_at))}</p></div>`; return; }
    if (!p.eligible) { box.innerHTML = `<div class="result err">${refundHtml(p)}<p class="big">此人保證金不是現場退還現金，請洽後台</p></div>`; return; }
    box.innerHTML = `<div class="result">${refundHtml(p)}${p.checked_in_at ? '' : '<p class="notice warn">此人尚未報到，請確認身分後再退款</p>'}<div class="actions"><button type="button" id="refund-ok">確認已交付現金 ${money(p.amount)}</button><button type="button" class="ghost" id="refund-cancel">取消</button></div></div>`;
    $('#refund-cancel').onclick = () => { box.innerHTML = ''; };
    $('#refund-ok').onclick = async () => {
      $('#refund-ok').disabled = true;
      try {
        const r = await api('/api/staff/refund/' + encodeURIComponent(no), {method: 'POST', body: {}});
        box.innerHTML = `<div class="result ok">${refundHtml(r)}<p class="big">✓ 退款完成</p><p class="muted">${esc(twTime(r.refunded_at))}</p></div>`;
        e.target.reset(); e.target.no.focus();
      } catch (err) {
        if (onAuthError(err)) return;
        box.innerHTML = err.status === 409 && err.data?.refund_no
          ? `<div class="result err">${refundHtml(err.data)}<p class="big">✕ ${esc(err.message)}</p>${err.data.refunded_at ? `<p>退款時間：${esc(twTime(err.data.refunded_at))}</p>` : ''}</div>`
          : `<p class="notice err">${esc(err.message)}</p>`;
      }
    };
  } catch (err) {
    if (onAuthError(err)) return;
    box.innerHTML = `<p class="notice err">${esc(err.message)}</p>`;
  }
});

window.addEventListener('hashchange', () => { pendingCode = new URLSearchParams(location.hash.slice(1)).get('g'); if (pendingCode) init(); });
init();
