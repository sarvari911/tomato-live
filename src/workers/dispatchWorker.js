const { processReadyOrders } = require('../services/dispatch');
const { getOfflineRiders } = require('../services/location');

let intervalId = null;

function start(intervalMs = 1000) {
  if (intervalId) return;
  intervalId = setInterval(() => {
    try {
      processReadyOrders();
      getOfflineRiders();
    } catch (err) {
      console.error('Dispatch worker error:', err.message);
    }
  }, intervalMs);
  console.log(`Dispatch worker started (interval: ${intervalMs}ms)`);
}

function stop() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

module.exports = { start, stop };