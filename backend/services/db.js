const mongoose = require('mongoose');

// MongoDB multi-document transactions need a replica set (or sharded cluster).
// Atlas and `mongod --replSet` support them; a plain standalone mongod does not.
// When they are unavailable we fall back to single-document atomic updates plus
// explicit compensation (see walletService / gameService), which still prevents
// overspending and double payment.
let transactionSupport = null;

async function supportsTransactions() {
  if (transactionSupport !== null) return transactionSupport;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionSupport = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    transactionSupport = false;
  }
  return transactionSupport;
}

function resetTransactionSupportCache() {
  transactionSupport = null;
}

// Runs fn(session) in a transaction when supported, otherwise fn(null).
// fn may be retried by the driver on transient errors, so it must not have
// side effects outside the database.
async function runInTransaction(fn) {
  if (!(await supportsTransactions())) {
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

const isDuplicateKeyError = (err) => err && (err.code === 11000 || err.code === 11001);

module.exports = { runInTransaction, supportsTransactions, resetTransactionSupportCache, isDuplicateKeyError };
