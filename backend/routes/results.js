const express = require('express');
const { body, param } = require('express-validator');
const Game = require('../models/Game');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const validate = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');
const { recordAudit } = require('../services/audit');
const { declareResult } = require('../services/gameService');

const router = express.Router();

// Declare result (Admin only). Same as POST /api/games/:gameId/result.
router.post('/declare/:gameId', auth, adminAuth, [
  param('gameId').isMongoId().withMessage('Game ID is invalid.'),
  body('openNumber').isString().matches(/^\d$/).withMessage('Open number must be a single digit (0-9).'),
  body('closeNumber').isString().matches(/^\d$/).withMessage('Close number must be a single digit (0-9).'),
  validate,
], asyncHandler(async (req, res) => {
  const { game, settledNow, repairedCredits } = await declareResult({
    gameId: req.params.gameId,
    openNumber: req.body.openNumber,
    closeNumber: req.body.closeNumber,
    declaredBy: req.user.userId,
  });
  await recordAudit({ req, action: 'game.declare_result', targetType: 'game', targetId: game._id, details: { openNumber: req.body.openNumber, closeNumber: req.body.closeNumber } });
  res.json({ success: true, message: 'Result declared', game, settlement: settledNow, repairedCredits });
}));

// Get game results
router.get('/', auth, asyncHandler(async (req, res) => {
  const results = await Game.find({ status: 'result_declared' })
    .select('-result.declaredBy')
    .sort({ resultTime: -1 })
    .limit(100)
    .lean();
  res.json({ success: true, results });
}));

module.exports = router;
