require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');

const { init: initDb, getDb } = require('./src/config/db');
const { init: initTables } = require('./src/config/initDb');
const { start: startDispatchWorker } = require('./src/workers/dispatchWorker');

const authRoutes = require('./src/routes/auth');
const orderRoutes = require('./src/routes/orders');
const riderRoutes = require('./src/routes/riders');
const paymentRoutes = require('./src/routes/payments');
const supportRoutes = require('./src/routes/support');
const evalRoutes = require('./src/routes/eval');
const { router: trackingRoutes, broadcastToOrder } = require('./src/routes/tracking');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust proxy (for rate limiting behind reverse proxy)
app.set('trust proxy', 1);

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: true,
}));
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Signature'],
}));
app.use(express.json({ limit: '1mb' }));

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  max: parseInt(process.env.RATE_LIMIT_MAX || '1000', 10),
  message: { error: 'Too Many Requests', message: 'Rate limit exceeded' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Request timeout
app.use((req, res, next) => {
  res.setTimeout(30000, () => {
    res.status(408).json({ error: 'Request Timeout', message: 'Request took too long to process' });
  });
  next();
});

// Swagger/OpenAPI docs
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Tomato Live API',
      version: '1.0.0',
      description: 'Order dispatch and live tracking backend',
    },
    servers: [{ url: 'http://localhost:' + PORT, description: 'Development server' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: ['./src/routes/*.js'],
};
const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/orders', trackingRoutes);
app.use('/api/riders', riderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/eval', evalRoutes);

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  const isProduction = process.env.NODE_ENV === 'production';
  res.status(err.status || 500).json({
    error: isProduction ? 'Internal Server Error' : err.message,
    message: isProduction ? 'An unexpected error occurred' : err.message,
    ...(!isProduction && { stack: err.stack }),
  });
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not Found', message: 'Route not found' });
});

if (require.main === module) {
  // Security warning for default JWT secret in production
  if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET === 'your-super-secret-jwt-key-change-in-production') {
    console.error('SECURITY WARNING: Using default JWT_SECRET in production! Change it immediately.');
    process.exit(1);
  }

  initDb().then(() => {
    initTables();
    startDispatchWorker(1000);

    app.listen(PORT, () => {
      console.log('Tomato Live server running on port ' + PORT);
      console.log('API docs available at http://localhost:' + PORT + '/docs');
    });
  }).catch(err => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
}

module.exports = app;

// Expose broadcastToOrder for internal use
global.broadcastToOrder = broadcastToOrder;