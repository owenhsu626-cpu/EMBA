import {api, esc, twTime, money, show} from './common.js';
import {FIELDS, DATA_KEYS, DEPOSIT_METHODS, CASH_REFUND, REFUND_AMOUNT, mapHeaders, cleanDate, classLabel} from './fields.js';

const $ = s => document.querySelector(s);
let people = [];
let reportData = null;

const DEPOSIT_SHORT = {
  [CASH_REFUND]: '現金退還',
  '轉作公益愛心（全數代捐至社福公益團體）': '轉公益',
  '支持會務推動（全數捐贈主辦單位「EMBA學生會」作為會務發展基金）': '捐學生會',
  '免收保證金': '免收',
};
const LABEL = Object.fromEntries(FIELDS.map(f => [f.key, f.label]));

// ---------- 登入 ----------
async function init() {
  const {role} = await api('/api/me');
  const ok = role === 'admin';
  $('#login-view').hidden = ok;
  $('#admin-view').hidden = !ok;
  $('#logout').hidden = !role;
  if (ok) await load();
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api('/api/login', {method: 'POST', body: {role: 'admin', password: e.target.password.value}});
    e.target.reset(); show($('#login-msg'), '');
    await init();
  } catch (err) { show($('#login-msg'), err.message, 'err'); }
});
$('#logout').addEventListener('click', async () => { await api('/api/logout', {method: 'POST', body: {}}); init(); });
const guard = err => { if (err.status === 401) { init(); return true; } alert(err.message); return false; };

// ---------- 資料 ----------
async function load() {
  try {
    const [list, rep] = await Promise.all([api('/api/admin/people'), api('/api/admin/report')]);
    people = list.people; reportData = rep;
    renderStats(); renderDuplicates(); renderTable();
  } catch (err) { guard(err); }
}
$('#refresh').addEventListener('click', load);

function renderStats() {
  const r = reportData;
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  $('#stats').innerHTML = [
    ['報名總人數', r.total, r.companions ? `另攜眷 ${r.companions} 人` : ''],
    ['已報到', r.checked_in, pct(r.checked_in, r.total)],
    ['已領贈品', r.gifts, pct(r.gifts, r.total)],
    ['已退款／應退款', `${r.refunded}／${r.refund_due}`, `已退 ${money(r.refunded * REFUND_AMOUNT)}`],
  ].map(([k, v, s]) => `<div class="stat"><small>${k}</small><strong>${v}</strong><em>${s}</em></div>`).join('')
    + `<button type="button" class="stat alert" id="stat-unclaimed"><small>未領款（點開清單）</small><strong>${r.unclaimed.length}</strong><em>待退 ${money(r.unclaimed.length * REFUND_AMOUNT)}</em></button>`;
  $('#stat-unclaimed').onclick = () => { $('#unclaimed-panel').hidden = !$('#unclaimed-panel').hidden; };
  $('#unclaimed-body').innerHTML = r.unclaimed.length
    ? r.unclaimed.map(p => `<tr data-id="${esc(p.id)}"><td>${esc(p.refund_no)}</td><td>${esc(p.name)}</td><td>${esc(p.class)}</td><td>${esc(p.table_no)}</td><td>${esc(twTime(p.checked_in_at))}</td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">目前沒有未領款的人</td></tr>';
}

function renderDuplicates() {
  const d = reportData.duplicates;
  $('#dup-count').innerHTML = d.length ? `<span class="tag warn">${d.length} 組</span>` : '<span class="tag ok">無</span>';
  $('#dup-list').innerHTML = d.map((g, i) => `<div class="table-wrap" style="max-height:none;margin:0 0 12px"><table><thead><tr><th colspan="6">第 ${i + 1} 組・重複${esc(g.reasons.join('＋'))}</th></tr></thead><tbody>${
    g.people.map(p => `<tr data-id="${esc(p.id)}"><td>${esc(p.id)}</td><td>${esc(p.name)}</td><td>${esc(p.class)}</td><td>${esc(p.phone)}</td><td>${esc(p.email)}</td><td>${p.checked_in_at ? '<span class="tag ok">已報到</span>' : ''}</td></tr>`).join('')
  }</tbody></table></div>`).join('');
}

const stateTag = (t, label) => t ? `<span class="tag ok" title="${esc(twTime(t))}">${label}</span>` : '';
function matchesFilter(p, f) {
  switch (f) {
    case 'in': return !!p.checked_in_at;
    case 'out': return !p.checked_in_at;
    case 'gift': return !!p.gift_redeemed_at;
    case 'due': return p.deposit_method === CASH_REFUND;
    case 'unclaimed': return p.deposit_method === CASH_REFUND && p.checked_in_at && !p.refunded_at;
    case 'notable': return !p.table_no;
    default: return true;
  }
}
function renderTable() {
  const q = $('#q').value.trim().toLowerCase().replace(/\s+/g, '');
  const f = $('#filter').value;
  const rows = people.filter(p => matchesFilter(p, f) && (!q ||
    [p.id, p.name, p.phone, p.phone.replace(/\D/g, ''), p.email, p.table_no, p.refund_no, classLabel(p), p.note].some(v => String(v ?? '').toLowerCase().replace(/\s+/g, '').includes(q))));
  $('#count').textContent = `顯示 ${rows.length}／${people.length} 筆，點選列可編輯`;
  $('#people').innerHTML = rows.map(p => `<tr data-id="${esc(p.id)}">
    <td>${esc(p.id)}</td><td>${esc(p.name)}</td><td>${esc(classLabel(p))}</td><td>${p.table_no ? esc(p.table_no) : '<span class="tag warn">待排</span>'}</td>
    <td>${esc(p.phone)}</td><td>${esc(p.meal)}</td><td>${p.companions || ''}</td><td>${esc(DEPOSIT_SHORT[p.deposit_method] ?? p.deposit_method)}</td>
    <td>${p.deposit_method === CASH_REFUND ? esc(p.refund_no || '') : ''}</td>
    <td>${stateTag(p.checked_in_at, '已報到')}</td><td>${stateTag(p.gift_redeemed_at, '已領')}</td>
    <td>${p.refunded_at ? stateTag(p.refunded_at, '已退款') : (p.deposit_method === CASH_REFUND && p.checked_in_at ? '<span class="tag err">未領</span>' : '')}</td>
    <td class="wrap">${esc(p.note)}</td></tr>`).join('');
}
$('#q').addEventListener('input', renderTable);
$('#filter').addEventListener('change', renderTable);
document.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) openEdit(people.find(p => p.id === tr.dataset.id));
});

// ---------- 編輯 ----------
let editing = null;
function fieldInput(key, value) {
  const v = esc(value ?? '');
  if (key === 'deposit_method') {
    const opts = ['', ...DEPOSIT_METHODS];
    if (value && !opts.includes(value)) opts.push(value);
    return `<select name="${key}">${opts.map(o => `<option value="${esc(o)}" ${o === (value ?? '') ? 'selected' : ''}>${esc(o || '（未填）')}</option>`).join('')}</select>`;
  }
  if (key === 'meal') return `<select name="meal">${['', '葷食', '素食', ...(value && !['葷食', '素食'].includes(value) ? [value] : [])].map(o => `<option ${o === (value ?? '') ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (key === 'note') return `<textarea name="note">${v}</textarea>`;
  if (key === 'companions') return `<input name="companions" type="number" min="0" step="1" value="${v}">`;
  if (key === 'paid_date') return `<input name="paid_date" value="${v}" placeholder="YYYY-MM-DD">`;
  if (key === 'email') return `<input name="email" type="email" value="${v}">`;
  return `<input name="${key}" value="${v}" ${key === 'name' ? 'required' : ''}>`;
}
async function openEdit(p) {
  editing = p || null;
  const isNew = !p;
  $('#edit-title').textContent = isNew ? '新增人員' : `編輯 ${p.id}・${p.name}`;
  $('#edit-fields').innerHTML = DATA_KEYS.map(k => `<label class="field ${['deposit_method', 'note'].includes(k) ? 'full' : ''}"><span>${LABEL[k]}</span>${fieldInput(k, p?.[k] ?? (k === 'companions' ? 0 : ''))}</label>`).join('');
  $('#edit-status').hidden = isNew;
  if (!isNew) {
    const st = (name, label, t) => `<label><input type="checkbox" name="st_${name}" ${t ? 'checked' : ''}> ${label}${t ? `<span class="muted">（${esc(twTime(t))}）</span>` : ''}</label>`;
    $('#edit-status').innerHTML = `<strong>現場狀態</strong>${st('checked_in', '已報到', p.checked_in_at)}${st('gift_redeemed', '已領贈品', p.gift_redeemed_at)}${st('refunded', `已退款${p.refund_no ? '（' + esc(p.refund_no) + '）' : ''}`, p.refunded_at)}
      <span class="muted">贈品代碼 ${esc(p.gift_code)}</span>`;
  }
  $('#edit-delete').hidden = isNew;
  $('#edit-history').hidden = isNew;
  $('#edit-audit').innerHTML = '';
  show($('#edit-msg'), '');
  $('#edit').showModal();
  if (!isNew) {
    try {
      const {audit} = await api('/api/admin/audit?person=' + encodeURIComponent(p.id));
      const ACT = {checkin: '前台報到', gift: '兌換贈品', refund: '退款', edit: '後台修改', create: '新增', delete: '刪除'};
      $('#edit-audit').innerHTML = audit.length ? audit.map(a => `<div>${esc(twTime(a.created_at))}・${esc(ACT[a.action] || a.action)}・${esc({public: '本人', staff: '工作人員', admin: '後台'}[a.actor] || a.actor)}${a.action === 'edit' ? '：' + esc(Object.keys(JSON.parse(a.detail)).map(k => LABEL[k] || k).join('、')) : ''}</div>`).join('') : '無';
    } catch {}
  }
}
$('#add').addEventListener('click', () => openEdit(null));
$('#edit-cancel').addEventListener('click', () => $('#edit').close());
$('#edit-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(DATA_KEYS.map(k => [k, form.elements[k].value]));
  try {
    if (!editing) {
      await api('/api/admin/people', {method: 'POST', body: {data}});
    } else {
      const status = {};
      for (const k of ['checked_in', 'gift_redeemed', 'refunded']) status[k] = form.elements['st_' + k].checked;
      await api('/api/admin/people/' + encodeURIComponent(editing.id), {method: 'PUT', body: {version: editing.version, data, status}});
    }
    $('#edit').close();
    await load();
  } catch (err) {
    if (err.status === 401) { $('#edit').close(); init(); return; }
    show($('#edit-msg'), err.message, 'err');
  }
});
$('#edit-delete').addEventListener('click', async () => {
  if (!editing || !confirm(`確定刪除 ${editing.id} ${editing.name}？此動作無法復原。`)) return;
  try {
    await api('/api/admin/people/' + encodeURIComponent(editing.id), {method: 'DELETE'});
    $('#edit').close();
    await load();
  } catch (err) { show($('#edit-msg'), err.message, 'err'); }
});

// ---------- Excel 匯入 ----------
let pending = null;
$('#upload').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = parseWorkbook(await file.arrayBuffer());
    pending = parsed;
    const preview = await api('/api/admin/import', {method: 'POST', body: {...parsed, commit: false}});
    renderPreview(file.name, parsed, preview);
  } catch (err) { if (!guard(err)) return; }
});

function parseWorkbook(buf) {
  const wb = XLSX.read(buf, {type: 'array', cellDates: true});
  // 只讀第一個找得到「姓名」表頭的工作表（「工作表2」等重複資料不匯入）
  for (const sheetName of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {header: 1, raw: true, defval: null, blankrows: false});
    for (let h = 0; h < Math.min(grid.length, 5); h++) {
      const map = mapHeaders(grid[h] || []);
      if (!map.includes('name') && !map.includes('id')) continue;
      const rows = [];
      for (let i = h + 1; i < grid.length; i++) {
        const row = {__row: i + 1};
        map.forEach((key, c) => {
          if (!key) return;
          let v = grid[i][c];
          if (key === 'paid_date') v = cleanDate(v);
          else if (v instanceof Date) v = cleanDate(v);
          row[key] = v;
        });
        rows.push(row);
      }
      return {sheet: sheetName, columns: [...new Set(map.filter(Boolean))], rows};
    }
  }
  throw Object.assign(new Error('找不到含「姓名」或「人員編號」表頭的工作表'), {status: 400});
}

function renderPreview(filename, parsed, p) {
  const diffs = p.updates.slice(0, 200).map(u => `<tr><td>${esc(u.id)}</td><td>${esc(u.name)}</td><td class="wrap diff">${
    Object.entries(u.changes).map(([k, [a, b]]) => `${esc(LABEL[k] || k)}：<del>${esc(a ?? '')}</del> → <ins>${esc(b ?? '')}</ins>`).join('<br>')}</td></tr>`).join('');
  const list = (arr, fmt) => arr.length ? `<ul class="muted">${arr.slice(0, 100).map(fmt).join('')}${arr.length > 100 ? `<li>…另 ${arr.length - 100} 筆</li>` : ''}</ul>` : '';
  $('#import-body').innerHTML = `
    <p class="muted">${esc(filename)}・工作表「${esc(parsed.sheet)}」・${parsed.rows.length} 列<br>讀到的欄位：${p.columns.map(k => esc(LABEL[k])).join('、')}</p>
    <p>報到、贈品、退款狀態不會被覆蓋；檔案中沒有的欄位維持原值。</p>
    <ul>
      <li>更新：<strong>${p.updates.length}</strong> 筆</li>
      <li>新增（無人員編號）：<strong>${p.creates.length}</strong> 筆</li>
      <li>無變更：${p.unchanged} 筆</li>
      ${p.suspected.length ? `<li><span class="tag warn">疑似已存在</span> ${p.suspected.length} 筆（無編號，但與現有資料同姓名，且電話、Email 或級別組別相同；預設不新增）</li>` : ''}
      ${p.unknown.length ? `<li><span class="tag err">編號不存在</span> ${p.unknown.length} 筆（略過）</li>` : ''}
      ${p.invalid.length ? `<li><span class="tag err">資料有誤</span> ${p.invalid.length} 筆（略過）</li>` : ''}
    </ul>
    ${p.suspected.length ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="include-suspected"> 仍要新增「疑似已存在」的 ${p.suspected.length} 筆</label>${list(p.suspected, s => `<li>第 ${s.row} 列 ${esc(s.name)}（${esc(s.class)}）≈ 現有 ${esc(s.match.id)} ${esc(s.match.name)}</li>`)}` : ''}
    ${list(p.unknown, u => `<li>第 ${u.row} 列：編號 ${esc(u.id)} ${esc(u.name || '')}</li>`)}
    ${list(p.invalid, u => `<li>第 ${u.row} 列：${esc(u.reason)} ${esc(u.id || '')}</li>`)}
    ${diffs ? `<details open><summary>更新明細</summary><div class="table-wrap" style="max-height:40vh"><table><thead><tr><th>編號</th><th>姓名</th><th>變更</th></tr></thead><tbody>${diffs}</tbody></table></div></details>` : ''}
  `;
  $('#import-commit').disabled = !(p.updates.length || p.creates.length || p.suspected.length);
  show($('#import-msg'), '');
  $('#import').showModal();
}
$('#import-cancel').addEventListener('click', () => { pending = null; $('#import').close(); });
$('#import-commit').addEventListener('click', async () => {
  if (!pending) return;
  const btn = $('#import-commit');
  btn.disabled = true;
  try {
    const r = await api('/api/admin/import', {method: 'POST', body: {...pending, commit: true, includeSuspected: !!$('#include-suspected')?.checked}});
    pending = null;
    $('#import').close();
    alert(`匯入完成：更新 ${r.updates.length} 筆、新增 ${r.creates.length} 筆`);
    await load();
  } catch (err) {
    if (err.status === 401) { $('#import').close(); init(); return; }
    show($('#import-msg'), err.message, 'err');
  } finally { btn.disabled = false; }
});

// ---------- 匯出 ----------
$('#export').addEventListener('click', () => {
  const head = [...FIELDS.map(f => f.label), '退款編號', '報到時間', '贈品領取時間', '退款時間', '贈品代碼'];
  const rows = people.map(p => [...FIELDS.map(f => f.key === 'companions' ? p.companions : String(p[f.key] ?? '')),
    p.deposit_method === CASH_REFUND || p.refunded_at ? p.refund_no || '' : '', twTime(p.checked_in_at), twTime(p.gift_redeemed_at), twTime(p.refunded_at), p.gift_code]);
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws['!cols'] = head.map(h => ({wch: ['姓名', '人員編號', '級別', '桌次', '餐食選擇', '攜眷人數'].includes(h) ? 10 : 18}));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '報到名單');
  const stamp = new Date().toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}).slice(0, 16).replace(/[-: ]/g, '');
  const blob = new Blob([XLSX.write(wb, {bookType: 'xlsx', type: 'array'})], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(blob), download: `emback-checkin-${stamp}.xlsx`});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

init();
