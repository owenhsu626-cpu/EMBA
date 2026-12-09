import { api } from './shared.js';

const byId = (id) => document.getElementById(id);
const search = byId('name-form');
const verify = byId('verify-form');
const error = byId('check-error');
const manualGift = byId('gift-manual');
const giftFallback = byId('gift-fallback');
const panels = ['search-panel', 'verify-panel', 'pass-panel'];
let name = '';
let options = [];

const amount = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 });
function groupText(identity) {
  return [identity.grade && identity.grade + ' 級', identity.group].filter(Boolean).join('・');
}

function show(id) {
  for (const panel of panels) byId(panel).hidden = panel !== id;
  error.hidden = true;
}

function showManualGift(expanded) {
  giftFallback.hidden = !expanded;
  manualGift.setAttribute('aria-expanded', String(expanded));
}

async function submit(form, callback) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  error.hidden = true;
  try {
    await callback();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    error.focus({ preventScroll: true });
    error.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  } finally {
    button.disabled = false;
  }
}

function reset() {
  search.reset();
  verify.reset();
  byId('gift-qr').removeAttribute('src');
  byId('pass-name').textContent = '';
  byId('refund-code').textContent = '';
  byId('gift-code').textContent = '';
  showManualGift(false);
  show('search-panel');
  search.elements.name.focus();
}

function renderPass(pass) {
  const refund = pass.refund.status === 'pending';
  byId('pass-panel').dataset.refund = refund ? 'pending' : 'clear';
  byId('pass-name').textContent = pass.name;
  byId('pass-identity').textContent = groupText(pass);
  byId('pass-table').textContent = pass.table || '請洽服務台';
  byId('refund-status').textContent = refund ? '需要退費' : pass.refund.status === 'refunded' ? '保證金已退還' : '無需退費';
  byId('refund-instruction').textContent = refund ? '請至退費櫃台出示下方編號。' : '可直接前往領取贈品。';
  byId('refund-values').hidden = !refund;
  byId('refund-amount').textContent = refund ? amount.format(pass.refund.amount) : '';
  byId('refund-code').textContent = pass.refund.code || '';
  byId('gift-instruction').textContent = pass.gift.redeemed ? '這份贈品已領取。' : '請將 QR Code 出示給贈品櫃台。';
  byId('gift-qr').hidden = pass.gift.redeemed;
  manualGift.hidden = pass.gift.redeemed;
  showManualGift(false);
  if (!pass.gift.redeemed) byId('gift-qr').src = pass.gift.qr;
  byId('gift-code').textContent = pass.gift.redeemed ? '' : pass.gift.manualCode;
  const map = byId('seating-map');
  map.hidden = !pass.seatingMap;
  if (pass.seatingMap) {
    byId('seating-map-link').href = pass.seatingMap;
    byId('seating-map-image').src = pass.seatingMap;
  }
  show('pass-panel');
  byId('pass-title').focus();
}

search.addEventListener('submit', (event) => {
  event.preventDefault();
  submit(search, async () => {
    name = search.elements.name.value.trim();
    const result = await api('/api/event/find', 'POST', { name });
    options = result.options;
    const select = verify.elements.group;
    select.replaceChildren();
    if (options.length > 1) {
      const placeholder = new Option('請選擇你的級別與組別', '', true, true);
      placeholder.disabled = true;
      select.append(placeholder);
    }
    options.forEach((info, index) => select.add(new Option(groupText(info) || '報名未填級別與組別', String(index))));
    const unresolved = result.multiple && options.length === 1;
    verify.querySelector('button[type="submit"]').hidden = unresolved;
    byId('identity-message').textContent = unresolved
      ? '多筆同名報名的級別與組別相同，請至現場報到櫃台核對。'
      : result.multiple
        ? '找到多筆同名報名，請選擇你的級別與組別。'
        : '請核對級別與組別，再確認報到。';
    show('verify-panel');
    select.focus();
  });
});

verify.addEventListener('submit', (event) => {
  event.preventDefault();
  submit(verify, async () => {
    const identity = options[Number(verify.elements.group.value)];
    const pass = await api('/api/event/check-in', 'POST', { name, ...identity });
    renderPass(pass);
  });
});
byId('back-to-search').addEventListener('click', reset);
byId('start-over').addEventListener('click', reset);
manualGift.addEventListener('click', () => showManualGift(giftFallback.hidden));
