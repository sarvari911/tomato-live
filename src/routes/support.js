const express = require('express');
const { authenticate } = require('../middleware/auth');
const { validate, supportAskSchema } = require('../middleware/validation');
const { answerQuestion } = require('../services/aiSupport');

const router = express.Router();

// POST /api/support/ask - AI support
router.post('/ask', authenticate, validate(supportAskSchema), (req, res) => {
  const { question, order_id } = req.body;

  const result = answerQuestion(question, order_id);
  return res.json(result);
});

module.exports = router;