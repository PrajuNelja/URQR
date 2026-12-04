import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const ordersByPaymentMethod = new Counter('orders_by_payment_method');

/**
 * URQR Platform Ã¢â‚¬â€ Phase 1 Standalone Manager POS
 * Bharath | QA Automation & Hardware Lead
 * Baseline k6 Performance Test Script
 *
 * Scope: Health and Metadata GET Latency Verification
 * Technical Standard: 95th Percentile Response Time < 200ms, Error Rate < 1%
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const TEST_USERNAME = __ENV.TEST_USERNAME || '';
const TEST_PASSWORD = __ENV.TEST_PASSWORD || '';
const ENABLE_ORDER_SUBMISSION = __ENV.ENABLE_ORDER_SUBMISSION === 'true';
const REPORT_DATE = __ENV.REPORT_DATE || new Date().toISOString().slice(0, 10);

if (Boolean(TEST_USERNAME) !== Boolean(TEST_PASSWORD)) {
  throw new Error('Set both TEST_USERNAME and TEST_PASSWORD to run authenticated endpoint checks.');
}
if (__ENV.K6_LIVE_BACKEND === 'true' && !TEST_USERNAME) {
  throw new Error('Live backend mode requires TEST_USERNAME and TEST_PASSWORD.');
}

export const options = {
  scenarios: {
    baseline_smoke: {
      executor: 'constant-vus',
      vus: __ENV.VUS ? parseInt(__ENV.VUS, 10) : 5,
      duration: __ENV.DURATION || '10s',
    },
  },

  // Strict Phase 1 Performance Thresholds
  summaryTrendStats: ["avg", "min", "med", "max", "p(95)", "p(99)"],
  thresholds: {
    // Overall p95 response time must remain strictly under 200ms
    http_req_duration: ['p(95)<200', 'p(99)<400'],
    // HTTP failure rate must remain below 1%
    http_req_failed: ['rate<0.01'],
    // Tagged threshold for health endpoints (SLA: sub-100ms)
    'http_req_duration{type:health}': ['p(95)<100'],
    // Tagged threshold for metadata endpoints (SLA: sub-200ms)
    'http_req_duration{type:metadata}': ['p(95)<200'],
  },
};

export default function () {
  // 1. Backend Liveness & Readiness Probes (Health)
  group('Health Endpoints', function () {
    const livenessRes = http.get(`${BASE_URL}/actuator/health/liveness`, {
      tags: { type: 'health', endpoint: 'liveness' },
      headers: { Accept: 'application/json' },
    });

    check(livenessRes, {
      'Liveness returns 200': (r) => r.status === 200,
      'Liveness status is UP': (r) => {
        try {
          return JSON.parse(r.body).status === 'UP';
        } catch (_) {
          return false;
        }
      },
    });

    const readinessRes = http.get(`${BASE_URL}/actuator/health/readiness`, {
      tags: { type: 'health', endpoint: 'readiness' },
      headers: { Accept: 'application/json' },
    });

    check(readinessRes, {
      'Readiness returns 200': (r) => r.status === 200,
      'Readiness status is UP': (r) => {
        try {
          return JSON.parse(r.body).status === 'UP';
        } catch (_) {
          return false;
        }
      },
    });
  });

  // 2. Composite Actuator Health Endpoint (publicly permitted in SecurityConfig)
  group('Metadata Endpoints', function () {
    const healthRes = http.get(`${BASE_URL}/actuator/health`, {
      tags: { type: 'metadata', endpoint: 'health' },
      headers: { Accept: 'application/json' },
    });

    check(healthRes, {
      'Health returns 200': (r) => r.status === 200,
    });
  });

  if (TEST_USERNAME && TEST_PASSWORD) {
    group('Authenticated Business Endpoints', function () {
      const loginRes = http.post(
        `${BASE_URL}/api/v1/auth/login`,
        JSON.stringify({ username: TEST_USERNAME, password: TEST_PASSWORD }),
        {
          tags: { type: 'business', endpoint: 'auth_login', name: 'POST /api/v1/auth/login' },
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        }
      );

      let loginBody;
      try {
        loginBody = loginRes.json();
      } catch (_) {
        loginBody = null;
      }

      const hasAccessToken = loginBody && typeof loginBody.accessToken === 'string' && loginBody.accessToken.length > 0;
      check(loginRes, {
        'Login returns 200': (r) => r.status === 200,
        'Login returns a Bearer access token': () => hasAccessToken && loginBody.tokenType === 'Bearer',
      });

      if (!hasAccessToken) {
        return;
      }

      const authParams = {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${loginBody.accessToken}`,
        },
      };
      const menuRes = http.get(`${BASE_URL}/api/v1/menu/items`, {
        ...authParams,
        tags: { type: 'business', endpoint: 'menu_items', name: 'GET /api/v1/menu/items' },
      });

      let menuItems;
      try {
        menuItems = menuRes.json();
      } catch (_) {
        menuItems = null;
      }
      check(menuRes, {
        'Menu items returns 200': (r) => r.status === 200,
        'Menu items returns a list': () => Array.isArray(menuItems),
      });

      if (ENABLE_ORDER_SUBMISSION && Array.isArray(menuItems) && menuItems.length > 0) {
        const availableItem = menuItems.find((item) => item.available === true);

        if (availableItem) {
          const paymentMethods = ['CASH', 'UPI', 'CARD'];
          const method = paymentMethods[__ITER % paymentMethods.length];

          const orderRes = http.post(
            `${BASE_URL}/api/v1/orders`,
            JSON.stringify({
              items: [{ menuItemId: availableItem.id, quantity: 1 }],
              payments: [{
                method,
                amount: Number(availableItem.price),
              }],
            }),
            {
              ...authParams,
              tags: {
                type: 'business',
                endpoint: 'orders_create',
                payment_method: method,
              },
              headers: {
                ...authParams.headers,
                'Content-Type': 'application/json',
                'Idempotency-Key': `k6-${__VU}-${__ITER}-${Date.now()}`,
              },
            }
          );

          ordersByPaymentMethod.add(orderRes.status === 201 ? 1 : 0, { payment_method: method });

          check(orderRes, {
            [`Order submission (${method}) returns 201`]: (r) => r.status === 201,
          });
        }
      }

      const salesRes = http.get(
        `${BASE_URL}/api/v1/reports/daily-sales?date=${encodeURIComponent(REPORT_DATE)}`,
        {
          ...authParams,
          tags: { type: 'business', endpoint: 'daily_sales', name: 'GET /api/v1/reports/daily-sales' },
        }
      );
      check(salesRes, {
        'Daily sales report returns 200': (r) => r.status === 200,
      });
    });
  }

  sleep(0.5);
}

// Generate JSON and Rich HTML Executive Reports
export function handleSummary(data) {
  const metrics = data.metrics;
  const duration = metrics.http_req_duration?.values || {};
  const requests = metrics.http_reqs?.values || {};
  const failures = metrics.http_req_failed?.values || {};

  const p95 = duration["p(95)"];
  const p99 = duration["p(99)"];
  const avg = duration.avg;
  const totalRequests = requests.count || 0;
  const errorRate = (failures.rate || 0) * 100;

  const allChecks = [];

  function collectChecks(group) {
    (group.checks || []).forEach((check) => allChecks.push(check));
    (group.groups || []).forEach(collectChecks);
  }

  collectChecks(data.root_group);

  function successfulCheckCount(name) {
    return allChecks
      .filter((item) => item.name === name)
      .reduce((total, item) => total + item.passes, 0);
  }

  const payments = {
    CASH: successfulCheckCount('Order submission (CASH) returns 201'),
    UPI: successfulCheckCount('Order submission (UPI) returns 201'),
    CARD: successfulCheckCount('Order submission (CARD) returns 201'),
  };

  function checkStatus(name) {
    const found = allChecks.filter((item) => item.name === name);
    if (!found.length) return "NOT RUN";
    return found.every((item) => item.fails === 0) ? "PASSED" : "FAILED";
  }

  const endpointRows = [
    ["Liveness", "Liveness returns 200"],
    ["Readiness", "Readiness returns 200"],
    ["Actuator Health", "Health returns 200"],
    ["Staff Login", "Login returns 200"],
    ["Menu Items", "Menu items returns 200"],
    ["CASH Order", "Order submission (CASH) returns 201"],
    ["UPI Order", "Order submission (UPI) returns 201"],
    ["CARD Order", "Order submission (CARD) returns 201"],
    ["Daily Sales", "Daily sales report returns 200"],
  ];

  const endpointHtml = endpointRows.map(([label, checkName]) => {
    const status = checkStatus(checkName);
    const css = status === "PASSED" ? "pass" : status === "FAILED" ? "fail" : "skip";
    return `<tr><td>${label}</td><td><span class="${css}">${status}</span></td></tr>`;
  }).join("");

  const p95Pass = p95 !== undefined && p95 < 200;
  const p99Pass = p99 !== undefined && p99 < 400;
  const errorPass = errorRate < 1;
  const healthPass =
    (metrics["http_req_duration{type:health}"]?.values["p(95)"] ?? Infinity) < 100;
  const metadataPass =
    (metrics["http_req_duration{type:metadata}"]?.values["p(95)"] ?? Infinity) < 200;
  const checksPass = allChecks.every((item) => item.fails === 0);
  const overallPassed = p95Pass && p99Pass && errorPass &&
    healthPass && metadataPass && checksPass;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>URQR Mixed Payment k6 Report</title>
<style>
body{font-family:Segoe UI,Arial;background:#1e293b;color:#f8fafc;padding:30px}
.container{max-width:1000px;margin:auto}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:15px}
.card{background:#0f172a;padding:20px;border:1px solid #334155;border-radius:9px}
.value{font-size:25px;font-weight:bold;color:#38bdf8}
table{width:100%;border-collapse:collapse;margin-top:20px}
th,td{text-align:left;padding:12px;border-bottom:1px solid #475569}
.pass{color:#4ade80;font-weight:bold}.fail{color:#f87171;font-weight:bold}
.skip{color:#facc15;font-weight:bold}
.badge{font-size:20px;font-weight:bold;color:${overallPassed ? "#4ade80" : "#f87171"}}
</style>
</head>
<body><div class="container">
<h1>NELJA TECH | URQR PLATFORM</h1>
<h3>Phase 1 Mixed Payment k6 Performance Report</h3>
<p class="badge">${overallPassed ? "PASSED" : "FAILED"}</p>
<div class="grid">
<div class="card">p95 Latency<div class="value">${p95?.toFixed(2) ?? "N/A"} ms</div></div>
<div class="card">p99 Latency<div class="value">${p99?.toFixed(2) ?? "N/A"} ms</div></div>
<div class="card">Average Latency<div class="value">${avg?.toFixed(2) ?? "N/A"} ms</div></div>
<div class="card">Total Requests<div class="value">${totalRequests}</div></div>
<div class="card">HTTP Error Rate<div class="value">${errorRate.toFixed(2)}%</div></div>
</div>
<h2>Successful Payment Orders</h2>
<div class="grid">
<div class="card">CASH<div class="value">${payments.CASH}</div></div>
<div class="card">UPI<div class="value">${payments.UPI}</div></div>
<div class="card">CARD<div class="value">${payments.CARD}</div></div>
</div>
<h2>Actual Endpoint Check Results</h2>
<table><thead><tr><th>Endpoint</th><th>Result</th></tr></thead>
<tbody>${endpointHtml}</tbody></table>
<p>Thresholds: p95 &lt; 200 ms | p99 &lt; 400 ms | HTTP errors &lt; 1%</p>
<p>Test target: ${BASE_URL}</p>
</div></body></html>`;

  return {
    "qa/evidence/k6-summary.json": JSON.stringify(data, null, 2),
    "qa/evidence/k6-summary.html": html,
    "k6-results/summary.json": JSON.stringify(data, null, 2),
    "k6-results/summary.html": html,
  };
}



