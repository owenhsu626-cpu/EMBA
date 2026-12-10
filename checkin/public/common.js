export async function api(path, {method = 'GET', body} = {}) {
  const res = await fetch(path, {
    method, credentials: 'same-origin',
    headers: body === undefined ? {} : {'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.error || '連線失敗，請再試一次'), {status: res.status, data});
  return data;
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const twTime = iso => iso ? new Date(iso).toLocaleString('zh-TW', {timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false}) : '';
export const money = n => 'NT$' + Number(n).toLocaleString('en-US');
export function show(el, text, kind = '') {
  el.textContent = text;
  el.className = 'notice ' + kind;
  el.hidden = !text;
}
export const tableLabel = t => /^\d+$/.test(t) ? `第 ${t} 桌` : `${t} 桌`;
