const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

// Image bytes live either in a private local folder (development) or in MongoDB
// (persistent hosts with ephemeral filesystems). Keys are random and files are
// only served through API routes that enforce visibility.

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const KEY_RE = /^banners\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/;

const root = () => path.resolve(config.uploadDir);
const fileFor = (key) => {
  if (!KEY_RE.test(key)) throw new Error('Invalid image key.');
  return path.join(root(), key);
};

async function put(buffer, contentType) {
  const ext = EXT[contentType];
  if (!ext) throw new Error(`Unsupported image type: ${contentType}`);
  const key = `banners/${crypto.randomBytes(16).toString('hex')}.${ext}`;
  if (config.imageStorage === 'database') {
    const ImageAsset = require('../models/ImageAsset');
    await ImageAsset.create({ _id: key, contentType, data: buffer });
    return key;
  }
  const file = fileFor(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buffer, { flag: 'wx' });
  return key;
}

async function get(key) {
  if (config.imageStorage === 'database') {
    if (!KEY_RE.test(key)) throw new Error('Invalid image key.');
    const ImageAsset = require('../models/ImageAsset');
    const asset = await ImageAsset.findById(key).select('data').lean();
    if (!asset?.data) return null;
    return Buffer.isBuffer(asset.data) ? Buffer.from(asset.data) : Buffer.from(asset.data.buffer || asset.data);
  }
  try {
    return await fs.readFile(fileFor(key));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function remove(key) {
  if (!key) return;
  if (config.imageStorage === 'database') {
    if (!KEY_RE.test(key)) throw new Error('Invalid image key.');
    const ImageAsset = require('../models/ImageAsset');
    await ImageAsset.deleteOne({ _id: key });
    return;
  }
  try {
    await fs.unlink(fileFor(key));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = {
  put, get, remove, KEY_RE,
};
