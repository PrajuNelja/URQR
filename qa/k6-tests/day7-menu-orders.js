import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const USERNAME = __ENV.TEST_USERNAME || '';
const PASSWORD = __ENV.TEST_PASSWORD || '';

if (!USERNAME || !PASSWORD) {
  throw new Error('TEST_USERNAME and TEST_PASSWORD are required');
}

export const options = {
  scenarios: {
    menu_orders_baseline: {
      executor: 'shared-iterations',
      vus: 5,
      iterations: 20,
      maxDuration: '60s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:menu_items}': ['p(95)<200'],
    'http_req_duration{endpoint:orders_create}': ['p(95)<200'],
  },
};

export default function () {
  // 1. Authenticate
  const login = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      tags: { endpoint: 'login' },
    }
  );

  const loginOK = check(login, {
    'Login returns 200': (r) => r.status === 200,
  });

  if (!loginOK) return;

  let body;
  try {
    body = login.json();
  } catch (_) {
    return;
  }

  const token = body.accessToken;
  if (!token) return;

  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // 2. Get live menu items
  const menu = http.get(`${BASE_URL}/api/v1/menu/items`, {
    headers,
    tags: { endpoint: 'menu_items' },
  });

  const menuOK = check(menu, {
    'Menu items returns 200': (r) => r.status === 200,
    'Menu items returns a list': (r) => {
      try {
        return Array.isArray(r.json());
      } catch (_) {
        return false;
      }
    },
  });

  if (!menuOK) return;

  const items = menu.json();
  if (!items.length || !items[0].id) return;

  // 3. Submit one live test order
  const order = http.post(
    `${BASE_URL}/api/v1/orders`,
    JSON.stringify({
      items: [{ menuItemId: items[0].id, quantity: 1 }],
    }),
    {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'Idempotency-Key': `day7-${__VU}-${__ITER}-${Date.now()}`,
      },
      tags: { endpoint: 'orders_create' },
    }
  );

  check(order, {
    'Order submission returns 201': (r) => r.status === 201,
  });

  sleep(0.5);
}

export function handleSummary(data) {
  return {
    'qa/evidence/day7-menu-orders-summary.json':
      JSON.stringify(data, null, 2),
  };
}
