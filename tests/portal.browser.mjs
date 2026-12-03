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
    await page.reload();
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
    await button("Bookmark question").first().click();
    await assertFits();
    await button("Reattempt").click();
    await heading("Question 1").waitFor();
    assert.equal(await page.getByRole("radio").nth(1).isChecked(), false);
    await button("Exit").click();
    await button("Exit to history").click();
    await heading("Test history").waitFor();
    assert.ok(
      await page
        .getByRole("table")
        .getByText("In progress", { exact: true })
        .isVisible(),
    );
    assert.ok(
      await page
        .getByRole("table")
        .getByText("Completed", { exact: true })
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
    if (width === 1440) {
      await page.goto(url + "/practice?chapter=0-0");
      await button("Start practice").click();
      await heading("Question 1").waitFor();
      await page.getByRole("radio").nth(0).check();
      await button("Check answer").click();
      assert.ok(await page.getByText("Incorrect", { exact: true }).isVisible());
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
