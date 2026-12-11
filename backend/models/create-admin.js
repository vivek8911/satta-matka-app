
const mongoose = require('mongoose');
const prompt = require('prompt-sync')({ sigint: true, echo: '' });
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const User = require('./User');

async function main() {
  try {
    const username = prompt('Admin username: ').trim().toLowerCase();
    const name = prompt('Admin name: ').trim();
    const email = prompt('Admin email: ').trim().toLowerCase();
    const phone = prompt('Admin phone (digits only): ').trim();
    const password = prompt('Admin password (hidden): ');

    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      throw new Error('Username 3-30 characters ka ho; letters, numbers aur underscore use karo.');
    }

    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Name ya email invalid hai.');
    }

    if (!/^\d{10,15}$/.test(phone)) {
      throw new Error('Phone number 10-15 digits ka hona chahiye.');
    }

    if (password.length < 12) {
      throw new Error('Password kam se kam 12 characters ka rakho.');
    }

    await mongoose.connect(
      process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/satta-matka'
    );

    const existing = await User.findOne({
      $or: [{ username }, { email }]
    });

    if (existing) {
      throw new Error('Username ya email pehle se registered hai.');
    }

    await User.create({
      username,
      name,
      email,
      phone,
      password,
      role: 'admin',
      isActive: true,
      isBlocked: false,
      isBanned: false
    });

    console.log('Admin account successfully created.');
  } catch (error) {
    console.error('Admin setup failed:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

main();
