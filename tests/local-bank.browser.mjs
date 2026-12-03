import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = process.env.RANKBIT_TEST_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({ channel: "msedge" });
const api = async (route, ids = []) => {
  const response = await fetch(
    url +
      "/__rankbit/" +
      route +
      "?" +
      new URLSearchParams(ids.map((id) => ["id", id])),
  );
  assert.ok(response.ok, route + " returned " + response.status);
  return response.json();
};

try {
  const summary = await api("catalogue");
  assert.equal(summary.papers.length, 106);
  assert.equal(summary.questions.length, 8022);
  assert.equal(summary.chapters.length, 86);
  const metadata = new Map(
    summary.questions.map((question) => [question.id, question]),
  );
  assert.equal(
    summary.questions.filter((question) => question.gradingPending).length,
    43,
  );
  assert.ok(
    summary.questions.every(
      (question) => !("answer" in question) && !("html" in question),
    ),
  );
  assert.equal(
    (
      await fetch(
        url +
          "/data/data_final/2026/jee-main-2026-online-21st-january-evening-shift.json",
      )
    ).status,
    403,
  );
  const paper = summary.papers.find(
    (paper) =>
      paper.pendingCount &&
      paper.questionIds.some((id) => metadata.get(id).multiple),
  );
  assert.ok(paper);
  const batch = await api("questions", paper.questionIds);
  const local = new Map(batch.map((question) => [question.id, question]));
  const keys = new Map(
    (await api("keys", paper.questionIds)).map((q) => [q.id, q]),
  );
  const idFor = (predicate) =>
    paper.questionIds.find((id) => predicate(local.get(id), keys.get(id)));
  const svg = idFor((q) =>
    [q.html, ...(q.options ?? [])].some(
      (html) => html.includes("<svg") && html.includes("<use"),
    ),
  );
  const withImage = idFor((q) =>
    [q.html, ...(q.options ?? [])].some((html) => html.includes("<img ")),
  );
  const pending = idFor((q) => q.gradingPending && q.multiple);
  const graded = idFor((q, k) => q.kind === "mcq" && Boolean(k.answer));
  const number = idFor((q, k) => q.kind === "numerical" && Boolean(k.answer));
  assert.ok(svg && withImage && pending && graded && number);
  assert.ok(
    batch.every(
      (question) => !("answer" in question) && !("explanationHtml" in question),
    ),
  );

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const go = async (id) => {
    const index = paper.questionIds.indexOf(id) + 1;
    await page
      .getByRole("button", { name: new RegExp("^Question " + index + ",") })
      .click();
    await heading("Question " + index).waitFor();
    await page.locator(".question-panel .question-content").waitFor();
  };
  const fit = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  const chapterLink = "/practice?chapter=" + encodeURIComponent(summary.chapters[0].id);
  await page.goto(url + chapterLink);
  await button("Explore with demo account").click();
  await heading("Chapter-wise practice").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("chapter"), summary.chapters[0].id);
  await page.goto(url);
  await heading("Welcome, Arun.").waitFor();
  await page.getByRole("link", { name: "Browse papers" }).click();
  await heading("Previous-year papers").waitFor();
  assert.ok(
    !(await page.getByText(/papers from the local question bank/).isVisible()),
  );
  for (const year of [2022, 2023, 2024, 2025, 2026]) {
    await button(String(year)).click();
    assert.equal(
      await page.locator(".paper").count(),
      summary.papers.filter((p) => Number(p.date.slice(0, 4)) === year).length,
    );
  }
  await page.goto(url + "/papers/" + paper.id);
  await button("Start exam").click();
  await go(svg);
  const equation = page.locator(".question-panel svg use[href]").first();
  await equation.waitFor({ state: "attached" });
  assert.ok(
    await equation.evaluate((node) => {
      const ref = node.getAttribute("href");
      return (
        ref?.startsWith("#rb-") &&
        Boolean(document.getElementById(ref.slice(1))) &&
        node.getBBox().width > 0
      );
    }),
  );
  await go(withImage);
  const image = page
    .locator('.question-panel img[src^="/__rankbit/images/"]')
    .first();
  await image.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const image = document.querySelector(
      '.question-panel img[src^="/__rankbit/images/"]',
    );
    return image?.complete && image.naturalWidth > 0;
  });
  await fit();
  await go(pending);
  await page.getByRole("checkbox").nth(0).check();
  await page.getByRole("checkbox").nth(1).check();
  await page.reload();
  await page.getByRole("checkbox").nth(1).waitFor();
  assert.ok(await page.getByRole("checkbox").nth(0).isChecked());
  assert.ok(await page.getByRole("checkbox").nth(1).isChecked());
  await go(graded);
  const wrong = (Number(keys.get(graded).answer) + 1) % 4;
  await page.getByRole("radio").nth(wrong).check();
  await button("Bookmark question").click();
  await go(number);
  await page
    .getByRole("textbox", { name: "Numerical answer" })
    .fill(keys.get(number).answer);
  await button("Submit test").click();
  await button("Confirm submission").click();
  await heading("Question review").waitFor();
  const maximum = [...keys.values()]
    .filter((q) => !q.gradingPending)
    .reduce((sum, q) => sum + q.marking.correct, 0);
  const score =
    keys.get(number).marking.correct + keys.get(graded).marking.incorrect;
  assert.ok(
    await page.getByText(score + " / " + maximum, { exact: true }).isVisible(),
  );
  await page.getByLabel("Outcome").selectOption("pending");
  await page.getByText("Answer key pending", { exact: true }).first().waitFor();
  await fit();
  console.log(
    "Local catalogue, inline equations, diagrams, response recovery, provisional scoring and review passed",
  );

  await page.goto(url + "/mistakes");
  await page.getByText("Review previous answer", { exact: true }).click();
  assert.ok(await page.getByText(/1 incorrect attempt/).isVisible());
  await page.goto(url + "/bookmarks");
  await button("Remove bookmark").waitFor();
  await button("Practise question").click();
  await page.getByRole("radio").nth(wrong).check();
  await button("Check answer").click();
  await page.getByText("Incorrect", { exact: true }).waitFor();
  await button("Exit").click();
  await button("Exit to history").click();
  await heading("Test history").waitFor();
  const chapter = metadata.get(graded).chapter;
  await page.goto(url + "/practice?chapter=" + encodeURIComponent(chapter));
  await page.getByLabel("Question count").fill("1");
  await button("Start practice").click();
  await page.locator(".question-panel .question-content").waitFor();
  await button("Exit").click();
  await button("Exit to history").click();
  await heading("Test history").waitFor();
  await page.goto(url + "/custom");
  await page.getByLabel("Question type").selectOption("multiple");
  await page.getByLabel("Question count").fill("1");
  await button("Start custom test").click();
  await page.getByRole("checkbox").first().waitFor();
  await button("Exit").click();
  await button("Exit to history").click();
  await heading("Test history").waitFor();
  for (const [route, title] of [
    ["analytics", "Performance analytics"],
    ["weak-chapters", "Weak chapters"],
    ["settings", "Settings"],
    ["subscription", "My subscription"],
    ["support", "Help and support"],
  ]) {
    await page.goto(url + "/" + route);
    await heading(title).waitFor();
    await fit();
  }
  await page.goto(url + "/subscription");
  await button("Activate 24-hour trial").click();
  await button("Mock checkout").first().click();
  await page.getByLabel("Payment result").selectOption("failed");
  await button("Apply simulation").click();
  await heading("Payment failed").waitFor();
  await page.getByRole("heading", {name: /^Trial.*left$/}).waitFor();
  await button("Mock checkout").first().click();
  assert.equal(await page.getByLabel("Payment result").inputValue(), "success");
  await button("Apply simulation").click();
  await heading("Active Session 1 Pass").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + "/papers/" + paper.id);
  await button("Start exam").click();
  await page.locator(".question-panel .question-content").waitFor();
  await button("Question palette").click();
  await heading("Question palette").waitFor();
  await fit();
  assert.deepEqual(errors, []);
  console.log(
    "Local practice, custom tests, bookmarks, mistakes, history, analytics, account flows and mobile palette passed",
  );
} finally {
  await browser.close();
}
