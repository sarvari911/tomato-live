const express = require('express');
const { processWebhook } = require('../services/payment');

const router = express.Router();

// POST /api/payments/webhook - Mock payment provider webhook
router.post('/webhook', express.raw({ type: '*/*' }), (req, res) => {
  let rawBody;
  if (Buffer.isBuffer(req.body)) {
    rawBody = req.body.toString('utf8');
  } else if (typeof req.body === 'string') {
    rawBody = req.body;
  } else {
    rawBody = JSON.stringify(req.body);
  }
  const signatureHeader = req.headers['x-signature'] || '';

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch (err) {
    return res.status(400).json({ error: 'Bad Request', message: 'Invalid JSON body' });
  }

  processWebhook(body, rawBody, signatureHeader)
    .then((result) => {
      return res.status(200).json(result);
    })
    .catch((err) => {
      if (err.message.includes('Invalid signature')) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Invalid signature' });
      }
      if (err.message.includes('Timestamp')) {
        return res.status(401).json({ error: 'Unauthorized', message: 'Replay attack detected' });
      }
      return res.status(400).json({ error: 'Bad Request', message: err.message });
    });
});

module.exports = router;