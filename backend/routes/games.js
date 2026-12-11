const express = require('express');
const { body, param, query } = require('express-validator');
const Game = require('../models/Game');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const validate = require('../middleware/validate');
const { AppError, asyncHandler } = require('../utils/errors');
const { recordAudit } = require('../services/audit');
const gameService = require('../services/gameService');

const router = express.Router();

const gameIdParam = [param('gameId').isMongoId().withMessage('Game ID is invalid.'), validate];

const gameSettings = (optional) => {
  const field = (name) => (optional ? body(name).optional() : body(name));
  return [
    field('gameName').isString().trim().isLength({ min: 1, max: 60 }).withMessage('Game name must be 1-60 characters.'),
    body('description').optional().isString().trim().isLength({ max: 300 }).withMessage('Description is too long.'),
    field('startTime').isISO8601().withMessage('Start time must be a valid date.').toDate(),
    field('closingTime').isISO8601().withMessage('Closing time must be a valid date.').toDate(),
    body('minBet').optional().isInt({ min: 1 }).withMessage('Minimum bet must be a positive whole number.').toInt(),
    body('maxBet').optional().isInt({ min: 1 }).withMessage('Maximum bet must be a positive whole number.').toInt(),
    body('payouts.single').optional().isFloat({ min: 1, max: 1000 }).withMessage('Single payout must be between 1 and 1000.').toFloat(),
    body('payouts.jodi').optional().isFloat({ min: 1, max: 10000 }).withMessage('Jodi payout must be between 1 and 10000.').toFloat(),
    validate,
  ];
};

// Get all games (optionally filtered by status)
router.get('/', auth, [
  query('status').optional().isIn(Game.GAME_STATUSES),
  validate,
], asyncHandler(async (req, res) => {
  await gameService.syncScheduledGames();
  const filter = req.query.status ? { status: req.query.status } : {};
  const games = await Game.find(filter).select('-result.declaredBy').sort({ startTime: -1 }).limit(200).lean();
  res.json({ success: true, games });
}));

// Get active games (betting open, or closed and awaiting result)
router.get('/active', auth, asyncHandler(async (req, res) => {
  await gameService.syncScheduledGames();
  const games = await Game.find({ status: { $in: ['active', 'closed'] } }).select('-result.declaredBy').sort({ closingTime: 1 }).lean();
  res.json({ success: true, games });
}));

router.get('/:gameId', auth, gameIdParam, asyncHandler(async (req, res) => {
  await gameService.syncScheduledGames();
  const game = await Game.findById(req.params.gameId).select('-result.declaredBy').lean();
  if (!game) throw new AppError(404, 'Game not found.');
  res.json({ success: true, game });
}));

// Create game (Admin only)
router.post('/', auth, adminAuth, gameSettings(false), asyncHandler(async (req, res) => {
  const game = await gameService.createGame(req.body);
  await recordAudit({ req, action: 'game.create', targetType: 'game', targetId: game._id, details: { gameName: game.gameName } });
  res.status(201).json({ success: true, game });
}));

// Edit game settings (Admin only, upcoming games only)
router.patch('/:gameId', auth, adminAuth, gameIdParam, gameSettings(true), asyncHandler(async (req, res) => {
  const game = await gameService.updateGame(req.params.gameId, req.body);
  await recordAudit({ req, action: 'game.update', targetType: 'game', targetId: game._id, details: req.body });
  res.json({ success: true, game });
}));

const lifecycleAction = (action, run, validators = []) => [auth, adminAuth, ...gameIdParam, ...validators, asyncHandler(async (req, res) => {
  const outcome = await run(req);
  const game = outcome.game || outcome;
  await recordAudit({ req, action: `game.${action}`, targetType: 'game', targetId: game._id, details: req.body && Object.keys(req.body).length ? req.body : undefined });
  res.json({ success: true, game, ...(outcome.game ? { settlement: outcome.settledNow, repairedCredits: outcome.repairedCredits } : {}) });
})];

router.post('/:gameId/activate', ...lifecycleAction('activate', (req) => gameService.activateGame(req.params.gameId)));
router.post('/:gameId/close', ...lifecycleAction('close', (req) => gameService.closeGame(req.params.gameId)));
router.post('/:gameId/cancel', ...lifecycleAction('cancel', (req) => gameService.cancelGame(req.params.gameId)));
// Re-runs settlement for a declared/cancelled game (safe to repeat; pays nothing twice).
router.post('/:gameId/settle', ...lifecycleAction('settle', (req) => gameService.settleGame(req.params.gameId)));

router.post('/:gameId/result', ...lifecycleAction('declare_result', (req) => gameService.declareResult({
  gameId: req.params.gameId,
  openNumber: req.body.openNumber,
  closeNumber: req.body.closeNumber,
  declaredBy: req.user.userId,
}), [
  body('openNumber').isString().matches(/^\d$/).withMessage('Open number must be a single digit (0-9).'),
  body('closeNumber').isString().matches(/^\d$/).withMessage('Close number must be a single digit (0-9).'),
  validate,
]));

module.exports = router;
