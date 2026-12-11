const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { MongoMemoryReplSet, MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../app');
const { resetTransactionSupportCache } = require('../services/db');
const { changeBalance } = require('../services/walletService');
const User = require('../models/User');
const Game = require('../models/Game');
const Bet = require('../models/Bet');
const WalletTransaction = require('../models/WalletTransaction');
const AuditLog = require('../models/AuditLog');
const Setting = require('../models/Setting');
const UserActivity = require('../models/UserActivity');
const Notification = require('../models/Notification');
const Promotion = require('../models/Promotion');
const WalletBanner = require('../models/WalletBanner');
const settingsService = require('../services/settings');

let mongo;

// replSet: true gives a single-node replica set so MongoDB transactions are used.
// replSet: false runs a standalone server to exercise the no-transaction fallback.
async function startDb({ replSet = true } = {}) {
  mongo = replSet
    ? await MongoMemoryReplSet.create({
      replSet: {
        count: 1,
        storageEngine: 'wiredTiger',
        // MongoDB 9 requires an election timeout longer than its 2s heartbeat.
        configSettings: { electionTimeoutMillis: 5000 },
      },
    })
    : await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  resetTransactionSupportCache();
  await Promise.all([User, Game, Bet, WalletTransaction, AuditLog, Setting, UserActivity, Notification, Promotion, WalletBanner].map((m) => m.syncIndexes()));
}

async function stopDb() {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
}

async function clearDb() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  settingsService.clearCache();
}

const api = (overrides) => request(createApp(overrides));

let seq = 0;
async function makeUser(attrs = {}) {
  seq += 1;
  return User.create({
    name: `User ${seq}`,
    email: `user${seq}@test.local`,
    phone: '9000000000',
    password: 'password123',
    role: 'player',
    ...attrs,
  });
}

const makeAdmin = (attrs = {}) => makeUser({ role: 'admin', username: `admin${seq + 1}`, ...attrs });

const tokenFor = (user, claims = {}) => jwt.sign(
  { userId: user._id, role: user.role, ...claims },
  process.env.JWT_SECRET,
  { expiresIn: '1h' },
);

const auth = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });

// Gives a user points through the ledger, as an admin would.
async function fund(user, amount) {
  const result = await changeBalance({ userId: user._id, type: 'admin_credit', amount, reason: 'test funding' });
  return result.user.wallet.balance;
}

async function makeGame(attrs = {}) {
  seq += 1;
  return Game.create({
    gameId: `TEST_GAME_${seq}`,
    gameName: `Game ${seq}`,
    startTime: new Date(Date.now() - 60 * 1000),
    closingTime: new Date(Date.now() + 60 * 60 * 1000),
    status: 'active',
    ...attrs,
  });
}

const balanceOf = async (user) => (await User.findById(user._id).lean()).wallet.balance;

// Sum of ledger credits minus debits for a user; must always equal the balance.
async function ledgerBalance(user) {
  const rows = await WalletTransaction.find({ userId: user._id }).lean();
  return rows.reduce((sum, t) => sum + (t.direction === 'credit' ? t.amount : -t.amount), 0);
}

module.exports = {
  startDb, stopDb, clearDb, api, makeUser, makeAdmin, tokenFor, auth, fund, makeGame, balanceOf, ledgerBalance,
};
