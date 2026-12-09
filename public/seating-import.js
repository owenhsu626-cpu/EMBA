import { api } from './shared.js';

function parseWorkbook(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('請選擇 Excel .xlsx 檔案。');
  if (file.size > 2 * 1024 * 1024) throw new Error('Excel 檔案請控制在 2 MB 內。');
  return new Promise((resolve, reject) => {
    const worker = new Worker('/seating-workbook.js', { type: 'module' });
    const finish = (callback, value) => {
      clearTimeout(timer);
      worker.terminate();
      callback(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('讀取時間過長，請縮小檔案後重試。')), 15000);
    worker.onmessage = ({ data }) => {
      if (data.error) finish(reject, new Error(data.error));
      else finish(resolve, data.sheets);
    };
    worker.onerror = () => finish(reject, new Error('無法讀取 Excel，請確認檔案可正常開啟。'));
    worker.postMessage(file);
  });
}

function showRows(container, title, columns, records, initialOpen = false) {
  const details = document.createElement('details');
  details.className = 'audit seating-report';
  details.open = initialOpen && records.length > 0;
  const summary = document.createElement('summary');
  summary.textContent = title + '（' + records.length + '）';
  details.append(summary);
  if (!records.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = '沒有資料。';
    details.append(empty);
  } else {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const table = document.createElement('table');
    const heading = table.createTHead().insertRow();
    for (const label of columns) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      heading.append(cell);
    }
    const body = table.createTBody();
    for (const entry of records) {
      const row = body.insertRow();
      for (const value of entry) row.insertCell().textContent = value || '—';
    }
    wrap.append(table);
    details.append(wrap);
  }
  container.append(details);
}

function displayReport(container, report, applied) {
  container.replaceChildren();
  const who = (row) => [row.name, row.grade, row.group];
  showRows(container, '需要新增報名', ['Excel 列', '姓名', '級別', '組別', '檔案桌次', '檔案報名編號'],
    report.missing.map((row) => [row.line, ...who(row), row.table, row.id]), true);
  showRows(container, '需人工核對', ['Excel 列', '姓名', '級別', '組別', '檔案桌次', '原因'],
    report.issues.map((row) => [row.line, ...who(row), row.table, row.reason]), true);
  showRows(container, applied ? '尚未排桌' : '套用後仍無桌次', ['報名編號', '姓名', '級別', '組別'],
    report.unseated.map((row) => [row.id, ...who(row)]));
  showRows(container, '成功配對', ['Excel 列', '報名編號', '姓名', '級別', '組別', '目前桌次', '檔案桌次'],
    report.matched.map((row) => [row.lines.join('、'), row.id, ...who(row), row.previous, row.table]));
}

export function renderSeatingImport(view) {
  view.innerHTML = `<section class="panel">
    <h2>桌次匯入</h2>
    <p>上傳 Excel，比對後台報名資料。相符且桌次不同的資料，確認後會以這次檔案為主。</p>
    <p><a href="/templates/seating-import.xlsx" download>下載 Excel 桌次範本</a></p>
    <form id="seat-form">
      <div class="grid">
        <label class="field">Excel 桌次檔案<input name="workbook" type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
        <label class="field" id="seat-sheet-field" hidden>工作表<select name="sheet"></select></label>
      </div>
      <button id="seat-preview" type="submit" disabled>比對桌次</button>
    </form>
    <p id="seat-message" role="status"></p>
    <p id="seat-error" class="error" role="alert"></p>
    <div id="seat-results"></div>
    <button id="seat-apply" type="button" hidden>確認套用桌次</button>
  </section>`;

  const query = (selector) => view.querySelector(selector);
  const form = query('#seat-form');
  const workbook = form.elements.workbook;
  const sheet = form.elements.sheet;
  const preview = query('#seat-preview');
  const apply = query('#seat-apply');
  const status = query('#seat-message');
  const error = query('#seat-error');
  const report = query('#seat-results');
  let sheets = [];
  let result = null;
  let selection = 0;

  function resetReport() {
    result = null;
    apply.hidden = true;
    report.replaceChildren();
    error.textContent = '';
  }
  function busy(state) {
    workbook.disabled = state;
    sheet.disabled = state;
    preview.disabled = state || !sheets.length;
    apply.disabled = state;
  }

  workbook.addEventListener('change', async () => {
    const current = ++selection;
    resetReport();
    sheets = [];
    sheet.replaceChildren();
    query('#seat-sheet-field').hidden = true;
    preview.disabled = true;
    status.textContent = '';
    const file = workbook.files[0];
    if (!file) return;
    status.textContent = '正在讀取工作表…';
    try {
      const parsed = await parseWorkbook(file);
      if (current !== selection) return;
      sheets = parsed;
      for (const [i, entry] of sheets.entries()) sheet.add(new Option(entry.sheet, String(i)));
      query('#seat-sheet-field').hidden = false;
      status.textContent = '已讀取 Excel，請選擇工作表並比對。';
      preview.disabled = false;
    } catch (err) {
      if (current !== selection) return;
      status.textContent = '';
      error.textContent = err.message;
    }
  });
  sheet.addEventListener('change', () => {
    resetReport();
    status.textContent = '已切換工作表，請重新比對。';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const current = sheets[Number(sheet.value)];
    if (!current) return;
    resetReport();
    busy(true);
    status.textContent = '正在和後台報名名單比對…';
    try {
      const response = await api('/api/admin/seating-import/preview', 'POST', { rows: current.rows });
      result = { response, rows: current.rows };
      status.textContent = '比對完成。可更新 ' + response.changed + ' 筆桌次。';
      displayReport(report, response, false);
      apply.hidden = response.changed === 0;
      apply.textContent = '確認套用 ' + response.changed + ' 筆桌次';
    } catch (err) {
      error.textContent = err.message;
      status.textContent = '';
    } finally {
      busy(false);
    }
  });
  apply.addEventListener('click', async () => {
    if (!result || !window.confirm('套用 ' + result.response.changed + ' 筆桌次並更新既有桌次？')) return;
    busy(true);
    error.textContent = '';
    try {
      const response = await api('/api/admin/seating-import/apply', 'POST', {
        rows: result.rows, version: result.response.version,
      });
      status.textContent = '已儲存 ' + response.updated + ' 筆桌次。';
      displayReport(report, response, true);
      apply.hidden = true;
      result = null;
    } catch (err) {
      error.textContent = err.message;
      if (err.status === 409) apply.hidden = true;
    } finally {
      busy(false);
    }
  });
}
