import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = process.env.RANKBIT_TEST_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch(
  process.env.RANKBIT_BROWSER_PATH
    ? { executablePath: process.env.RANKBIT_BROWSER_PATH }
    : { channel: "msedge" },
);
try {
  for (const [width, height] of [
    [1440, 900],
    [820, 900],
    [390, 844],
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("dialog", (dialog) => dialog.accept());
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = (name) => page.getByRole("heading", { name, exact: true });
    const assertFits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "Page has horizontal overflow at " + width,
      );
    await page.goto(url);
    await button("Explore with demo account").click();
    await heading("Welcome, Arun.").waitFor();
    await assertFits();
    if (width < 800) {
      await button("Open navigation").click();
      await page.getByRole("navigation", { name: "Main navigation" }).waitFor();
      await button("Close navigation").last().click();
    }
    if (process.env.RANKBIT_SCREENSHOTS)
      await page.screenshot({
        path: process.env.RANKBIT_SCREENSHOTS + "/rankbit-" + width + ".png",
        fullPage: true,
      });
    await button("Toggle theme").click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.getByRole("link", { name: "Browse papers" }).click();
    await heading("Previous-year papers").waitFor();
    await page.getByRole("link", { name: "View paper" }).first().click();
    await button("Start exam").click();
    await heading("Question 1").waitFor();
    await page.getByRole("radio").nth(1).check();
    await button("Mark for review").click();
    await button("Save and next").click();
    await page.getByRole("textbox", { name: "Numerical answer" }).fill("10");
    await button("Previous").click();
    await button("Save and next").click();
    await heading("Question 2").waitFor();
    assert.equal(
      await page
        .getByRole("textbox", { name: "Numerical answer" })
        .inputValue(),
      "10",
    );
    await assertFits();
    if (width < 800) {
      await button("Question palette").click();
      await heading("Question palette").waitFor();
    }
    await button("Submit test").click();
    await page.getByRole("dialog").waitFor();
    await button("Confirm submission").click();
    await heading("Question review").waitFor();
    assert.ok(await page.getByText("8 / 36", { exact: true }).isVisible());
    const overall = page.getByRole("region", { name: "Performance overview" });
    const reviewPanel = page.getByRole("region", { name: "Question review" });
    const reviewPalette = reviewPanel.getByRole("complementary", { name: "Question palette" });
    assert.equal(await reviewPalette.getByRole("button").count(), 9);
    await reviewPalette.getByRole("button", { name: /^Question 9,/ }).click();
    await reviewPanel.getByRole("heading", { name: "Question 9", exact: true }).waitFor();
    await reviewPanel.locator(".question-content").waitFor();
    await overall.getByRole("button", { name: /^correct /i }).click();
    assert.equal(await reviewPanel.getByLabel("Outcome").inputValue(), "correct");
    assert.equal(await reviewPanel.locator(".study-question").count(), 1);
    await reviewPanel.getByLabel("Outcome").selectOption("");
    const firstQuestion = reviewPanel.locator(".study-question h3");
    const started = performance.now();
    await reviewPanel.getByRole("button", { name: "Next", exact: true }).click();
    await firstQuestion.filter({ hasText: "Question 2" }).waitFor();
    await reviewPanel.locator(".question-content").waitFor();
    const elapsed = performance.now() - started;
    await reviewPanel.getByRole("button", { name: "Previous", exact: true }).click();
    await firstQuestion.filter({ hasText: "Question 1" }).waitFor();
    for (const subject of ["Physics", "Chemistry", "Mathematics"]) {
      await button("Performance breakdown").click();
      await page.getByText("Chapter-wise analysis", { exact: true }).click();
      const chapterAnalysis = page.locator("details").filter({ has: page.getByText("Chapter-wise analysis", { exact: true }) }).first();
      await chapterAnalysis.locator("summary").filter({ hasText: new RegExp("^" + subject) }).click();
      await chapterAnalysis.locator("details[open] .study-list").waitFor();
      await chapterAnalysis.locator("details[open] .study-list button").first().click();
      assert.equal(await reviewPanel.getByLabel("Subject").inputValue(), subject);
      assert.notEqual(await reviewPanel.getByLabel("Chapter").inputValue(), "");
    }
    await reviewPanel.getByLabel("Subject").selectOption("");
    await page.locator(".study-report-header").scrollIntoViewIfNeeded();
    if (process.env.RANKBIT_SCREENSHOTS)
      await page.screenshot({ path: process.env.RANKBIT_SCREENSHOTS + "/report-" + width + ".png", fullPage: true });
    console.log(width + "px report navigation: " + elapsed.toFixed(1) + "ms (pointer action through rendered content)");
    await button("Bookmark question").first().click();
    await assertFits();
    await button("Reattempt").click();
    await heading("Question 1").waitFor();
    assert.equal(await page.getByRole("radio").nth(1).isChecked(), false);
    await button("Exit").click();
    await button("Submit and exit").click();
    await heading("Question review").waitFor();
    await button("Reattempt").click();
    await heading("Question 1").waitFor();
    await page.getByRole("radio").nth(1).check();
    await page.reload();
    await heading("Question review").waitFor();
    await page.goto(url + "/history");
    await heading("Test history").waitFor();
    assert.equal(await page.getByRole("table").getByText("In progress", { exact: true }).count(), 0);
    assert.ok(
      await page
        .getByRole("table")
        .getByText("Completed", { exact: true })
        .first()
        .isVisible(),
    );
    for (const route of [
      "practice",
      "custom",
      "bookmarks",
      "mistakes",
      "weak-chapters",
      "analytics",
      "subscription",
      "settings",
      "support",
    ]) {
      await page.goto(url + "/" + route);
      await page.locator("main h1").waitFor();
      await assertFits();
    }
    await page.goto(url + "/practice?chapter=0-0");
    assert.equal(new URL(page.url()).pathname, "/practice");
    await page.getByRole("button", { name: /^Question 1\b/ }).click();
    await page.locator(".question-content").waitFor();
    assert.equal(await page.getByText("Answer and explanation", { exact: true }).count(), 0);
    await button("Show answer & explanation").click();
    await heading("Answer and explanation").waitFor();
    await assertFits();
    if (process.env.RANKBIT_SCREENSHOTS)
      await page.screenshot({ path: process.env.RANKBIT_SCREENSHOTS + "/practice-" + width + ".png", fullPage: true });
    await page.goto(url + "/custom");
    await heading("Test configuration").waitFor();
    if (width === 1440) {
      const chapters = page.locator(".custom-builder-layout .chapter-pills");
      await chapters.evaluate(node => { node.scrollTop = node.scrollHeight; });
      assert.equal(await page.locator(".builder").evaluate(node => getComputedStyle(node).position), "sticky");
      assert.ok(await button("Start custom test").isVisible());
    }
    if (process.env.RANKBIT_SCREENSHOTS)
      await page.screenshot({ path: process.env.RANKBIT_SCREENSHOTS + "/custom-" + width + ".png", fullPage: true });
    if (width === 1440) {
      await page.goto(url + "/practice?chapter=0-0");
      await button("Test mode").click();
      await button("Start practice").click();
      await heading("Question 1").waitFor();
      await page.getByRole("radio").nth(0).check();
      await button("Check answer").click();
      await page.getByText("Incorrect", { exact: true }).waitFor();
      await button("Submit test").click();
      await button("Confirm submission").click();
      await heading("Question review").waitFor();
      await page.goto(url + "/mistakes");
      await page.getByText("Review previous answer", { exact: true }).click();
      assert.ok(await page.getByText(/1 incorrect attempt/).isVisible());
      await page.goto(url + "/bookmarks");
      await button("Remove bookmark").waitFor();
      await page.goto(url + "/analytics");
      await heading("Score trend").waitFor();
      await assertFits();
      await page.goto(url + "/custom");
      await button("Start custom test").click();
      await heading("Question 1").waitFor();
      await page.goBack();
      await page.getByRole("dialog").waitFor();
      await button("Continue assessment").click();
      await heading("Question 1").waitFor();
      await button("Exit").click();
      await button("Exit to history").click();
      await heading("Test history").waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "Assessment lifecycle and route layout passed at " +
        width +
        " × " +
        height,
    );
  }

  const page = await browser.newPage();
  await page.goto(url + "/signup");
  await page.getByLabel("Name", { exact: true }).fill("Test Student");
  await page.getByLabel("Email", { exact: true }).fill("student@rankbit.test");
  await page.getByLabel("Password", { exact: true }).fill("dev-test-123");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByRole("heading", { name: "Welcome, Test." }).waitFor();
  await page.goto(url + "/custom");
  const start = page.getByRole("button", { name: "Start custom test" });
  await start.waitFor();
  assert.equal(await start.isEnabled(), false);
  await page.goto(url + "/subscription");
  await page.getByRole("button", { name: "Activate 24-hour trial" }).click();
  await page.getByRole("heading", { name: /Trial.*left/ }).waitFor();
  await page.goto(url + "/custom");
  await page.getByLabel("Timed session").check();
  await page.getByLabel("Minutes", { exact: true }).fill("1");
  await page.clock.install();
  await start.click();
  await page.getByRole("heading", { name: "Question 1" }).waitFor();
  await page.clock.fastForward(62_000);
  await page.getByRole("heading", { name: "Question review" }).waitFor();
  console.log("Mock signup, trial gating and automatic submission passed");
} finally {
  await browser.close();
}
