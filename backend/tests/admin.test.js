const User = require('../models/User');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, makeGame, auth, fund,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

const placeBet = (player, game, betType, number, amount) => api().post('/api/bets').set(auth(player))
  .send({ gameId: String(game._id), betType, number, amount });

describe('admin access control', () => {
  test.each([
    ['get', '/api/admin/overview'],
    ['get', '/api/admin/dashboard'],
    ['get', '/api/admin/analytics'],
    ['get', '/api/admin/users'],
    ['get', '/api/admin/transactions'],
    ['get', '/api/admin/bets'],
    ['get', '/api/admin/audit-logs'],
  ])('%s %s requires an admin', async (method, path) => {
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    expect((await api()[method](path)).status).toBe(401);
    expect((await api()[method](path).set(auth(player))).status).toBe(403);
    expect((await api()[method](path).set(auth(agent))).status).toBe(403);
  });

  test('a deactivated admin loses access', async () => {
    const admin = await makeAdmin();
    await User.updateOne({ _id: admin._id }, { isActive: false });
    expect((await api().get('/api/admin/overview').set(auth(admin))).status).toBe(403);
  });
});

describe('user management', () => {
  test('lists, searches and shows user detail without secrets', async () => {
    const admin = await makeAdmin();
    const agent = await makeUser({ role: 'agent', name: 'Agent Smith' });
    const player = await makeUser({ name: 'Ravi', agentId: agent._id, kyc: { aadhar: '123412341234', pan: 'ABCDE1234F' } });
    await fund(player, 500);

    const list = await api().get('/api/admin/users?search=ravi').set(auth(admin));
    expect(list.status).toBe(200);
    expect(list.body.users).toHaveLength(1);

    const detail = await api().get(`/api/admin/users/${player._id}`).set(auth(admin));
    expect(detail.status).toBe(200);
    expect(detail.body.user).toMatchObject({ name: 'Ravi', wallet: { balance: 500 } });
    expect(detail.body.user.agentId.name).toBe('Agent Smith');
    expect(detail.body.recentTransactions).toHaveLength(1);
    expect(JSON.stringify(detail.body)).not.toMatch(/password|kyc|aadhar|123412341234|ABCDE1234F|9000000000/);

    const agentDetail = await api().get(`/api/admin/users/${agent._id}`).set(auth(admin));
    expect(agentDetail.body.playerCount).toBe(1);

    expect((await api().get('/api/admin/users/000000000000000000000000').set(auth(admin))).status).toBe(404);
    expect((await api().get('/api/admin/users/not-an-id').set(auth(admin))).status).toBe(400);
  });

  test('block and unblock are audited', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    expect((await api().put(`/api/admin/users/${player._id}/block`).set(auth(admin))).status).toBe(200);
    expect((await api().get('/api/users/profile').set(auth(player))).status).toBe(403);
    expect((await api().put(`/api/admin/users/${player._id}/unblock`).set(auth(admin))).status).toBe(200);
    expect((await api().get('/api/users/profile').set(auth(player))).status).toBe(200);

    const logs = await api().get(`/api/admin/audit-logs?targetId=${player._id}`).set(auth(admin));
    expect(logs.body.logs.map((l) => l.action)).toEqual(['user.unblock', 'user.block']);
    expect(logs.body.logs[0].actorId.name).toBe(admin.name);
  });
});

describe('ledger and bets views', () => {
  test('transactions can be filtered and totalled', async () => {
    const admin = await makeAdmin();
    const a = await makeUser();
    const b = await makeUser();
    await fund(a, 300);
    await fund(b, 200);
    await api().post('/api/wallet/withdraw').set(auth(a)).send({ amount: 50 });

    const all = await api().get('/api/admin/transactions').set(auth(admin));
    expect(all.body.pagination.total).toBe(3);
    expect(all.body.totals).toEqual({ credit: { amount: 500, count: 2 }, debit: { amount: 50, count: 1 } });
    expect(all.body.transactions[0].userId.name).toBeTruthy();

    const onlyA = await api().get(`/api/admin/transactions?userId=${a._id}`).set(auth(admin));
    expect(onlyA.body.pagination.total).toBe(2);
    expect(onlyA.body.totals.debit.amount).toBe(50);

    const withdrawals = await api().get('/api/admin/transactions?type=player_withdrawal').set(auth(admin));
    expect(withdrawals.body.transactions).toHaveLength(1);

    expect((await api().get('/api/admin/transactions?type=nonsense').set(auth(admin))).status).toBe(400);
  });

  test('bets can be filtered by game, status and type', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 1000);
    const g1 = await makeGame();
    const g2 = await makeGame();
    await placeBet(player, g1, 'open', '1', 10);
    await placeBet(player, g1, 'jodi', '12', 10);
    await placeBet(player, g2, 'close', '3', 10);

    expect((await api().get(`/api/admin/bets?gameId=${g1._id}`).set(auth(admin))).body.bets).toHaveLength(2);
    expect((await api().get('/api/admin/bets?betType=jodi').set(auth(admin))).body.bets).toHaveLength(1);
    const pending = await api().get('/api/admin/bets?status=pending&limit=2').set(auth(admin));
    expect(pending.body.pagination).toMatchObject({ total: 3, totalPages: 2 });
    expect(pending.body.bets[0].playerId.name).toBe(player.name);
  });
});

describe('analytics', () => {
  test('summarises users, bets and points for the range', async () => {
    const admin = await makeAdmin();
    const agent = await makeUser({ role: 'agent' });
    const p1 = await makeUser({ agentId: agent._id });
    const p2 = await makeUser();
    await makeUser({ isBlocked: true });
    await fund(p1, 1000);
    await fund(p2, 500);
    await api().post('/api/wallet/withdraw').set(auth(p2)).send({ amount: 100 });

    const game = await makeGame();
    await placeBet(p1, game, 'open', '5', 100); // wins 900
    await placeBet(p1, game, 'jodi', '11', 50); // loses
    await placeBet(p2, game, 'close', '1', 200); // loses
    await api().post(`/api/games/${game._id}/result`).set(auth(admin)).send({ openNumber: '5', closeNumber: '7' });

    const res = await api().get('/api/admin/analytics?days=7').set(auth(admin));
    expect(res.status).toBe(200);
    const { summary, daily, betTypes, topPlayers, topGames, ledger } = res.body.analytics;

    expect(summary.users).toMatchObject({ total: 5, players: 3, agents: 1, admins: 1, blocked: 1, newInRange: 4, activePlayersInRange: 2 });
    expect(summary.bets).toMatchObject({ count: 3, staked: 350, paidOut: 900, net: -550, settled: 3, won: 1 });
    expect(summary.bets.winRate).toBeCloseTo(1 / 3);
    expect(summary.points).toMatchObject({ issued: 1500, removed: 100, inCirculation: (1000 - 150 + 900) + (500 - 100 - 200) });
    expect(summary.games).toEqual({ result_declared: 1 });

    expect(daily.length).toBeGreaterThanOrEqual(7);
    expect(daily.reduce((s, d) => s + d.staked, 0)).toBe(350);
    expect(daily.reduce((s, d) => s + d.issued, 0)).toBe(1500);

    expect(betTypes.find((t) => t.betType === 'open')).toMatchObject({ bets: 1, staked: 100, paidOut: 900, won: 1 });
    expect(topPlayers[0]).toMatchObject({ userId: String(p2._id), staked: 200 });
    expect(topGames[0]).toMatchObject({ gameName: game.gameName, bets: 3, staked: 350, paidOut: 900 });
    expect(ledger.find((l) => l.type === 'bet_win')).toMatchObject({ amount: 900, count: 1 });
  });

  test('validates the range', async () => {
    const admin = await makeAdmin();
    expect((await api().get('/api/admin/analytics?days=0').set(auth(admin))).status).toBe(400);
    expect((await api().get('/api/admin/analytics?from=2026-02-01&to=2026-01-01').set(auth(admin))).status).toBe(400);
    expect((await api().get('/api/admin/analytics?from=2024-01-01&to=2026-01-01').set(auth(admin))).status).toBe(400);
    const custom = await api().get('/api/admin/analytics?from=2026-01-01&to=2026-01-08').set(auth(admin));
    expect(custom.status).toBe(200);
    expect(custom.body.analytics.daily).toHaveLength(7);
  });

  test('dashboard reports all-time points totals', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 300);
    await api().post('/api/wallet/withdraw').set(auth(player)).send({ amount: 100 });
    const res = await api().get('/api/admin/dashboard').set(auth(admin));
    expect(res.body.stats).toMatchObject({ totalPlayers: 1, pointsIssued: 300, pointsRemoved: 100, pointsInCirculation: 200 });
  });
});

describe('agent routes', () => {
  test('regression: players cannot use agent routes', async () => {
    const player = await makeUser();
    expect((await api().get('/api/agent/dashboard').set(auth(player))).status).toBe(403);
    expect((await api().get('/api/agent/players').set(auth(player))).status).toBe(403);
  });

  test('regression: agents see their players and bet stats without private data', async () => {
    const agent = await makeUser({ role: 'agent' });
    const player = await makeUser({ agentId: agent._id, kyc: { aadhar: '123412341234', bankAccount: '55555' } });
    await makeUser(); // someone else's player
    await fund(player, 1000);
    const game = await makeGame();
    await placeBet(player, game, 'open', '5', 100);

    const res = await api().get('/api/agent/dashboard').set(auth(agent));
    expect(res.status).toBe(200);
    expect(res.body.stats).toMatchObject({ totalPlayers: 1, totalBets: 1, totalAmount: 100 });
    expect(res.body.recentBets).toHaveLength(1);
    expect(JSON.stringify(res.body.players)).not.toMatch(/email|phone|kyc|123412341234|55555|password/);
  });
});
