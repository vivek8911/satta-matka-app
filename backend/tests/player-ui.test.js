const Bet = require('../models/Bet');
const {
  startDb, stopDb, clearDb, api, makeUser, makeGame, auth,
} = require('./helpers');
const { displayName } = require('../routes/leaderboard');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

let n = 0;
const settledBet = (player, game, status, amount, winnings = 0, attrs = {}) => {
  n += 1;
  return Bet.create({
    betId: `B${n}`, gameId: game._id, playerId: player._id, betType: 'open', number: '1', amount, status, winnings, ...attrs,
  });
};

describe('GET /api/bets/me filters and stats', () => {
  test('filters own bets by game', async () => {
    const player = await makeUser();
    const other = await makeUser();
    const g1 = await makeGame();
    const g2 = await makeGame();
    await settledBet(player, g1, 'pending', 10);
    await settledBet(player, g2, 'pending', 20);
    await settledBet(other, g1, 'pending', 30);

    const res = await api().get('/api/bets/me').query({ gameId: String(g1._id) }).set(auth(player));
    expect(res.status).toBe(200);
    expect(res.body.bets).toHaveLength(1);
    expect(res.body.bets[0].amount).toBe(10);

    expect((await api().get('/api/bets/me').query({ gameId: 'nope' }).set(auth(player))).status).toBe(400);
  });

  test('stats count only the caller', async () => {
    const player = await makeUser();
    const other = await makeUser();
    const game = await makeGame();
    await settledBet(player, game, 'won', 100, 900);
    await settledBet(player, game, 'lost', 50);
    await settledBet(player, game, 'pending', 25);
    await settledBet(player, game, 'cancelled', 40);
    await settledBet(other, game, 'won', 100, 900);

    const res = await api().get('/api/bets/me/stats').set(auth(player));
    expect(res.status).toBe(200);
    expect(res.body.stats).toMatchObject({
      total: 4, won: 1, lost: 1, pending: 1, cancelled: 1, staked: 175, winnings: 900, winRate: 0.5,
    });
  });
});

describe('GET /api/leaderboard', () => {
  test('ranks players by points won and hides private details', async () => {
    const asha = await makeUser({ name: 'Asha Verma', email: 'asha@test.local' });
    const ravi = await makeUser({ name: 'Ravi' });
    const blocked = await makeUser({ name: 'Blocked Person', isBlocked: true });
    const game = await makeGame();
    await settledBet(asha, game, 'won', 100, 900);
    await settledBet(ravi, game, 'won', 100, 900);
    await settledBet(ravi, game, 'won', 10, 90);
    await settledBet(blocked, game, 'won', 1000, 9000);
    await settledBet(asha, game, 'pending', 500); // not settled: ignored
    await settledBet(asha, game, 'won', 100, 900, { createdAt: new Date(Date.now() - 40 * 86400000) });

    const week = await api().get('/api/leaderboard').set(auth(asha));
    expect(week.status).toBe(200);
    expect(week.body.leaders.map((l) => l.name)).toEqual(['Ravi', 'Asha V.']);
    expect(week.body.leaders[0]).toMatchObject({ rank: 1, pointsWon: 990, wins: 2, bets: 2, isYou: false });
    expect(week.body.you).toMatchObject({ rank: 2, pointsWon: 900, isYou: true });
    expect(JSON.stringify(week.body)).not.toMatch(/asha@test\.local|_id|9000000000/);

    const all = await api().get('/api/leaderboard').query({ period: 'all' }).set(auth(asha));
    expect(all.body.leaders[0]).toMatchObject({ name: 'Asha V.', pointsWon: 1800 });

    expect((await api().get('/api/leaderboard').query({ period: 'year' }).set(auth(asha))).status).toBe(400);
    expect((await api().get('/api/leaderboard')).status).toBe(401);
  });

  test('display names', () => {
    expect(displayName('  asha  kumari verma ')).toBe('asha V.');
    expect(displayName('')).toBe('Player');
  });
});
