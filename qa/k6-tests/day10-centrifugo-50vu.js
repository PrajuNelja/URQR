import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8080';
const WS_URL = __ENV.CENTRIFUGO_WS_URL || 'ws://127.0.0.1:8000/connection/websocket';
const USERNAME = __ENV.TEST_USERNAME || __ENV.MANAGER_USERNAME;
const PASSWORD = __ENV.TEST_PASSWORD || __ENV.MANAGER_PASSWORD;

if (!USERNAME || !PASSWORD) {
  throw new Error('TEST_USERNAME and TEST_PASSWORD env vars are required (never hardcode credentials).');
}

const dailySalesTrend = new Trend('daily_sales_duration', true);
const realtimeTokenTrend = new Trend('realtime_token_duration', true);

function istBusinessDate() {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return istNow.toISOString().slice(0, 10);
}

export const options = {
  stages: [
    { duration: '10s', target: 50 },
    { duration: '20s', target: 50 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300'],
    daily_sales_duration: ['p(95)<250'],
    realtime_token_duration: ['p(95)<500'],
  },
};

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(loginRes, { 'setup login 200': (r) => r.status === 200 });
  const body = loginRes.json();
  return { accessToken: body?.accessToken || '' };
}

export default function (data) {
  const headers = {
    Authorization: `Bearer ${data.accessToken}`,
    'Content-Type': 'application/json',
  };

  const tokenRes = http.get(`${BASE_URL}/api/v1/realtime/token`, { headers });
  realtimeTokenTrend.add(tokenRes.timings.duration);
  check(tokenRes, { 'realtime token 200': (r) => r.status === 200 });

  const today = istBusinessDate();
  const salesRes = http.get(`${BASE_URL}/api/v1/reports/daily-sales?date=${today}`, { headers });
  dailySalesTrend.add(salesRes.timings.duration);
  check(salesRes, { 'daily-sales 200': (r) => r.status === 200 });

  const connToken = tokenRes.status === 200 ? (tokenRes.json()?.connectionToken ?? tokenRes.json()?.token) : null;
  if (connToken) {
    ws.connect(WS_URL, {}, (socket) => {
      socket.on('open', () => {
        socket.send(JSON.stringify({ id: 1, connect: { token: connToken } }));
      });
      socket.setTimeout(() => socket.close(), 300);
    });
  }

  sleep(0.5);
}

export function handleSummary(data) {
  const httpOk = data.metrics?.http_req_duration?.thresholds?.['p(95)<300']?.ok !== false;
  const salesOk = data.metrics?.daily_sales_duration?.thresholds?.['p(95)<250']?.ok !== false;
  const rtOk = data.metrics?.realtime_token_duration?.thresholds?.['p(95)<500']?.ok !== false;
  const failOk = data.metrics?.http_req_failed?.thresholds?.['rate<0.01']?.ok !== false;
  const status = httpOk && salesOk && rtOk && failOk ? 'PASS' : 'THRESHOLD_CROSSED';
  return {
    'qa/evidence/k6-summary.json': JSON.stringify({
      timestamp: new Date().toISOString(),
      status,
      metrics: data.metrics,
    }, null, 2),
  };
}
