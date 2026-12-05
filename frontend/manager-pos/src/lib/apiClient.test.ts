// src/lib/apiClient.test.ts
// @vitest-environment jsdom
import {
  AxiosHeaders,
  type AxiosAdapter,
  AxiosError,
  type AxiosResponse,
} from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./apiClient";
import axios from "axios";

describe("apiClient request tracing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds a unique UUID request ID to every outgoing request", async () => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
    });

    const requestIds: string[] = [];
    const correlationIds: string[] = [];
    const adapter: AxiosAdapter = async (config) => {
      requestIds.push(String(config.headers.get("X-Request-ID")));
      correlationIds.push(String(config.headers.get("X-Correlation-ID")));
      return {
        config,
        data: {},
        headers: new AxiosHeaders(),
        status: 200,
        statusText: "OK",
      };
    };

    await Promise.all([
      apiClient.get("/trace-test/one", { adapter }),
      apiClient.get("/trace-test/two", { adapter }),
    ]);

    expect(requestIds).toHaveLength(2);
    expect(new Set(requestIds).size).toBe(2);
    expect(correlationIds).toEqual(requestIds);
    expect(requestIds).toEqual([
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      ),
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      ),
    ]);
  });
});

describe("apiClient JWT Refresh Loop", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("intercepts 401, refreshes token, and retries the original request", async () => {
    // 1. Mock LocalStorage to simulate an existing expired session
    vi.stubGlobal("localStorage", {
      getItem: vi.fn((key) => {
        if (key === "access_token") return "old-expired-token";
        if (key === "refresh_token") return "old-refresh-token";
        if (key === "tenant_id") return "tenant-1";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    let requestCount = 0;
    const originalAdapter = apiClient.defaults.adapter;

    // 2. Setup custom adapter on apiClient
    apiClient.defaults.adapter = async (config) => {
      requestCount++;
      
      // First request fails with 401
      if (requestCount === 1) {
        throw new AxiosError(
          "Unauthorized",
          "401",
          config,
          {},
          { status: 401, data: {}, statusText: "Unauthorized", headers: {}, config }
        );
      }
      
      // Retried request succeeds
      return {
        data: { success: true },
        status: 200,
        statusText: "OK",
        headers: new AxiosHeaders(),
        config,
      };
    };

    // 3. Mock the raw axios.post (refresh call)
    const refreshSpy = vi.spyOn(axios, "post").mockResolvedValueOnce({
      data: { accessToken: "new-valid-token" },
    });

    // 4. Trigger the API call
    const response = await apiClient.get("/protected-route");

    // 5. Assertions
    expect(response.status).toBe(200);
    expect(response.data).toEqual({ success: true });
    
    expect(refreshSpy).toHaveBeenCalledWith(
      expect.stringContaining("/auth/refresh"),
      { refreshToken: "old-refresh-token" }
    );

    expect(localStorage.setItem).toHaveBeenCalledWith("access_token", "new-valid-token");
    expect(requestCount).toBe(2);
    
    apiClient.defaults.adapter = originalAdapter;
  });

  it("queues concurrent API requests during refresh and retries all with the new token without duplicate refresh calls", async () => {
    let storedAccessToken = "initial-expired-token";
    let storedRefreshToken = "valid-refresh-token";

    vi.stubGlobal("localStorage", {
      getItem: vi.fn((key) => {
        if (key === "access_token") return storedAccessToken;
        if (key === "refresh_token") return storedRefreshToken;
        if (key === "tenant_id") return "hotel-uuid-1";
        return null;
      }),
      setItem: vi.fn((key, val) => {
        if (key === "access_token") storedAccessToken = String(val);
        if (key === "refresh_token") storedRefreshToken = String(val);
      }),
      removeItem: vi.fn((key) => {
        if (key === "access_token") storedAccessToken = "";
        if (key === "refresh_token") storedRefreshToken = "";
      }),
    });

    const receivedTokens: string[] = [];
    let initialFailures = 0;
    const originalAdapter = apiClient.defaults.adapter;

    type RefreshTokenPayload = {
      accessToken?: string;
      refreshToken?: string;
    };
    const makeAxiosResponse = <T,>(data: T): AxiosResponse<T> => ({
      data,
      status: 200,
      statusText: "OK",
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
    });

    // Delay controller for axios.post refresh call
    let resolveRefreshPromise!: (val: AxiosResponse<RefreshTokenPayload>) => void;
    const refreshDeferred = new Promise<AxiosResponse<RefreshTokenPayload>>((resolve) => {
      resolveRefreshPromise = resolve;
    });

    const refreshSpy = vi.spyOn(axios, "post").mockImplementation(async (url) => {
      if (typeof url === "string" && url.includes("/auth/refresh")) {
        return refreshDeferred;
      }
      return makeAxiosResponse<RefreshTokenPayload>({});
    });

    apiClient.defaults.adapter = async (config) => {
      const authHeader = String(config.headers?.Authorization || config.headers?.get?.("Authorization") || "");
      receivedTokens.push(authHeader);

      // If initial expired token, fail with 401
      if (authHeader.includes("initial-expired-token")) {
        initialFailures++;
        throw new AxiosError(
          "Unauthorized",
          "401",
          config,
          {},
          { status: 401, data: { message: "Token expired" }, statusText: "Unauthorized", headers: {}, config }
        );
      }

      // If retried with new token, succeed
      return {
        data: { path: config.url, success: true },
        status: 200,
        statusText: "OK",
        headers: new AxiosHeaders(),
        config,
      };
    };

    // Fire 3 concurrent requests simultaneously
    const p1 = apiClient.get("/api/v1/orders/1");
    const p2 = apiClient.get("/api/v1/orders/2");
    const p3 = apiClient.get("/api/v1/orders/3");

    // Allow event loop to process initial failures and queue
    await new Promise((r) => setTimeout(r, 20));

    // Resolve the single refresh call
    resolveRefreshPromise(
      makeAxiosResponse({
        accessToken: "refreshed-jwt-token-999",
        refreshToken: "rotated-refresh-token-999",
      })
    );

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(200);
    expect(r1.data.success).toBe(true);
    expect(r2.data.success).toBe(true);
    expect(r3.data.success).toBe(true);
    expect(initialFailures).toBe(3);

    // Assert only 1 refresh call was made across all 3 concurrent requests
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(refreshSpy).toHaveBeenCalledWith(
      expect.stringContaining("/auth/refresh"),
      { refreshToken: "valid-refresh-token" }
    );

    // Retried requests must have used the new bearer token
    const retriedTokens = receivedTokens.filter((t) => t.includes("refreshed-jwt-token-999"));
    expect(retriedTokens.length).toBe(3);

    apiClient.defaults.adapter = originalAdapter;
  });

  it("rejects queued requests and clears tokens if the refresh token is expired or revoked", async () => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn((key) => {
        if (key === "access_token") return "expired-token";
        if (key === "refresh_token") return "expired-refresh-token";
        return null;
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    const originalAdapter = apiClient.defaults.adapter;

    apiClient.defaults.adapter = async (config) => {
      throw new AxiosError(
        "Unauthorized",
        "401",
        config,
        {},
        { status: 401, data: {}, statusText: "Unauthorized", headers: {}, config }
      );
    };

    // Refresh itself fails with 401 (refresh token expired)
    vi.spyOn(axios, "post").mockRejectedValueOnce(
      new AxiosError(
        "Unauthorized",
        "401",
        undefined,
        {},
        {
          status: 401,
          data: { message: "Invalid or expired refresh token" },
          statusText: "Unauthorized",
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
        }
      )
    );

    await expect(apiClient.get("/protected-endpoint")).rejects.toThrow();

    expect(localStorage.removeItem).toHaveBeenCalledWith("access_token");
    expect(localStorage.removeItem).toHaveBeenCalledWith("refresh_token");

    apiClient.defaults.adapter = originalAdapter;
  });
});