import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate } from 'k6/metrics';

/**
 * URQR Platform — Phase 3 Customer Mobile QR Ordering
 * Manjunatha S (@Manjunatha-S) | Playwright E2E, Lighthouse & Prod Gate Lead
 *
 * Scope:
 * - Concurrent Table QR Menu Scans: GET /api/v1/public/h/{hotelCode}/t/{tableCode}/menu
 * - Order Submission Burst + Idempotency-Key Replay: POST /api/v1/public/h/{hotelCode}/t/{tableCode}/orders
 * - Technical Standard: p95 < 300ms, 0% HTTP 5xx errors
 *
 * Mobile Lighthouse Command Checklist (:4174 Preview, Incognito, Targets: Perf >=90, A11y 100, BP >=95):
 *   1. npx lighthouse http://localhost:4174/h/a0000000-0000-0000-0000-000000000001/t/T01 --form-factor=mobile --screenEmulation.mobile=true --screenEmulation.width=360 --screenEmulation.height=800 --chrome-flags="--headless=new --incognito" --output=json --output-path=./qa/evidence/lh-phase3-menu-mobile.json
 *   2. npx lighthouse "http://localhost:4174/order/ord-phase3-001?token=trk-phase3-token-001" --form-factor=mobile --screenEmulation.mobile=true --screenEmulation.width=360 --screenEmulation.height=800 --chrome-flags="--headless=new --incognito" --output=json --output-path=./qa/evidence/lh-phase3-tracker-mobile.json
 *   3. npx lighthouse http://localhost:4174/invalid-qr --form-factor=mobile --screenEmulation.mobile=true --screenEmulation.width=360 --screenEmulation.height=800 --chrome-flags="--headless=new --incognito" --output=json --output-path=./qa/evidence/lh-phase3-invalid-mobile.json
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const HOTEL_CODE = __ENV.PHASE3_HOTEL_CODE || 'a0000000-0000-0000-0000-000000000001';
const TABLE_CODE = __ENV.PHASE3_TABLE_CODE || 'T01';
const MENU_ITEM_ID = __ENV.PHASE3_ITEM_ID || 'BEVGRA0001';
const ENABLE_ORDER_BURST = __ENV.ENABLE_ORDER_BURST === 'true';

const http5xxRate = new Rate('http_5xx_errors');

export const options = {
  scenarios: {
    qr_menu_scans: {
      executor: 'ramping-vus',
      startVUs: 2,
      stages: [
        { duration: '10s', target: __ENV.SCAN_VUS ? parseInt(__ENV.SCAN_VUS, 10) : 15 },
        { duration: '20s', target: __ENV.SCAN_VUS ? parseInt(__ENV.SCAN_VUS, 10) : 15 },
        { duration: '5s', target: 0 },
      ],
      exec: 'scanQrMenu',
    },
    ...(ENABLE_ORDER_BURST
      ? {
          qr_order_bursts: {
            executor: 'constant-vus',
            vus: __ENV.ORDER_VUS ? parseInt(__ENV.ORDER_VUS, 10) : 5,
            duration: __ENV.ORDER_DURATION || '15s',
            exec: 'submitQrOrder',
          },
        }
      : {}),
  },

  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(95)', 'p(99)'],
  thresholds: {
    http_req_duration: ['p(95)<300', 'p(99)<600'],
    'http_req_duration{endpoint:public_menu}': ['p(95)<300'],
    'http_req_duration{endpoint:public_order}': ['p(95)<300'],
    http_5xx_errors: ['rate==0'],
    http_req_failed: ['rate<0.01'],
  },
};

export function scanQrMenu() {
  group('Public Table QR Menu Scan', () => {
    const res = http.get(
      `${BASE_URL}/api/v1/public/h/${HOTEL_CODE}/t/${TABLE_CODE}/menu`,
      {
        tags: { endpoint: 'public_menu' },
        headers: { Accept: 'application/json' },
      },
    );

    http5xxRate.add(res.status >= 500);

    check(res, {
      'Public menu returns 200': (r) => r.status === 200,
      'Public menu payload includes items': (r) => {
        try {
          const body = JSON.parse(r.body);
          return Array.isArray(body.items);
        } catch (_) {
          return false;
        }
      },
    });
  });

  sleep(0.5);
}

export function submitQrOrder() {
  group('Public Table QR Order Burst + Idempotency', () => {
    const idempotencyKey = `k6-qr-${__VU}-${__ITER}-${Date.now()}`;
    const payload = JSON.stringify({
      items: [{ menuItemId: MENU_ITEM_ID, quantity: 1 }],
    });
    const params = {
      tags: { endpoint: 'public_order' },
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
    };

    const res = http.post(
      `${BASE_URL}/api/v1/public/h/${HOTEL_CODE}/t/${TABLE_CODE}/orders`,
      payload,
      params,
    );
    http5xxRate.add(res.status >= 500);

    check(res, {
      'Order submit returns 201': (r) => r.status === 201,
    });

    // Replay with the same Idempotency-Key to verify safe double-tap handling
    const replayRes = http.post(
      `${BASE_URL}/api/v1/public/h/${HOTEL_CODE}/t/${TABLE_CODE}/orders`,
      payload,
      params,
    );
    http5xxRate.add(replayRes.status >= 500);

    check(replayRes, {
      'Idempotent replay returns 200 or 201': (r) => r.status === 200 || r.status === 201,
      'Idempotent replay returns identical orderId': (r) => {
        try {
          return JSON.parse(r.body).orderId === JSON.parse(res.body).orderId;
        } catch (_) {
          return false;
        }
      },
    });
  });

  sleep(0.5);
}
