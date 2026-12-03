import { resolve } from "node:path";
import { open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildIndex, parse } from "../server/rankbit-data.mjs";
import { localAssets, imageReference } from "./assets.mjs";
import { connect, ensureIndexes } from "./db.mjs";

export async function importBank(root, db, { expectedHolds = 43 } = {}) {
  const { lookup, summary, holds } = await buildIndex(root);
  if (!summary.papers.length || holds.length !== expectedHolds)
    throw new Error(
      "Unexpected question bank or grading hold count: " + holds.length,
    );
  const assets = await localAssets(root);
  const images = new Set();
  async function readPaper(paper) {
    const path = lookup.get(paper.questionIds[0]).path;
    const rows = await parse(path);
    return paper.questionIds.map((id) => {
      const { index, item, answer } = lookup.get(id);
      const row = rows[index];
      if (id !== row.paper_id + ":" + row.source_id)
        throw new Error("Source changed during import: " + id);
      return {
        _id: id,
        paperId: paper.id,
        meta: item,
        html: row.question_html,
        options: row.options?.map((option) => option.content),
        optionLabels: row.options?.map((option) => option.label),
        acceptedAnswers: answer,
        explanationHtml: row.solution_html || null,
        showExplanation: row.solution_status === "source_available",
        source: {
          sourceId: row.source_id,
          sourceUrl: row.source_url,
          gradingMode: row.grading_mode,
          answerStatus: row.answer_status,
        },
      };
    });
  }
  for (const paper of summary.papers)
    for (const q of await readPaper(paper))
      for (const html of [q.html, q.explanationHtml, ...(q.options ?? [])])
        for (const match of (html ?? "").matchAll(imageReference))
          images.add(match[1]);

  const missing = [];
  const inspected = new Set();
  for (const name of images) {
    const asset = await assets.find(name);
    if (!asset) {
      missing.push(name);
      continue;
    }
    if (asset.type !== "image/webp" || inspected.has(asset.path)) continue;
    const handle = await open(asset.path, "r");
    try {
      const signature = Buffer.alloc(12);
      await handle.read(signature);
      if (
        signature.toString("ascii", 0, 4) !== "RIFF" ||
        signature.toString("ascii", 8, 12) !== "WEBP"
      )
        missing.push(name + " (invalid WebP header)");
    } finally {
      await handle.close();
    }
    inspected.add(asset.path);
  }
  if (missing.length)
    throw new Error(
      missing.length + " unresolved images: " + missing.slice(0, 12).join(", "),
    );
  if (db) {
    await ensureIndexes(db);
    for (const paper of summary.papers) {
      const docs = await readPaper(paper);
      await db.collection("questions").bulkWrite(
        docs.map((doc) => ({
          replaceOne: {
            filter: { _id: doc._id },
            replacement: doc,
            upsert: true,
          },
        })),
        { ordered: false },
      );
    }
    await db
      .collection("catalogue")
      .replaceOne(
        { _id: "current" },
        { _id: "current", ...summary, importedAt: new Date() },
        { upsert: true },
      );
  }
  return {
    papers: summary.papers.length,
    questions: summary.questions.length,
    chapters: summary.chapters.length,
    images: images.size,
    holds: holds.length,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const root = resolve(process.env.RANKBIT_DATA_DIR ?? "data");
  const connection = process.argv.includes("--validate-only")
    ? undefined
    : await connect();
  try {
    console.log(
      JSON.stringify(await importBank(root, connection?.db), null, 2),
    );
  } finally {
    await connection?.client.close();
  }
}
