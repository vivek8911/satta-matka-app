const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, auth, fund, balanceOf, ledgerBalance,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

describe('wallet overview', () => {
  test('shows balance, daily bonus status and recent ledger entries', async () => {
    const player = await makeUser();
    await fund(player, 500);
    const res = await api().get('/api/wallet').set(auth(player));
    expect(res.status).toBe(200);
    expect(res.body.wallet.balance).toBe(500);
    expect(res.body.dailyBonus).toMatchObject({ amount: 100, available: true });
    expect(res.body.recentTransactions).toHaveLength(1);
    expect(res.body.recentTransactions[0].idempotencyKey).toBeUndefined();
  });

  test('admins have no wallet endpoints', async () => {
    const admin = await makeAdmin();
    expect((await api().get('/api/wallet').set(auth(admin))).status).toBe(403);
  });

  test('transaction history only contains the caller\'s own entries', async () => {
    const a = await makeUser();
    const b = await makeUser();
    await fund(a, 100);
    await fund(b, 200);
    const res = await api().get('/api/wallet/transactions').set(auth(a));
    expect(res.status).toBe(200);
    expect(res.body.transactions).toHaveLength(1);
    expect(String(res.body.transactions[0].userId)).toBe(String(a._id));
  });
});

describe('daily bonus', () => {
  test('can be claimed once per interval', async () => {
    const player = await makeUser();
    const first = await api().post('/api/wallet/daily-bonus').set(auth(player));
    expect(first.status).toBe(200);
    expect(first.body.wallet.balance).toBe(100);

    const second = await api().post('/api/wallet/daily-bonus').set(auth(player));
    expect(second.status).toBe(429);
    expect(second.body.nextAvailableAt).toBeTruthy();

    await User.updateOne({ _id: player._id }, { lastDailyBonusAt: new Date(Date.now() - 25 * 3600 * 1000) });
    const third = await api().post('/api/wallet/daily-bonus').set(auth(player));
    expect(third.status).toBe(200);
    expect(await balanceOf(player)).toBe(200);
  });

  test('regression: simultaneous claims only pay once', async () => {
    const player = await makeUser();
    const headers = auth(player);
    const responses = await Promise.all(Array.from({ length: 10 }, () => api().post('/api/wallet/daily-bonus').set(headers)));
    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await balanceOf(player)).toBe(100);
    expect(await WalletTransaction.countDocuments({ userId: player._id, type: 'daily_bonus' })).toBe(1);
  });
});

describe('withdrawing points', () => {
  test('removes points permanently and records it in the ledger', async () => {
    const player = await makeUser();
    await fund(player, 1000);
    const res = await api().post('/api/wallet/withdraw').set(auth(player)).send({ amount: 300, reason: 'Done playing' });
    expect(res.status).toBe(200);
    expect(res.body.wallet.balance).toBe(700);
    expect(res.body.transaction).toMatchObject({ type: 'player_withdrawal', direction: 'debit', amount: 300, balanceBefore: 1000, balanceAfter: 700 });
  });

  test('cannot withdraw more than the balance', async () => {
    const player = await makeUser();
    await fund(player, 100);
    const res = await api().post('/api/wallet/withdraw').set(auth(player)).send({ amount: 101 });
    expect(res.status).toBe(400);
    expect(await balanceOf(player)).toBe(100);
  });

  test.each([[0], [-5], [1.5], ['abc'], [null]])('rejects invalid amount %p', async (amount) => {
    const player = await makeUser();
    await fund(player, 100);
    const res = await api().post('/api/wallet/withdraw').set(auth(player)).send({ amount });
    expect(res.status).toBe(400);
    expect(await balanceOf(player)).toBe(100);
  });

  test('regression: simultaneous withdrawals can never overspend', async () => {
    const player = await makeUser();
    await fund(player, 1000);
    const headers = auth(player);
    const responses = await Promise.all(Array.from({ length: 10 }, () => api().post('/api/wallet/withdraw').set(headers).send({ amount: 300 })));
    const ok = responses.filter((r) => r.status === 200).length;
    expect(ok).toBe(3);
    expect(await balanceOf(player)).toBe(100);
    expect(await ledgerBalance(player)).toBe(100);
  });
});

describe('admin wallet adjustments', () => {
  test('admin can add and remove points, with audit trail', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();

    const credit = await api().post(`/api/admin/users/${player._id}/wallet/adjustments`).set(auth(admin))
      .send({ direction: 'credit', amount: 500, reason: 'Tournament prize' });
    expect(credit.status).toBe(201);
    expect(credit.body.wallet.balance).toBe(500);

    const debit = await api().post(`/api/admin/users/${player._id}/wallet/adjustments`).set(auth(admin))
      .send({ direction: 'debit', amount: 200, reason: 'Correction' });
    expect(debit.status).toBe(201);
    expect(debit.body.wallet.balance).toBe(300);

    const ledger = await WalletTransaction.find({ userId: player._id }).sort({ createdAt: 1 }).lean();
    expect(ledger.map((t) => t.type)).toEqual(['admin_credit', 'admin_debit']);
    expect(String(ledger[0].actorId)).toBe(String(admin._id));

    const logs = await api().get('/api/admin/audit-logs').set(auth(admin));
    expect(logs.body.logs.map((l) => l.action).sort()).toEqual(['wallet.credit', 'wallet.debit']);
  });

  test('debit larger than balance is refused and nothing is logged', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 50);
    const res = await api().post(`/api/admin/users/${player._id}/wallet/adjustments`).set(auth(admin))
      .send({ direction: 'debit', amount: 51, reason: 'Too much' });
    expect(res.status).toBe(400);
    expect(await balanceOf(player)).toBe(50);
    expect((await api().get('/api/admin/audit-logs').set(auth(admin))).body.logs).toHaveLength(0);
  });

  test('requires a reason and an admin', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    const noReason = await api().post(`/api/admin/users/${player._id}/wallet/adjustments`).set(auth(admin))
      .send({ direction: 'credit', amount: 10 });
    expect(noReason.status).toBe(400);

    const asPlayer = await api().post(`/api/admin/users/${player._id}/wallet/adjustments`).set(auth(player))
      .send({ direction: 'credit', amount: 10, reason: 'Free points' });
    expect(asPlayer.status).toBe(403);
    expect(await balanceOf(player)).toBe(0);
  });

  test('cannot adjust an admin wallet', async () => {
    const admin = await makeAdmin();
    const other = await makeAdmin();
    const res = await api().post(`/api/admin/users/${other._id}/wallet/adjustments`).set(auth(admin))
      .send({ direction: 'credit', amount: 10, reason: 'Nope' });
    expect(res.status).toBe(404);
  });
});
