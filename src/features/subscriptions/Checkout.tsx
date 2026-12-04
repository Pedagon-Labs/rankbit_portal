import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ShieldCheck, Ticket, Tag } from "lucide-react";
import "./checkout.css";
import { api, usingApi } from "../../services/api";
import { refreshAccess, useProfile } from "../../stores/portal";

type Plan = "session" | "seasonal";
type Quote = { plan: Plan; regular: number; amount: number; coupon?: string };
type PlanOffer = Quote & { available: boolean };
type Order = {
  id: string;
  orderId: string;
  plan: Plan;
  amount: number;
  status: "pending" | "cancelled" | "failed" | "captured" | "refunded";
  mode?: "test" | "live";
  expiresAt?: number;
  testExpiresAt?: number;
  testAccessActive: boolean;
};
type OpenOrder = Order & Quote & { key: string };
type Overview = { allowed: boolean; mode?: "test" | "live"; plans: PlanOffer[]; recent: Order[] };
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
  if (order.mode === "live" && order.status === "captured")
    return (order.expiresAt ?? 0) > Date.now()
      ? "Payment verified. Your pass is active."
      : "Payment verified. The pass validity period has ended.";
  if (order.mode === "live" && order.status === "refunded")
    return "Payment refunded. Access from this payment has ended.";
  if (order.status === "cancelled") return "Checkout cancelled. You can resume this order.";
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
    regular: 39900,
    amount: 18900,
    coupon: "LASTMILE",
    available: false,
  },
];
export default function Checkout() {
  const owner = useProfile()?.user.id;
  const overview = useQuery({
    queryKey: ["payment-overview", owner],
    queryFn: () => api<Overview>("/api/payments"),
    enabled: usingApi,
    staleTime: 10000,
    gcTime: 0,
  });
  const live = overview.data?.mode === "live";
  const updateAccess = (order: Order) => {
    if (owner && order.mode === "live" && ["captured", "refunded"].includes(order.status))
      void refreshAccess(owner).catch(() => undefined);
  };
  const [selected, setSelected] = useState<Plan>();
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState("");
  const [override, setQuote] = useState<Quote>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string>();
  const busyRef = useRef(false);
  const offers = overview.data?.plans ?? (!usingApi ? previewOffers : []);
  const offer =
    offers.find((plan) => plan.plan === selected && plan.available) ??
    offers.find((plan) => plan.available);
  const quote = override?.plan === offer?.plan ? (override ?? offer) : offer;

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
        if (!ignore && owner && order.mode === "live" && ["captured", "refunded"].includes(order.status))
          void refreshAccess(owner).catch(() => undefined);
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
  }, [pending, overview.refetch, owner]);

  function select(plan: PlanOffer) {
    setSelected(plan.plan);
    setQuote(undefined);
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
          ...(live && { mode: "live" }),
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
        ...(live && { mode: "live" }),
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
        description: titles[order.plan] + (live ? " · Live QA" : " · Test Mode"),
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
            updateAccess(verified);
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
              if (!failed && order.mode === "live")
                void api("/api/payments/orders/" + order.id + "/cancel", "POST")
                  .catch(() => undefined);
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
      updateAccess(order);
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
      {offers.length > 0 && (
        <div className="checkout-layout">
          <section
            className="panel checkout-plans"
            aria-labelledby="pass-heading"
          >
            <header className="checkout-heading">
              <h2 id="pass-heading">Choose a pass</h2>
              <p>One-time purchase. Choose one pass for this order.</p>
            </header>
            <fieldset className="pass-options">
              <legend className="sr-only">Study pass</legend>
              {offers.map((plan) => {
                const Icon = plan.plan === "session" ? CalendarDays : Ticket;
                return (
                  <label className="pass-option" key={plan.plan}>
                    <input
                      type="radio"
                      name="rankbit-pass"
                      aria-label={titles[plan.plan]}
                      checked={offer?.plan === plan.plan}
                      disabled={busy || !plan.available}
                      onChange={() => select(plan)}
                    />
                    <span className="checkout-icon">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span className="pass-name">
                      <strong>{titles[plan.plan]}</strong>
                      <small>
                        {plan.available
                          ? plan.plan === "session"
                            ? "January attempt"
                            : "January and April attempts"
                          : "Unavailable for checkout"}
                      </small>
                    </span>
                    <span className="pass-price">
                      {plan.amount !== plan.regular && (
                        <del>{money(plan.regular)}</del>
                      )}
                      <strong>{money(plan.amount)}</strong>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          </section>

          <section
            className="panel checkout-summary"
            aria-labelledby="order-heading"
            aria-live="polite"
          >
            <header className="checkout-heading">
              <h2 id="order-heading">Order summary</h2>
              {offer && <p>{titles[offer.plan]}</p>}
            </header>
            {quote ? (
              <>
                <dl className="checkout-breakdown">
                  <div>
                    <dt>Pass price</dt>
                    <dd>{money(quote.regular)}</dd>
                  </div>
                  {quote.coupon && (
                    <div className="checkout-discount">
                      <dt>
                        <Tag size={15} aria-hidden="true" /> {quote.coupon}
                        {quote.coupon === "LASTMILE" && !applied
                          ? " auto-applied"
                          : ""}
                      </dt>
                      <dd>−{money(quote.regular - quote.amount)}</dd>
                    </div>
                  )}
                </dl>
                {!live && <form onSubmit={apply} className="checkout-coupon">
                  <label htmlFor="rankbit-coupon">Coupon code</label>
                  <div>
                    <input
                      id="rankbit-coupon"
                      value={code}
                      maxLength={32}
                      disabled={busy}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="Enter a code"
                    />
                    <button
                      className="button secondary"
                      disabled={busy || code.trim().toUpperCase() === applied}
                    >
                      Apply
                    </button>
                  </div>
                </form>}
                <div className="checkout-total">
                  <span>Total</span>
                  <strong>{money(quote.amount)}</strong>
                </div>
                <button
                  type="button"
                  className="button primary wide"
                  disabled={busy || code.trim().toUpperCase() !== applied}
                  onClick={() => void pay()}
                >
                  {busy
                    ? "Processing…"
                    : "Pay " + money(quote.amount) + (live ? " · Live QA" : " in Test Mode")}
                </button>
                <p className="checkout-footnote">
                  <ShieldCheck size={16} aria-hidden="true" />
                  {live ? "Razorpay Live QA · Real charge" : "Razorpay Test Mode · No real charge"}
                </p>
              </>
            ) : (
              <p className="checkout-footnote">
                There’s no pass available for this account.
              </p>
            )}
            {notice && (
              <p className="notice checkout-notice" role="status">
                {notice}
              </p>
            )}
          </section>
        </div>
      )}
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
      {!!overview.data?.recent.length && (
        <section className="panel">
          <h2>Recent payments</h2>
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
