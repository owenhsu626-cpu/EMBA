import {api, esc, twTime, money, show, tableLabel} from './common.js';

const $ = s => document.querySelector(s);
const steps = ['#step-name', '#step-choose', '#step-done'];
const go = id => { for (const s of steps) $(s).hidden = s !== id; window.scrollTo({top: $(id).offsetTop - 8, behavior: 'smooth'}); };
const STORE = 'emback-done';
let lastName = '';

function renderDone(d) {
  $('#done-name').textContent = d.name;
  $('#done-class').textContent = d.class;
  $('#done-time').textContent = d.checked_in_at ? '報到時間 ' + twTime(d.checked_in_at) : '';
  $('#done-table').innerHTML = d.table_no
    ? `<p class="table-no">${esc(d.table_no)}<small> 桌</small></p>`
    : '<p class="table-pending">桌次待安排，請洽服務台</p>';
  $('#done-gift').innerHTML = d.gift.redeemed_at
    ? `<p class="center"><span class="stamp ok">贈品已領取</span></p><p class="center muted">領取時間 ${esc(twTime(d.gift.redeemed_at))}</p>`
    : `<div class="qr">${d.gift.svg}</div><p class="code">${esc(d.gift.code)}</p><p class="center muted">請向贈品區工作人員出示此 QR Code</p>`;
  const r = d.refund;
  $('#done-refund-card').hidden = !r;
  if (r) $('#done-refund').innerHTML = r.refunded_at
    ? `<p class="center"><span class="stamp ok">已退款</span></p><p class="center muted">${esc(r.no)}・${money(r.amount)}・${esc(twTime(r.refunded_at))}</p>`
    : `<p class="center muted">退款編號</p><p class="refund-no">${esc(r.no)}</p><p class="amount">退款金額 ${money(r.amount)}</p><p class="center muted">請至退款處出示此編號領取現金</p>`;
  go('#step-done');
}

async function checkin(id, name) {
  const d = await api('/api/checkin', {method: 'POST', body: {id, name}});
  localStorage.setItem(STORE, JSON.stringify({id, name}));
  renderDone(d);
}

$('#name-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector('button');
  const name = e.target.name.value.trim();
  if (!name) return;
  btn.disabled = true;
  show($('#name-msg'), '');
  try {
    const {matches} = await api('/api/lookup', {method: 'POST', body: {name}});
    if (!matches.length) { show($('#name-msg'), '查無資料，請洽報到服務台', 'warn'); return; }
    lastName = name;
    $('#choose-intro').textContent = matches.length > 1 ? `找到 ${matches.length} 位「${name}」，請選擇您的級別與組別。` : '請確認您的級別與組別。';
    $('#choices').innerHTML = matches.map((m, i) => `<li><label class="choice"><input type="radio" name="person" value="${esc(m.id)}" ${matches.length === 1 ? 'checked' : ''} required><span><strong>${esc(name)}</strong><small>${esc(m.class)}</small></span></label></li>`).join('');
    show($('#choose-msg'), '');
    go('#step-choose');
  } catch (err) {
    show($('#name-msg'), err.message, 'err');
  } finally { btn.disabled = false; }
});

$('#choose-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = new FormData(e.target).get('person');
  if (!id) { show($('#choose-msg'), '請先選擇您的級別與組別', 'warn'); return; }
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  try { await checkin(id, lastName); }
  catch (err) { show($('#choose-msg'), err.status === 404 ? '查無資料，請洽報到服務台' : err.message, 'err'); }
  finally { btn.disabled = false; }
});

document.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => {
  localStorage.removeItem(STORE);
  $('#name-form').reset();
  show($('#name-msg'), '');
  go('#step-name');
  $('#name-form').name.focus();
}));

// 重新整理後回到自己的完成頁
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } })();
if (saved?.id) checkin(saved.id, saved.name).catch(() => localStorage.removeItem(STORE));
