import { expect, test } from "@playwright/test";

// Health routes for the outside up-time checker. Plain HTTP: one project is enough.
test.skip(({ isMobile }) => isMobile, "runs once");

test("health returns ok when the database answers", async ({ request }) => {
  const res = await request.get("/api/health", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers()["cache-control"]).toContain("no-store");
});

test("health/tutor answers 200 or 503 with no details", async ({ request }) => {
  const res = await request.get("/api/health/tutor", { maxRedirects: 0 });
  expect([200, 503]).toContain(res.status());
  expect(Object.keys(await res.json())).toEqual(["ok"]);
  expect(res.headers()["cache-control"]).toContain("no-store");
});

test("health works signed out", async ({ playwright, baseURL }) => {
  const fresh = await playwright.request.newContext({ baseURL });
  try {
    for (const path of ["/api/health", "/api/health/tutor"]) {
      const res = await fresh.get(path, { maxRedirects: 0 });
      expect(res.status(), path).not.toBe(307);
      expect(res.status(), path).not.toBe(404);
    }
  } finally {
    await fresh.dispose();
  }
});
