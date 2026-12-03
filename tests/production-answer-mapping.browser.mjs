import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const site=process.env.RANKBIT_QA_SITE;
const api=process.env.RANKBIT_QA_API;
if(!site || !api)throw new Error("Set RANKBIT_QA_SITE and RANKBIT_QA_API. This test creates two disposable QA accounts.");
const browser=await chromium.launch({channel:"msedge"});
try{
for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  const context=await browser.newContext({viewport});
  try{
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog",dialog=>dialog.accept());
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.goto(site+"/signup");
  await page.getByLabel("Name",{exact:true}).fill("Assessment QA");
  await page.getByLabel("Email",{exact:true}).fill("assessment-qa-"+randomUUID()+"@example.test");
  await page.getByLabel("Password",{exact:true}).fill(randomUUID());
  await page.getByRole("checkbox").check();
  await button("Create account").click();
  await page.getByRole("heading",{name:"Welcome, Assessment."}).waitFor();
  async function call(path,method="GET",body){
    return page.evaluate(async({api,path,method,body})=>{
      const res=await fetch(api+"/api"+path,{method,credentials:"include",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
      if(!res.ok)throw new Error(path+" "+res.status+" "+await res.text());
      return res.json();
    },{api,path,method,body});
  }
  await call("/trial","POST");
  const c=await call("/catalogue");
  assert.equal(c.papers.length,106);
  const byId=new Map(c.questions.map(q=>[q.id,q]));
  const pick=pool=>{
    const mcq=pool.filter(q=>q.kind==="mcq"&&!q.multiple&&!q.gradingPending&&q.bonusMarks==null);
    const numeric=pool.find(q=>q.kind==="numerical"&&!q.gradingPending);
    return mcq.length>=9&&numeric ? [...mcq.slice(0,9).map(q=>q.id),numeric.id] : null;
  };
  const chapter=c.chapters.find(ch=>pick(c.questions.filter(q=>q.chapter===ch.id)));
  const paper=c.papers.find(p=>[0,4].every(i=>{const q=byId.get(p.questionIds[i]);return q.kind==="mcq"&&!q.multiple&&!q.gradingPending&&q.bonusMarks==null;}) &&
    p.questionIds.slice(9).some(id=>byId.get(id).kind==="numerical"&&!byId.get(id).gradingPending));
  for(const input of [
    {source:"chapter",sourceId:chapter.id,mode:"practice",ids:pick(c.questions.filter(q=>q.chapter===chapter.id))},
    {source:"custom",mode:"exam",minutes:30,ids:pick(c.questions)},
    {source:"paper",sourceId:paper.id,mode:"exam"},
  ].filter(input=>!process.env.RANKBIT_QA_TIMED_ONLY || input.source!=="chapter")){
    const a=await call("/attempts","POST",input);
    await page.goto(site+"/assessment/"+a.id);
    const numericIndex=a.config.ids.findIndex((id,i)=>i>=9&&byId.get(id).kind==="numerical"&&!byId.get(id).gradingPending);
    assert.ok(numericIndex>=9);
    assert.equal(new Set(a.config.ids).size,a.config.ids.length);
    const go=async index=>{
      if(index===0&&await page.getByRole("heading",{name:"Question 1",exact:true}).isVisible())return;
      if(viewport.width<768){
        const toggle=button("Question palette");
        if((await toggle.getAttribute("aria-expanded"))!=="true")await toggle.click();
      }
      await page.getByRole("button",{name:new RegExp("^Question "+(index+1)+",")}).click();
      await page.getByRole("heading",{name:"Question "+(index+1),exact:true}).waitFor();
    };
    const answer=async(index,value,action)=>{
      const questionId=a.config.ids[index];
      const sent=page.waitForResponse(resp=>{
        const req=resp.request();
        if(req.method()!=="PATCH"||!req.url().endsWith("/attempts/"+a.id))return false;
        const data=req.postDataJSON();
        return data?.questionId===questionId&&data?.value===value;
      });
      await action();
      assert.ok((await sent).ok());
    };
    await answer(0,"0",()=>page.getByRole("radio").nth(0).check());
    await go(4);
    await answer(4,"1",()=>page.getByRole("radio").nth(1).check());
    await go(numericIndex);
    const numerical=page.getByRole("textbox",{name:"Numerical answer"});
    const value=byId.get(a.config.ids[numericIndex]).marking?.integer?"-2":"-2.5";
    await answer(numericIndex,value,()=>numerical.fill(value));
    await numerical.press("Enter");
    assert.equal(await page.getByRole("dialog").count(),0);
    assert.ok(page.url().includes("/assessment/"));
    await go(0);
    assert.ok(await page.getByRole("radio").nth(0).isChecked());
    await go(4);
    assert.ok(await page.getByRole("radio").nth(1).isChecked());
    await answer(4,"2",()=>page.getByRole("radio").nth(2).check());
    await page.reload();
    await page.getByRole("heading",{name:"Question 5",exact:true}).waitFor();
    assert.ok(await page.getByRole("radio").nth(2).isChecked());
    await go(numericIndex);
    assert.equal(await numerical.inputValue(),value);
    await go(0);
    assert.ok(await page.getByRole("radio").nth(0).isChecked());
    await button("Submit test").click();
    await button("Confirm submission").click();
    await page.getByRole("heading",{name:"Question review"}).waitFor();
    const result=await call("/attempts/"+a.id);
    for(const [index,expected] of [[0,"0"],[4,"2"],[numericIndex,value]]){
      const id=a.config.ids[index];
      assert.equal(result.responses[id].value,expected);
      const q=await call("/questions/"+encodeURIComponent(id)+"/review?attempt="+a.id);
      const correct=q.kind==="numerical"?q.acceptedAnswers.some(key=>Math.abs(Number(key)-Number(expected))<=(q.marking?.tolerance??0)+Number.EPSILON):q.acceptedAnswers.includes(expected);
      const row=result.result.rows.find(row=>row.id===id);
      assert.equal(row.outcome,correct?"correct":"incorrect");
      assert.equal(row.marks,q.marking[correct?"correct":"incorrect"]);
    }
    console.log(viewport.width+"px "+input.source+" passed, numeric question "+(numericIndex+1));
  }
  }finally{await context.close();}
}
}finally{await browser.close();}