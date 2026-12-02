import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const USERNAME = __ENV.TEST_USERNAME || '';
const PASSWORD = __ENV.TEST_PASSWORD || '';
const ENABLE_WRITES = __ENV.ENABLE_MENU_WRITES === 'true';

const readAfterWrite = new Trend('catalog_read_after_write_ms');

const scenarios = {
  catalog_polling: {
    executor: 'constant-vus',
    exec: 'catalog_polling',
    vus: Number(__ENV.CATALOG_POLL_VUS || 5),
    duration: __ENV.DURATION || '30s',
  },
};

if (ENABLE_WRITES) {
  scenarios.menu_writes = {
    executor: 'constant-vus',
    exec: 'menu_writes',
    vus: Number(__ENV.MENU_WRITE_VUS || 1),
    duration: __ENV.DURATION || '30s',
  };
}

export const options = {
  scenarios,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(95)', 'p(99)'],
  thresholds: {
    'http_req_duration{endpoint:catalog_poll}': ['p(95)<200'],
    'http_req_duration{endpoint:catalog_read_after_write}': ['p(95)<200'],
    catalog_read_after_write_ms: ['p(95)<200'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  if (!USERNAME || !PASSWORD) {
    throw new Error('Set TEST_USERNAME and TEST_PASSWORD before running.');
  }

  const login = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    {
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      tags: { endpoint: 'auth_login' },
    }
  );

  check(login, {
    'Manager login returns 200': (r) => r.status === 200,
  });

  if (login.status !== 200) {
    throw new Error(`Manager login failed: HTTP ${login.status}`);
  }

  const token = login.json('accessToken');

  if (!token) {
    throw new Error('Login response did not contain accessToken.');
  }

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const categoryResponse = http.get(
    `${BASE_URL}/api/v1/menu/categories?activeOnly=true`,
    { headers, tags: { endpoint: 'category_discovery' } }
  );

  if (categoryResponse.status !== 200) {
    throw new Error(
      `Category discovery failed: HTTP ${categoryResponse.status}`
    );
  }

  const categories = categoryResponse.json();

  if (!Array.isArray(categories) || categories.length === 0 || !categories[0].id) {
    throw new Error('No active category with an ID was returned.');
  }

  return {
    headers,
    categoryId: categories[0].id,
  };
}

export function catalog_polling(data) {
  const response = http.get(
    `${BASE_URL}/api/v1/menu/items`,
    {
      headers: data.headers,
      tags: { endpoint: 'catalog_poll' },
    }
  );

  check(response, {
    'Concurrent catalog polling returns 200': (r) => r.status === 200,
    'Catalog response is an array': (r) => Array.isArray(r.json()),
  });

  sleep(0.25);
}

export function menu_writes(data) {
  if (!ENABLE_WRITES) {
    return;
  }

  const uniqueName = `K6-MENU-${Date.now()}-${__VU}-${__ITER}`;

  // 1. Create a temporary menu item.
  const createResponse = http.post(
    `${BASE_URL}/api/v1/menu/items`,
    JSON.stringify({
      categoryId: data.categoryId,
      name: uniqueName,
      price: '49.00',
      discountPercent: '0.00',
      cgstRate: '0.00',
      sgstRate: '0.00',
      vatRate: '0.00',
    }),
    {
      headers: data.headers,
      tags: { endpoint: 'menu_create' },
    }
  );

  const createPassed = check(createResponse, {
    'Menu item creation returns 200 or 201': (r) =>
      r.status === 200 || r.status === 201,
  });

  if (!createPassed) {
    return;
  }

  const itemId = createResponse.json('id');

  if (!itemId) {
    return;
  }

  // 2. Read the catalog immediately after creation.
  let readStarted = Date.now();

  const afterCreate = http.get(
    `${BASE_URL}/api/v1/menu/items`,
    {
      headers: data.headers,
      tags: { endpoint: 'catalog_read_after_write' },
    }
  );

  readAfterWrite.add(Date.now() - readStarted);

  check(afterCreate, {
    'Catalog read after create returns 200': (r) => r.status === 200,
    'New item appears after create': (r) =>
      Array.isArray(r.json()) &&
      r.json().some((item) => item.id === itemId),
  });

  // 3. Update the item's price.
  const updateResponse = http.patch(
    `${BASE_URL}/api/v1/menu/items/${itemId}`,
    JSON.stringify({
      categoryId: data.categoryId,
      name: uniqueName,
      price: '50.00',
      discountPercent: '0.00',
      cgstRate: '0.00',
      sgstRate: '0.00',
      vatRate: '0.00',
    }),
    {
      headers: data.headers,
      tags: { endpoint: 'menu_update' },
    }
  );

  const updatePassed = check(updateResponse, {
    'Menu item update returns 200': (r) => r.status === 200,
  });

  if (updatePassed) {
    // 4. Verify updated data through the cached catalog endpoint.
    readStarted = Date.now();

    const afterUpdate = http.get(
      `${BASE_URL}/api/v1/menu/items`,
      {
        headers: data.headers,
        tags: { endpoint: 'catalog_read_after_write' },
      }
    );

    readAfterWrite.add(Date.now() - readStarted);

    check(afterUpdate, {
      'Catalog read after update returns 200': (r) => r.status === 200,
      'Updated item price appears after cache eviction': (r) => {
        if (!Array.isArray(r.json())) return false;

        const item = r.json().find((entry) => entry.id === itemId);
        return item !== undefined && Number(item.price) === 50;
      },
    });
  }

  // 5. Clean up temporary test item.
  const deleteResponse = http.del(
    `${BASE_URL}/api/v1/menu/items/${itemId}`,
    null,
    {
      headers: data.headers,
      tags: { endpoint: 'menu_cleanup' },
    }
  );

  check(deleteResponse, {
    'Temporary menu item cleanup returns 204': (r) => r.status === 204,
  });

  sleep(0.25);
}

export function handleSummary(data) {
  return {
    'qa/evidence/menu-crud-k6-summary.json': JSON.stringify(data, null, 2),
  };
}




