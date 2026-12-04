import assert from "node:assert/strict";
import test from "node:test";
import { navbarStatus } from "../src/features/subscriptions/navbar-status.ts";

test("navbar uses the server-relative expiry and changes state at the deadline", () => {
  const now = 50_000;
  const trial = { plan: "trial" as const, expiry: now + 86_400_000 };
  assert.equal(navbarStatus(trial, now).countdown, "24:00:00");
  assert.equal(navbarStatus(trial, now + 1000).countdown, "23:59:59");
  assert.equal(navbarStatus(trial, trial.expiry - 1).countdown, "00:00:01");
  assert.deepEqual(navbarStatus(trial, trial.expiry), { title: "Trial expired", action: true });
});

test("navbar displays each pass and removes validity copy once it expires", () => {
  assert.deepEqual(navbarStatus({ plan: "session", expiry: 1001 }, 1000),
    { title: "Session 1 Pass", detail: "Valid till January attempt" });
  assert.deepEqual(navbarStatus({ plan: "seasonal", expiry: 1001 }, 1000),
    { title: "Seasonal Pass", detail: "Valid till April attempt" });
  assert.deepEqual(navbarStatus({ plan: "seasonal", expiry: 1000 }, 1000),
    { title: "Pass expired", action: true });
});
