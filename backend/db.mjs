import { MongoClient } from "mongodb";

export async function connect(env = process.env) {
  if (!env.MONGODB_URI || !env.MONGODB_DB)
    throw new Error("Set MONGODB_URI and MONGODB_DB.");
  const client = new MongoClient(env.MONGODB_URI, {
    ignoreUndefined: true,
    maxPoolSize: 15,
    serverSelectionTimeoutMS: 5000,
  });
  await client.connect();
  const db = client.db(env.MONGODB_DB);
  return { client, db };
}

const string = { bsonType: "string" };
const object = { bsonType: "object" };
const date = { bsonType: "date" };
const array = { bsonType: "array" };
const schema = {
  users: {
    _id: string,
    email: string,
    name: string,
    password: object,
    created: date,
  },
  sessions: { _id: string, userId: string, expires: date },
  questions: {
    _id: string,
    paperId: string,
    meta: object,
    html: string,
    acceptedAnswers: array,
  },
  catalogue: {
    _id: string,
    papers: array,
    chapters: array,
    questions: array,
    importedAt: date,
  },
  attempts: {
    _id: string,
    owner: string,
    version: { bsonType: ["int", "long"] },
    attempt: object,
  },
  feedback: { userId: string, message: string, createdAt: date },
};

export async function ensureIndexes(db) {
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (collection) => collection.name,
    ),
  );
  for (const [name, properties] of Object.entries(schema)) {
    if (existing.has(name)) continue;
    try {
      await db.createCollection(name, {
        validator: {
          $jsonSchema: {
            bsonType: "object",
            required: Object.keys(properties),
            properties,
          },
        },
      });
    } catch (error) {
      if (error.code !== 48) throw error;
    }
  }
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db
      .collection("sessions")
      .createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    db.collection("attempts").createIndex({ owner: 1, "attempt.started": -1 }),
    db
      .collection("attempts")
      .createIndex({ owner: 1, "attempt.finished": 1, "attempt.deadline": 1 }),
    db.collection("questions").createIndex({ "meta.chapter": 1 }),
    db
      .collection("payment_orders")
      .createIndex({ checkoutKey: 1 }, { unique: true, sparse: true }),
    db
      .collection("payment_orders")
      .createIndex({ providerOrder: 1 }, { unique: true, sparse: true }),
    db
      .collection("payment_orders")
      .createIndex({ owner: 1, mode: 1, createdAt: -1 }),
  ]);
}
