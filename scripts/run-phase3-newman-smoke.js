#!/usr/bin/env node

/**
 * URQR Phase 3 Customer QR API - Standalone MOCK Newman Runner
 * Owner: Nayana
 * Uses the planned Phase 3 contract; does not verify live backend behavior.
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
const newman = require('newman');

const ROOT = path.join(__dirname, '..');
const PORT = 8093;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const COLLECTION = path.join(ROOT, 'qa', 'postman', 'URQR_Phase3_Customer_API_Collection.json');
const MATRIX = path.join(ROOT, 'qa', 'test-data', 'phase3_customer_qr_test_matrix.json');
const EVIDENCE = path.join(ROOT, 'qa', 'evidence');

fs.mkdirSync(EVIDENCE, { recursive: true });

if (!fs.existsSync(COLLECTION)) {
  console.error('[ERROR] Phase 3 Postman collection not found:', COLLECTION);
  process.exit(1);
}

if (!fs.existsSync(MATRIX)) {
  console.error('[ERROR] Phase 3 test matrix not found:', MATRIX);
  process.exit(1);
}

const matrix = JSON.parse(fs.readFileSync(MATRIX, 'utf8'));
const hotelFixtures = {
  [matrix.fixtures.hotelA.hotelCode]: matrix.fixtures.hotelA,
  [matrix.fixtures.hotelB.hotelCode]: matrix.fixtures.hotelB
};

const availableItem = matrix.fixtures.availableMenuItem;
const unavailableItem = matrix.fixtures.unavailableMenuItem;

const orders = new Map();
const idempotency = new Map();
let nextOrderNumber = 1;

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function menuFor(hotel) {
  return {
    hotelId: hotel.hotelId,
    hotelCode: hotel.hotelCode,
    tableCode: hotel.tableCode,
    items: [
      { ...availableItem },
      { ...unavailableItem }
    ]
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  const method = req.method.toUpperCase();
  const pathname = url.pathname;

  console.log(`[MOCK] ${method} ${pathname}`);

  // Deterministic mock-only rate-limit trigger.
  if (req.headers['x-mock-burst-test'] === 'true') {
    return send(res, 429, {
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Mock burst limit exceeded'
    }, { 'Retry-After': '2' });
  }

  // GET /api/v1/public/h/:hotelCode/t/:tableCode/menu
  const menuMatch = pathname.match(
    /^\/api\/v1\/public\/h\/([^/]+)\/t\/([^/]+)\/menu$/
  );

  if (method === 'GET' && menuMatch) {
    const [, hotelCode, tableCode] = menuMatch;
    const hotel = hotelFixtures[hotelCode];

    if (
      !hotel ||
      tableCode !== hotel.tableCode ||
      tableCode === matrix.fixtures.disabledTableCode
    ) {
      return send(res, 404, { error: 'QR_NOT_FOUND' });
    }

    return send(res, 200, menuFor(hotel));
  }

  // POST /api/v1/public/h/:hotelCode/t/:tableCode/orders
  const orderMatch = pathname.match(
    /^\/api\/v1\/public\/h\/([^/]+)\/t\/([^/]+)\/orders$/
  );

  if (method === 'POST' && orderMatch) {
    const [, hotelCode, tableCode] = orderMatch;
    const hotel = hotelFixtures[hotelCode];

    if (!hotel || tableCode !== hotel.tableCode) {
      return send(res, 404, { error: 'QR_NOT_FOUND' });
    }

    let body;
    try {
      body = await readBody(req);
    } catch {
      return send(res, 400, { error: 'INVALID_JSON' });
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return send(res, 400, { error: 'INVALID_ITEMS' });
    }

    for (const item of body.items) {
      if (
        !item ||
        typeof item.quantity !== 'number' ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        return send(res, 400, { error: 'INVALID_QUANTITY' });
      }

      if (item.menuItemId === unavailableItem.id) {
        return send(res, 409, { error: 'ITEM_UNAVAILABLE' });
      }

      if (item.menuItemId !== availableItem.id) {
        return send(res, 404, { error: 'MENU_ITEM_NOT_FOUND' });
      }
    }

    const key = req.headers['idempotency-key'];
    if (!key || !String(key).trim()) {
      return send(res, 400, { error: 'IDEMPOTENCY_KEY_REQUIRED' });
    }

    const scopedKey = `${hotelCode}:${tableCode}:${key}`;
    if (idempotency.has(scopedKey)) {
      return send(res, 201, idempotency.get(scopedKey));
    }

    const orderId = `MOCK-ORDER-${String(nextOrderNumber++).padStart(3, '0')}`;
    const trackingToken = `mock-track-${hotelCode.toLowerCase()}-${orderId.toLowerCase()}`;
    const totalQuantity = body.items.reduce((sum, item) => sum + item.quantity, 0);

    // The server derives the price from its own menu fixture.
    const response = {
      orderId,
      trackingToken,
      hotelId: hotel.hotelId,
      hotelCode,
      tableCode,
      status: 'RECEIVED',
      items: body.items.map(item => ({
        menuItemId: item.menuItemId,
        name: availableItem.name,
        quantity: item.quantity,
        unitPricePaise: availableItem.pricePaise,
        lineTotalPaise: availableItem.pricePaise * item.quantity
      })),
      totalPaise: availableItem.pricePaise * totalQuantity
    };

    orders.set(orderId, {
      ...response,
      trackingToken,
      hotelCode
    });
    idempotency.set(scopedKey, response);

    return send(res, 201, response);
  }

  // GET /api/v1/public/orders/:orderId?token=...
  const trackingMatch = pathname.match(
    /^\/api\/v1\/public\/orders\/([^/]+)$/
  );

  if (method === 'GET' && trackingMatch) {
    const orderId = trackingMatch[1];
    const token = url.searchParams.get('token');
    const order = orders.get(orderId);

    if (!token) {
      return send(res, 401, { error: 'TRACKING_TOKEN_REQUIRED' });
    }
    if (!order || token !== order.trackingToken) {
      return send(res, 403, { error: 'INVALID_TRACKING_TOKEN' });
    }

    return send(res, 200, {
      orderId: order.orderId,
      hotelId: order.hotelId,
      status: order.status,
      items: order.items,
      totalPaise: order.totalPaise
    });
  }

  // POST /api/v1/public/realtime/token
  if (method === 'POST' && pathname === '/api/v1/public/realtime/token') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return send(res, 400, { error: 'INVALID_JSON' });
    }

    const order = orders.get(body.orderId);
    if (!order || body.trackingToken !== order.trackingToken) {
      return send(res, 403, { error: 'INVALID_CUSTOMER_CREDENTIALS' });
    }

    return send(res, 200, {
      connectionToken: `mock-conn-${order.orderId}`,
      subscriptionToken: `mock-sub-${order.orderId}`,
      channel: `hotel:${order.hotelId}:order:${order.orderId}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString()
    });
  }

  return send(res, 404, { error: 'MOCK_ROUTE_NOT_FOUND', path: pathname });
});

function finish(exitCode) {
  server.close(() => {
    console.log('[MOCK-SERVER] Stopped cleanly.');
    process.exitCode = exitCode;
  });
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[MOCK-SERVER] Listening at ${BASE_URL}`);
  console.log('[NEWMAN] Mode: STANDALONE MOCK');
  console.log('[NEWMAN] Collection:', COLLECTION);

  newman.run({
    collection: COLLECTION,
    envVar: [{ key: 'baseUrl', value: BASE_URL }],
    reporters: ['cli', 'json', 'junit'],
    reporter: {
      json: {
        export: path.join(EVIDENCE, 'phase3-customer-newman-results.json')
      },
      junit: {
        export: path.join(EVIDENCE, 'phase3-customer-newman-results.xml')
      }
    },
    timeoutRequest: 5000
  }, (err, summary) => {
    if (err) console.error('[NEWMAN] Runner error:', err);

    const stats = summary && summary.run && summary.run.stats;
    const assertions = stats && stats.assertions
      ? stats.assertions
      : { total: 0, failed: 0 };
    const requests = stats && stats.requests
      ? stats.requests.total
      : 0;

    const failed = assertions.failed || 0;
    const total = assertions.total || 0;
    const exitCode = err || !summary || failed > 0 ? 1 : 0;

    console.log('\n========== PHASE 3 MOCK SUMMARY ==========');
    console.log(`Requests executed: ${requests}`);
    console.log(`Assertions: ${total}`);
    console.log(`Assertions failed: ${failed}`);
    console.log(`Exit code: ${exitCode}`);
    console.log('==========================================');
    console.log('[REPORTS] qa/evidence/phase3-customer-newman-results.json');
    console.log('[REPORTS] qa/evidence/phase3-customer-newman-results.xml');

    finish(exitCode);
  });
});
