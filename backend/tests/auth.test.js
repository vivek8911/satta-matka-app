const jwt = require('jsonwebtoken');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const Setting = require('../models/Setting');
const {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, tokenFor, auth,
} = require('./helpers');

beforeAll(() => startDb());
afterAll(() => stopDb());
afterEach(() => clearDb());

const registration = (overrides = {}) => ({
  name: 'New Player',
  email: 'new@test.local',
  phone: '9876543210',
  password: 'password123',
  role: 'player',
  ...overrides,
});

describe('registration', () => {
  test('creates a player with no points when the registration bonus is off (the default)', async () => {
    const res = await api().post('/api/auth/register').send(registration());
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.wallet.balance).toBe(0);
    expect(JSON.stringify(res.body)).not.toMatch(/password123|\$2[aby]\$/);
    expect(await WalletTransaction.countDocuments({ userId: res.body.user.id })).toBe(0);
  });

  test('credits only the configured registration bonus when it is enabled', async () => {
    await Setting.create({ key: 'platform', values: { points: { signupBonusEnabled: true, signupBonus: 250 } } });
    const res = await api().post('/api/auth/register').send(registration());
    expect(res.status).toBe(201);
    expect(res.body.user.wallet.balance).toBe(250);
    const ledger = await WalletTransaction.find({ userId: res.body.user.id }).lean();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ type: 'signup_bonus', direction: 'credit', amount: 250, balanceBefore: 0, balanceAfter: 250 });
    expect(ledger[0].transactionId).toMatch(/^TXN-\d{8}-[0-9A-F]{10}$/);
  });

  test('refuses to create admin accounts', async () => {
    const res = await api().post('/api/auth/register').send(registration({ role: 'admin' }));
    expect(res.status).toBe(400);
    expect(await User.countDocuments({ role: 'admin' })).toBe(0);
  });

  test('rejects duplicate emails regardless of case', async () => {
    await api().post('/api/auth/register').send(registration());
    const res = await api().post('/api/auth/register').send(registration({ email: 'NEW@test.local' }));
    expect(res.status).toBe(409);
  });

  test('regression: garbage agentId returns 400 without leaking database errors', async () => {
    const res = await api().post('/api/auth/register').send(registration({ agentId: 'not-an-id' }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to ObjectId|mongoose/i);
  });

  test('rejects an agentId that is not an agent', async () => {
    const player = await makeUser();
    const res = await api().post('/api/auth/register').send(registration({ agentId: String(player._id) }));
    expect(res.status).toBe(400);
  });

  test('links a player to a real agent', async () => {
    const agent = await makeUser({ role: 'agent' });
    const res = await api().post('/api/auth/register').send(registration({ agentId: String(agent._id) }));
    expect(res.status).toBe(201);
    const saved = await User.findById(res.body.user.id).lean();
    expect(String(saved.agentId)).toBe(String(agent._id));
  });

  test('validates phone and password length', async () => {
    expect((await api().post('/api/auth/register').send(registration({ phone: '12ab' }))).status).toBe(400);
    expect((await api().post('/api/auth/register').send(registration({ password: 'short' }))).status).toBe(400);
  });
});

describe('login', () => {
  test('logs in with correct credentials and rejects wrong ones', async () => {
    await makeUser({ email: 'login@test.local' });
    const ok = await api().post('/api/auth/login').send({ email: 'LOGIN@test.local', password: 'password123' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();

    const bad = await api().post('/api/auth/login').send({ email: 'login@test.local', password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  test('blocked users cannot log in', async () => {
    await makeUser({ email: 'blocked@test.local', isBlocked: true });
    const res = await api().post('/api/auth/login').send({ email: 'blocked@test.local', password: 'password123' });
    expect(res.status).toBe(403);
  });
});

describe('session security', () => {
  test('regression: a blocked user\'s existing token stops working immediately', async () => {
    const player = await makeUser();
    const headers = auth(player);
    expect((await api().get('/api/users/profile').set(headers)).status).toBe(200);

    await User.updateOne({ _id: player._id }, { isBlocked: true });
    expect((await api().get('/api/users/profile').set(headers)).status).toBe(403);

    await User.updateOne({ _id: player._id }, { isBlocked: false, isBanned: true });
    expect((await api().get('/api/users/profile').set(headers)).status).toBe(403);
  });

  test('a deleted user\'s token is rejected', async () => {
    const player = await makeUser();
    const headers = auth(player);
    await User.deleteOne({ _id: player._id });
    expect((await api().get('/api/users/profile').set(headers)).status).toBe(401);
  });

  test('role comes from the database, not the token', async () => {
    const player = await makeUser();
    const forged = tokenFor(player, { role: 'admin' });
    const res = await api().get('/api/admin/overview').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(403);
  });

  test('tokens signed with another secret or with alg "none" are rejected', async () => {
    const player = await makeUser();
    const wrongSecret = jwt.sign({ userId: player._id, role: 'player' }, 'another-secret');
    const none = jwt.sign({ userId: player._id, role: 'player' }, null, { algorithm: 'none' });
    for (const token of [wrongSecret, none, 'garbage']) {
      const res = await api().get('/api/users/profile').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(401);
    }
    expect((await api().get('/api/users/profile')).status).toBe(401);
  });

  test('profile never exposes password or KYC data', async () => {
    const player = await makeUser({ kyc: { aadhar: '123412341234', pan: 'ABCDE1234F', bankAccount: '999' } });
    const res = await api().get('/api/users/profile').set(auth(player));
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/password|kyc|123412341234|ABCDE1234F/);
  });

  test('profile update only changes name and phone', async () => {
    const player = await makeUser();
    const res = await api().put('/api/users/profile').set(auth(player))
      .send({ name: 'Renamed', role: 'admin', wallet: { balance: 999999 } });
    expect(res.status).toBe(200);
    const saved = await User.findById(player._id).lean();
    expect(saved.name).toBe('Renamed');
    expect(saved.role).toBe('player');
    expect(saved.wallet.balance).toBe(0);
  });
});

describe('API hardening', () => {
  test('regression: the fake payment endpoints no longer exist', async () => {
    const player = await makeUser();
    for (const path of ['/api/payments/deposit', '/api/payments/confirm', '/api/payments/withdrawal']) {
      const res = await api().post(path).set(auth(player)).send({ amount: 1000, paymentId: 'x' });
      expect(res.status).toBe(404);
    }
  });

  test('unknown routes return JSON 404', async () => {
    const res = await api().get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  test('malformed JSON returns 400 without a stack trace', async () => {
    const res = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/);
  });

  test('internal errors are not leaked to the client', async () => {
    const player = await makeUser();
    const spy = jest.spyOn(User, 'findByIdAndUpdate').mockImplementation(() => {
      throw new Error('secret database detail');
    });
    const res = await api().put('/api/users/profile').set(auth(player)).send({ name: 'Someone' });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Internal server error.');
    expect(JSON.stringify(res.body)).not.toMatch(/secret database detail/);
  });

  test('CORS only allows configured origins', async () => {
    const allowed = await api().get('/api/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const denied = await api().get('/api/health').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('security headers are set', async () => {
    const res = await api().get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('login attempts are rate limited', async () => {
    const app = api({ rateLimit: { authMax: 3 } });
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await app.post('/api/auth/login').send({ email: 'x@test.local', password: 'nope' })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[3]).toBe(429);
  });

  test('admin login works and rejects non-admins', async () => {
    await makeAdmin({ username: 'boss', password: 'a-long-admin-password' });
    await makeUser({ username: 'player1' });
    expect((await api().post('/api/admin/login').send({ username: 'boss', password: 'a-long-admin-password' })).status).toBe(200);
    expect((await api().post('/api/admin/login').send({ username: 'player1', password: 'password123' })).status).toBe(401);
  });
});
