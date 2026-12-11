const Bet = require('../models/Bet');
const Game = require('../models/Game');
const WalletTransaction = require('../models/WalletTransaction');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, makeGame, auth, fund, balanceOf, ledgerBalance,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

const inMinutes = (m) => new Date(Date.now() + m * 60 * 1000).toISOString();
const bet = (player, game, betType, number, amount = 100) => api().post('/api/bets').set(auth(player))
  .send({ gameId: String(game._id), betType, number, amount });
const declare = (admin, game, openNumber, closeNumber) => api().post(`/api/games/${game._id}/result`).set(auth(admin))
  .send({ openNumber, closeNumber });

describe('game lifecycle', () => {
  test('create -> activate -> bet -> close -> declare', async () => {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 1000);

    const created = await api().post('/api/games').set(auth(admin))
      .send({ gameName: 'Morning', startTime: inMinutes(-1), closingTime: inMinutes(60), minBet: 10, maxBet: 500 });
    expect(created.status).toBe(201);
    expect(created.body.game.status).toBe('upcoming');
    expect(created.body.game.payouts).toEqual({ single: 9, jodi: 90 });
    const game = created.body.game;
    game._id = created.body.game._id;

    expect((await bet(player, game, 'open', '5')).status).toBe(409); // not active yet

    const activated = await api().post(`/api/games/${game._id}/activate`).set(auth(admin));
    expect(activated.body.game.status).toBe('active');
    expect((await bet(player, game, 'open', '5')).status).toBe(201);

    const closed = await api().post(`/api/games/${game._id}/close`).set(auth(admin));
    expect(closed.body.game.status).toBe('closed');
    expect((await bet(player, game, 'open', '5')).status).toBe(409);

    const declared = await declare(admin, game, '5', '7');
    expect(declared.status).toBe(200);
    expect(declared.body.game.status).toBe('result_declared');
    expect(declared.body.game.result).toMatchObject({ openNumber: '5', closeNumber: '7', jodi: '57' });
    expect(declared.body.settlement).toMatchObject({ won: 1, lost: 0 });
    expect(await balanceOf(player)).toBe(1000 - 100 + 900);

    const actions = (await api().get('/api/admin/audit-logs').set(auth(admin))).body.logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['game.create', 'game.activate', 'game.close', 'game.declare_result']));
  });

  test('invalid transitions are refused', async () => {
    const admin = await makeAdmin();
    const upcoming = await makeGame({ status: 'upcoming' });
    expect((await api().post(`/api/games/${upcoming._id}/close`).set(auth(admin))).status).toBe(409);
    expect((await declare(admin, upcoming, '1', '2')).status).toBe(409);

    const active = await makeGame();
    expect((await api().post(`/api/games/${active._id}/activate`).set(auth(admin))).status).toBe(409);
    expect((await api().patch(`/api/games/${active._id}`).set(auth(admin)).send({ gameName: 'X' })).status).toBe(409);

    const expired = await makeGame({ status: 'upcoming', startTime: new Date(Date.now() - 7200e3), closingTime: new Date(Date.now() - 3600e3) });
    expect((await api().post(`/api/games/${expired._id}/activate`).set(auth(admin))).status).toBe(409);
  });

  test('upcoming games can be edited; settings are validated', async () => {
    const admin = await makeAdmin();
    const game = await makeGame({ status: 'upcoming' });
    const ok = await api().patch(`/api/games/${game._id}`).set(auth(admin)).send({ gameName: 'Evening', payouts: { single: 9.5 } });
    expect(ok.status).toBe(200);
    expect(ok.body.game).toMatchObject({ gameName: 'Evening', payouts: { single: 9.5, jodi: 90 } });

    const badTimes = await api().post('/api/games').set(auth(admin)).send({ gameName: 'Bad', startTime: inMinutes(60), closingTime: inMinutes(10) });
    expect(badTimes.status).toBe(400);
    const badLimits = await api().post('/api/games').set(auth(admin)).send({ gameName: 'Bad', startTime: inMinutes(0), closingTime: inMinutes(10), minBet: 100, maxBet: 10 });
    expect(badLimits.status).toBe(400);
  });

  test('only admins manage games', async () => {
    const player = await makeUser();
    const agent = await makeUser({ role: 'agent' });
    const game = await makeGame({ status: 'upcoming' });
    for (const user of [player, agent]) {
      expect((await api().post('/api/games').set(auth(user)).send({ gameName: 'X', startTime: inMinutes(0), closingTime: inMinutes(10) })).status).toBe(403);
      expect((await api().post(`/api/games/${game._id}/activate`).set(auth(user))).status).toBe(403);
      expect((await declare(user, game, '1', '2')).status).toBe(403);
    }
  });

  test('regression: declaring a result for a game that does not exist returns 404', async () => {
    const admin = await makeAdmin();
    const res = await declare(admin, { _id: '000000000000000000000000' }, '1', '2');
    expect(res.status).toBe(404);
    const legacy = await api().post('/api/results/declare/000000000000000000000000').set(auth(admin)).send({ openNumber: '1', closeNumber: '2' });
    expect(legacy.status).toBe(404);
  });

  test('result numbers must be single digits', async () => {
    const admin = await makeAdmin();
    const game = await makeGame();
    expect((await declare(admin, game, '12', '3')).status).toBe(400);
    expect((await declare(admin, game, 'a', '3')).status).toBe(400);
  });
});

describe('placing bets', () => {
  test('validates bet type, number and amount', async () => {
    const player = await makeUser();
    await fund(player, 10000);
    const game = await makeGame({ minBet: 10, maxBet: 500 });

    expect((await bet(player, game, 'open', '5', 10)).status).toBe(201);
    expect((await bet(player, game, 'jodi', '07', 10)).status).toBe(201);
    expect((await bet(player, game, 'open', 'banana')).status).toBe(400); // regression
    expect((await bet(player, game, 'open', '12')).status).toBe(400);
    expect((await bet(player, game, 'jodi', '7')).status).toBe(400);
    expect((await bet(player, game, 'haruf', '5')).status).toBe(400);
    expect((await bet(player, game, 'unknown', '5')).status).toBe(400);
    expect((await bet(player, game, 'open', '5', 9)).status).toBe(400);
    expect((await bet(player, game, 'open', '5', 501)).status).toBe(400);
    expect((await bet(player, game, 'open', '5', 10.5)).status).toBe(400);
  });

  test('betting closes at the closing time even if the game is still active', async () => {
    const player = await makeUser();
    await fund(player, 1000);
    const game = await makeGame({ closingTime: new Date(Date.now() - 1000) });
    expect((await bet(player, game, 'open', '5')).status).toBe(409);
    expect(await balanceOf(player)).toBe(1000);
  });

  test('only players can bet', async () => {
    const admin = await makeAdmin();
    const agent = await makeUser({ role: 'agent' });
    await fund(agent, 1000);
    const game = await makeGame();
    expect((await bet(agent, game, 'open', '5')).status).toBe(403);
    expect((await bet(admin, game, 'open', '5')).status).toBe(403);
  });

  test('insufficient balance is refused', async () => {
    const player = await makeUser();
    await fund(player, 50);
    const game = await makeGame();
    expect((await bet(player, game, 'open', '5', 100)).status).toBe(400);
    expect(await balanceOf(player)).toBe(50);
  });

  test('regression: simultaneous bets can never overspend', async () => {
    const player = await makeUser();
    await fund(player, 1000);
    const game = await makeGame();
    const responses = await Promise.all(Array.from({ length: 6 }, () => bet(player, game, 'close', '7', 300)));
    expect(responses.filter((r) => r.status === 201)).toHaveLength(3);
    expect(await balanceOf(player)).toBe(100);
    expect(await ledgerBalance(player)).toBe(100);
    const updated = await Game.findById(game._id).lean();
    expect(updated).toMatchObject({ totalBets: 3, totalAmount: 900 });
  });

  test('records the player\'s agent on the bet', async () => {
    const agent = await makeUser({ role: 'agent' });
    const player = await makeUser({ agentId: agent._id });
    await fund(player, 1000);
    const game = await makeGame();
    const res = await bet(player, game, 'open', '3');
    expect(String(res.body.bet.agentId)).toBe(String(agent._id));
  });
});

describe('settlement', () => {
  async function scenario({ payouts } = {}) {
    const admin = await makeAdmin();
    const player = await makeUser();
    await fund(player, 10000);
    const game = await makeGame(payouts ? { payouts } : {});
    return { admin, player, game };
  }

  test('pays open, close and jodi winners correctly and marks losers', async () => {
    const { admin, player, game } = await scenario();
    await bet(player, game, 'open', '5', 100); // win 900
    await bet(player, game, 'open', '4', 100); // lose
    await bet(player, game, 'close', '7', 100); // win 900
    await bet(player, game, 'close', '5', 100); // lose
    await bet(player, game, 'jodi', '57', 10); // win 900
    await bet(player, game, 'jodi', '75', 10); // lose
    expect(await balanceOf(player)).toBe(10000 - 420);

    const res = await declare(admin, game, '5', '7');
    expect(res.body.settlement).toEqual({ won: 3, lost: 3, refunded: 0, skipped: 0 });
    expect(await balanceOf(player)).toBe(10000 - 420 + 2700);
    expect(await ledgerBalance(player)).toBe(await balanceOf(player));

    const saved = await Game.findById(game._id).lean();
    expect(saved.totalWinnings).toBe(2700);
    expect(saved.settlement).toMatchObject({ wonBets: 3, lostBets: 3, refundedBets: 0 });

    const won = await Bet.find({ playerId: player._id, status: 'won' }).lean();
    expect(won.map((b) => b.winnings).sort()).toEqual([900, 900, 900]);
  });

  test('uses the game\'s own payout multipliers, rounding down', async () => {
    const { admin, player, game } = await scenario({ payouts: { single: 9.5, jodi: 95 } });
    await bet(player, game, 'open', '1', 15); // 142.5 -> 142
    await declare(admin, game, '1', '2');
    expect(await balanceOf(player)).toBe(10000 - 15 + 142);
  });

  test('regression: a result can only be declared once and pays once', async () => {
    const { admin, player, game } = await scenario();
    await bet(player, game, 'open', '5', 100);
    expect((await declare(admin, game, '5', '7')).status).toBe(200);
    const after = await balanceOf(player);

    const again = await declare(admin, game, '1', '1');
    expect(again.status).toBe(409);
    expect(await balanceOf(player)).toBe(after);
    expect((await Game.findById(game._id).lean()).result.openNumber).toBe('5');
  });

  test('regression: simultaneous declarations settle exactly once', async () => {
    const { admin, player, game } = await scenario();
    await bet(player, game, 'open', '5', 100);
    const responses = await Promise.all(Array.from({ length: 5 }, () => declare(admin, game, '5', '7')));
    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await balanceOf(player)).toBe(10000 - 100 + 900);
    expect(await WalletTransaction.countDocuments({ userId: player._id, type: 'bet_win' })).toBe(1);
  });

  test('cancelling a game refunds every pending stake', async () => {
    const { admin, player, game } = await scenario();
    await bet(player, game, 'open', '5', 100);
    await bet(player, game, 'jodi', '12', 50);
    const res = await api().post(`/api/games/${game._id}/cancel`).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.settlement.refunded).toBe(2);
    expect(await balanceOf(player)).toBe(10000);
    expect(await Bet.countDocuments({ gameId: game._id, status: 'cancelled' })).toBe(2);
    expect(await ledgerBalance(player)).toBe(10000);
  });

  test('legacy pending haruf bets are refunded, not silently lost', async () => {
    const { admin, player, game } = await scenario();
    await Bet.create({ betId: 'LEGACY', gameId: game._id, playerId: player._id, betType: 'haruf', number: '5', amount: 100 });
    const res = await declare(admin, game, '5', '7');
    expect(res.body.settlement.refunded).toBe(1);
    expect(await balanceOf(player)).toBe(10100);
  });

  test('settle can be re-run safely and repairs a missing payout', async () => {
    const { admin, player, game } = await scenario();
    await bet(player, game, 'open', '5', 100);
    await declare(admin, game, '5', '7');
    const paid = await balanceOf(player);

    // Re-running pays nothing more.
    const rerun = await api().post(`/api/games/${game._id}/settle`).set(auth(admin));
    expect(rerun.status).toBe(200);
    expect(rerun.body.repairedCredits).toBe(0);
    expect(await balanceOf(player)).toBe(paid);

    // Simulate a crash between marking a bet won and paying it.
    const lost = await Bet.create({ betId: 'CRASHED', gameId: game._id, playerId: player._id, betType: 'close', number: '7', amount: 10, status: 'won', isWon: true, winnings: 90 });
    const repair = await api().post(`/api/games/${game._id}/settle`).set(auth(admin));
    expect(repair.body.repairedCredits).toBe(1);
    expect(await balanceOf(player)).toBe(paid + 90);
    expect(await WalletTransaction.countDocuments({ betId: lost._id, type: 'bet_win' })).toBe(1);

    await api().post(`/api/games/${game._id}/settle`).set(auth(admin));
    expect(await balanceOf(player)).toBe(paid + 90);
  });
});

describe('reading bets', () => {
  test('regression: players cannot read other players\' bets', async () => {
    const victim = await makeUser();
    const attacker = await makeUser();
    await fund(victim, 1000);
    const game = await makeGame();
    await bet(victim, game, 'open', '5');

    expect((await api().get(`/api/bets/player/${victim._id}`).set(auth(attacker))).status).toBe(403);
    const own = await api().get(`/api/bets/player/${victim._id}`).set(auth(victim));
    expect(own.status).toBe(200);
    expect(own.body.bets).toHaveLength(1);
    const me = await api().get('/api/bets/me').set(auth(victim));
    expect(me.body.bets).toHaveLength(1);
  });

  test('agents can read their own players\' bets only; admins can read all', async () => {
    const agent = await makeUser({ role: 'agent' });
    const otherAgent = await makeUser({ role: 'agent' });
    const admin = await makeAdmin();
    const player = await makeUser({ agentId: agent._id });
    expect((await api().get(`/api/bets/player/${player._id}`).set(auth(agent))).status).toBe(200);
    expect((await api().get(`/api/bets/player/${player._id}`).set(auth(otherAgent))).status).toBe(403);
    expect((await api().get(`/api/bets/player/${player._id}`).set(auth(admin))).status).toBe(200);
  });
});
