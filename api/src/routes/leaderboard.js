const express = require('express');
const leaderboard = require('../leaderboard');

const router = express.Router();

router.get('/', async (_req, res) => {
  res.json({ leaderboard: await leaderboard.top(50) });
});

module.exports = router;
