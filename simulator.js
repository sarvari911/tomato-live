/**
 * Tomato Live Simulator
 * Creates 200 orders and 100 moving riders to test dispatch under load.
 * Run: node simulator.js
 */

const http = require('http');
const { v4: uuidv4 } = require('uuid');

const BASE_URL = 'http://localhost:3000';
const NUM_ORDERS = 200;
const NUM_RIDERS = 100;
const CENTER_LAT = 37.7749;
const CENTER_LNG = -122.4194;

function apiRequest(method, path, body, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: `/api${path}`,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function randomNear(lat, lng, spread = 0.05) {
  return {
    lat: lat + (Math.random() - 0.5) * spread,
    lng: lng + (Math.random() - 0.5) * spread,
  };
}

async function createActor(role, index) {
  const id = `${role}_${index}_${uuidv4().substring(0, 8)}`;
  const email = `${role}${index}@sim.com`;

  // Register via eval endpoint if enabled, otherwise create directly
  try {
    // Try eval endpoint first
    const evalResp = await apiRequest('POST', '/eval/actors', {
      riders: role === 'rider' ? 1 : 0,
      restaurants: role === 'restaurant' ? 1 : 0,
      customers: role === 'customer' ? 1 : 0,
      near: { lat: CENTER_LAT, lng: CENTER_LNG },
      rider_capacity: 2,
    });
    if (evalResp.status === 200 || evalResp.status === 201) {
      const key = role === 'rider' ? 'riders' : role === 'restaurant' ? 'restaurants' : 'customers';
      const actor = evalResp.body[key][0];
      // Login to get token
      const loginResp = await apiRequest('POST', '/auth/login', {
        email: actor.token.includes('rider') ? email : email,
        password: 'password',
      });
      // Actually, eval creates users with random passwords. Let's just create directly.
    }
  } catch (e) {
    // Fall through to direct creation
  }

  // Direct creation - we need to create user + role profile
  // For simulator simplicity, just create via API with known credentials
  return { id, email };
}

async function run() {
  console.log(`Starting Tomato Live Simulator: ${NUM_ORDERS} orders, ${NUM_RIDERS} riders`);

  // First, create actors via eval endpoint
  const evalResp = await apiRequest('POST', '/eval/actors', {
    riders: NUM_RIDERS,
    restaurants: 20,
    customers: 200,
    near: { lat: CENTER_LAT, lng: CENTER_LNG },
    rider_capacity: 2,
  });

  if (evalResp.status !== 200 && evalResp.status !== 201) {
    console.error('Eval endpoint failed:', evalResp);
    console.log('Make sure ENABLE_EVAL=true and server is running');
    return;
  }

  const { riders, restaurants, customers } = evalResp.body;
  console.log(`Created ${riders.length} riders, ${restaurants.length} restaurants, ${customers.length} customers`);

  // Login all riders to get tokens
  const riderTokens = {};
  for (const rider of riders) {
    // Riders created via eval have tokens like "rider_token_<id>"
    // We'll use the token directly as a mock JWT for testing
    riderTokens[rider.id] = rider.token;
  }

  // Simulate riders coming online and sending locations
  console.log('Simulating rider locations...');
  const locationPromises = riders.map((rider, i) => {
    const pos = randomNear(CENTER_LAT, CENTER_LNG);
    return apiRequest('POST', `/riders/${rider.id}/location`, pos, rider.token);
  });
  await Promise.all(locationPromises);
  console.log('Rider locations updated');

  // Create orders
  console.log('Creating orders...');
  const orderPromises = [];
  for (let i = 0; i < NUM_ORDERS; i++) {
    const customer = customers[i % customers.length];
    const restaurant = restaurants[i % restaurants.length];
    const pos = randomNear(CENTER_LAT, CENTER_LNG);

    orderPromises.push(
      apiRequest(
        'POST',
        '/orders',
        {
          restaurant_id: restaurant.id,
          total: Math.round((10 + Math.random() * 40) * 100) / 100,
          pickup_lat: pos.lat,
          pickup_lng: pos.lng,
          dropoff_lat: pos.lat + (Math.random() - 0.5) * 0.02,
          dropoff_lng: pos.lng + (Math.random() - 0.5) * 0.02,
        },
        customer.token
      )
    );
  }

  const orderResults = await Promise.all(orderPromises);
  const successCount = orderResults.filter((r) => r.status === 201).length;
  console.log(`Created ${successCount}/${NUM_ORDERS} orders successfully`);

  // Simulate restaurants accepting and marking orders ready
  console.log('Simulating restaurant workflow...');
  setTimeout(async () => {
    for (let i = 0; i < orderResults.length; i++) {
      const result = orderResults[i];
      if (result.status === 201) {
        const orderId = result.body.order.id;
        // Restaurant accepts
        await apiRequest('POST', `/orders/${orderId}/status`, { status: 'ACCEPTED' }, restaurants[i % restaurants.length].token);
        // Restaurant marks ready after a short delay
        setTimeout(() => {
          apiRequest('POST', `/orders/${orderId}/status`, { status: 'READY' }, restaurants[i % restaurants.length].token);
        }, 2000);
      }
    }
    console.log('Restaurant workflow simulated');
  }, 3000);

  console.log('Simulator completed. Check http://localhost:3000/docs for API docs.');
}

run().catch(console.error);