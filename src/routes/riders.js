const express = require('express');
const { Rider } = require('../models/rider');
const { Order } = require('../models/order');
const { authenticate, requireRole } = require('../middleware/auth');
const { validate, riderLocationSchema } = require('../middleware/validation');
const { updateRiderLocation, getRiderLocation, getOfflineRiders } = require('../services/location');
const { getRiderOffers, acceptOffer, rejectOffer } = require('../services/dispatch');

const router = express.Router();

// POST /api/riders/:id/location
router.post('/:id/location', authenticate, validate(riderLocationSchema), (req, res) => {
  const riderId = req.params.id;

  // Authorization: rider can update own location, admin can update any
  if (req.user.role === 'rider' && riderId !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your rider profile' });
  }

  const result = updateRiderLocation(riderId, req.body.lat, req.body.lng);
  return res.json({ location: result });
});

// GET /api/riders/:id/offers
router.get('/:id/offers', authenticate, (req, res) => {
  const riderId = req.params.id;

  if (req.user.role === 'rider' && riderId !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your rider profile' });
  }

  const offers = getRiderOffers(riderId);
  return res.json({ offers });
});

// POST /api/riders/:id/offers/:offerId/accept
router.post('/:id/offers/:offerId/accept', authenticate, (req, res) => {
  const riderId = req.params.id;
  const { offerId } = req.params;

  if (req.user.role === 'rider' && riderId !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your rider profile' });
  }

  try {
    const result = acceptOffer(offerId, riderId);
    return res.json(result);
  } catch (err) {
    if (err.message.includes('expired')) {
      return res.status(409).json({ error: 'Conflict', message: err.message });
    }
    if (err.message.includes('not found')) {
      return res.status(404).json({ error: 'Not Found', message: err.message });
    }
    return res.status(409).json({ error: 'Conflict', message: err.message });
  }
});

// POST /api/riders/:id/offers/:offerId/reject
router.post('/:id/offers/:offerId/reject', authenticate, (req, res) => {
  const riderId = req.params.id;
  const { offerId } = req.params;

  if (req.user.role === 'rider' && riderId !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', message: 'Not your rider profile' });
  }

  try {
    const result = rejectOffer(offerId, riderId);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: 'Bad Request', message: err.message });
  }
});

// GET /api/riders/:id/offline (admin - get offline riders)
router.get('/offline', authenticate, requireRole('admin'), (req, res) => {
  const offline = getOfflineRiders();
  return res.json({ offline_riders: offline });
});

module.exports = router;