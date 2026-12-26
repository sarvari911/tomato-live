function errorHandler(err, req, res, next) {
  console.error('Error:', err.message);
  console.error(err.stack);

  if (err.message && err.message.includes('Illegal transition')) {
    return res.status(409).json({
      error: 'Conflict',
      message: err.message,
    });
  }

  if (err.message && err.message.includes('already assigned')) {
    return res.status(409).json({
      error: 'Conflict',
      message: err.message,
    });
  }

  if (err.message && err.message.includes('not found')) {
    return res.status(404).json({
      error: 'Not Found',
      message: err.message,
    });
  }

  return res.status(500).json({
    error: 'Internal Server Error',
    message: 'An unexpected error occurred',
  });
}

module.exports = { errorHandler };