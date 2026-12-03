import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { buildIndex } from "../server/rankbit-data.mjs";

const [reviewedPath, expectedFile, outputPath = "grading-audit"] = process.argv.slice(2);
const root = resolve("data");
const original = await buildIndex(root, { useDecisions: false });
const active = await buildIndex(root);
const identity = ({paper_id, source_id, grading_mode}) => [paper_id,source_id,grading_mode].join(":");
const ids = holds => holds.map(identity).sort();
const reviewed = reviewedPath ? await buildIndex(dirname(resolve(reviewedPath)), { useDecisions: false }) : undefined;
if (reviewed) assert.deepEqual(ids(active.holds), ids(reviewed.holds), "Portal and reviewed lists diverge");
if (expectedFile) {
  const expected = JSON.parse(await readFile(expectedFile, "utf8"));
  assert.deepEqual(ids(active.holds), ids(expected), "Portal and exported review queue diverge");
}
const blankPrimary = [];
for (const paper of original.summary.papers) {
  const { path } = original.lookup.get(paper.questionIds[0]);
  const rows = JSON.parse((await readFile(path,"utf8")).replace(/^\uFEFF/,""));
  for (const row of rows) if (row.correct_answer == null) {
    const id = row.paper_id + ":" + row.source_id;
    blankPrimary.push({
      id, source_id:row.source_id, paper_id:row.paper_id, year:row.year, date:row.date,
      shift:row.shift, type:row.type, grading_mode:row.grading_mode,
      acceptedAnswerCount:row.accepted_answers?.length ?? 0,
      initiallyHeld:original.lookup.get(id).item.gradingPending,
      currentlyHeld:active.lookup.get(id).item.gradingPending,
      currentGradingMode:active.lookup.get(id).item.gradingMode,
    });
  }
}
await mkdir(outputPath,{recursive:true});
async function write(name,data){await writeFile(join(outputPath,name), JSON.stringify(data,null,2)+"\n");}
const activeIds = new Set(active.holds.map(row=>row.id));
const cleared = original.holds.filter(row=>!activeIds.has(row.id)).map(row=>({
  ...row, current_grading_mode:active.lookup.get(row.id).item.gradingMode,
}));
await write("original-holds.json", original.holds);
await write("portal-holds.json", active.holds);
await write("blank-primary-answers.json", blankPrimary.sort((a,b)=>a.id.localeCompare(b.id)));
await write("reconciliation.json", {
  dataset:"data/data_final", reviewedOverlay:"server/verified-grading.json", storage:"Browser localStorage for attempt records; no database",
  blankPrimaryAnswers:blankPrimary.length, originalHolds:original.holds.length, portalHolds:active.holds.length,
  reviewedHolds:reviewed?.holds.length, reviewedComparison:reviewed ? "Exact paper ID, source ID and grading-mode match" : undefined,
  cleared,
});
console.log(JSON.stringify({ blankPrimary:blankPrimary.length, original:original.holds.length, active:active.holds.length, reviewed:reviewed?.holds.length },null,2));