import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, usingApi } from "../../services/api";

type Plan = "session" | "seasonal";
type Quote = { plan: Plan; regular: number; amount: number; coupon?: string };
type PlanOffer = Quote & { available: boolean };
type Order = {
  id: string;
  orderId: string;
  plan: Plan;
  amount: number;
  status: "pending" | "failed" | "captured" | "refunded";
  testExpiresAt?: number;
  testAccessActive: boolean;
};
type OpenOrder = Order & Quote & { key: string };
type Overview = { allowed: boolean; plans: PlanOffer[]; recent: Order[] };
type RazorpayReply = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};
type CheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
  name: string;
  description: string;
  theme: { color: string };
  handler: (result: RazorpayReply) => void;
  modal: { ondismiss: () => void };
};
type RazorpayCheckout = {
  open: () => void;
  on: (event: "payment.failed", listener: () => void) => void;
};
type RazorpayConstructor = new (options: CheckoutOptions) => RazorpayCheckout;

const titles = { session: "Session 1 Pass", seasonal: "Seasonal Pass" };
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const money = (amount: number) => currency.format(amount / 100);
let checkoutLoader: Promise<RazorpayConstructor> | undefined;
function loadCheckout() {
  if (checkoutLoader) return checkoutLoader;
  checkoutLoader = new Promise<RazorpayConstructor>((resolve, reject) => {
    const host = window as Window & { Razorpay?: RazorpayConstructor };
    if (host.Razorpay) {
      resolve(host.Razorpay);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const failed = () => {
      script.remove();
      reject(new Error("Razorpay Checkout could not load. Try again."));
    };
    const timeout = window.setTimeout(failed, 12000);
    script.onload = () => {
      window.clearTimeout(timeout);
      if (host.Razorpay) resolve(host.Razorpay);
      else failed();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      failed();
    };
    document.head.append(script);
  }).catch((error) => {
    checkoutLoader = undefined;
    throw error;
  });
  return checkoutLoader;
}
function message(order: Order) {
  if (order.status === "captured")
    return order.testAccessActive
      ? "Test payment verified. The test pass is active."
      : "Test payment verified. The test pass has expired.";
  if (order.status === "refunded")
    return "Test payment refunded. The test pass is inactive.";
  if (order.status === "failed")
    return "Payment failed. You can retry checkout.";
  return "Payment pending. Rankbit is waiting for Razorpay to confirm capture.";
}
const previewOffers: PlanOffer[] = [
  {
    plan: "session",
    regular: 19900,
    amount: 9900,
    coupon: "LASTMILE",
    available: false,
  },
  {
    plan: "seasonal",
    regular: 37900,
    amount: 18900,
    coupon: "LASTMILE",
    available: false,
  },
];
export default function Checkout() {
  const overview = useQuery({
    queryKey: ["payment-overview"],
    queryFn: () => api<Overview>("/api/payments"),
    enabled: usingApi,
    staleTime: 10000,
    gcTime: 0,
  });
  const [offer, setOffer] = useState<PlanOffer>();
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState("");
  const [quote, setQuote] = useState<Quote>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string>();
  const busyRef = useRef(false);

  useEffect(() => {
    if (!pending) return;
    let checks = 0;
    let running = false;
    let ignore = false;
    const timer = window.setInterval(async () => {
      if (running) return;
      running = true;
      try {
        const order = await api<Order>("/api/payments/orders/" + pending);
        if (!ignore && order.status !== "pending") {
          setNotice(message(order));
          setPending(undefined);
          void overview.refetch();
        }
      } catch {
        /* The manual status check remains available. */
      } finally {
        running = false;
        if (++checks >= 12) window.clearInterval(timer);
      }
    }, 5000);
    return () => {
      ignore = true;
      window.clearInterval(timer);
    };
  }, [pending, overview.refetch]);

  function select(plan: PlanOffer) {
    setOffer(plan);
    setQuote(plan);
    setCode("");
    setApplied("");
    setNotice("");
  }
  async function apply(event: FormEvent) {
    event.preventDefault();
    if (!offer || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const value = code.trim().toUpperCase();
      setQuote(
        await api<Quote>("/api/payments/quote", "POST", {
          plan: offer.plan,
          code: value || undefined,
        }),
      );
      setApplied(value);
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not apply coupon.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function pay() {
    if (!offer || !quote || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice("");
    try {
      const Razorpay = await loadCheckout();
      const order = await api<OpenOrder>("/api/payments/orders", "POST", {
        plan: offer.plan,
        code: applied || undefined,
      });
      setQuote(order);
      if (order.amount !== quote.amount) {
        setNotice("The price changed. Review the new total before continuing.");
        busyRef.current = false;
        setBusy(false);
        return;
      }
      let handled = false;
      let failed = false;
      const finish = () => {
        busyRef.current = false;
        setBusy(false);
      };
      const checkout = new Razorpay({
        key: order.key,
        order_id: order.orderId,
        amount: order.amount,
        currency: "INR",
        name: "Rankbit",
        description: titles[order.plan] + " · Test Mode",
        theme: { color: "#bf801c" },
        handler: async (result) => {
          handled = true;
          setNotice("Verifying payment…");
          try {
            const verified = await api<Order>(
              "/api/payments/orders/" + order.id + "/confirm",
              "POST",
              {
                orderId: result.razorpay_order_id,
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              },
            );
            setNotice(message(verified));
            if (verified.status === "pending") setPending(order.id);
          } catch {
            setNotice(
              "Payment confirmation is pending. Checking with Razorpay.",
            );
            setPending(order.id);
          } finally {
            void overview.refetch();
            finish();
          }
        },
        modal: {
          ondismiss: () => {
            if (!handled) {
              setNotice(
                failed
                  ? "Payment failed. You can retry checkout."
                  : "Checkout cancelled. You can resume this order.",
              );
              finish();
              void overview.refetch();
            }
          },
        },
      });
      checkout.on("payment.failed", () => {
        failed = true;
        setNotice("Payment failed. You can retry from checkout.");
      });
      checkout.open();
    } catch (error) {
      busyRef.current = false;
      setBusy(false);
      setNotice(
        error instanceof Error ? error.message : "Unable to open checkout.",
      );
    }
  }
  async function checkStatus(id: string) {
    try {
      const order = await api<Order>("/api/payments/orders/" + id);
      setNotice(message(order));
      if (order.status === "pending") setPending(id);
      void overview.refetch();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Unable to check payment status.",
      );
    }
  }
  return (
    <>
      <div className="grid two">
        {(overview.data?.plans ?? (!usingApi ? previewOffers : [])).map(
          (plan) => (
            <article className="panel" key={plan.plan}>
              <h2>{titles[plan.plan]}</h2>
              <p className="price">
                {plan.amount !== plan.regular && (
                  <del>{money(plan.regular)}</del>
                )}{" "}
                {money(plan.amount)}
              </p>
              {plan.coupon && <p>{plan.coupon} auto-applied</p>}
              {plan.available ? (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => select(plan)}
                >
                  Choose {titles[plan.plan]}
                </button>
              ) : (
                <p>
                  {usingApi
                    ? "Checkout unavailable for this account or pass."
                    : "Checkout is available in the student portal."}
                </p>
              )}
            </article>
          ),
        )}
      </div>
      {usingApi && overview.isPending && <p role="status">Loading passes…</p>}
      {overview.isError && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void overview.refetch()}
        >
          Retry loading passes
        </button>
      )}
      {offer && quote && (
        <section className="panel">
          <h2>{titles[offer.plan]}</h2>
          <p>Razorpay Test Mode. No real charge or paid account access.</p>
          <form onSubmit={apply} className="row wrap">
            <label>
              Coupon code
              <input
                value={code}
                maxLength={32}
                onChange={(e) => setCode(e.target.value)}
                placeholder={quote.coupon ?? "Optional"}
              />
            </label>
            <button className="button secondary" disabled={busy}>
              Apply coupon
            </button>
          </form>
          <p>
            {quote.coupon && quote.coupon + " applied · "}
            {money(quote.amount)}
          </p>
          <button
            type="button"
            className="button primary"
            disabled={busy || code.trim().toUpperCase() !== applied}
            onClick={() => void pay()}
          >
            Pay {money(quote.amount)} in Test Mode
          </button>
        </section>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {!!overview.data?.recent.length && (
        <section className="panel">
          <h2>Recent test payments</h2>
          {overview.data.recent.map((order) => (
            <div key={order.id} className="row wrap between">
              <p>
                {titles[order.plan]} · {message(order)}
              </p>
              {order.status !== "refunded" && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => void checkStatus(order.id)}
                >
                  Check status
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
