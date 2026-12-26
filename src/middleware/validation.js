const { z } = require('zod');

function validate(schema) {
  return (req, res, next) => {
    try {
      schema.parse(req.body);
      next();
    } catch (err) {
      const errors = err.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      return res.status(400).json({ error: 'Validation failed', message: 'Invalid request body', errors });
    }
  };
}

const orderCreateSchema = z.object({
  restaurant_id: z.string().min(1, 'Restaurant ID is required'),
  total: z.number().positive('Total must be positive'),
  pickup_lat: z.number().min(-90).max(90),
  pickup_lng: z.number().min(-180).max(180),
  dropoff_lat: z.number().min(-90).max(90),
  dropoff_lng: z.number().min(-180).max(180),
});

const orderStatusSchema = z.object({
  status: z.enum(['PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED']),
});

const riderLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const paymentWebhookSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    order_id: z.string().min(1),
    amount: z.number().positive(),
  }),
});

const supportAskSchema = z.object({
  question: z.string().min(1, 'Question is required'),
  order_id: z.string().optional(),
});

module.exports = {
  validate,
  orderCreateSchema,
  orderStatusSchema,
  riderLocationSchema,
  paymentWebhookSchema,
  supportAskSchema,
};