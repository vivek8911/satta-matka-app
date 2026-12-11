const fs = require('fs');
const path = require('path');
const AuditLog = require('../models/AuditLog');
const WalletBanner = require('../models/WalletBanner');
const Banner = require('../models/Banner');
const config = require('../config');
const { migrateLegacyBanner } = require('../services/bannerMigration');
const { imageInfo } = require('../services/imageInfo');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, auth,
} = require('./helpers');
const { MAX_BYTES } = require('../routes/banners');

beforeAll(() => startDb());
afterAll(async () => {
  await stopDb();
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
});
afterEach(() => clearDb());

// Minimal PNG/JPEG headers carrying real dimensions (the server reads, never decodes).
function png(w, h, fill = 1) {
  const head = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write('IHDR', 12, 'ascii');
  head.writeUInt32BE(w, 16);
  head.writeUInt32BE(h, 20);
  return Buffer.concat([head, Buffer.alloc(64, fill)]);
}
function jpeg(w, h) {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]), sof, Buffer.alloc(40, 2)]);
}
const binary = (r) => r.buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
const upload = (user, id, variant, buf, type = 'image/png') => api().put(`/api/admin/banners/${id}/image/${variant}`).set(auth(user)).set('Content-Type', type).send(buf);
const create = (admin, body = {}) => api().post('/api/admin/banners').set(auth(admin)).send(body);

describe('image info', () => {
  test('reads dimensions from PNG and JPEG bytes and rejects SVG', () => {
    expect(imageInfo(png(1200, 300))).toEqual({ contentType: 'image/png', width: 1200, height: 300 });
    expect(imageInfo(jpeg(750, 420))).toEqual({ contentType: 'image/jpeg', width: 750, height: 420 });
    expect(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
  });
});

describe('wallet banners', () => {
  test('draft → upload desktop and mobile → preview → publish; players see it on the wallet', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();

    const made = await create(admin, {
      title: 'Festival Cup', description: 'Play this weekend', buttonText: 'See games', buttonLink: '/play/games', altText: 'Festival Cup poster',
    });
    expect(made.status).toBe(201);
    const { id } = made.body.banner;
    expect(made.body.banner).toMatchObject({ active: false, status: 'draft', placements: ['wallet'], audience: 'all', order: 0 });

    // Cannot publish without a desktop image.
    expect((await api().patch(`/api/admin/banners/${id}`).set(auth(admin)).send({ active: true })).status).toBe(409);

    const d = await upload(admin, id, 'desktop', png(1200, 300));
    expect(d.status).toBe(201);
    expect(d.body.banner.desktopImage).toMatchObject({ contentType: 'image/png', width: 1200, height: 300 });
    const m = await upload(admin, id, 'mobile', jpeg(750, 420), 'image/jpeg');
    expect(m.status).toBe(201);
    expect(JSON.stringify(d.body)).not.toMatch(/"key"/); // storage keys are never exposed

    // Stored as a reference: the file is in the image store, not in MongoDB.
    const doc = await WalletBanner.findById(id).lean();
    expect(doc.desktopImage.key).toMatch(/^banners\/[a-f0-9]{32}\.png$/);
    expect(fs.existsSync(path.join(config.uploadDir, doc.desktopImage.key))).toBe(true);

    // Draft: hidden from players, admin preview works.
    expect((await api().get('/api/banners').set(auth(player))).body.banners).toEqual([]);
    expect((await api().get(`/api/banners/${id}/image/desktop`)).status).toBe(404);
    const preview = await binary(api().get(`/api/admin/banners/${id}/image/desktop`).set(auth(admin)));
    expect(preview.status).toBe(200);
    expect(preview.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(preview.body, png(1200, 300))).toBe(0);

    const pub = await api().patch(`/api/admin/banners/${id}`).set(auth(admin)).send({ active: true });
    expect(pub.status).toBe(200);
    expect(pub.body.banner.status).toBe('live');

    const seen = await api().get('/api/banners?placement=wallet').set(auth(player));
    expect(seen.body.banners).toHaveLength(1);
    expect(seen.body.banners[0]).toMatchObject({ title: 'Festival Cup', buttonText: 'See games', buttonLink: '/play/games' });
    expect(seen.body.banners[0].active).toBeUndefined();
    const img = await binary(api().get(seen.body.banners[0].mobileImage.url));
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect((await api().get('/api/banners?placement=bonus').set(auth(player))).body.banners).toEqual([]);

    const actions = (await AuditLog.find({}).lean()).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['banner.create', 'banner.image_upload', 'banner.publish']));
  });

  test('replace and remove images, delete banner removes its files', async () => {
    const admin = await makeAdmin();
    const { id } = (await create(admin, { title: 'Swap' })).body.banner;
    await upload(admin, id, 'desktop', png(1200, 300, 1));
    const first = (await WalletBanner.findById(id).lean()).desktopImage.key;
    const re = await upload(admin, id, 'desktop', png(1600, 400, 9));
    expect(re.body.message).toMatch(/replaced/);
    const second = (await WalletBanner.findById(id).lean()).desktopImage.key;
    expect(second).not.toBe(first);
    expect(fs.existsSync(path.join(config.uploadDir, first))).toBe(false);

    await upload(admin, id, 'mobile', png(750, 420));
    expect((await api().delete(`/api/admin/banners/${id}/image/mobile`).set(auth(admin))).status).toBe(200);
    expect((await WalletBanner.findById(id).lean()).mobileImage).toBeNull();

    await api().patch(`/api/admin/banners/${id}`).set(auth(admin)).send({ active: true });
    expect((await api().delete(`/api/admin/banners/${id}/image/desktop`).set(auth(admin))).status).toBe(409);

    expect((await api().delete(`/api/admin/banners/${id}`).set(auth(admin))).status).toBe(200);
    expect(fs.existsSync(path.join(config.uploadDir, second))).toBe(false);
    expect(await WalletBanner.countDocuments()).toBe(0);
  });

  test('validates type, size, dimensions and fields', async () => {
    const admin = await makeAdmin();
    const { id } = (await create(admin)).body.banner;
    expect((await upload(admin, id, 'desktop', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml')).status).toBe(415);
    expect((await upload(admin, id, 'desktop', png(400, 100))).status).toBe(400); // too narrow
    expect((await upload(admin, id, 'desktop', png(800, 800))).status).toBe(400); // not a wide strip
    expect((await upload(admin, id, 'mobile', png(200, 200))).status).toBe(400);
    expect((await upload(admin, id, 'tablet', png(1200, 300))).status).toBe(400);
    expect((await upload(admin, id, 'desktop', Buffer.concat([png(1200, 300), Buffer.alloc(MAX_BYTES)]))).status).toBe(413);
    expect((await create(admin, { buttonLink: 'https://evil.example', buttonText: 'Go' })).status).toBe(400);
    expect((await create(admin, { buttonText: 'Go' })).status).toBe(400); // text without link
    expect((await create(admin, { startsAt: '2026-12-10T00:00:00Z', endsAt: '2026-12-01T00:00:00Z' })).status).toBe(400);
    expect((await create(admin, { audience: 'everyone' })).status).toBe(400);
  });

  test('visibility: audience, schedule, page and order', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const mk = async (body) => {
      const { id } = (await create(admin, body)).body.banner;
      await upload(admin, id, 'desktop', png(1200, 300));
      await api().patch(`/api/admin/banners/${id}`).set(auth(admin)).send({ active: true });
      return id;
    };
    const a = await mk({ title: 'A players', audience: 'players' });
    const b = await mk({ title: 'B agents', audience: 'agents' });
    const c = await mk({ title: 'C both pages', placements: ['wallet', 'bonus'] });
    await mk({ title: 'D future', startsAt: new Date(Date.now() + 3600e3).toISOString() });
    await mk({ title: 'E expired', startsAt: new Date(Date.now() - 7200e3).toISOString(), endsAt: new Date(Date.now() - 3600e3).toISOString() });

    const titles = async (u, placement = 'wallet') => (await api().get(`/api/banners?placement=${placement}`).set(auth(u))).body.banners.map((x) => x.title);
    expect(await titles(player)).toEqual(['A players', 'C both pages']);
    expect(await titles(agent)).toEqual(['B agents', 'C both pages']);
    expect(await titles(player, 'bonus')).toEqual(['C both pages']);

    const list = (await api().get('/api/admin/banners').set(auth(admin))).body.banners;
    expect(list.map((x) => x.status)).toEqual(['live', 'live', 'live', 'scheduled', 'expired']);

    const ids = list.map((x) => x.id);
    const reordered = [c, a, b, ...ids.filter((x) => ![a, b, c].includes(x))];
    expect((await api().put('/api/admin/banners/order').set(auth(admin)).send({ ids: reordered })).status).toBe(200);
    expect(await titles(player)).toEqual(['C both pages', 'A players']);
    expect((await api().put('/api/admin/banners/order').set(auth(admin)).send({ ids: [a] })).status).toBe(400);
  });

  test('migrates the old single banner once, keeping its image and text', async () => {
    const legacyPng = png(1200, 400, 5);
    const legacy = await Banner.create({
      placement: 'wallet', image: { data: legacyPng, contentType: 'image/png', size: legacyPng.length }, caption: 'Old caption', altText: 'Old alt', active: true,
    });
    const migrated = await migrateLegacyBanner();
    expect(migrated).toMatchObject({ description: 'Old caption', altText: 'Old alt', active: true });
    expect(await migrateLegacyBanner()).toBeNull();
    expect(await WalletBanner.countDocuments({ legacyId: legacy._id })).toBe(1);
    expect(await Banner.countDocuments()).toBe(1); // the original is kept
    const player = await makeUser();
    const seen = (await api().get('/api/banners').set(auth(player))).body.banners;
    const img = await binary(api().get(seen[0].desktopImage.url));
    expect(Buffer.compare(img.body, legacyPng)).toBe(0);
  });
});
