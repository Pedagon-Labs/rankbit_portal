import test from "node:test";
import assert from "node:assert/strict";
import { BSON } from "mongodb";
import { createAttempt, defaultMarking, finish, response, transition } from "../src/features/assessment/engine.ts";

test("response events retain their rendered question ID while navigation changes", () => {
  const ids = Array.from({length:10},(_,i)=>"q"+(i+1));
  const config={title:"Practice", source:"chapter", mode:"practice", ids, marking:defaultMarking};
  const first=createAttempt(config,"attempt",1000);
  assert.equal(Object.hasOwn(BSON.deserialize(BSON.serialize(first)),"deadline"),false);
  const legacy={...first,deadline:null};
  let attempt=transition(legacy,4,1500);
  attempt=response(attempt,{value:"0"},1600,ids[0]);
  attempt=response(attempt,{value:"1"},1700,ids[4]);
  attempt=transition(attempt,9,1800);
  attempt=response(attempt,{value:"12.5"},1900,ids[9]);
  attempt=response(attempt,{value:"2"},2000,ids[4]);
  assert.equal(attempt.index,9);
  assert.equal(attempt.responses[ids[0]].value,"0");
  assert.equal(attempt.responses[ids[4]].value,"2");
  assert.equal(attempt.responses[ids[9]].value,"12.5");
  assert.equal(response(attempt,{value:"3"},2100,"unrelated"),attempt);
  const graded=finish(attempt,ids.map((id,index)=>({id,kind:index===9?"numerical":"mcq",answer:index===9?"12.5":index===4?"2":"0",bonusMarks:null,answerVerification:"official"})),2200);
  assert.equal(graded.result.marks,12);
  assert.deepEqual(graded.result.rows.filter(row=>row.outcome==="correct").map(row=>row.id),[ids[0],ids[4],ids[9]]);
});