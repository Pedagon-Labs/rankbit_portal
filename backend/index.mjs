import { paymentSettings } from "./payments.mjs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { localAssets } from "./assets.mjs";
import { createApp } from "./app.mjs";
import { connect, ensureIndexes } from "./db.mjs";

const env = process.env;
const production = env.NODE_ENV === "production";
const allowedOrigins = (env.FRONTEND_ORIGINS ?? "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
if (
  !allowedOrigins.length ||
  allowedOrigins.some((value) => {
    try {
      const url = new URL(value);
      return url.origin !== value || (production && url.protocol !== "https:");
    } catch {
      return true;
    }
  })
)
  throw new Error("FRONTEND_ORIGINS must contain exact origins.");
const { client, db } = await connect();
try {
  await ensureIndexes(db);
  const assets = await localAssets(resolve(env.RANKBIT_DATA_DIR ?? "data"));
  const app = createApp({
    db,
    assets,
    allowedOrigins,
    secureCookies: production,
    trustProxy: production,
    razorpay: paymentSettings(env),
  });
  const server = createServer(app);
  server.listen(Number(env.PORT ?? 3001), "127.0.0.1", () =>
    console.log("Rankbit API listening on " + server.address().port),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close(() => void client.close()));
} catch (error) {
  await client.close();
  throw error;
}
