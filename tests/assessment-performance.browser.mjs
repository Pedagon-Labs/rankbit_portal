import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { buildIndex, parse } from "../server/rankbit-data.mjs";
import { imageReference } from "../backend/assets.mjs";

const { RANKBIT_QA_API: api, RANKBIT_QA_SITE: site, RANKBIT_QA_BASELINE: baseline } = process.env;
if (!api || !site || !baseline)
  throw new Error("Set RANKBIT_QA_API, RANKBIT_QA_SITE and RANKBIT_QA_BASELINE for a disposable QA deployment.");

const { lookup } = await buildIndex(process.env.RANKBIT_QA_DATA_DIR ?? "data");
const imageNames = new Map();
for (const path of new Set([...lookup.values()].map(({ path }) => path))) {
  for (const row of await parse(path)) {
    const fragments = [row.question_html, ...(row.options ?? []).map((option) => option.content)];
    const names = new Set(fragments.flatMap((html) =>
      [...(html ?? "").matchAll(imageReference)].map((match) => match[1])));
    imageNames.set(row.paper_id + ":" + row.source_id, names);
  }
}
const imageCount = (id) => imageNames.get(id)?.size ?? 0;

const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const [build, origin] of [["baseline", baseline], ["optimized", site]]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(25_000);
      page.on("dialog", (dialog) => dialog.accept());
      const button = (name) => page.getByRole("button", { name, exact: true });
      await page.goto(origin + "/signup");
      await page.getByLabel("Name", { exact: true }).fill("Assessment Performance");
      await page.getByLabel("Email", { exact: true }).fill(randomUUID() + "@example.test");
      await page.getByLabel("Password", { exact: true }).fill(randomUUID());
      await page.getByRole("checkbox").check();
      await button("Create account").click();
      await page.getByRole("heading", { name: "Welcome, Assessment." }).waitFor();
      const call = (path, method = "GET", body) => page.evaluate(async ({ api, path, method, body }) => {
        const res = await fetch(api + "/api" + path, {
          method,
          credentials: "include",
          ...(body && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
        });
        if (!res.ok) throw new Error(path + " returned " + res.status);
        return res.json();
      }, { api, path, method, body });
      await call("/trial", "POST");
      const catalogue = await call("/catalogue");
      assert.equal(catalogue.questions.length, 8022);
      const metadata = new Map(catalogue.questions.map((q) => [q.id, q]));
      const chapter = catalogue.chapters.find(({ id }) => {
        const pool = catalogue.questions.filter((q) => q.chapter === id);
        const choices = pool.filter((q) => q.kind === "mcq" && !q.multiple);
        return pool.some((q) => q.kind === "numerical") && choices.length >= 12 &&
          choices.some((q) => imageCount(q.id) >= 3);
      });
      const chapterPool = catalogue.questions.filter((q) => q.chapter === chapter.id);
      const pick = (pool) => {
        const choices = pool.filter((q) => q.kind === "mcq" && !q.multiple);
        const diagram = choices.find((q) => imageCount(q.id) >= 3);
        const other = choices.filter((q) => q !== diagram);
        return [...other.slice(0, 2), diagram, ...other.slice(2, 11),
          pool.find((q) => q.kind === "numerical")].map((q) => q.id);
      };
      const paper = catalogue.papers.find(({ questionIds }) =>
        questionIds.slice(0, 5).every((id) => metadata.get(id).kind === "mcq" && !metadata.get(id).multiple) &&
        questionIds.slice(1, 4).some((id) => imageCount(id) >= 3) &&
        questionIds.slice(12).some((id) => metadata.get(id).kind === "numerical"));
      const network = await context.newCDPSession(page);
      await network.send("Network.enable");
      for (const input of [
        { source: "paper", sourceId: paper.id, mode: "exam" },
        { source: "custom", mode: "exam", minutes: 30, ids: pick(catalogue.questions) },
        { source: "chapter", sourceId: chapter.id, mode: "practice", ids: pick(chapterPool) },
      ]) {
        const attempt = await call("/attempts", "POST", input);
        const pathname = "/assessment/" + attempt.id;
        const changes = api + "/api/attempts/" + attempt.id;
        const imageCounts = new Map();
        const requestedImages = new Set();
        const loaded = new Set();
        const requests = { prompts: 0, writes: 0, images: 0 };
        const classify = (url) => {
          const path = new URL(url).pathname;
          if (path.endsWith("/questions") || /^\/api\/questions\/[^/]+$/.test(path)) return "prompts";
          if (path.startsWith("/assets/images/")) return "images";
        };
        const countRequest = (request) => {
          const category = classify(request.url());
          if (category && request.method() === "GET") requests[category]++;
          if (category === "images") requestedImages.add(new URL(request.url()).pathname.split("/").at(-1));
          if (request.url() === changes && request.method() === "PATCH") requests.writes++;
        };
        const countResponse = async (response) => {
          if (classify(response.url()) !== "prompts" || !response.ok()) return;
          const payload = await response.json().catch(() => []);
          for (const question of [payload].flat()) {
            assert.equal(question.answer, undefined);
            assert.equal(question.acceptedAnswers, undefined);
            assert.equal(question.explanationHtml, undefined);
            loaded.add(question.id);
            imageCounts.set(question.id, [question.html, ...(question.options ?? [])].join("").match(/<img\b/gi)?.length ?? 0);
          }
        };
        const prompt = page.locator(".question-panel .question-content");
        await network.send("Network.clearBrowserCache");
        page.on("request", countRequest);
        page.on("response", countResponse);
        await page.goto(origin + pathname);
        await prompt.waitFor();
        await network.send("Network.emulateNetworkConditions", {
          offline: false, latency: 150, downloadThroughput: 100_000, uploadThroughput: 50_000,
          connectionType: "cellular3g",
        });
        const samples = [];
        const go = async (index, action) => {
          if (!action) {
            const toggle = button("Question palette");
            if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
          }
          const target = action ? button(action) : page.getByRole("button", { name: new RegExp("^Question " + (index + 1) + ",") });
          const cached = loaded.has(attempt.config.ids[index]);
          const ms = await target.evaluate((element, question) => new Promise((resolve, reject) => {
            const start = performance.now();
            element.click();
            const frame = () => {
              const panel = document.querySelector(".question-panel");
              const elapsed = performance.now() - start;
              if (panel?.querySelector("h1")?.textContent === question && panel.querySelector(".question-content")) resolve(elapsed);
              else if (elapsed > 15_000) reject(new Error("Prompt did not render"));
              else requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          }), "Question " + (index + 1));
          samples.push({ index: index + 1, cached, ms: Math.round(ms * 10) / 10 });
        };
        const dwell = () => page.waitForTimeout(1100);
        const heavy = attempt.config.ids.findIndex((id, index) => index >= 1 && index <= 3 && imageCount(id) >= 3);
        const upcomingImages = imageNames.get(attempt.config.ids[heavy]);
        let imagesRequestedBeforeSelection = 0;
        async function advance(index) {
          if (index === heavy)
            imagesRequestedBeforeSelection = [...upcomingImages].filter((name) => requestedImages.has(name)).length;
          await go(index, "Save and next");
          if (index !== heavy) return;
          const images = page.locator(".question-panel img");
          assert.ok(await images.count() >= 3);
          for (const image of await images.all()) {
            await image.scrollIntoViewIfNeeded();
            await image.evaluate((element) => element.decode());
            assert.ok(await image.evaluate((element) => element.naturalWidth > 0 && element.naturalHeight > 0));
          }
        }
        await dwell();
        await advance(1);
        await dwell();
        await advance(2);
        await dwell();
        await advance(3);
        await dwell();
        await go(2, "Previous");
        const numeric = attempt.config.ids.findIndex((id, index) => index >= 12 && metadata.get(id).kind === "numerical");
        await go(numeric);
        await dwell();
        await go(1);
        await dwell();
        assert.ok(samples.filter(({ cached }) => cached).every(({ ms }) => ms < 100));
        if (build === "optimized") {
          assert.ok(samples.slice(0, 3).every(({ cached }) => cached));
          assert.ok(imagesRequestedBeforeSelection > 0);
        }
        const timingRequests = { ...requests };
        page.off("request", countRequest);
        page.off("response", countResponse);
        await network.send("Network.emulateNetworkConditions", {
          offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
        });
        if (build === "optimized") {
          if (new URL(page.url()).pathname !== pathname) throw new Error("Assessment closed early");
          await go(heavy);
          await page.waitForFunction(() => document.querySelector(".exam-name small")?.textContent.trim() === "Saved");
          const imageUrl = api + "/assets/images/" + [...upcomingImages][0];
          await page.route(imageUrl, (route) => route.abort("failed"));
          const failedImage = page.waitForEvent("requestfailed", (request) => request.url() === imageUrl);
          await page.reload();
          await prompt.waitFor();
          const broken = page.locator(".question-panel img").filter({ visible: true });
          for (const img of await broken.all()) await img.scrollIntoViewIfNeeded();
          await failedImage;
          assert.ok(await page.locator(".options input").first().isEnabled());
          await page.unroute(imageUrl);
          if (heavy !== 1) await go(1);
          const choices = page.locator(".options input");
          let interrupted = false;
          const failOnce = (route) => {
            if (route.request().method() !== "PATCH" || !route.request().postDataJSON()?.questionId || interrupted)
              return route.continue();
            interrupted = true;
            return route.abort("internetdisconnected");
          };
          await page.route(changes, failOnce);
          await choices.first().check();
          await button("Save failed. Retry").waitFor();
          await page.waitForFunction(() => document.querySelector(".exam-name small")?.textContent.trim() === "Saved");
          assert.equal((await call("/attempts/" + attempt.id)).responses[attempt.config.ids[1]].value, "0");
          await page.unroute(changes, failOnce);
          await page.route(changes, (route) => route.request().method() === "PATCH"
            ? route.abort("internetdisconnected") : route.continue());
          await choices.nth(1).check();
          await button("Save failed. Retry").waitFor();
          await go(numeric);
          const number = page.getByLabel("Numerical answer");
          const value = metadata.get(attempt.config.ids[numeric]).marking?.integer ? "-2" : "-2.5";
          await number.fill(value);
          await number.press("Enter");
          assert.equal(await page.getByRole("dialog").count(), 0);
          await page.reload();
          await number.waitFor();
          assert.equal(await number.inputValue(), value);
          await page.unroute(changes);
          await button("Submit test").click();
          await button("Confirm submission").click();
          await page.getByRole("heading", { name: "Question review" }).waitFor();
          const result = await call("/attempts/" + attempt.id);
          assert.equal(result.responses[attempt.config.ids[1]].value, "1");
          assert.equal(result.responses[attempt.config.ids[numeric]].value, value);
        }
        console.log(JSON.stringify({
          build, mode: input.source, samples: samples.slice(0, 6), requests: timingRequests,
          imagesRequestedBeforeSelection,
          highestImagesPerFetchedPrompt: Math.max(0, ...imageCounts.values()),
          ...(build === "optimized" && { failedImageRetryReloadAndSubmission: "passed" }),
        }));
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
