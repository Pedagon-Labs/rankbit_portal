import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const site = process.env.RANKBIT_PAYMENT_TEST_SITE ?? "http://127.0.0.1:5183";
const browser = await chromium.launch({ channel: "msedge" });
try {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript(() => {
      window.Razorpay = class {
        constructor(options) {
          this.options = options;
        }
        on(event, handler) {
          if (event === "payment.failed") this.failure = handler;
        }
        open() {
          const modal = document.createElement("div");
          modal.setAttribute("role", "dialog");
          for (const title of [
            "Succeed test payment",
            "Fail test payment",
            "Cancel test payment",
          ]) {
            const button = document.createElement("button");
            button.textContent = title;
            button.onclick = () => {
              modal.remove();
              if (title.startsWith("Succeed"))
                this.options.handler({
                  razorpay_payment_id: "pay_fixture",
                  razorpay_order_id: "order_fixture",
                  razorpay_signature: "fixture",
                });
              else {
                if (title.startsWith("Fail")) this.failure();
                this.options.modal.ondismiss();
              }
            };
            modal.append(button);
          }
          document.body.append(modal);
        }
      };
    });
    let orderRequests = 0;
    let confirmations = 0;
    const offer = {
      plan: "seasonal",
      regular: 39900,
      amount: 18900,
      coupon: "LASTMILE",
      available: true,
    };
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let data;
      if (path === "/api/profile")
        data = {
          user: {
            id: "fixture",
            email: "test@example.test",
            name: "Test",
            target: "January session",
          },
          attempts: [],
          bookmarks: [],
        };
      else if (path === "/api/catalogue")
        data = { papers: [], chapters: [], questions: [] };
      else if (path === "/api/payments")
        data = {
          mode: "test",
          allowed: true,
          plans: [
            { ...offer, plan: "session", regular: 19900, amount: 9900 },
            offer,
          ],
          recent: [],
        };
      else if (path === "/api/payments/quote")
        data = { ...offer, amount: 35000, coupon: "OTHER" };
      else if (path === "/api/payments/orders") {
        orderRequests++;
        assert.deepEqual(route.request().postDataJSON(), {
          plan: "seasonal",
          code: "OTHER",
        });
        data = {
          ...offer,
          amount: 35000,
          coupon: "OTHER",
          id: "rb_fixture",
          orderId: "order_fixture",
          key: "rzp_test_fixture",
        };
      } else if (path.endsWith("/confirm")) {
        confirmations++;
        data = {
          id: "rb_fixture",
          status: "captured",
          plan: "seasonal",
          testAccessActive: true,
        };
      } else throw new Error("Unexpected request " + path);
      await route.fulfill({ json: data });
    });
    await page.goto(site + "/subscription");
    const get = (name) => page.getByRole("button", { name, exact: true });
    await page
      .getByRole("radio", { name: "Session 1 Pass", exact: true })
      .check();
    await get("Pay ₹99 in Test Mode").waitFor();
    await page
      .getByRole("radio", { name: "Seasonal Pass", exact: true })
      .check();
    assert.equal(
      await page
        .getByRole("radio", { name: "Session 1 Pass", exact: true })
        .isChecked(),
      false,
    );
    await page.getByRole("textbox", { name: "Coupon code" }).fill("OTHER");
    await get("Apply").click();
    const pay = get("Pay ₹350 in Test Mode");
    await pay.click();
    await get("Cancel test payment").click();
    await page.getByText(/Checkout cancelled/).waitFor();
    await pay.click();
    await get("Fail test payment").click();
    await page.getByText(/Payment failed. You can retry checkout/).waitFor();
    await pay.click();
    await get("Succeed test payment").click();
    await page
      .getByText(/Test payment verified. The test pass is active/)
      .waitFor();
    assert.equal(orderRequests, 3);
    assert.equal(confirmations, 1);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log(
      viewport.width +
        "px checkout confirmation, failure and cancellation passed",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
