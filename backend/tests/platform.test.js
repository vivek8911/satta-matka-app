const Bet = require('../models/Bet');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const UserActivity = require('../models/UserActivity');
const WalletTransaction = require('../models/WalletTransaction');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, makeGame, auth, fund, balanceOf, ledgerBalance,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

const putSettings = (admin, settings) => api().put('/api/admin/settings').set(auth(admin)).send({ settings });
const register = (body) => api().post('/api/auth/register').send({
  name: 'New Person', email: `p${Date.now()}${Math.random()}@test.local`, phone: '9000000000', password: 'password123', role: 'player', ...body,
});

describe('settings', () => {
  test('admins read and change settings; changes apply and are audited', async () => {
    const admin = await makeAdmin();
    const got = await api().get('/api/admin/settings').set(auth(admin));
    expect(got.status).toBe(200);
    expect(got.body.settings.points.signupBonus).toBe(1000);

    const saved = await putSettings(admin, { points: { signupBonusEnabled: true, signupBonus: 250, dailyBonus: 40 }, games: { payoutSingle: 8 } });
    expect(saved.status).toBe(200);
    expect(saved.body.changed['points.signupBonus']).toEqual({ from: 1000, to: 250 });

    const reg = await register({});
    expect(reg.status).toBe(201);
    expect(reg.body.user.wallet.balance).toBe(250);

    const player = await User.findOne({ email: reg.body.user.email });
    const bonus = await api().post('/api/wallet/daily-bonus').set(auth(player));
    expect(bonus.body.wallet.balance).toBe(290);

    const game = await api().post('/api/games').set(auth(admin)).send({ gameName: 'G', startTime: new Date(Date.now() + 60000).toISOString(), closingTime: new Date(Date.now() + 3600000).toISOString() });
    expect(game.body.game.payouts.single).toBe(8);

    const logs = await AuditLog.find({ action: 'settings.update' }).lean();
    expect(logs).toHaveLength(1);
    expect(Object.keys(logs[0].details.changed)).toEqual(expect.arrayContaining(['points.signupBonus', 'points.dailyBonus', 'games.payoutSingle']));
  });

  test('rejects invalid and unknown values and inconsistent bet limits', async () => {
    const admin = await makeAdmin();
    expect((await putSettings(admin, { points: { signupBonus: -5 } })).status).toBe(400);
    expect((await putSettings(admin, { points: { signupBonus: 1.5 } })).status).toBe(400);
    expect((await putSettings(admin, { registration: { open: 'yes' } })).status).toBe(400);
    expect((await putSettings(admin, { hacker: { role: 'admin' } })).status).toBe(400);
    expect((await putSettings(admin, { games: { defaultMinBet: 500, defaultMaxBet: 100 } })).status).toBe(400);
    const after = await api().get('/api/admin/settings').set(auth(admin));
    expect(after.body.settings.games.defaultMinBet).toBe(10);
  });

  test('registration can be closed, and agent sign-up separately', async () => {
    const admin = await makeAdmin();
    await putSettings(admin, { registration: { agentSignupOpen: false } });
    expect((await register({ role: 'agent' })).status).toBe(403);
    expect((await register({})).status).toBe(201);
    await putSettings(admin, { registration: { open: false } });
    expect((await register({})).status).toBe(403);
    const pub = await api().get('/api/settings/public');
    expect(pub.body.settings).toMatchObject({ registrationOpen: false, agentSignupOpen: false });
    expect(pub.body.settings.alerts).toBeUndefined();
  });

  test('app download link: admin-only to change, public once enabled, unsafe links rejected', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const pub = () => api().get('/api/settings/public');
    expect((await pub()).body.settings.appDownload).toBeNull();

    // Players cannot change settings.
    expect((await putSettings(player, { app: { downloadEnabled: true } })).status).toBe(403);

    for (const bad of ['javascript:alert(1)', 'http://example.com/app.apk', '//evil.example/app.apk', 'data:text/html,x', 'https://u:p@example.com/a.apk']) {
      expect((await putSettings(admin, { app: { apkUrl: bad } })).status).toBe(400);
    }

    expect((await putSettings(admin, { app: { apkUrl: '/downloads/app.apk', version: '1.2.0' } })).status).toBe(200);
    expect((await pub()).body.settings.appDownload).toBeNull(); // still switched off
    expect((await putSettings(admin, { app: { downloadEnabled: true } })).status).toBe(200);
    expect((await pub()).body.settings.appDownload).toEqual({ url: '/downloads/app.apk', version: '1.2.0' });

    expect((await putSettings(admin, { app: { apkUrl: 'https://cdn.example.com/app.apk' } })).status).toBe(200);
    expect((await pub()).body.settings.appDownload.url).toBe('https://cdn.example.com/app.apk');
  });

  test('maintenance mode blocks players and agents but not admins', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const on = await putSettings(admin, { maintenance: { enabled: true, message: 'Back at 6 PM' } });
    expect(on.status).toBe(200);
    for (const u of [player, agent]) {
      const res = await api().get('/api/wallet').set(auth(u));
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ code: 'maintenance', message: 'Back at 6 PM' });
    }
    const login = await api().post('/api/auth/login').send({ email: player.email, password: 'password123' });
    expect(login.status).toBe(503);
    expect((await register({})).status).toBe(503);
    expect((await api().get('/api/admin/users').set(auth(admin))).status).toBe(200);
    expect((await api().get('/api/settings/public')).body.settings.maintenance.enabled).toBe(true);
    expect((await AuditLog.findOne({ action: 'settings.maintenance_on' }))).toBeTruthy();

    await putSettings(admin, { maintenance: { enabled: false } });
    expect((await api().get('/api/wallet').set(auth(player))).status).toBe(200);
  });

  test('only admins can change settings', async () => {
    const player = await makeUser();
    expect((await api().get('/api/admin/settings').set(auth(player))).status).toBe(403);
    expect((await putSettings(player, { maintenance: { enabled: true } })).status).toBe(403);
  });
});

describe('activity tracking and admin login audit', () => {
  test('requests record last activity and one row per active day', async () => {
    const player = await makeUser();
    await api().get('/api/wallet').set(auth(player));
    await api().get('/api/wallet').set(auth(player));
    const u = await User.findById(player._id).lean();
    expect(u.lastActiveAt).toBeTruthy();
    expect(await UserActivity.countDocuments({ userId: player._id })).toBe(1);

    const login = await api().post('/api/auth/login').send({ email: player.email, password: 'password123' });
    expect(login.status).toBe(200);
    expect((await User.findById(player._id).lean()).lastLoginAt).toBeTruthy();
  });

  test('admin logins and failed attempts are audited', async () => {
    const admin = await makeAdmin({ username: 'boss_1' });
    expect((await api().post('/api/admin/login').send({ username: 'boss_1', password: 'wrong-password' })).status).toBe(401);
    expect((await api().post('/api/admin/login').send({ username: 'boss_1', password: 'password123' })).status).toBe(200);
    const actions = (await AuditLog.find({ actorId: admin._id }).sort({ createdAt: 1 }).lean()).map((l) => l.action);
    expect(actions).toEqual(['admin.login_failed', 'admin.login']);
  });
});

describe('user roles', () => {
  test('player <-> agent; never admin; agent with players is protected', async () => {
    const admin = await makeAdmin();
    const agent = await makeUser({ role: 'agent' });
    const player = await makeUser({ agentId: agent._id });
    const lone = await makeUser();
    const setRole = (u, role) => api().put(`/api/admin/users/${u._id}/role`).set(auth(admin)).send({ role });

    expect((await setRole(lone, 'admin')).status).toBe(400);
    expect((await setRole(agent, 'player')).status).toBe(409);
    expect((await setRole(lone, 'player')).status).toBe(409);
    const promoted = await setRole(player, 'agent');
    expect(promoted.status).toBe(200);
    const after = await User.findById(player._id).lean();
    expect(after.role).toBe('agent');
    expect(after.agentId).toBeNull();
    expect((await setRole(agent, 'player')).status).toBe(200);
    expect((await setRole(admin, 'player')).status).toBe(404);
    expect(await AuditLog.countDocuments({ action: 'user.role_change' })).toBe(2);
    expect((await api().put(`/api/admin/users/${lone._id}/role`).set(auth(lone)).send({ role: 'agent' })).status).toBe(403);
  });

  test('user list returns activity fields and never phone or password', async () => {
    const admin = await makeAdmin();
    await makeUser({ name: 'Zed' });
    const res = await api().get('/api/admin/users').query({ sort: 'name' }).set(auth(admin));
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/9000000000|password/);
    expect(res.body.users[0]).toHaveProperty('wallet.balance');
    expect((await api().get('/api/admin/users').query({ sort: 'bogus' }).set(auth(admin))).status).toBe(400);
  });
});

describe('games: list, stats, deactivate', () => {
  test('stats show participation, distribution and settlement', async () => {
    const admin = await makeAdmin();
    const [p1, p2] = [await makeUser(), await makeUser()];
    await fund(p1, 1000);
    await fund(p2, 1000);
    const game = await makeGame();
    const bet = (p, betType, number, amount) => api().post('/api/bets').set(auth(p)).send({ gameId: String(game._id), betType, number, amount });
    await bet(p1, 'open', '3', 100);
    await bet(p2, 'open', '3', 50);
    await bet(p2, 'jodi', '37', 20);
    await bet(p1, 'close', '1', 10);

    const before = await api().get(`/api/admin/games/${game._id}/stats`).set(auth(admin));
    expect(before.status).toBe(200);
    expect(before.body.participation).toMatchObject({ bets: 4, players: 2, staked: 180, pending: 4 });
    expect(before.body.distribution.open.find((d) => d.number === '3')).toMatchObject({ bets: 2, staked: 150, potentialPayout: 1350 });
    expect(before.body.distribution.jodiTop[0]).toMatchObject({ number: '37', staked: 20, potentialPayout: 1800 });

    await api().post(`/api/games/${game._id}/result`).set(auth(admin)).send({ openNumber: '3', closeNumber: '7' });
    const after = await api().get(`/api/admin/games/${game._id}/stats`).set(auth(admin));
    expect(after.body.settlement).toMatchObject({ won: 3, lost: 1, pending: 0, paidOut: 1350 + 1800 });
    expect((await api().post(`/api/games/${game._id}/result`).set(auth(admin)).send({ openNumber: '1', closeNumber: '1' })).status).toBe(409);

    const list = await api().get('/api/admin/games').set(auth(admin));
    expect(list.body.games[0].stats).toMatchObject({ bets: 4, players: 2, staked: 180 });
    expect(list.body.statusCounts.result_declared).toBe(1);
  });

  test('an active game without bets can be paused; with bets it cannot', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 100);
    const empty = await makeGame();
    const res = await api().post(`/api/admin/games/${empty._id}/deactivate`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.game.status).toBe('upcoming');
    expect(await AuditLog.countDocuments({ action: 'game.deactivate' })).toBe(1);

    const busy = await makeGame();
    await api().post('/api/bets').set(auth(player)).send({ gameId: String(busy._id), betType: 'open', number: '1', amount: 10 });
    expect((await api().post(`/api/admin/games/${busy._id}/deactivate`).set(auth(admin))).status).toBe(409);
  });
});

describe('points: promotions, overview, alerts', () => {
  test('promotion credits every eligible user once, skips blocked users, and is retry-safe', async () => {
    const admin = await makeAdmin();
    const a = await makeUser();
    const b = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const blocked = await makeUser({ isBlocked: true });
    const send = (body) => api().post('/api/admin/promotions').set(auth(admin)).send({ amount: 500, reason: 'Festival gift', ...body });

    const r1 = await send({ audience: 'all_players', requestId: 'req-festival-1' });
    expect(r1.status).toBe(201);
    expect(r1.body.promotion).toMatchObject({ recipients: 2, credited: 2, totalPoints: 1000, status: 'completed' });
    expect(await balanceOf(a)).toBe(500);
    expect(await balanceOf(agent)).toBe(0);
    expect(await balanceOf(blocked)).toBe(0);

    // Same requestId again (double click / retry): nothing more is credited.
    const again = await send({ audience: 'all_players', requestId: 'req-festival-1' });
    expect(again.status).toBe(200);
    expect(await balanceOf(a)).toBe(500);

    // Simultaneous identical requests credit once.
    await Promise.all([send({ audience: 'selected', userIds: [String(b._id)], requestId: 'req-race-1' }), send({ audience: 'selected', userIds: [String(b._id)], requestId: 'req-race-1' })]);
    expect(await balanceOf(b)).toBe(1000);
    expect(await ledgerBalance(b)).toBe(1000);
    expect(await WalletTransaction.countDocuments({ type: 'promo_bonus' })).toBe(3);

    expect((await send({ amount: 999999999, audience: 'all_players' })).status).toBe(400);
    expect((await send({ audience: 'selected', userIds: [] })).status).toBe(400);
    expect((await api().post('/api/admin/promotions').set(auth(a)).send({ amount: 5, reason: 'self gift', audience: 'all_players' })).status).toBe(403);

    const list = await api().get('/api/admin/promotions').set(auth(admin));
    expect(list.body.promotions).toHaveLength(2);
  });

  test('overview totals match the ledger and alerts flag unusual activity', async () => {
    const admin = await makeAdmin();
    const lucky = await makeUser({ name: 'Lucky' });
    await fund(lucky, 100000);
    const game = await makeGame();
    for (let i = 0; i < 12; i += 1) {
      await api().post('/api/bets').set(auth(lucky)).send({ gameId: String(game._id), betType: 'open', number: '4', amount: 5000 });
    }
    await api().post(`/api/games/${game._id}/result`).set(auth(admin)).send({ openNumber: '4', closeNumber: '0' });

    const ov = await api().get('/api/admin/points/overview').set(auth(admin));
    expect(ov.status).toBe(200);
    expect(ov.body.allTime).toMatchObject({ issued: 100000, staked: 60000, won: 540000 });
    expect(ov.body.circulation.total).toBe(await balanceOf(lucky));
    expect(ov.body.balanceBuckets.reduce((s, b) => s + b.users, 0)).toBe(1);

    await putSettings(admin, { alerts: { rapidBetsPerHour: 10, highWinRateMinBets: 5, largeWinPoints: 40000 } });
    const alerts = await api().get('/api/admin/points/alerts').set(auth(admin));
    const kinds = alerts.body.alerts.map((x) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['large_win', 'rapid_betting', 'high_win_rate', 'large_adjustment']));
  });
});

describe('notifications', () => {
  test('admins send to an audience; users see only theirs; links must be in-app', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const send = (body) => api().post('/api/admin/notifications').set(auth(admin)).send({ title: 'Hello', body: 'Tournament this weekend', ...body });

    expect((await send({ audience: 'players', link: '/play/games' })).status).toBe(201);
    expect((await send({ audience: 'agents', title: 'Agents only' })).status).toBe(201);
    expect((await send({ link: 'https://evil.example/pay' })).status).toBe(400);
    expect((await send({ title: '' })).status).toBe(400);

    const mine = await api().get('/api/notifications').set(auth(player));
    expect(mine.body.notifications.map((n) => n.title)).toEqual(['Hello']);
    const theirs = await api().get('/api/notifications').set(auth(agent));
    expect(theirs.body.notifications.map((n) => n.title)).toEqual(['Agents only']);

    await putSettings(admin, { notifications: { broadcasts: false } });
    expect((await api().get('/api/notifications').set(auth(player))).body.notifications).toEqual([]);

    const list = await api().get('/api/admin/notifications').set(auth(admin));
    const id = list.body.notifications[0]._id;
    expect((await api().delete(`/api/admin/notifications/${id}`).set(auth(admin))).status).toBe(200);
    expect((await api().post('/api/admin/notifications').set(auth(player)).send({ title: 'x x x', body: 'spam spam' })).status).toBe(403);
  });
});

describe('engagement, activity feed, system, search', () => {
  test('engagement counts active users, new vs returning and retention', async () => {
    const admin = await makeAdmin();
    const { dayKey } = require('../services/activity');
    const today = dayKey();
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    const old = await makeUser({ createdAt: new Date(Date.now() - 3 * 86400000) });
    const fresh = await makeUser();
    await UserActivity.create([
      { userId: old._id, role: 'player', day: yesterday },
      { userId: old._id, role: 'player', day: today },
      { userId: fresh._id, role: 'player', day: today },
      { userId: admin._id, role: 'admin', day: today },
    ]);
    const res = await api().get('/api/admin/engagement').query({ days: 7 }).set(auth(admin));
    expect(res.status).toBe(200);
    const e = res.body.engagement;
    expect(e.dau).toBe(2);
    expect(e.wau).toBe(2);
    const t = e.daily.find((d) => d.date === today);
    expect(t).toMatchObject({ active: 2, new: 1, returning: 1 });
    expect(e.cohortSize).toBe(2);
    expect(e.retention.find((r) => r.day === 1)).toMatchObject({ eligible: 1, retained: 0 });
  });

  test('activity feed, system checks and search work and stay admin-only', async () => {
    const admin = await makeAdmin();
    const player = await makeUser({ name: 'Searchable Sam' });
    await makeGame({ gameName: 'Sam Special' });
    const feed = await api().get('/api/admin/activity').set(auth(admin));
    expect(feed.status).toBe(200);
    expect(feed.body.items.some((i) => i.kind === 'signup')).toBe(true);

    const sys = await api().get('/api/admin/system').set(auth(admin));
    expect(sys.status).toBe(200);
    expect(sys.body.checks.find((c) => c.key === 'database').ok).toBe(true);

    const found = await api().get('/api/admin/search').query({ q: 'sam' }).set(auth(admin));
    expect(found.body.users.map((u) => u.name)).toContain('Searchable Sam');
    expect(found.body.games.map((g) => g.gameName)).toContain('Sam Special');
    expect(JSON.stringify(found.body)).not.toMatch(/9000000000/);
    expect((await api().get('/api/admin/search').query({ q: '(.*)+$' }).set(auth(admin))).status).toBe(200);

    for (const path of ['/api/admin/activity', '/api/admin/system', '/api/admin/search?q=sam', '/api/admin/engagement', '/api/admin/points/overview']) {
      expect((await api().get(path).set(auth(player))).status).toBe(403);
    }
  });
});

describe('analytics includes promotions as issued points and bettors per day', () => {
  test('summary', async () => {
    const admin = await makeAdmin();
    const p = await makeUser();
    await api().post('/api/admin/promotions').set(auth(admin)).send({ amount: 300, reason: 'Welcome back', audience: 'all_players' });
    const game = await makeGame();
    await api().post('/api/bets').set(auth(p)).send({ gameId: String(game._id), betType: 'open', number: '1', amount: 10 });
    const res = await api().get('/api/admin/analytics').query({ days: 7 }).set(auth(admin));
    expect(res.body.analytics.summary.points.issued).toBe(300);
    expect(res.body.analytics.daily.reduce((s, d) => s + d.bettors, 0)).toBe(1);
    expect(await Bet.countDocuments()).toBe(1);
  });
});
