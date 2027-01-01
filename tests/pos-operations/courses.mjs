import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { button, click, link, tid, text } from "./flows.mjs";

export async function stage(t,n,lines,{replay=false}={}) {
  await t.chair(n);
  const w=t.w;
  for(const [name] of lines) {
    const card=w.getByRole("heading",{name,exact:true}).locator("xpath=ancestor::*[.//button][1]");
    await click(card,"Add");
  }
  await click(w,/Open KOT/);
  if(lines.some(([,course])=>course)) {
    await w.getByLabel("Stage courses").check();
    for(const [name,course] of lines)await w.getByLabel("Course for "+name).selectOption(String(course));
  }
  const [r]=await Promise.all([
    w.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname.endsWith("/orders")),
    tid(w,"waiter-submit-order-btn").click()
  ]);
  assert.equal(r.status(),201,(await r.json()).message);
  const saved=await r.json();
  if(replay) {
    const retry=await w.request.fetch(r.request());
    assert.ok([200,201].includes(retry.status()));
    assert.equal((await retry.json()).id,saved.id);
  }
  await expect(tid(w,"waiter-kot-basket-screen")).toBeHidden({timeout:12000});
  return saved.id;
}
async function fire(t,id,course) {
  const [r]=await Promise.all([
    t.w.waitForResponse(r=>r.request().method()==="POST" && r.url().includes("/courses/")),
    click(tid(t.w,"order-courses-"+id),new RegExp("Fire Course "+course+" to kitchen","i"))
  ]);
  assert.equal(r.status(),200,(await r.json()).message);
  const original=await r.json();
  const repeated=await t.w.request.fetch(r.request());
  assert.equal(repeated.status(),200);
  assert.equal(Date.parse((await repeated.json()).firedAt),Date.parse(original.firedAt));
  assert.equal(original.firedBy,t.h.ids.waiter);
  for(const screen of [t.k,t.d])await expect(screen.getByRole("article")).toHaveCount(1,{timeout:12000});
  const s=t.data();
  const dbCourse=s.courses.find(c=>c.order_id===id && c.course_number===course);
  const items=s.items.filter(i=>i.order_id===id && i.course_number===course);
  assert.equal(dbCourse.state,"FIRED");
  assert.ok(items.every(i=>Date.parse(i.kitchen_queued_at)===Date.parse(dbCourse.fired_at)));
  assert.equal(s.events.find(e=>e.aggregate_id===id && e.event_type==="KITCHEN_ORDER_CREATED").n,
    s.courses.filter(c=>c.order_id===id && c.fired_at).length);
}
async function setPolicy(t) {
  const m=t.m;
  await link(m,"Kitchen").click();
  await click(m,"Kitchen timers");
  await m.getByLabel("Warning after (seconds)").fill("30");
  await m.getByLabel("Overdue after (seconds)").fill("38");
  await m.getByLabel("Stop timer at").selectOption("READY");
  const [r]=await Promise.all([
    m.waitForResponse(r=>r.request().method()==="PUT" && r.url().includes("/sla-policy")),
    click(m,"Save timers")
  ]);
  assert.equal(r.status(),200);
  await expect(m.getByRole("dialog")).toBeHidden();
  await expect(button(t.k,"Kitchen timers")).toHaveCount(0);
  await t.step("thresholds","manager");
}
async function checkTimes(t,id,severity,timeout=12000) {
  const clocks=[t.k,t.d].map(p=>tid(p,"kitchen-timer-"+id));
  await Promise.all(clocks.map(c=>expect(c).toHaveAttribute("data-severity",severity,{timeout})));
  const values=await Promise.all(clocks.map(c=>c.innerText()));
  const seconds=values.map(v=>{const [,m,s]=v.match(/(\d+):(\d+)/);return +m*60 + +s;});
  assert.ok(Math.abs(seconds[0]-seconds[1])<=2,JSON.stringify(values));
  return seconds;
}
async function serveCourse(t,n,id,course) {
  const seat=await t.chair(n);
  await button(seat,/^Serve( All)?$/).first().click({timeout:13000});
  await expect.poll(()=>t.data().courses.find(c=>c.order_id===id && c.course_number===course)?.state,{timeout:9000}).toBe("COMPLETED");
  for(const p of [t.k,t.d])await expect(p.getByRole("article")).toHaveCount(0,{timeout:12000});
}
export async function waiterSettle(t,n,amount,mode="UPI") {
  const w=t.w;
  const seat=await t.chair(n);
  await button(seat,"Payment").click({timeout:16000});
  if(mode==="CASH") {
    await click(w,"Cash");
    await click(w,/^Exact/);
  }
  const confirm=tid(w,"waiter-confirm-payment-btn");
  await expect(confirm).toContainText(String(amount));
  const [r]=await Promise.all([w.waitForResponse(r=>r.request().method()==="POST" && /payment/.test(r.url())),confirm.click()]);
  assert.ok([200,201].includes(r.status()),r.status()+" "+(await r.json()).message);
  await expect(confirm).toBeHidden();
}

async function held(t) {
  for(const kitchen of [t.k,t.d])await expect(kitchen.getByRole('article')).toHaveCount(0);
  const s=t.data();
  assert.ok(s.courses.length>0 && s.courses.every(c=>c.state==="HELD" && !c.fired_at));
  assert.ok(!s.events.some(e=>e.event_type==="KITCHEN_ORDER_CREATED"));
}
export async function heldTransfer(t) {
  const id=await stage(t,1,[["Biryani",2]],{replay:true});
  await held(t);
  await expect(t.w.getByText("Held",{exact:true}).first()).toBeVisible();
  await expect(t.w.getByText("Queued in Kitchen")).toHaveCount(0);
  await t.step("held","waiter","cook","display");
  await t.op("Transfer",[1,8],{replay:true});
  await held(t);
  const moved=await t.step("held-transferred","waiter","cook");
  assert.equal(moved.orders.length,1);
  assert.equal(moved.orders[0].chair_code,t.code(8));
  assert.equal(moved.orders[0].origin,t.code(1));
  assert.equal(moved.orders[0].id,id);
  await t.chair(8);
  await fire(t,id,2);
  for(const kitchen of [t.k,t.d])await expect(kitchen.getByRole("article")).toContainText(t.code(8));
  await checkTimes(t,id,"green");
  await t.step("fired-at-new-seat","waiter","cook","display");
  await t.prepare("Biryani");
  await t.ready("Biryani");
  await serveCourse(t,8,id,2);
  await waiterSettle(t,8,200);
  await t.checkout(8);
  const settled=await t.step("served-paid","waiter","cook");
  assert.equal(settled.payments.length,1);
  assert.equal(settled.payments[0].amount,200);
  assert.equal(settled.audit.filter(a=>a.action==="ORDER_COURSE_FIRED").length,1);
}

export async function courses(t) {
  await setPolicy(t);
  await t.op("Merge",[1,2,3]);
  const starter=await stage(t,1,[["Soup",1],["Biryani",2]]);
  const second=await stage(t,2,[["Fried Rice",2]]);
  const dessert=await stage(t,3,[["Ice Cream",3]]);
  await held(t);
  const initial=await t.step("all-held","waiter","manager","cook","display");
  assert.equal(initial.courses.length,4);
  assert.equal(initial.groupedOrders.filter(o=>o.active).length,3);
  await t.chair(1);
  await fire(t,starter,1);
  for(const kitchen of [t.k,t.d]) {
    await expect(kitchen.getByRole("article")).toContainText("Soup");
    await expect(kitchen.getByRole("article")).not.toContainText(/Biryani|Fried Rice|Ice Cream/);
  }
  await checkTimes(t,starter,"green");
  await click(t.d,/MOVE ALL TO PREPARING/i);
  await expect(button(t.k,"Mark Ready — Soup")).toBeVisible({timeout:12000});
  const prep=await t.step("soup-only","cook","display","waiter");
  assert.deepEqual(prep.items.filter(i=>i.kitchen_status==="PREPARING").map(i=>i.name_snapshot),["Soup"]);
  await checkTimes(t,starter,"amber",36000);
  await t.step("warning","cook","display");
  await checkTimes(t,starter,"red",12500);
  await t.step("overdue","cook","display");
  for(const kitchen of [t.k,t.d]) {
    await click(kitchen,"Acknowledge overdue ticket");
    await expect(button(kitchen,"Acknowledge overdue ticket")).toHaveCount(0);
  }
  await t.d.reload({waitUntil:"domcontentloaded"});
  await checkTimes(t,starter,"red");
  await expect(button(t.d,"Acknowledge overdue ticket")).toHaveCount(0);
  await t.ready("Soup");
  const stopped=await checkTimes(t,starter,"green");
  await t.step("ready-stopped","cook","display","manager");
  await expect.poll(()=>Date.now(),{timeout:5000}).toBeGreaterThan(Date.now()+1800);
  assert.deepEqual(await checkTimes(t,starter,"green"),stopped);
  await serveCourse(t,1,starter,1);
  for(const [n,id,num,dish] of [[1,starter,2,"Biryani"],[2,second,2,"Fried Rice"],[3,dessert,3,"Ice Cream"]]) {
    await t.chair(n);
    await fire(t,id,num);
    for(const kitchen of [t.k,t.d])await expect(kitchen.getByRole("article")).toContainText(dish);
    await checkTimes(t,id,"green");
    await t.prepare(dish);
    await t.step("cooking-"+dish.replace(" ","-"),"cook","display","waiter");
    await t.ready(dish);
    await serveCourse(t,n,id,num);
  }
  await waiterSettle(t,1,550);
  const result=await t.step("paid","waiter","cook","display");
  assert.equal(result.groups[0].status,"SETTLED");
  assert.equal(result.payments.reduce((n,p)=>n+p.amount,0),550);
  assert.equal(result.audit.filter(a=>a.action==="ORDER_COURSE_FIRED").length,4);
  assert.ok(result.courses.every(c=>c.state==="COMPLETED"));
  assert.ok(result.items.every(i=>i.kitchen_status==="SERVED"));
  await t.checkout(1,2,3);
  await t.step("closed","waiter");
}
