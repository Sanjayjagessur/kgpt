import { expect, test } from "@playwright/test";
import { familyUrl, whatsappUrl } from "../../src/lib/whatsapp";

test.skip(({ isMobile }) => isMobile, "pure logic, runs once");

test("whatsappUrl encodes spaces, accents and the link", () => {
  const url = whatsappUrl("Mo progrè: https://x.test/family/a_b-c");
  expect(url.startsWith("https://wa.me/?text=")).toBe(true);
  expect(decodeURIComponent(url.slice("https://wa.me/?text=".length))).toBe("Mo progrè: https://x.test/family/a_b-c");
  expect(url).not.toContain(" ");
});

test("familyUrl joins without a double slash", () => {
  expect(familyUrl("https://x.test/", "tok")).toBe("https://x.test/family/tok");
  expect(familyUrl("https://x.test", "tok")).toBe("https://x.test/family/tok");
});
