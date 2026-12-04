import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { clerkClient } from "@clerk/express";
import { MongoClient } from "mongodb";

const { RANKBIT_QA_SITE: configuredSite, RANKBIT_QA_API: configuredApi } = process.env;
const site = configuredSite ?? "http://127.0.0.1:5189";
const api = configuredApi ?? "http://127.0.0.1:3019";
process.env.CLERK_PUBLISHABLE_KEY ??= process.env.VITE_CLERK_PUBLISHABLE_KEY;
assert.match(process.env.CLERK_PUBLISHABLE_KEY ?? "", /^pk_test_/);
assert.match(process.env.CLERK_SECRET_KEY ?? "", /^sk_test_/);
for (const address of [site, api]) assert.equal(new URL(address).hostname, "127.0.0.1");
const { MONGODB_URI, MONGODB_DB } = process.env;
assert.ok(MONGODB_URI?.startsWith("mongodb://127.0.0.1:"));
assert.match(MONGODB_DB ?? "", /^rankbit_clerk_qa(?:_\w+)?$/);

await clerkSetup();
const mongo = await MongoClient.connect(MONGODB_URI);
const browser = await chromium.launch({ channel: "msedge" });
const email = "rankbit-" + randomUUID() + "+clerk_test@example.com";
const password = randomUUID() + "!Aa9";
try {
  const db = mongo.db(MONGODB_DB);
  const questions = ["a", "b", "c"].map((suffix) => ({
    id: "clerk-qa-" + suffix, kind: "mcq", subject: "Physics", year: 2026, answerVerification: "official",
  }));
  const marking = {
    mcq: { correct: 4, incorrect: -1 }, numerical: { correct: 4, incorrect: -1 },
  };
  for (const meta of questions) {
    await db.collection("questions").replaceOne({ _id: meta.id }, {
      _id: meta.id, meta, paperId: "clerk-qa-paper", html: "<p>Clerk QA question " + meta.id + "</p>",
      options: ["One", "Two", "Three", "Four"], acceptedAnswers: ["0"],
    }, { upsert: true });
  }
  await db.collection("catalogue").replaceOne({ _id: "current" }, {
    _id: "current", importedAt: new Date(), chapters: [],
    papers: [{ id: "clerk-qa-paper", date: "2026-01-24", shift: 1, minutes: 15, questionIds: questions.map((q) => q.id), marking }],
    questions,
  }, { upsert: true });

  const page = await browser.newPage();
  page.setDefaultTimeout(20_000);
  page.on("dialog", (dialog) => dialog.accept());
  page.on("response", (response) => {
    if (response.url().startsWith(api + "/api/profile") && response.status() >= 400)
      console.log("Rankbit profile request status", response.status());
  });
  await setupClerkTestingToken({ page });
  const field = (name) => page.locator('input[name="' + name + '"]:visible').first();
  const action = (name) => page.getByRole("button", { name });
  const waitForProfile = () => page.waitForResponse((response) =>
    response.url() === api + "/api/profile" && response.ok()).catch(async (error) => {
    console.log("Profile screen headings", await page.getByRole("heading").allTextContents());
    console.log("Profile screen alerts", await page.getByRole("alert").allTextContents());
    throw error;
  });
  const getCode = () => page.getByRole("textbox", { name: "Enter verification code" });
  const signup = async () => {
    await field("emailAddress").fill(email);
    if (await field("firstName").count()) await field("firstName").fill("Clerk");
    if (await field("lastName").count()) await field("lastName").fill("QA");
    if (await field("legalAccepted").count()) await field("legalAccepted").check();
    await field("password").fill(password);
    await action(/^Continue$/i).click();
  };
  await page.goto(site + "/history");
  await page.waitForURL("**/login");
  await page.goto(site + "/signup");
  await signup();
  await getCode().waitFor();
  assert.equal(await db.collection("users").countDocuments({ email }), 0);
  const profileResponse = waitForProfile();
  await getCode().pressSequentially("424242", { delay: 120 });
  const firstResponse = await profileResponse;
  const profile = await firstResponse.json();
  const firstToken = (await firstResponse.request().allHeaders()).authorization;
  assert.match(firstToken, /^Bearer /);
  assert.equal(profile.user.email, email);
  assert.equal(profile.onboardingRequired, true);
  console.log("Protected route redirect, email signup, verification and Clerk bearer session passed");

  const call = async (path, method = "GET", data) => {
    const token = await page.evaluate(() => window.Clerk.session?.getToken()).then((value) => "Bearer " + value);
    const response = await page.request.fetch(api + "/api" + path, { method, data, headers: { Authorization: token, Origin: site } });
    assert.ok(response.ok(), path + " " + response.status());
    return response.json();
  };
  await page.goto(site + "/history");
  await page.waitForURL("**/onboarding");
  await page.reload();
  await page.getByLabel("Full name").fill("Onboarded QA");
  await page.getByRole("radio", { name: "Other" }).check();
  await page.getByLabel("Please specify").fill("University");
  await action("Start my free trial").click();
  await page.getByText("Your 24-hour free trial is active.").waitFor();
  const trial = (await call("/profile")).subscription;
  assert.ok(trial.expiry - Date.now() > 86_390_000 && trial.expiry - Date.now() <= 86_400_000);
  assert.equal((await call("/trial", "POST")).expiry, trial.expiry);
  const attempt = await call("/attempts", "POST", { source: "paper", sourceId: "clerk-qa-paper", mode: "exam" });
  const batch = page.waitForResponse((response) =>
    response.url().startsWith(api + "/api/attempts/" + attempt.id + "/questions?") &&
    new URL(response.url()).searchParams.get("ids")?.includes(",") && response.ok());
  await page.goto(site + "/assessment/" + attempt.id);
  assert.equal((await (await batch).json()).length, 2);
  const choice = page.getByRole("radio").first();
  await choice.check();
  await page.getByText("Saved", { exact: true }).waitFor();
  await action("Save and next").click();
  await page.getByText("Clerk QA question clerk-qa-b", { exact: true }).waitFor();
  await action("Previous").click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.reload();
  await choice.waitFor();
  assert.ok(await choice.isChecked());
  await action("Submit test").click();
  await action("Confirm submission").click();
  await page.waitForURL("**/reports/" + attempt.id);
  const result = await call("/attempts/" + attempt.id);
  assert.equal(result.result.rows.find((row) => row.id === questions[0].id).outcome, "correct");
  console.log("Batch prefetch, trial idempotence, answer refresh and final grading passed");

  await page.goto(site + "/settings");
  await action("Manage sign-in and sessions").click();
  await page.getByText("Security", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  await action("Log out").click();
  await page.waitForURL("**/login");
  await field("identifier").waitFor();
  const anonymous = await page.request.get(api + "/api/profile");
  assert.equal(anonymous.status(), 401);
  await page.goto(site + "/signup");
  await signup();
  await page.getByText(/already.*(account|exists|use)|email.*taken/i).first().waitFor();
  assert.equal(await db.collection("users").countDocuments({ email }), 1);

  await page.goto(site + "/forgot-password");
  await field("identifier").fill(email);
  await action(/^Continue$/i).click();
  await page.getByRole("link", { name: /^forgot password\??$/i }).click();
  await action(/^reset your password$/i).click();
  const emailCode = action(/(send|use|email).*(code|email)|^email address/i).first();
  await getCode().or(emailCode).first().waitFor().catch(async (error) => {
    console.log("Recovery screen headings", await page.getByRole("heading").allTextContents());
    console.log("Recovery screen actions", await page.getByRole("button").allTextContents());
    throw error;
  });
  if (await emailCode.isVisible() && !(await getCode().isVisible())) await emailCode.click();
  await getCode().waitFor();
  await getCode().pressSequentially("424242", { delay: 120 });
  const replacement = randomUUID() + "!Aa9";
  const passwordFields = page.locator('input[type="password"]:visible');
  await passwordFields.first().waitFor();
  for (const input of await passwordFields.all()) await input.fill(replacement);
  const resetProfile = waitForProfile();
  await action(/^(reset password|continue)$/i).click();
  assert.equal((await (await resetProfile).json()).user.id, profile.user.id);
  console.log("Session management, sign-out, duplicate registration and password recovery passed");

  const exp = JSON.parse(Buffer.from(firstToken.split(".")[1], "base64url")).exp * 1000;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, exp - Date.now() + 6000)));
  const expired = await page.request.get(api + "/api/profile", {
    headers: { Authorization: firstToken, Origin: site },
  });
  assert.equal(expired.status(), 401);
  console.log("Expired Clerk bearer token rejected");
} finally {
  await browser.close();
  try {
    const { data } = await clerkClient.users.getUserList({ emailAddress: [email] });
    for (const user of data) {
      if (user.emailAddresses.some((address) => address.emailAddress === email))
        await clerkClient.users.deleteUser(user.id);
    }
  } finally {
    await mongo.close();
  }
}
