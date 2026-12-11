const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const AuditLog = require('../models/AuditLog');
const Setting = require('../models/Setting');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, auth, fund, balanceOf, ledgerBalance,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

const settingsService = require('../services/settings');

async function setPoints(points) {
  await Setting.updateOne({ key: 'platform' }, { $set: Object.fromEntries(Object.entries(points).map(([k, v]) => [`values.points.${k}`, v])) }, { upsert: true });
  settingsService.clearCache();
}
const adjust = (admin, user, body) => api().post(`/api/admin/users/${user._id}/wallet/adjustments`).set(auth(admin)).send(body);

describe('logging in never changes a wallet', () => {
  test('login leaves the balance and ledger untouched, even with every bonus enabled', async () => {
    await setPoints({ signupBonusEnabled: true, signupBonus: 1000, dailyBonusEnabled: true });
    const player = await makeUser({ email: 'login@test.local' });
    await fund(player, 4321);
    const ledgerBefore = await WalletTransaction.countDocuments({ userId: player._id });

    for (let i = 0; i < 3; i += 1) {
      const res = await api().post('/api/auth/login').send({ email: 'login@test.local', password: 'password123' });
      expect(res.status).toBe(200);
      expect(res.body.user.wallet.balance).toBe(4321);
    }
    expect(await balanceOf(player)).toBe(4321);
    expect(await WalletTransaction.countDocuments({ userId: player._id })).toBe(ledgerBefore);
  });

  test('existing balances are kept when bonus settings change', async () => {
    const admin = await makeAdmin();
    const a = await makeUser();
    const b = await makeUser();
    await fund(a, 1500);
    await fund(b, 20);
    const res = await api().put('/api/admin/settings').set(auth(admin))
      .send({ settings: { points: { signupBonusEnabled: false, dailyBonusEnabled: false, signupBonus: 0 } } });
    expect(res.status).toBe(200);
    expect(await balanceOf(a)).toBe(1500);
    expect(await balanceOf(b)).toBe(20);
  });
});

describe('bonus switches', () => {
  test('registration bonus is off by default and pays exactly the configured amount when on', async () => {
    const reg = (email) => api().post('/api/auth/register').send({ name: 'Reg User', email, phone: '9876543210', password: 'password123', role: 'player' });
    const off = await reg('off@test.local');
    expect(off.body.user.wallet.balance).toBe(0);

    await setPoints({ signupBonusEnabled: true, signupBonus: 75 });
    const on = await reg('on@test.local');
    expect(on.body.user.wallet.balance).toBe(75);

    await setPoints({ signupBonusEnabled: true, signupBonus: 0 });
    expect((await reg('zero@test.local')).body.user.wallet.balance).toBe(0);
    expect(await WalletTransaction.countDocuments({ type: 'signup_bonus' })).toBe(1);
  });

  test('daily bonus switch disables claiming', async () => {
    const player = await makeUser();
    await setPoints({ dailyBonusEnabled: false });
    const wallet = await api().get('/api/wallet').set(auth(player));
    expect(wallet.body.dailyBonus).toMatchObject({ enabled: false, available: false });
    expect((await api().post('/api/wallet/daily-bonus').set(auth(player))).status).toBe(404);
    await setPoints({ dailyBonusEnabled: true });
    expect((await api().post('/api/wallet/daily-bonus').set(auth(player))).status).toBe(200);
  });

  test('promotions switch blocks campaigns', async () => {
    const admin = await makeAdmin();
    await makeUser();
    await setPoints({ promotionsEnabled: false });
    const res = await api().post('/api/admin/promotions').set(auth(admin)).send({ amount: 10, reason: 'Test promo', audience: 'all_players' });
    expect(res.status).toBe(403);
  });
});

describe('manual adjustments', () => {
  test('admin credits and debits custom amounts with a transaction ID, admin, time and reason', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const credit = await adjust(admin, player, { direction: 'credit', amount: 777, reason: 'Quiz prize' });
    expect(credit.status).toBe(201);
    expect(credit.body.wallet.balance).toBe(777);
    expect(credit.body.transaction).toMatchObject({ type: 'admin_credit', amount: 777, balanceBefore: 0, balanceAfter: 777, reason: 'Quiz prize', actorId: String(admin._id) });
    expect(credit.body.transaction.transactionId).toMatch(/^TXN-\d{8}-[0-9A-F]{10}$/);
    expect(credit.body.transaction.createdAt).toBeTruthy();
    expect(credit.body.transaction.idempotencyKey).toBeUndefined();

    const debit = await adjust(admin, player, { direction: 'debit', amount: 77, reason: 'Correction' });
    expect(debit.status).toBe(201);
    expect(debit.body.wallet.balance).toBe(700);
    expect(debit.body.transaction.transactionId).not.toBe(credit.body.transaction.transactionId);

    const history = await api().get('/api/admin/adjustments').set(auth(admin)).query({ userId: String(player._id) });
    expect(history.status).toBe(200);
    expect(history.body.adjustments).toHaveLength(2);
    expect(history.body.adjustments[0]).toMatchObject({ type: 'admin_debit', reason: 'Correction' });
    expect(history.body.adjustments[0].actorId.name).toBe(admin.name);
    expect(history.body.totals).toMatchObject({ credit: { amount: 777, count: 1 }, debit: { amount: 77, count: 1 } });
    const byId = await api().get('/api/admin/adjustments').set(auth(admin)).query({ q: credit.body.transaction.transactionId });
    expect(byId.body.adjustments).toHaveLength(1);
  });

  test('limits, deduction permission and insufficient balance are enforced', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await setPoints({ minAdjustment: 10, maxAdjustment: 500, allowDeductions: false });
    expect((await adjust(admin, player, { direction: 'credit', amount: 5, reason: 'too small' })).status).toBe(400);
    expect((await adjust(admin, player, { direction: 'credit', amount: 501, reason: 'too big' })).status).toBe(400);
    const okRes = await adjust(admin, player, { direction: 'credit', amount: 500, reason: 'allowed' });
    expect(okRes.body.message).toBe('500 points added.');
    expect((await adjust(admin, player, { direction: 'debit', amount: 10, reason: 'no permission' })).status).toBe(403);
    await setPoints({ allowDeductions: true });
    expect((await adjust(admin, player, { direction: 'debit', amount: 501, reason: 'too big' })).status).toBe(400);
    await setPoints({ maxAdjustment: 100000 });
    expect((await adjust(admin, player, { direction: 'debit', amount: 600, reason: 'more than balance' })).status).toBe(400);
    expect(await balanceOf(player)).toBe(500);
    expect((await adjust(admin, player, { direction: 'credit', amount: 1.5, reason: 'fraction' })).status).toBe(400);
    expect((await adjust(admin, player, { direction: 'credit', amount: 10, reason: '' })).status).toBe(400);
  });

  test('min/max adjustment settings cannot be inverted', async () => {
    const admin = await makeAdmin();
    const res = await api().put('/api/admin/settings').set(auth(admin)).send({ settings: { points: { minAdjustment: 900, maxAdjustment: 100 } } });
    expect(res.status).toBe(400);
  });

  test('players, agents and signed-out users cannot change balances or wallet settings', async () => {
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const victim = await makeUser();
    for (const actor of [player, agent]) {
      expect((await adjust(actor, victim, { direction: 'credit', amount: 100, reason: 'hack' })).status).toBe(403);
      expect((await api().put('/api/admin/settings').set(auth(actor)).send({ settings: { points: { signupBonus: 5 } } })).status).toBe(403);
      expect((await api().get('/api/admin/adjustments').set(auth(actor))).status).toBe(403);
      expect((await api().post('/api/admin/banners').set(auth(actor)).send({ title: 'x' })).status).toBe(403);
    }
    expect((await api().post(`/api/admin/users/${victim._id}/wallet/adjustments`).send({ direction: 'credit', amount: 100, reason: 'anon' })).status).toBe(401);
    expect(await balanceOf(victim)).toBe(0);
    expect(await WalletTransaction.countDocuments({ userId: victim._id })).toBe(0);
  });

  test('every adjustment writes an audit record with the transaction ID', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const a = await adjust(admin, player, { direction: 'credit', amount: 300, reason: 'Event' });
    const b = await adjust(admin, player, { direction: 'debit', amount: 100, reason: 'Fix' });
    const logs = await AuditLog.find({ action: { $in: ['wallet.credit', 'wallet.debit'] } }).sort({ createdAt: 1 }).lean();
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ action: 'wallet.credit', targetId: player._id });
    expect(String(logs[0].actorId)).toBe(String(admin._id));
    expect(logs[0].details).toMatchObject({ amount: 300, reason: 'Event', balanceBefore: 0, balanceAfter: 300, transactionId: a.body.transaction.transactionId });
    expect(logs[1].details).toMatchObject({ amount: 100, balanceBefore: 300, balanceAfter: 200, transactionId: b.body.transaction.transactionId });
  });

  test('a repeated request ID applies the adjustment once', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const body = { direction: 'credit', amount: 250, reason: 'Double click', requestId: 'req-12345678' };
    const [r1, r2] = await Promise.all([adjust(admin, player, body), adjust(admin, player, body)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(await balanceOf(player)).toBe(250);
    expect(await WalletTransaction.countDocuments({ userId: player._id })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'wallet.credit' })).toBe(1);
    const r3 = await adjust(admin, player, body);
    expect(r3.body).toMatchObject({ duplicate: true });
  });

  test('concurrent adjustments never corrupt the balance', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 1000);
    // 20 debits of 100 against 1,000 points plus 10 credits of 7, all at once.
    const debits = Array.from({ length: 20 }, (_, i) => adjust(admin, player, { direction: 'debit', amount: 100, reason: `debit ${i}` }));
    const credits = Array.from({ length: 10 }, (_, i) => adjust(admin, player, { direction: 'credit', amount: 7, reason: `credit ${i}` }));
    const results = await Promise.all([...debits, ...credits]);
    const okDebits = results.slice(0, 20).filter((r) => r.status === 201).length;
    const okCredits = results.slice(20).filter((r) => r.status === 201).length;
    results.forEach((r) => expect([201, 400]).toContain(r.status));
    expect(okCredits).toBe(10);
    expect(okDebits).toBeGreaterThanOrEqual(10);
    const balance = await balanceOf(player);
    expect(balance).toBe(1000 - okDebits * 100 + okCredits * 7);
    expect(balance).toBeGreaterThanOrEqual(0);
    expect(await ledgerBalance(player)).toBe(balance);
    const rows = await WalletTransaction.find({ userId: player._id }).sort({ createdAt: 1, _id: 1 }).lean();
    rows.forEach((t) => expect(t.balanceAfter - t.balanceBefore).toBe(t.direction === 'credit' ? t.amount : -t.amount));
    expect(new Set(rows.map((t) => t.transactionId)).size).toBe(rows.length);
    expect(await AuditLog.countDocuments({ action: { $in: ['wallet.credit', 'wallet.debit'] } })).toBe(okDebits + okCredits);
    expect((await User.findById(player._id).lean()).wallet.balance).toBe(balance);
  });
});
