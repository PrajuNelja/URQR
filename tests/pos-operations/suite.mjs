import path from "node:path";
import fs from "node:fs";
import { base, browser } from "./fixture.mjs";
import { clean, Dining } from "./flows.mjs";
import { scenarios } from "./scenarios.mjs";

const dir=path.join(base,new Date().toISOString().replaceAll(":","-").slice(0,-5));
fs.mkdirSync(dir,{recursive:true});
console.log("Evidence",dir);
const args=process.argv.slice(2);
const tests=args.length ? args.map(Number) : Array.from({length:20},(_,i)=>i+1);
const results=[];
const b=await browser();
try {
  for(const id of tests) {
    const t=new Dining(b,dir,id);
    const result={id,status:"NOT RUN",steps:t.steps};
    results.push(result);
    try {
      if(!scenarios[id])throw new Error("Scenario missing");
      await t.start();
      await scenarios[id](t);
      if(t.errors.length)throw new Error(t.errors.join("\n"));
      result.status="PASS";
      console.log("PASS",id);
    } catch(e) {
      process.exitCode=1;
      result.status="FAIL";
      result.error=clean(String(e.stack||e)).slice(0,1600);
      console.log("FAIL",id,result.error);
      await t.step("failure",...Object.keys(t.pages)).catch(err=>console.log(clean(err.message).slice(0,240)));
    } finally {
      await t.finish();
      fs.writeFileSync(path.join(dir,"results.json"),JSON.stringify(results,null,2));
    }
  }
} finally {await b.close();}
