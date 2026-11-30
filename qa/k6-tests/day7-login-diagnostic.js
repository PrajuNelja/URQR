import http from 'k6/http';
import { check } from 'k6';

export default function () {
    const response = http.post(
        `${__ENV.BASE_URL}/api/v1/auth/login`,
        JSON.stringify({
            username: __ENV.TEST_USERNAME,
            password: __ENV.TEST_PASSWORD
        }),
        {
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json'
            }
        }
    );

    let data;
    try {
        data = response.json();
    } catch (_) {
        data = {};
    }

    console.log(`LOGIN HTTP STATUS: ${response.status}`);
    console.log(`ACCESS TOKEN RECEIVED: ${Boolean(data.accessToken)}`);
    console.log(`TOKEN TYPE: ${data.tokenType || 'missing'}`);

    check(response, {
        'Login returns 200': (r) => r.status === 200,
        'Access token received': () => Boolean(data.accessToken),
        'Bearer token type': () => data.tokenType === 'Bearer'
    });
}
