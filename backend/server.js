const dotenv = require('dotenv');

// Load environment variables before anything reads config.
dotenv.config();

const mongoose = require('mongoose');
const config = require('./config');
const { createApp } = require('./app');
const gameService = require('./services/gameService');

try {
  config.validateConfig();
} catch (err) {
  console.error(`❌ ${err.message}`);
  console.error('Fix backend/.env (see .env.example) and restart.');
  process.exit(1);
}

mongoose.set('strictQuery', true);

// Database Connection
mongoose.connect(config.mongoUri)
  .then(async () => {
    console.log('✅ MongoDB Connected');
    try {
      const migrated = await require('./services/bannerMigration').migrateLegacyBanner();
      if (migrated) console.log('ℹ️  Moved the existing wallet banner into the new banner list.');
    } catch (err) {
      console.error('⚠️  Banner migration failed:', err.message);
    }
    const syncGames = async () => {
      try {
        const { opened, closed } = await gameService.syncScheduledGames();
        if (opened || closed) console.log(`🕒 Scheduled games updated: ${opened} opened, ${closed} closed`);
      } catch (err) {
        console.error('⚠️  Scheduled game sync failed:', err.message);
      }
    };
    await syncGames();
    const gameSyncTimer = setInterval(syncGames, 10_000);
    gameSyncTimer.unref();
  })
  .catch((err) => console.error('❌ MongoDB Error:', err.message));

const app = createApp();

// Start Server
app.listen(config.port, () => {
  console.log(`🚀 Server running on port ${config.port}`);
});

module.exports = app;
