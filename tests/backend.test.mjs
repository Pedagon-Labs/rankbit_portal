import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, scryptSync } from "node:crypto";
import { MongoClient } from "mongodb";
import { createApp } from "../backend/app.mjs";
import { ensureIndexes } from "../backend/db.mjs";
import { clerkFixture } from "./clerk-fixture.mjs";
const mongo = process.env.RANKBIT_TEST_MONGODB_URI;
test(
  "Mongo API handles sessions, recovery, access, deadlines, key isolation and concurrent submission",
  {
    skip: !mongo,
    timeout: 120000,
  },
  async () => {
    const client = await MongoClient.connect(mongo);
    const db = client.db("rankbit_test_" + randomUUID().replaceAll("-", ""));
    const origin = "http://127.0.0.1:5173";
    const clerk = clerkFixture();
    const server = createApp({
      db,
      assets: {
        find: async () => undefined,
      },
      allowedOrigins: [origin],
      secureCookies: false,
      authentication: clerk.authentication,
    }).listen(0, "127.0.0.1");
    try {
      await ensureIndexes(db);
      const marking = {
        mcq: {
          correct: 4,
          incorrect: -1,
        },
        numerical: {
          correct: 4,
          incorrect: -1,
        },
      };
      const items = [
        {
          id: "normal",
          kind: "mcq",
          subject: "Physics",
          year: 2026,
          answerVerification: "official",
        },
        {
          id: "bonus",
          kind: "mcq",
          subject: "Physics",
          year: 2026,
          answerVerification: "official",
          bonusMarks: 4,
        },
        {
          id: "pending",
          kind: "mcq",
          subject: "Physics",
          year: 2026,
          gradingPending: true,
        },
      ];
      await db.collection("questions").insertMany(
        items.map((meta) => ({
          _id: meta.id,
          paperId: "paper",
          meta: { ...meta, answer: "private fixture", explanation: "private fixture" },
          html: "<p>Question</p>",
          options: ["a", "b", "c", "d"],
          acceptedAnswers: meta.id === "normal" ? ["0", "3"] : [],
          showExplanation: true,
          explanationHtml: "<p>Answer explanation</p>",
        })),
      );
      await db.collection("catalogue").insertOne({
        _id: "current",
        importedAt: new Date(),
        papers: [
          {
            id: "paper",
            date: "2026-04-04",
            shift: 1,
            minutes: 180,
            questionIds: items.map((x) => x.id),
            marking,
          },
        ],
        chapters: [],
        questions: items,
      });
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const url = "http://127.0.0.1:" + address.port;
      let token = "";
      async function request(
        path,
        method = "GET",
        body,
        override = token,
        requestOrigin = origin,
      ) {
        const res = await fetch(url + path, {
          signal: AbortSignal.timeout(30000),
          method,
          headers: {
            Origin: requestOrigin,
            ...(override ? { Authorization: "Bearer " + override } : { Cookie: "rankbit_session=" + "a".repeat(64) }),
            ...(body === undefined
              ? {}
              : {
                  "Content-Type": "application/json",
                }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return {
          status: res.status,
          body: await res.json(),
          cacheControl: res.headers.get("cache-control"),
        };
      }
      const email = "one@example.test",
        password = "correct horse battery staple";
      assert.equal((await request("/api/profile")).status, 401);
      token = clerk.identity(email);
      assert.equal((await request("/api/profile", "GET", undefined, token, "https://bad.example")).status, 403);
      for (const route of ["register", "login", "logout"])
        assert.equal((await request("/api/auth/" + route, "POST", { email, password })).status, 410);
      const users = db.collection("users");
      const legacyId = randomUUID();
      const salt = "a".repeat(64);
      await users.insertOne({
        _id: legacyId, email, name: "Existing student", created: new Date(), bookmarks: ["bonus"],
        password: { salt, hash: scryptSync(password, salt, 64, { N: 65536, r: 8, p: 1, maxmem: 80 * 1024 * 1024 }).toString("hex") },
      });
      const legacyAttempt = randomUUID();
      await db.collection("attempts").insertOne({
        _id: legacyAttempt, owner: legacyId, version: 0,
        attempt: {
          id: legacyAttempt, started: Date.now() - 1000, index: 0,
          config: { mode: "practice", ids: ["normal"], marking },
          responses: { normal: { visited: true, value: "3", ms: 1000 } },
        },
      });
      const unverified = clerk.identity(email, { verified: false });
      assert.equal((await request("/api/profile", "GET", undefined, unverified)).status, 403);
      assert.equal((await request("/api/auth/link", "POST", { password }, unverified)).status, 403);
      assert.equal((await request("/api/profile")).body.code, "LEGACY_ACCOUNT_LINK_REQUIRED");
      assert.equal((await request("/api/auth/link", "POST", { password: "wrong" })).status, 403);
      assert.equal((await request("/api/auth/link", "POST", { password })).status, 200);
      const profile = (await request("/api/profile")).body;
      assert.equal(profile.user.id, legacyId);
      assert.deepEqual(profile.bookmarks, ["bonus"]);
      assert.equal(profile.attempts.find((attempt) => attempt.id === legacyAttempt).responses.normal.value, "3");
      assert.equal((await users.findOne({ _id: legacyId })).password, undefined);
      const duplicate = clerk.identity(email.toUpperCase());
      assert.equal((await request("/api/profile", "GET", undefined, duplicate)).body.code, "ACCOUNT_ALREADY_LINKED");
      assert.equal((await users.countDocuments({ email })), 1);
      const config = {
        source: "paper",
        sourceId: "paper",
        mode: "exam",
      };
      const practiceQuestion = "/api/practice/questions/normal";
      assert.equal((await request(practiceQuestion, "GET", undefined, "")).status, 401);
      assert.equal((await request(practiceQuestion)).status, 403);
      assert.equal(
        (await request("/api/attempts", "POST", config)).status,
        403,
      );
      const trial = await request("/api/trial", "POST");
      assert.equal(trial.status, 200);
      assert.equal(
        (await request("/api/trial", "POST")).body.expiry,
        trial.body.expiry,
      );
      const attemptsBeforeBrowsing = (await request("/api/attempts")).body.length;
      const practicePrompt = await request(practiceQuestion);
      assert.equal(practicePrompt.status, 200);
      assert.equal(practicePrompt.cacheControl, "private, no-store");
      for (const key of ["answer", "acceptedAnswers", "explanation", "explanationHtml"])
        assert.equal(practicePrompt.body[key], undefined);
      const practiceSolution = await request(practiceQuestion + "?solution=true");
      assert.equal(practiceSolution.status, 200, JSON.stringify(practiceSolution.body));
      assert.deepEqual(practiceSolution.body.acceptedAnswers, ["0", "3"]);
      assert.match(practiceSolution.body.explanationHtml, /Answer explanation/);
      assert.equal((await request("/api/attempts")).body.length, attemptsBeforeBrowsing);
      const exam = await request("/api/attempts", "POST", config);
      assert.equal(exam.status, 201);
      const id = exam.body.id;
      const visit = randomUUID();
      const opened = await request("/api/attempts/" + id + "/open", "POST", { visit });
      assert.equal(opened.status, 200);
      assert.equal(opened.body.finished, undefined);
      assert.equal(opened.body.workspaceVisit, undefined);
      assert.equal((await request("/api/attempts/" + id + "/open", "POST", { visit })).body.finished, undefined);
      assert.equal((await request(practiceQuestion + "?solution=true")).status, 403);
      assert.equal((await request(practiceQuestion)).status, 200);
      const path = "/api/attempts/" + id;
      const publicPrompt = await request("/api/questions/normal");
      assert.equal(publicPrompt.status, 200);
      assert.equal(publicPrompt.body.acceptedAnswers, undefined);
      assert.equal(publicPrompt.body.explanationHtml, undefined);
      const batchPath = path + "/questions?ids=normal,bonus";
      const batch = await request(batchPath);
      assert.equal(batch.status, 200);
      assert.equal(batch.cacheControl, "private, no-store");
      assert.deepEqual(batch.body.map(({ id }) => id).sort(), ["bonus", "normal"]);
      for (const prompt of batch.body) {
        assert.equal(prompt.acceptedAnswers, undefined);
        assert.equal(prompt.answer, undefined);
        assert.equal(prompt.explanation, undefined);
        assert.equal(prompt.explanationHtml, undefined);
      }
      assert.equal((await request(path + "/questions?ids=normal,outside")).status, 404);
      assert.equal((await request(batchPath, "GET", undefined, "")).status, 401);
      assert.equal(
        (await request("/api/questions/normal/review?attempt=" + id)).status,
        403,
      );
      assert.equal(
        (
          await request(path, "PATCH", {
            questionId: "normal",
            value: "3",
          })
        ).status,
        200,
      );
      const writer = randomUUID();
      const write = (sequence, value) =>
        request(path, "PATCH", { questionId: "normal", writer, sequence, value });
      assert.equal((await write(2, "3")).status, 200);
      assert.equal((await write(1, "0")).body.responses.normal.value, "3");
      assert.equal((await write(2, "0")).body.responses.normal.value, "3");
      assert.equal((await request(path, "GET", undefined, "")).status, 401);
      assert.equal((await request(path)).body.responses.normal.value, "3");
      const other = clerk.identity("two@example.test");
      const concurrent = await Promise.all([
        request("/api/profile", "GET", undefined, other),
        request("/api/profile", "GET", undefined, other),
      ]);
      assert.equal(concurrent[0].body.user.id, concurrent[1].body.user.id);
      assert.equal(concurrent[0].body.onboardingRequired, true);
      assert.equal(concurrent[0].body.subscription, undefined);
      const pendingUser = concurrent[0].body.user.id;
      assert.equal((await users.findOne({ _id: pendingUser })).trialExpires, undefined);
      for (const [route, method] of [["catalogue", "GET"], ["trial", "POST"], ["attempts", "POST"], ["payments", "GET"]]) {
        assert.equal((await request("/api/" + route, method, undefined, other)).body.code, "ONBOARDING_REQUIRED");
      }
      const onboard = (body, identity = other) => request("/api/onboarding", "POST", body, identity);
      assert.equal((await onboard({ name: "QA", studentClass: "other" })).status, 400);
      assert.equal((await onboard({ name: "QA", studentClass: "class-12", trialExpires: 1 })).status, 400);
      assert.equal((await onboard({ name: "QA", studentClass: "class-12", classOther: "Invalid" })).status, 400);
      assert.equal((await request("/api/profile", "GET", undefined, other)).body.onboardingRequired, true);
      const started = await Promise.all([
        onboard({ name: "Edited name", studentClass: "other", classOther: "University" }),
        onboard({ name: "Edited name", studentClass: "other", classOther: "University" }),
      ]);
      assert.ok(started.every(({ status }) => status === 200));
      assert.equal(started[0].body.subscription.expiry, started[1].body.subscription.expiry);
      const saved = await users.findOne({ _id: pendingUser });
      assert.equal(saved.name, "Edited name");
      assert.equal(saved.classOther, "University");
      assert.equal(saved.trialExpires - saved.trialStartedAt, 86400000);
      assert.equal(saved.onboardingCompletedAt.getTime(), saved.trialStartedAt.getTime());
      assert.equal((await onboard({ name: "Changed again", studentClass: "dropper" })).body.user.name, "Edited name");
      const status = () => request("/api/access", "GET", undefined, other);
      assert.equal((await status()).body.subscription.plan, "trial");
      await users.updateOne({ _id: pendingUser }, { $set: {
        subscription: { plan: "session", expiry: new Date(Date.now() + 3600000) },
      } });
      assert.equal((await status()).body.subscription.plan, "session");
      assert.equal((await request("/api/profile", "GET", undefined, other)).body.subscription.plan, "session");
      await users.updateOne({ _id: pendingUser }, { $set: {
        subscription: { plan: "seasonal", expiry: Date.now() + 3600000, payment: "success" },
      } });
      assert.equal((await status()).body.subscription.plan, "seasonal");
      await users.updateOne({ _id: pendingUser }, { $set: { "subscription.payment": "pending" } });
      assert.equal((await status()).body.subscription.plan, "trial");
      await users.updateOne({ _id: pendingUser }, { $unset: { subscription: "" } });
      for (const studentClass of ["class-11", "class-12", "dropper"]) {
        const who = clerk.identity(studentClass + "@example.test");
        await request("/api/profile", "GET", undefined, who);
        assert.equal((await onboard({ name: "QA " + studentClass, studentClass }, who)).status, 200);
      }
      await users.updateOne({ _id: pendingUser }, { $set: { trialExpires: new Date(1) } });
      assert.equal((await onboard({ name: "Edited name", studentClass: "dropper" })).body.subscription.expiry, 1);
      assert.equal((await request("/api/attempts", "POST", config, other)).status, 403);
      assert.equal((await request(practiceQuestion + "?solution=true", "GET", undefined, other)).status, 403);
      assert.equal((await onboard({ name: "Existing student", studentClass: "dropper" }, token)).body.subscription.expiry, trial.body.expiry);
      assert.equal(
        (await request(path, "GET", undefined, other))
          .status,
        404,
      );
      assert.equal(
        (await request(batchPath, "GET", undefined, other)).status,
        404,
      );
      assert.equal(
        (
          await request(
            "/api/questions/normal/review?attempt=" + id,
            "GET",
            undefined,
            other,
          )
        ).status,
        403,
      );
      const submissions = await Promise.all([
        request(path + "/submit", "POST"),
        request(path + "/submit", "POST"),
      ]);
      assert.deepEqual(submissions[0], submissions[1]);
      assert.equal(submissions[0].body.result.marks, 8);
      assert.equal(submissions[0].body.result.maximum, 8);
      assert.equal(
        submissions[0].body.result.rows[0].acceptedAnswersUsed,
        undefined,
      );
      assert.deepEqual(
        (await request("/api/questions/normal/review?attempt=" + id)).body
          .acceptedAnswers,
        ["0", "3"],
      );
      assert.deepEqual(
        (
          await request("/api/bookmarks/normal", "PATCH", {
            saved: true,
          })
        ).body,
        ["bonus", "normal"],
      );
      const timed = await request("/api/attempts", "POST", config);
      const second = "/api/attempts/" + timed.body.id;
      assert.equal(
        (await request("/api/questions/normal/review?attempt=" + id)).status,
        403,
      );
      const deadline = Date.now() - 1000;
      await db.collection("attempts").updateOne(
        {
          _id: timed.body.id,
        },
        {
          $set: {
            "attempt.deadline": deadline,
          },
        },
      );
      const expired = await request(second, "PATCH", {
        questionId: "normal",
        value: "0",
      });
      assert.equal(expired.body.finished, deadline);
      assert.equal(expired.body.responses.normal.value, undefined);
      assert.equal(expired.body.result.marks, 4);
      const interrupted = await request("/api/attempts", "POST", config);
      const interruptedPath = "/api/attempts/" + interrupted.body.id;
      assert.equal((await request(interruptedPath + "/open", "POST", { visit })).body.finished, undefined);
      await request(interruptedPath, "PATCH", { questionId: "normal", value: "0" });
      const reopened = await request(interruptedPath + "/open", "POST", { visit: randomUUID() });
      assert.equal(reopened.status, 200);
      assert.ok(reopened.body.finished);
      assert.equal(reopened.body.result.marks, 8);
      const forbidden = await request(interruptedPath + "/open", "POST", { visit: randomUUID() }, other);
      assert.equal(forbidden.status, 404);
      const previousTimed = await request("/api/attempts", "POST", config);
      await db.collection("attempts").updateOne({ _id: previousTimed.body.id }, { $unset: { "attempt.workspaceVisit": "" } });
      const previousOpened = await request("/api/attempts/" + previousTimed.body.id + "/open", "POST", { visit });
      assert.ok(previousOpened.body.finished);
      const timedPractice = await request("/api/attempts", "POST", { ...config, mode: "practice", minutes: 5 });
      assert.equal(timedPractice.status, 201);
      assert.equal((await request(practiceQuestion + "?solution=true")).status, 403);
      const timedPracticePath = "/api/attempts/" + timedPractice.body.id;
      const reviewPath = "/api/questions/normal/review";
      assert.equal((await request(reviewPath)).status, 403);
      assert.equal((await request(reviewPath + "?attempt=" + id)).status, 403);
      assert.equal((await request(reviewPath + "?attempt=" + timedPractice.body.id)).status, 403);
      await request(timedPracticePath, "PATCH", { questionId: "normal", value: "0" });
      await request(timedPracticePath, "PATCH", { questionId: "normal", check: true });
      assert.equal((await request(reviewPath + "?attempt=" + timedPractice.body.id)).status, 200);
      assert.equal((await request(practiceQuestion + "?solution=true")).status, 403);
      assert.equal((await request(timedPracticePath)).body.finished, undefined);
      await request(timedPracticePath + "/submit", "POST");
      const practice = await request("/api/attempts", "POST", {
        ...config,
        mode: "practice",
      });
      const practicePath = "/api/attempts/" + practice.body.id;
      assert.equal(
        (
          await request(
            "/api/questions/normal/review?attempt=" + practice.body.id,
          )
        ).status,
        403,
      );
      await request(practicePath, "PATCH", {
        questionId: "normal",
        value: "0",
      });
      await request(practicePath, "PATCH", {
        questionId: "normal",
        check: true,
      });
      assert.equal(
        (
          await request(
            "/api/questions/normal/review?attempt=" + practice.body.id,
          )
        ).status,
        200,
      );
      assert.equal((await request("/api/checkout", "POST", {status:"success"})).status, 404);
      assert.equal(
        (await request("/api/profile")).body.subscription.plan,
        "trial",
      );
    } finally {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await db.dropDatabase();
      await client.close();
    }
  },
);
