import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import decisions from "./verified-grading.json" with { type: "json" };

const overrides = new Map(decisions.map(decision => [decision.paper_id + ":" + decision.source_id, decision]));
function applyDecision(row, id) {
  const decision = overrides.get(id);
  if (!decision) return row;
  for (const field of ["paper_id", "source_id", "year", "date", "shift", "type"])
    if (row[field] !== decision[field]) throw new Error("Grading decision identity mismatch: " + id + " (" + field + ")");
  return {...row, ...decision, answer_verified: true};
}

function confirmedBonus(row) {
  // NTA JEE Main 2026 Paper 1 awards four marks to all candidates for a dropped MCQ.
  return row.answer_verified === true && row.grading_mode === "verified_bonus" &&
    row.answer_status === "dropped" && row.year === 2026 && row.type === "mcq" ? 4 : undefined;
}

const subjects = ["Physics", "Chemistry", "Mathematics"];
const scheme = {
  mcq: { correct: 4, incorrect: -1 },
  numerical: { correct: 4, incorrect: -1 },
};
const assetName = /^[a-f0-9]{32}\.(?:png|webp|jpe?g|gif)$/i;
const convertedAssetName = /^(?:\d+_)?([a-f0-9]{32})\.webp$/i;

export async function indexConvertedImages(root) {
  const directory = join(root, "assets");
  const entries = await readdir(directory, { withFileTypes: true });
  const images = new Map();
  for (const entry of entries) {
    const match = entry.isFile() && convertedAssetName.exec(entry.name);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    if (images.has(hash)) throw new Error("Duplicate converted image: " + hash);
    images.set(hash, join(directory, entry.name));
  }
  return images;
}
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const marks = (value) => Number(String(value).replace("−", "-"));

function answerKeys(row) {
  if (
    row.grading_mode === "pending_review" ||
    row.grading_mode === "multiple_accepted_review"
  )
    return [];
  const accepted = row.accepted_answers?.length
    ? row.accepted_answers
    : [row.correct_answer];
  const keys = accepted
    .filter((value) => value != null)
    .map((value) => String(value).trim());
  if (row.type === "integer")
    return keys.filter(
      (value) => numberPattern.test(value) && Number.isFinite(Number(value)),
    );
  return keys
    .map((value) => {
      const labels = value
        .split(",")
        .map(
          (label) =>
            row.options?.findIndex((option) => option.label === label.trim()) ??
            -1,
        );
      return labels.some((index) => index < 0)
        ? undefined
        : labels.sort((a, b) => a - b).join(",");
    })
    .filter((value) => value !== undefined);
}

function metadata(row, id) {
  const kind = row.type === "integer" ? "numerical" : "mcq";
  const keys = answerKeys(row);
  const bonusMarks = confirmedBonus(row);
  const gradingPending = bonusMarks === undefined && (keys.length === 0 || row.grading_mode === "verified_bonus");
  return {
    id,
    kind,
    subject: row.subject,
    year: row.year,
    chapter: row.chapter_id,
    number: row.number,
    multiple: row.type === "mcqm" && row.grading_mode !== "multiple_accepted",
    gradingPending,
    gradingMode: row.grading_mode,
    answerVerification: gradingPending ? undefined : row.answer_verified === true ? "official" : "source",
    bonusMarks,
    syllabus:
      row.source_syllabus_status === "Out of syllabus"
        ? "source-removed"
        : "unverified",
    marking: {
      correct: Number.isFinite(marks(row.positive_marks))
        ? marks(row.positive_marks)
        : scheme[kind].correct,
      incorrect: Number.isFinite(marks(row.negative_marks))
        ? marks(row.negative_marks)
        : scheme[kind].incorrect,
      ...(kind === "numerical"
        ? {
            integer:
              keys.length > 0 &&
              keys.every((key) => Number.isInteger(Number(key))),
            tolerance: 0,
          }
        : {}),
    },
  };
}

export const parse = async (path) =>
  JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
function inferredSession(year, date) {
  const month = Number(date.slice(5, 7));
  return year === 2022 ? (month < 7 ? 1 : 2) : month < 4 ? 1 : 2;
}

export async function buildIndex(root, { useDecisions = true } = {}) {
  const catalogueRoot = join(root, "data_final");
  const files = (await readdir(catalogueRoot, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && /^20\d{2}$/.test(entry.name),
  );
  const papers = [],
    questions = [],
    chapters = new Map(),
    lookup = new Map(),
    holds = [];
  for (const { name: year } of files) {
    for (const name of (await readdir(join(catalogueRoot, year))).filter(
      (name) => name.endsWith(".json") && !name.endsWith(".partial.json"),
    )) {
      const path = join(catalogueRoot, year, name);
      const rows = await parse(path);
      const sample = rows[0];
      if (!sample) continue;
      const entries = rows.map((rawRow, index) => {
        const id = sample.paper_id + ":" + rawRow.source_id;
        const row = useDecisions ? applyDecision(rawRow, id) : rawRow;
        if (lookup.has(id)) throw new Error("Duplicate question ID: " + id);
        const item = metadata(row, id);
        if (item.gradingPending) holds.push({
          id, source_id: row.source_id, paper_id: row.paper_id, year: row.year, date: row.date,
          shift: row.shift, type: row.type, grading_mode: row.grading_mode,
        });
        if (!subjects.includes(item.subject))
          throw new Error("Unsupported subject: " + item.subject);
        lookup.set(id, { path, index, item, answer: answerKeys(row) });
        questions.push(item);
        if (row.chapter_id)
          chapters.set(row.chapter_id, {
            id: row.chapter_id,
            name: row.chapter_name,
            subject: row.subject,
          });
        return item;
      });
      entries.sort(
        (a, b) =>
          subjects.indexOf(a.subject) - subjects.indexOf(b.subject) ||
          Number(a.number) - Number(b.number),
      );
      papers.push({
        id: sample.paper_id,
        date: sample.date,
        session: sample.session ?? inferredSession(sample.year, sample.date),
        shift: sample.shift === "morning" ? 1 : 2,
        minutes: 180,
        questionIds: entries.map((item) => item.id),
        marking: scheme,
        pendingCount: entries.filter((item) => item.gradingPending).length,
      });
    }
  }
  papers.sort((a, b) => b.date.localeCompare(a.date) || a.shift - b.shift);
  return {
    lookup,
    holds: holds.sort((a,b) => a.id.localeCompare(b.id)),
    summary: {
      papers,
      questions,
      chapters: [...chapters.values()].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    },
  };
}

export function rankbitData() {
  return {
    name: "rankbit-local-data",
    configureServer(server) {
      const root = resolve(server.config.root, "data");
      let pendingIndex;
      let convertedImages;
      const files = new Map();
      const getFile = (path) => {
        if (!files.has(path)) {
          if (files.size >= 8) files.delete(files.keys().next().value);
          files.set(
            path,
            parse(path).catch((error) => {
              files.delete(path);
              throw error;
            }),
          );
        }
        return files.get(path);
      };
      const send = (res, data, status = 200) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify(data));
      };
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (!url.pathname.startsWith("/__rankbit/")) return next();
        if (req.method !== "GET")
          return send(res, { error: "Method unavailable." }, 405);
        try {
          if (url.pathname.startsWith("/__rankbit/images/")) {
            const name = url.pathname.slice("/__rankbit/images/".length);
            if (!assetName.test(name))
              return send(res, { error: "Image unavailable." }, 404);
            convertedImages ??= indexConvertedImages(root).catch((error) => {
              convertedImages = undefined;
              if (error.code === "ENOENT") return new Map();
              throw error;
            });
            const hash = name.slice(0, 32).toLowerCase();
            const path = (await convertedImages).get(hash) ?? join(root, "assets", "images", name);
            const file = await stat(path).catch(() => undefined);
            if (!file?.isFile())
              return send(res, { error: "Image unavailable." }, 404);
            const extension = path
              .split(".")
              .at(-1)
              .toLowerCase()
              .replace("jpg", "jpeg");
            res.setHeader("Content-Type", "image/" + extension);
            res.setHeader("X-Content-Type-Options", "nosniff");
            res.setHeader("Cache-Control", "private, max-age=86400");
            res.setHeader("Content-Length", file.size);
            const stream = createReadStream(path);
            stream.on("error", () => res.destroy());
            return stream.pipe(res);
          }
          pendingIndex ??= buildIndex(root).catch((error) => {
            pendingIndex = undefined;
            throw error;
          });
          const { lookup, summary, holds } = await pendingIndex;
          if (url.pathname === "/__rankbit/grading-holds") return send(res, holds);
          if (url.pathname === "/__rankbit/catalogue")
            return send(res, summary);
          const ids = [...new Set(url.searchParams.getAll("id"))];
          if (ids.length > 100) return send(res, { error: "Too many questions requested." }, 400);
          const entries = ids.map((id) => lookup.get(id)).filter(Boolean);
          if (url.pathname !== "/__rankbit/keys" && entries.length !== ids.length)
            return send(res, { error: "Question unavailable." }, 404);
          if (url.pathname === "/__rankbit/keys")
            return send(
              res,
              entries.map(({ item, answer }) => ({
                ...item,
                html: "",
                answer: answer[0] ?? "",
                acceptedAnswers: answer,
              })),
            );
          if (
            url.pathname !== "/__rankbit/questions" &&
            url.pathname !== "/__rankbit/review"
          )
            return send(res, { error: "Route unavailable." }, 404);
          const review = url.pathname.endsWith("/review");
          const data = await Promise.all(
            entries.map(async ({ item, answer, path, index }) => {
              const row = (await getFile(path))[index];
              if (row.source_id !== item.id.split(":").at(-1))
                throw new Error("Dataset changed. Restart the local server.");
              return {
                ...item,
                html: row.question_html,
                options: row.options?.map((option) => option.content),
                optionLabels: row.options?.map((option) => option.label),
                ...(review
                  ? {
                      answer: answer[0] ?? "",
                      acceptedAnswers: answer,
                      explanationHtml:
                        row.solution_status === "source_available"
                          ? row.solution_html
                          : undefined,
                    }
                  : {}),
              };
            }),
          );
          return send(res, data);
        } catch (error) {
          server.config.logger.error(String(error));
          return send(
            res,
            {
              error:
                "Unable to read the local question data. Check the data directory and restart the server.",
            },
            500,
          );
        }
      });
    },
  };
}
