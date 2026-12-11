const User = require('../models/User');
const UserActivity = require('../models/UserActivity');
const config = require('../config');

const THROTTLE_MS = 5 * 60 * 1000;
const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.analyticsTimezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayKey = (date = new Date()) => dayFormat.format(date);

// Marks a user active now: updates lastActiveAt and the per-day activity row.
// Throttled so it writes at most once every few minutes per user (and on a new day).
async function touchActivity(user, { force = false, login = false } = {}) {
  const now = new Date();
  const last = user.lastActiveAt ? new Date(user.lastActiveAt) : null;
  const sameDay = last && dayKey(last) === dayKey(now);
  if (!force && last && sameDay && now - last < THROTTLE_MS) return;
  const set = { lastActiveAt: now };
  if (login) set.lastLoginAt = now;
  await Promise.all([
    User.updateOne({ _id: user._id }, { $set: set }),
    UserActivity.updateOne(
      { userId: user._id, day: dayKey(now) },
      { $setOnInsert: { userId: user._id, day: dayKey(now), role: user.role, firstSeenAt: now } },
      { upsert: true },
    ).catch((err) => { if (err.code !== 11000) throw err; }),
  ]);
}

module.exports = { touchActivity, dayKey };
