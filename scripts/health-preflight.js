const BASE_URL = (process.env.BACKEND_BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const endpoints = ['/actuator/health/liveness', '/actuator/health/readiness'];
const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 3000;

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function checkEndpoint(path) {
  const url = `${BASE_URL}${path}`;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'application/json' }
      });

      const body = await response.json();

      if (response.ok && body.status === 'UP') {
        console.log(`PASS: ${url} -> UP`);
        return true;
      }

      console.log(`Attempt ${attempt}: ${url} returned HTTP ${response.status}, status ${body.status}`);
    } catch (error) {
      console.log(`Attempt ${attempt}: ${url} failed: ${error.message}`);
    }

    if (attempt < MAX_ATTEMPTS) await delay(RETRY_DELAY_MS);
  }

  console.error(`FAIL: Health probe did not become UP: ${url}`);
  return false;
}

(async () => {
  console.log('\n========== URQR BACKEND PREFLIGHT ==========');

  for (const endpoint of endpoints) {
    if (!(await checkEndpoint(endpoint))) {
      console.error('\nPREFLIGHT FAILED. Test execution blocked.');
      process.exit(1);
    }
  }

  console.log('\nPREFLIGHT PASSED: Liveness and readiness are UP.');
})();
