// 前後端共用：欄位定義與資料清理規則
export const CASH_REFUND = '全額現場退還（現金）';
export const REFUND_AMOUNT = 1000;
export const DEPOSIT_METHODS = [
  CASH_REFUND,
  '轉作公益愛心（全數代捐至社福公益團體）',
  '支持會務推動（全數捐贈主辦單位「EMBA學生會」作為會務發展基金）',
  '免收保證金',
];

// 資料欄位（Excel 上傳只會更新這些欄位，不碰報到／贈品／退款狀態）
export const FIELDS = [
  {key: 'id', label: '人員編號', aliases: ['編號']},
  {key: 'reg_method', label: '報名方式'},
  {key: 'identity', label: '報名身分'},
  {key: 'name', label: '姓名'},
  {key: 'level', label: '級別'},
  {key: 'group_name', label: '組別'},
  {key: 'table_no', label: '桌次'},
  {key: 'phone', label: '聯絡電話', aliases: ['電話']},
  {key: 'email', label: '電子郵件', aliases: ['Email', 'E-mail', 'email']},
  {key: 'meal', label: '餐食選擇', aliases: ['餐食']},
  {key: 'companions', label: '攜眷人數'},
  // 原始表單欄名有誤：「退款狀態」實為繳費日期，「保證金退款金額」實為保證金處理方式
  {key: 'paid_date', label: '繳費日期', aliases: ['退款狀態']},
  {key: 'deposit_method', label: '保證金處理方式', aliases: ['保證金退款金額']},
  {key: 'note', label: '備註'},
];
export const DATA_KEYS = FIELDS.map(f => f.key).filter(k => k !== 'id');

const headerKey = h => String(h ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const HEADER_MAP = new Map();
for (const f of FIELDS) for (const h of [f.label, ...(f.aliases || [])]) HEADER_MAP.set(headerKey(h), f.key);

// 表頭列 → 每欄對應的欄位 key；同名欄只取第一個（第二個「桌次」捨棄）
export function mapHeaders(row) {
  const seen = new Set();
  return row.map(h => {
    const key = HEADER_MAP.get(headerKey(h));
    if (!key || seen.has(key)) return null;
    seen.add(key);
    return key;
  });
}

const text = v => String(v ?? '').replace(/[\s\u3000]+/g, ' ').trim();

export function cleanPhone(v) {
  // Excel 若把手機存成數字會掉開頭的 0
  if (typeof v === 'number') v = /^9\d{8}$/.test(String(v)) ? '0' + v : String(v);
  let s = text(String(v ?? '').normalize('NFKC')).replace(/^'+/, '').trim();
  if (!s) return '';
  // 分機統一成「轉」
  s = s.replace(/\s*(?:ext\.?|#|分機|轉)\s*/i, ' 轉 ');
  const [main, ext] = s.split(' 轉 ');
  const digits = main.replace(/[^0-9]/g, '');
  let out = main.trim();
  if (/^09\d{8}$/.test(digits)) out = digits.slice(0, 4) + '-' + digits.slice(4);
  else if (/^0\d{8,9}$/.test(digits) && !/[-()]/.test(main)) {
    // 市話：區碼 2 碼（04-xxxxxxxx 等）
    out = digits.slice(0, 2) + '-' + digits.slice(2);
  }
  return ext ? out + ' 轉 ' + ext.trim() : out;
}
export const phoneDigits = v => String(v ?? '').replace(/[^0-9]/g, ''); // 含分機，總機相同但分機不同不算重複

export function cleanLevel(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return text(v).replace(/\.0+$/, '').replace(/級$/, '');
}

const pad = n => String(n).padStart(2, '0');
export function cleanDate(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = text(v);
  const m = s.match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return s;
  let y = Number(m[1]);
  if (y < 1911) y += 1911; // 民國年
  return `${y}-${pad(m[2])}-${pad(m[3])}`;
}

export function cleanInt(v) {
  const n = Number(text(v));
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function cleanField(key, v) {
  switch (key) {
    case 'phone': return cleanPhone(v);
    case 'level': return cleanLevel(v);
    case 'paid_date': return cleanDate(v);
    case 'companions': return cleanInt(v);
    case 'email': return text(v).toLowerCase();
    case 'table_no': return typeof v === 'number' ? String(v) : text(v).replace(/\.0+$/, '');
    default: return text(v);
  }
}

// 姓名比對：全形半形統一、去空白；「鄭宏章 亨利」也能用「鄭宏章」找到
export const normalizeName = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').replace(/臺/g, '台');
export function nameMatches(input, name) {
  const q = normalizeName(input);
  if (!q) return false;
  if (normalizeName(name) === q) return true;
  return String(name ?? '').trim().split(/\s+/).some(part => part.length >= 2 && normalizeName(part) === q);
}

export function classLabel(p) {
  const level = p.level ? (/^\d+$/.test(p.level) ? p.level + ' 級' : p.level) : '';
  const parts = [level, p.group_name].filter(Boolean);
  return parts.length ? parts.join(' ') : (p.identity || '');
}

export const isCashRefund = p => p.deposit_method === CASH_REFUND;
