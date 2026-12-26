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
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1000,
  message: { error: 'Too Many Requests', message: 'Rate limit exceeded' },
});
app.use(limiter);

// Swagger/OpenAPI docs
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Tomato Live API',
      version: '1.0.0',
      description: 'Order dispatch and live tracking backend',
    },
    servers: [{ url: `http://localhost:${PORT}`, description: 'Development server' }],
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
  res.status(500).json({ error: 'Internal Server Error', message: err.message });
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not Found', message: 'Route not found' });
});

if (require.main === module) {
  initDb().then(() => {
    initTables();
    startDispatchWorker(1000);

    app.listen(PORT, () => {
      console.log(`Tomato Live server running on port ${PORT}`);
      console.log(`API docs available at http://localhost:${PORT}/docs`);
    });
  }).catch(err => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
}

module.exports = app;

// Expose broadcastToOrder for internal use
global.broadcastToOrder = broadcastToOrder;