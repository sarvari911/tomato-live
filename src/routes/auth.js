const express = require('express');
const rateLimit = require('express-rate-limit');
const { User } = require('../models/user');
const { generateToken } = require('../middleware/auth');
const { validate } = require('../middleware/validation');
const { z } = require('zod');

const router = express.Router();

// Stricter rate limiting for auth endpoints: 10 requests per minute per IP
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too Many Requests', message: 'Too many login attempts. Please try again later.' },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128), // Enforce password complexity
});

router.post('/login', authLimiter, validate(loginSchema), (req, res) => {
  const user = User.findByEmail(req.body.email);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials' });
  }

  const bcrypt = require('bcryptjs');
  if (!bcrypt.compareSync(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials' });
  }

  const token = generateToken({ id: user.id, email: user.email, role: user.role });
  return res.json({ token, user: { id: user.id, email: user.email, role: user.role } });
});

module.exports = router;