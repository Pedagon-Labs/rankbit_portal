import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { createApp } from "../backend/app.mjs";
import { ensureIndexes } from "../backend/db.mjs";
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
    const server = createApp({
      db,
      assets: {
        find: async () => undefined,
      },
      allowedOrigins: [origin],
      secureCookies: false,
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
      let cookie = "";
      async function request(
        path,
        method = "GET",
        body,
        override = cookie,
        requestOrigin = origin,
      ) {
        const res = await fetch(url + path, {
          signal: AbortSignal.timeout(30000),
          method,
          headers: {
            Origin: requestOrigin,
            Cookie: override,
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
          cookie: res.headers.get("set-cookie") ?? "",
          cacheControl: res.headers.get("cache-control"),
        };
      }
      const email = "one@example.test",
        password = "correct horse battery staple";
      assert.equal((await request("/api/profile")).status, 401);
      assert.equal(
        (
          await request(
            "/api/auth/register",
            "POST",
            {
              name: "One",
              email,
              password,
              consent: true,
            },
            "",
            "https://bad.example",
          )
        ).status,
        403,
      );
      const registration = await request("/api/auth/register", "POST", {
        name: "One",
        email,
        password,
        consent: true,
      });
      assert.equal(registration.status, 201);
      assert.match(registration.cookie, /HttpOnly/i);
      cookie = registration.cookie.split(";")[0];
      assert.equal(
        (
          await request(
            "/api/auth/login",
            "POST",
            {
              email,
              password: "wrong",
            },
            "",
          )
        ).status,
        401,
      );
      const config = {
        source: "paper",
        sourceId: "paper",
        mode: "exam",
      };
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
      const exam = await request("/api/attempts", "POST", config);
      assert.equal(exam.status, 201);
      const id = exam.body.id;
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
      const logout = await request("/api/auth/logout", "POST");
      assert.equal(logout.status, 200);
      assert.equal((await request(path)).status, 401);
      const renewed = await request(
        "/api/auth/login",
        "POST",
        {
          email,
          password,
        },
        "",
      );
      cookie = renewed.cookie.split(";")[0];
      assert.equal((await request(path)).body.responses.normal.value, "3");
      const other = await request(
        "/api/auth/register",
        "POST",
        {
          name: "Two",
          email: "two@example.test",
          password,
          consent: true,
        },
        "",
      );
      assert.equal(
        (await request(path, "GET", undefined, other.cookie.split(";")[0]))
          .status,
        404,
      );
      assert.equal(
        (await request(batchPath, "GET", undefined, other.cookie.split(";")[0])).status,
        404,
      );
      assert.equal(
        (
          await request(
            "/api/questions/normal/review?attempt=" + id,
            "GET",
            undefined,
            other.cookie.split(";")[0],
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
        ["normal"],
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
