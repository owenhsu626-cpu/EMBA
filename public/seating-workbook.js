import readExcelFile from './vendor/read-excel-file.js';

const columns = {
  id: ['報名編號', '報名序號', 'registrationid'],
  name: ['姓名', '報名人', '報名姓名', '報名人姓名', 'name'],
  grade: ['級別', '級數', '屆別', '屆數', 'grade'],
  group: ['組別', '班組', '系組', '組別名稱', 'group'],
  table: ['桌次', '桌號', '桌次編號', '桌位', '桌別', 'table', 'tablenumber'],
};
const keys = new Map(Object.entries(columns).flatMap(([key, aliases]) => aliases.map((alias) => [alias, key])));
const headerKey = (value) => keys.get(String(value ?? '').normalize('NFKC').replace(/\s+/gu, '').toLowerCase());
const cellText = (value) => ['string', 'number'].includes(typeof value) ? String(value).trim() : '';

function readLayout({ sheet, data }) {
  const headerIndex = data.slice(0, 15).findIndex((row) => {
    const keysInRow = row.map(headerKey);
    return keysInRow.includes('table') && (keysInRow.includes('name') || keysInRow.includes('id'));
  });
  if (headerIndex === -1) return null;
  const fieldIndexes = new Map();
  data[headerIndex].forEach((value, index) => {
    const key = headerKey(value);
    if (!key) return;
    if (fieldIndexes.has(key)) throw new Error('「' + sheet + '」的表頭包含重複欄位，請合併或更名。');
    fieldIndexes.set(key, index);
  });
  const rows = [];
  for (const [offset, row] of data.slice(headerIndex + 1).entries()) {
    const cells = Object.fromEntries([...fieldIndexes].map(([key, index]) => [key, cellText(row[index])]));
    if (Object.values(cells).some(Boolean)) rows.push({ ...cells, line: headerIndex + 2 + offset });
  }
  return { sheet, rows };
}

self.addEventListener('message', async ({ data }) => {
  try {
    const workbook = await readExcelFile(data, { parseNumber: (number) => number });
    const sheets = workbook.map(readLayout).filter((sheet) => sheet?.rows.length);
    if (!sheets.length) throw new Error('找不到桌次資料。請確認有「桌次」欄，以及「姓名」或「報名編號」欄。');
    self.postMessage({ sheets });
  } catch (error) {
    self.postMessage({ error: error.message || '無法讀取 Excel，請確認 .xlsx 檔案可開啟。' });
  }
});
