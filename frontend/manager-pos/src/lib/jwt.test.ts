// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { decodeJWT } from "./jwt";

describe("Vennela Day 3/4: JWT RS256 Parser (decodeJWT)", () => {
  it("successfully decodes a valid RS256 JWT payload (live backend claims)", () => {
    // Real backend claims: sub=username, uid=staffId, hotel_id=tenantId, roles=string[], token_type=access
    // Payload: {"sub":"pos_manager_1","uid":"MGRGRA01","hotel_id":"a0000000-0000-0000-0000-000000000001","roles":["MANAGER"],"token_type":"access","exp":1796026205,"iat":1796025305}
    const sampleToken =
      "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJwb3NfbWFuYWdlcl8xIiwidWlkIjoiTUdSR1JBMDEiLCJob3RlbF9pZCI6ImEwMDAwMDAwLTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMSIsInJvbGVzIjpbIk1BTkFHRVIiXSwiaXNzIjoidXJxci1zZXJ2ZXIiLCJleHAiOjE3OTYwMjYyMDUsInRva2VuX3R5cGUiOiJhY2Nlc3MiLCJpYXQiOjE3OTYwMjUzMDUsImp0aSI6IjA2YTBhODM2LTk1YWUtNDI2Zi1iYjBlLTQ2YzU2MzAzMmM4YSJ9.signature";

    const payload = decodeJWT(sampleToken);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe("pos_manager_1");        // username
    expect(payload?.uid).toBe("MGRGRA01");              // staffId
    expect(payload?.hotel_id).toBe("a0000000-0000-0000-0000-000000000001"); // tenantId
    expect(payload?.roles).toEqual(["MANAGER"]);        // role array
    expect(payload?.token_type).toBe("access");
    expect(payload?.exp).toBe(1796026205);
    expect(payload?.iat).toBe(1796025305);
  });

  it("handles base64url characters (- and _) correctly", () => {
    // Payload: {"sub":"user-test_01","uid":"UID-01","hotel_id":"hotel-test_99","roles":["MANAGER"],"exp":9999999}
    const b64 = btoa(JSON.stringify({
      sub: "user-test_01",
      uid: "UID-01",
      hotel_id: "hotel-test_99",
      roles: ["MANAGER"],
      exp: 9999999,
    })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
    const tokenWithUrlSafeChars = `header.${b64}.sig`;

    const payload = decodeJWT(tokenWithUrlSafeChars);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe("user-test_01");
    expect(payload?.hotel_id).toBe("hotel-test_99");
    expect(payload?.roles).toEqual(["MANAGER"]);
  });

  it("returns null safely on invalid or malformed token", () => {
    expect(decodeJWT("invalid-token")).toBeNull();
    expect(decodeJWT("")).toBeNull();
    expect(decodeJWT("header.invalid-base64.signature")).toBeNull();
  });
});
