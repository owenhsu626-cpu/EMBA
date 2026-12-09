import { api } from './shared.js';

const byId = (id) => document.getElementById(id);
const login = byId('desk-login-form');
const lookup = byId('desk-lookup');
const dialog = byId('confirm-dialog');
const video = byId('desk-camera');
const errorBox = byId('desk-error');
const notice = byId('desk-notice');
const cameraButton = byId('camera-toggle');
const money = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 });
let mode = 'gift';
let current = null;
let stream = null;
let startingCamera = false;
let frame = 0;
const qrCode = new URL(location.href).searchParams.get('gift');
if (qrCode) history.replaceState(null, '', location.pathname);

function report(error) {
  errorBox.textContent = error.message;
  errorBox.hidden = false;
  if (error.status === 401) showLogin();
  errorBox.focus({ preventScroll: true });
  errorBox.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}

async function busy(button, action) {
  button.disabled = true;
  errorBox.hidden = true;
  try { await action(); } catch (error) { report(error); }
  finally { button.disabled = false; }
}

function clearResult() {
  current = null;
  byId('desk-result').hidden = true;
  notice.hidden = true;
  byId('desk-ticket-name').textContent = '';
  byId('desk-ticket-info').replaceChildren();
}

function showLogin() {
  stopCamera();
  clearResult();
  lookup.reset();
  byId('desk-workspace').hidden = true;
  byId('desk-login').hidden = false;
}

function setMode(next) {
  mode = next;
  stopCamera();
  clearResult();
  lookup.reset();
  errorBox.hidden = true;
  byId('gift-tab').setAttribute('aria-pressed', String(mode === 'gift'));
  byId('refund-tab').setAttribute('aria-pressed', String(mode === 'refund'));
  byId('camera-tools').hidden = mode !== 'gift';
  byId('desk-code-label').textContent = mode === 'gift' ? '人工兌換代碼或 QR Code 網址' : '退費編號';
  lookup.elements.code.placeholder = mode === 'gift' ? 'G-XXXXXXXXXX' : '例如 12001 或 R12001';
  lookup.elements.code.inputMode = mode === 'refund' ? 'numeric' : 'text';
}

function giftCode(value) {
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) return text;
  const uri = new URL(text);
  const code = uri.searchParams.get('gift');
  if (uri.origin !== location.origin || uri.pathname.replace(/\/$/, '') !== '/service-desk' || !code) {
    throw new Error('請掃描本站的贈品兌換 QR Code');
  }
  return code;
}

function resultLine(label, value) {
  const title = document.createElement('dt');
  const detail = document.createElement('dd');
  title.textContent = label;
  detail.textContent = value;
  return [title, detail];
}

function renderResult(result) {
  current = result;
  const pending = result.status === 'pending';
  const statuses = {
    pending: mode === 'gift' ? '待兌換' : '待退費',
    not_checked_in: '尚未報到',
    completed: '已兌換',
    refunded: '已退費',
  };
  byId('desk-ticket-name').textContent = result.name;
  byId('desk-ticket-status').textContent = statuses[result.status];
  byId('desk-ticket-info').replaceChildren(
    ...resultLine('級別／組別', [result.grade && result.grade + ' 級', result.group].filter(Boolean).join('・') || '未填'),
    ...resultLine('桌次', result.table || '尚未分配'),
    ...resultLine('電話末四碼', result.phoneLast4 || '未填'),
    ...(mode === 'refund' ? [
      ...resultLine('退費編號', result.code),
      ...resultLine('退費金額', money.format(result.amount)),
    ] : []),
  );
  const button = byId('desk-confirm');
  button.hidden = !pending;
  button.textContent = mode === 'gift' ? '兌換贈品' : '確認退費';
  byId('desk-result').hidden = false;
  byId('desk-ticket-name').focus({ preventScroll: true });
  byId('desk-result').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

async function findCode(value) {
  clearResult();
  const code = mode === 'gift' ? giftCode(value) : value.trim();
  renderResult(await api('/api/admin/event/' + mode + '/lookup', 'POST', { code }));
}

function stopCamera() {
  cancelAnimationFrame(frame);
  if (stream) stream.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  video.hidden = true;
  cameraButton.textContent = '開啟相機掃碼';
  cameraButton.setAttribute('aria-pressed', 'false');
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia || !window.jsQR) throw new Error('此裝置無法使用相機，請輸入贈品代碼');
  if (startingCamera) return;
  startingCamera = true;
  let nextStream;
  try {
    nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
  } catch {
    throw new Error('無法開啟相機，請檢查相機權限或輸入贈品代碼');
  } finally {
    startingCamera = false;
  }
  if (mode !== 'gift' || byId('desk-workspace').hidden) {
    nextStream.getTracks().forEach((track) => track.stop());
    return;
  }
  stream = nextStream;
  video.srcObject = stream;
  video.hidden = false;
  cameraButton.textContent = '關閉相機';
  cameraButton.setAttribute('aria-pressed', 'true');
  try { await video.play(); } catch {
    stopCamera();
    throw new Error('無法顯示相機畫面，請輸入贈品代碼');
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let previous = 0;
  const scan = (timestamp) => {
    if (!stream) return;
    frame = requestAnimationFrame(scan);
    if (timestamp - previous < 125 || video.readyState < 2 || !video.videoWidth) return;
    previous = timestamp;
    const scale = Math.min(1, 640 / video.videoWidth);
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.drawImage(video, 0, 0, width, height);
    const qr = window.jsQR(ctx.getImageData(0, 0, width, height).data, width, height);
    if (!qr) return;
    stopCamera();
    lookup.elements.code.value = qr.data;
    lookup.requestSubmit();
  };
  frame = requestAnimationFrame(scan);
}

async function start() {
  const me = await api('/api/me');
  if (me.role !== 'manager') throw new Error('此櫃台需要一般工作人員或主管理者權限');
  byId('desk-login').hidden = true;
  byId('desk-workspace').hidden = false;
  if (qrCode) {
    lookup.elements.code.value = qrCode;
    await findCode(qrCode);
  }
}

login.addEventListener('submit', (event) => {
  event.preventDefault();
  busy(login.querySelector('button'), async () => {
    await api('/api/login', 'POST', { email: login.elements.email.value, password: login.elements.password.value });
    login.elements.password.value = '';
    await start();
  });
});
lookup.addEventListener('submit', (event) => {
  event.preventDefault();
  stopCamera();
  busy(lookup.querySelector('button'), () => findCode(lookup.elements.code.value));
});
byId('gift-tab').addEventListener('click', () => setMode('gift'));
byId('refund-tab').addEventListener('click', () => setMode('refund'));
cameraButton.addEventListener('click', () => busy(cameraButton, async () => {
  if (stream) stopCamera();
  else await startCamera();
}));
byId('desk-logout').addEventListener('click', () => busy(byId('desk-logout'), async () => {
  await api('/api/logout', 'POST', {});
  showLogin();
}));
byId('desk-confirm').addEventListener('click', () => {
  if (!current) return;
  byId('confirm-title').textContent = mode === 'gift' ? '確認兌換贈品？' : '確認已退還保證金？';
  byId('confirm-message').textContent = mode === 'gift'
    ? '請確認已將贈品交給「' + current.name + '」。'
    : '請確認已將 ' + money.format(current.amount) + ' 現金交給「' + current.name + '」。';
  dialog.returnValue = '';
  dialog.showModal();
});
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'confirm' || !current) return;
  const selected = current;
  const operation = mode;
  busy(byId('desk-confirm'), async () => {
    const result = await api('/api/admin/event/' + operation + '/confirm', 'POST', {
      code: selected.code, revision: selected.revision,
    });
    if (operation !== mode || current !== selected) return;
    renderResult(result);
    notice.textContent = operation === 'gift' ? '贈品兌換已記錄。' : '保證金退費已記錄。';
    notice.hidden = false;
  });
});
window.addEventListener('pagehide', stopCamera);
setMode('gift');
start().catch((error) => {
  if (error.status === 401) showLogin();
  else {
    if (byId('desk-workspace').hidden) showLogin();
    report(error);
  }
});
