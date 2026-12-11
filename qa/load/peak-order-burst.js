import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * URQR Platform — Peak Order Burst & Daily Sales SLA Load Script (M2)
 * Manjunatha S (@Manjunatha-S) | QA Automation Lead
 *
 * Simulates:
 * - 100 concurrent virtual customer guests (menu scans + idempotent QR order bursts)
 * - 20 concurrent POS/Kitchen virtual staff (kitchen status mutations + daily-sales polling)
 *
 * Contract / Verification Spec:
 * - Measures p50, p95 (< 200ms for /api/v1/reports/daily-sales), p99
 * - 0% HTTP 5xx errors across all virtual users
 */

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8080';
const HOTEL_CODE = __ENV.PHASE3_HOTEL_CODE || 'a0000000-0000-0000-0000-000000000001';
const TABLE_CODE = __ENV.PHASE3_TABLE_CODE || 'T01';
const QR_TOKEN = __ENV.PHASE3_QR_TOKEN || '8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb';
const MENU_ITEM_ID = __ENV.PHASE3_ITEM_ID || 'BEVGRA0001';
const MANAGER_USERNAME = __ENV.MANAGER_USERNAME || 'pos_manager_1';
const MANAGER_PASSWORD = __ENV.MANAGER_PASSWORD || __ENV.TEST_PASSWORD || '';
const REPORT_DATE = __ENV.REPORT_DATE || new Date().toISOString().slice(0, 10);
const ENABLE_ORDER_POSTS = __ENV.ENABLE_ORDER_POSTS !== 'false';

const http5xxRate = new Rate('http_5xx_errors');
const dailySalesDuration = new Trend('daily_sales_duration', true);
const customerMenuDuration = new Trend('customer_menu_duration', true);
const customerOrderDuration = new Trend('customer_order_duration', true);

export const options = {
  scenarios: {
    customer_qr_100vu: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '10s', target: Number(__ENV.CUSTOMER_VUS || 100) },
        { duration: '20s', target: Number(__ENV.CUSTOMER_VUS || 100) },
        { duration: '5s', target: 0 },
      ],
      exec: 'customerMenuAndOrderBurst',
    },
    pos_kitchen_20vu: {
      executor: 'constant-vus',
      vus: Number(__ENV.POS_VUS || 20),
      duration: __ENV.POS_DURATION || '30s',
      exec: 'posKitchenAndDailySales',
    },
  },

  summaryTrendStats: ['avg', 'min', 'med', 'p(50)', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    http_5xx_errors: ['rate==0'],
    daily_sales_duration: ['p(95)<200'],
    http_req_duration: ['p(95)<500', 'p(99)<1000'],
  },
};

export function setup() {
  if (!MANAGER_PASSWORD) {
    return { managerToken: '' };
  }
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: MANAGER_USERNAME, password: MANAGER_PASSWORD }),
    { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } },
  );
  let token = '';
  try {
    token = res.json('accessToken') || '';
  } catch (_) {
    token = '';
  }
  return { managerToken: token };
}

export function customerMenuAndOrderBurst() {
  group('100-VU Customer Menu Scan + Order Burst', () => {
    const menuRes = http.get(
      `${BASE_URL}/api/v1/public/h/${HOTEL_CODE}/t/${TABLE_CODE}/menu?qr_token=${encodeURIComponent(QR_TOKEN)}`,
      {
        tags: { endpoint: 'customer_menu' },
        headers: { Accept: 'application/json' },
      },
    );
    http5xxRate.add(menuRes.status >= 500);
    customerMenuDuration.add(menuRes.timings.duration);

    check(menuRes, {
      'Customer menu status 200': (r) => r.status === 200,
    });

    if (ENABLE_ORDER_POSTS && __ITER % 5 === 0) {
      const idempotencyKey = `peak-qr-${__VU}-${__ITER}-${Date.now()}`;
      const orderRes = http.post(
        `${BASE_URL}/api/v1/public/h/${HOTEL_CODE}/t/${TABLE_CODE}/orders?qr_token=${encodeURIComponent(QR_TOKEN)}`,
        JSON.stringify({ items: [{ menuItemId: MENU_ITEM_ID, quantity: 1 }] }),
        {
          tags: { endpoint: 'customer_order' },
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
        },
      );
      http5xxRate.add(orderRes.status >= 500);
      customerOrderDuration.add(orderRes.timings.duration);

      check(orderRes, {
        'Customer order non-5xx (201 or 429 rate-limited)': (r) => r.status === 201 || r.status === 429,
      });
    }
  });

  sleep(0.2);
}

export function posKitchenAndDailySales(data) {
  if (!data || !data.managerToken) {
    sleep(0.5);
    return;
  }

  const authHeaders = {
    Authorization: `Bearer ${data.managerToken}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  group('20-VU POS/Kitchen Mutations + Daily Sales SLA', () => {
    const kitchenRes = http.get(`${BASE_URL}/api/v1/kitchen/orders`, {
      tags: { endpoint: 'kitchen_orders' },
      headers: authHeaders,
    });
    http5xxRate.add(kitchenRes.status >= 500);
    check(kitchenRes, {
      'Kitchen orders 200': (r) => r.status === 200,
    });

    const salesRes = http.get(`${BASE_URL}/api/v1/reports/daily-sales?date=${REPORT_DATE}`, {
      tags: { endpoint: 'daily_sales' },
      headers: authHeaders,
    });
    http5xxRate.add(salesRes.status >= 500);
    dailySalesDuration.add(salesRes.timings.duration);
    check(salesRes, {
      'Daily sales 200': (r) => r.status === 200,
    });
  });

  sleep(0.3);
}
