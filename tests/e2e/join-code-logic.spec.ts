import { expect, test } from "@playwright/test";
import { formatJoinCode, isValidJoinCode, normalizeJoinCode } from "../../src/lib/join-code";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

test("normalizeJoinCode keeps letters and digits, uppercased", () => {
  expect(normalizeJoinCode(" abcd-efgh ")).toBe("ABCDEFGH");
  expect(normalizeJoinCode("a b c d e f g h")).toBe("ABCDEFGH");
  expect(normalizeJoinCode("")).toBe("");
});

test("isValidJoinCode accepts 8 characters from the join-code alphabet only", () => {
  expect(isValidJoinCode("ABCDEFGH")).toBe(true);
  expect(isValidJoinCode("K2M3N4P5")).toBe(true);
  expect(isValidJoinCode("ABCDEFG")).toBe(false);
  expect(isValidJoinCode("ABCDEFG0")).toBe(false);
  expect(isValidJoinCode("ABCDEFGI")).toBe(false);
  expect(isValidJoinCode("ABCDEFGHJ")).toBe(false);
});

test("formatJoinCode groups the code in two halves", () => {
  expect(formatJoinCode("ABCDEFGH")).toBe("ABCD-EFGH");
});
