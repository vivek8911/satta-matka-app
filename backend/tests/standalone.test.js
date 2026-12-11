// Same money guarantees on a standalone MongoDB (no transactions available),
// which is what a plain local `mongod` gives you.
const WalletTransaction = require('../models/WalletTransaction');
const Bet = require('../models/Bet');
const { supportsTransactions } = require('../services/db');
const { changeBalance } = require('../services/walletService');
const {
  startDb, stopDb, clearDb, api, makeUser, makeGame, auth, fund, balanceOf, ledgerBalance,
} = require('./helpers');

beforeAll(() => startDb({ replSet: false }));
afterAll(() => stopDb());
afterEach(() => clearDb());

test('runs without transaction support', async () => {
  expect(await supportsTransactions()).toBe(false);
});

test('simultaneous withdrawals cannot overspend', async () => {
  const player = await makeUser();
  await fund(player, 1000);
  const headers = auth(player);
  const responses = await Promise.all(Array.from({ length: 10 }, () => api().post('/api/wallet/withdraw').set(headers).send({ amount: 300 })));
  expect(responses.filter((r) => r.status === 200)).toHaveLength(3);
  expect(await balanceOf(player)).toBe(100);
  expect(await ledgerBalance(player)).toBe(100);
});

test('simultaneous bets cannot overspend', async () => {
  const player = await makeUser();
  await fund(player, 1000);
  const game = await makeGame();
  const headers = auth(player);
  const responses = await Promise.all(Array.from({ length: 5 }, () => api().post('/api/bets').set(headers)
    .send({ gameId: String(game._id), betType: 'open', number: '5', amount: 300 })));
  expect(responses.filter((r) => r.status === 201)).toHaveLength(3);
  expect(await balanceOf(player)).toBe(100);
  expect(await Bet.countDocuments({ playerId: player._id })).toBe(3);
  expect(await ledgerBalance(player)).toBe(100);
});

test('a failed ledger write rolls the balance change back', async () => {
  const player = await makeUser();
  await fund(player, 100);
  const spy = jest.spyOn(WalletTransaction, 'create').mockRejectedValueOnce(new Error('disk full'));
  await expect(changeBalance({ userId: player._id, type: 'player_withdrawal', amount: 40 })).rejects.toThrow('disk full');
  spy.mockRestore();
  expect(await balanceOf(player)).toBe(100);
  expect(await ledgerBalance(player)).toBe(100);
});

test('a bet that fails after the stake was taken is refunded through the ledger', async () => {
  const player = await makeUser();
  await fund(player, 100);
  const game = await makeGame();
  const spy = jest.spyOn(Bet, 'create').mockRejectedValueOnce(new Error('write failed'));
  const res = await api().post('/api/bets').set(auth(player)).send({ gameId: String(game._id), betType: 'open', number: '1', amount: 50 });
  spy.mockRestore();
  expect(res.status).toBe(500);
  expect(await balanceOf(player)).toBe(100);
  expect(await ledgerBalance(player)).toBe(100);
  const types = (await WalletTransaction.find({ userId: player._id }).lean()).map((t) => t.type);
  expect(types).toEqual(expect.arrayContaining(['bet_stake', 'bet_refund']));
});
