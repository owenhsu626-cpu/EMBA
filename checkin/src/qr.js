import QR from 'qrcode/lib/core/qrcode.js';

// 產生不依賴外部服務的 QR Code SVG
export function qrSvg(text) {
  const {size, data} = QR.create(text, {errorCorrectionLevel: 'M'}).modules;
  const margin = 4, total = size + margin * 2;
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) path += `M${x + margin} ${y + margin}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="贈品 QR Code"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
