// Identifies an uploaded image from its own bytes (never the client's header or
// file name) and reads its pixel dimensions. SVG is never accepted: it can carry scripts.

function sniffImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  return null;
}

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ' && buf.length >= 30) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L' && buf.length >= 25) {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  return null;
}

// Returns { contentType, width, height } or null when the bytes are not a supported image.
function imageInfo(buf) {
  const contentType = sniffImageType(buf);
  if (!contentType) return null;
  let size = null;
  try {
    if (contentType === 'image/png' && buf.length >= 24) size = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    else if (contentType === 'image/gif') size = { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    else if (contentType === 'image/jpeg') size = jpegSize(buf);
    else if (contentType === 'image/webp') size = webpSize(buf);
  } catch { size = null; }
  if (!size || !size.width || !size.height) return { contentType, width: null, height: null };
  return { contentType, ...size };
}

module.exports = { sniffImageType, imageInfo };
