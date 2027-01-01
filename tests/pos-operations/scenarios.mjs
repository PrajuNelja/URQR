import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { api, code, scan, sql, uid } from "./fixture.mjs";
import { button, click, link, tid, text, inr, capture, webhook } from "./flows.mjs";

import { courses, heldTransfer } from "./courses.mjs";
import { lastStock, recipe } from "./stock.mjs";
export const scenarios = {};
const sum = rows=>rows.reduce((n,p)=>n+p.amount,0);
const ids = rows=>rows.map(x=>x.id).sort();
const count = (s,action)=>s.audit.filter(e=>e.action===action).length;

async function managerOrderActions(t, chairNumber) {
  if (!/\/pos\/tables(?:\?|$)/.test(t.m.url())) await link(t.m,"Chairs").click();
  await tid(t.m,`pos-chair-card-${t.code(chairNumber)}`).click();
  const actions=tid(t.m,"manager-order-actions");
  await expect(actions).toBeVisible({timeout:12000});
  return actions;
}

async function refundOnlineOrder(t, chairNumber, amount) {
  const actions=chairNumber===null ? tid(t.m,"manager-order-actions") : await managerOrderActions(t,chairNumber);
  await expect(actions.getByRole("button",{name:"Refund"}).first()).toBeVisible({timeout:12000});
  await actions.getByRole("button",{name:"Refund"}).first().click();
  const dialog=t.m.getByRole("dialog",{name:new RegExp("Refund")});
  await dialog.getByLabel("Amount").fill(String(amount));
  await dialog.getByLabel("Reason").fill("Guest refund approved by manager");
  const [response]=await Promise.all([
    t.m.waitForResponse(r=>r.request().method()==="POST" && /\/payments\/[^/]+\/refund$/.test(new URL(r.url()).pathname)),
    dialog.getByRole("button",{name:"Request refund"}).click(),
  ]);
  if (!response.ok()) throw new Error(`Online refund returned ${response.status()}: ${await response.text()}`);
  await expect(dialog).toBeHidden({timeout:12000});
  return t.data();
}

async function family(t,{simultaneous=false,race=false,reuse=false}={}) {
  const seats=[1,2,3];
  const names=["Biryani","Fried Rice","Soup"];
  await t.op("Merge",seats,{replay:true});
  let s=await t.step("before-order","waiter");
  assert.equal(s.members.filter(m=>m.active).length,3);
  assert.equal(s.groups.length,1);
  assert.equal(count(s,"CHAIR_BILLS_MERGED"),1);
  const phones=await Promise.all(seats.map(n=>t.phone(n)));
  await Promise.all(phones.map((p,i)=>t.cart(p,names[i])));
  if(simultaneous) {
    await Promise.all(phones.map(p=>t.submit(p)));
  } else {
    for(const [i,p] of phones.entries()) {
      await t.submit(p);
      const total=[200,350,450][i];
      await Promise.all(phones.slice(0,i+1).map(q=>t.total(q,total)));
      assert.equal(t.data().groupedOrders.length,i+1);
    }
  }
  await Promise.all(phones.map(p=>t.total(p,450)));
  for(const station of [t.k,t.d]) {
    await expect(station.getByRole("article")).toHaveCount(3,{timeout:10000});
    for(const n of seats)await expect(station.getByRole("article").filter({hasText:t.code(n)})).toHaveCount(1);
  }
  s=await t.step("one-bill","qr1","qr2","qr3","waiter","cook","display");
  assert.equal(s.orders.length,3);
  assert.equal(s.items.length,3);
  assert.equal(s.groupedOrders.length,3);
  assert.deepEqual(s.orders.map(o=>o.grand_total).sort(),[100,150,200]);
  assert.ok(s.orders.every(o=>o.origin===o.chair_code));
  assert.ok(s.groupedOrders.every(o=>o.active && o.bill_group_id===s.groups[0].id));
  await t.cook(1,...names);
  await Promise.all(phones.map(p=>link(p,"Proceed to Pay").waitFor({timeout:15000})));
  let intent;
  if(race) {
    await Promise.all(phones.slice(0,2).map(p=>t.selfPay(p,450)));
    const responses=await Promise.all(phones.slice(0,2).map(p=>t.startPayment(p)));
    assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);
    intent=responses.find(x=>x.status===200).intent;
  } else {
    intent=await t.intent(phones[0],450);
  }
  assert.equal(intent.amountPaise,45000);
  assert.equal(intent.orderIds.length,3);
  const pending=await t.step("payment","qr1","qr2","waiter");
  assert.equal(pending.intents.length,1);
  assert.equal(pending.payments.length,0);
  assert.equal(pending.shares.reduce((sum,x)=>sum+x.amount_paise,0),45000);
  const providerId="pay_"+uid();
  const results=race ? await Promise.all([capture(intent,providerId),capture(intent,providerId)]) : [await capture(intent,providerId),await capture(intent,providerId)];
  assert.deepEqual(results.map(x=>x.duplicate).sort(),[false,true]);
  await Promise.all(phones.map(p=>t.paid(p,450)));
  s=await t.step("paid","qr1","qr2","qr3","waiter","manager");
  assert.equal(s.groups[0].status,"SETTLED");
  assert.equal(s.intents[0].status,"CAPTURED");
  assert.equal(s.payments.length,3);
  assert.equal(sum(s.payments),450);
  assert.equal(s.receipts.length,3);
  assert.equal(count(s,"PAYMENT_RECORDED"),3);
  await t.checkout(...seats);
  const end=await t.step("checked-out","waiter","cook","display");
  assert.equal(count(end,"CHAIR_CHECKED_OUT"),3);
  assert.ok(end.orders.every(o=>o.vacated_at && o.payment_status==="PAID"));
  assert.ok(end.visits.every(v=>v.state==="CLOSED"));
  if(reuse) {
    const fresh=await Promise.all(seats.map(n=>t.phone(n,"fresh"+n)));
    for(const p of fresh)await expect(tid(p,"customer-track-order")).toHaveCount(0);
    const prices=[50,80,100];
    await Promise.all(fresh.map((p,i)=>t.order(p,["Coffee","Dosa","Soup"][i])));
    for(const [i,p] of fresh.entries()){
      await t.total(p,prices[i]);
      await expect(p.getByRole("article")).toHaveCount(1);
    }
    const next=await t.step("new-visits","fresh1","fresh2","fresh3","waiter","cook");
    assert.equal(next.visits.length,6);
    assert.equal(next.visits.filter(x=>x.state==="ACTIVE").length,3);
    assert.equal(next.groupedOrders.filter(x=>x.active).length,0);
    assert.deepEqual(ids(next.payments),ids(s.payments));
    const reopened=next.orders.filter(o=>!o.vacated_at);
    assert.equal(new Set(reopened.map(o=>o.service_session_id)).size,3);
    for(const [i,n] of seats.entries()){
      const order=reopened.find(o=>o.chair_code===t.code(n));
      assert.equal(order.grand_total,prices[i]);
      assert.equal(order.payment_status,"UNPAID");
      assert.ok(!s.visits.some(v=>v.id===order.service_session_id));
    }
  }
}
scenarios[1]=t=>family(t);
const transfer=async t=>{
  const p=await t.phone(1);
  await t.order(p,"Dosa");
  await t.prepare("Dosa");
  const start=await t.step("preparing","qr1","cook","waiter");
  assert.equal(start.items[0].kitchen_status,"PREPARING");
  const order=start.orders[0];
  await t.op("Transfer",[1,8],{replay:true});
  for(const station of [t.k,t.d]){
    await expect(station.getByRole("article")).toHaveCount(1,{timeout:12000});
    await expect(station.getByRole("article")).toContainText(t.code(8),{timeout:12000});
    await expect(station.getByRole("article")).not.toContainText(t.code(1));
  }
  await expect(link(p,"Add Items")).toHaveAttribute("href",new RegExp(t.code(8)),{timeout:12000});
  await expect(t.w.getByRole("region",{name:"Chair workspace for "+t.code(8)})).toContainText("Dosa");
  await t.close();
  await expect(t.card(1)).toContainText(/Free/i);
  const moved=await t.step("transferred","qr1","waiter","cook","display");
  assert.deepEqual(ids(moved.orders),ids(start.orders));
  assert.deepEqual(ids(moved.items),ids(start.items));
  assert.equal(moved.orders[0].origin,t.code(1));
  assert.equal(moved.orders[0].chair_code,t.code(8));
  assert.equal(moved.orders[0].service_session_id,order.service_session_id);
  assert.equal(moved.chairs[0].locked,false);
  assert.equal(moved.chairs[7].locked,true);
  assert.equal(count(moved,"CHAIR_SESSION_TRANSFERRED"),1);
  const other=await t.page("otherPhone",true);
  await scan(other,t.h,8);
  await Promise.race([button(other,"Skip for Now").waitFor(),other.getByText(/occupied/i).first().waitFor()]);
  if(await button(other,"Skip for Now").isVisible())await click(other,"Skip for Now");
  await expect(other.locator("body")).toContainText(/occupied|another device/i);
  const fresh=await t.phone(1,"fresh");
  await expect(tid(fresh,"customer-track-order")).toHaveCount(0);
  await t.order(p,"Coffee");
  await t.total(p,130);
  const next=await t.step("second-round","qr1","fresh","otherPhone","waiter","cook");
  assert.equal(next.orders.length,2);
  assert.ok(next.orders.every(o=>o.chair_code===t.code(8) && o.service_session_id===order.service_session_id));
  assert.equal(next.orders[1].origin,t.code(8));
  await t.prepare("Coffee");
  await t.ready("Dosa","Coffee");
  await t.serve(8);
  await t.pay(p,130);
  await t.checkout(8);
  const end=await t.step("settled","waiter","qr1","cook","display");
  assert.equal(sum(end.payments),130);
  assert.equal(end.receipts.length,2);
  assert.ok(end.orders.every(o=>o.vacated_at));
  assert.deepEqual(ids(end.orders),ids(next.orders));
};

const split=async t=>{
  const [p,q]=await Promise.all([t.phone(1),t.phone(2)]);
  await t.order(p,"Dosa");
  await t.order(q,"Coffee");
  await Promise.all([t.total(p,80),t.total(q,50)]);
  const before=await t.step("separate","qr1","qr2","waiter");
  await t.op("Merge",[1,2],{replay:true});
  await Promise.all([t.total(p,130),t.total(q,130)]);
  await t.order(p,"Soup");
  await Promise.all([t.total(p,230),t.total(q,230)]);
  const merged=await t.step("combined","qr1","qr2","cook","waiter");
  assert.equal(merged.groupedOrders.filter(x=>x.active).length,3);
  assert.deepEqual(ids(merged.orders.slice(0,2)),ids(before.orders));
  await t.op("Split",[1],{replay:true});
  await Promise.all([t.total(p,180),t.total(q,50)]);
  const split=await t.step("split","qr1","qr2","waiter","cook","display");
  assert.equal(split.groups[0].status,"SPLIT");
  assert.ok(split.members.every(x=>!x.active));
  assert.equal(count(split,"CHAIR_BILLS_SPLIT"),1);
  assert.deepEqual(ids(split.items),ids(merged.items));
  assert.deepEqual(ids(split.orders),ids(merged.orders));
  for(const station of [t.k,t.d])await expect(station.getByRole("article")).toHaveCount(3);
  await t.cook(1,"Dosa","Soup");
  await t.pay(p,180);
  await t.checkout(1);
  const partial=await t.step("paid-first","waiter","qr1","qr2");
  assert.equal(partial.orders[1].payment_status,"UNPAID");
  assert.equal(sum(partial.payments),180);
  await t.cook(2,"Coffee");
  await t.pay(q,50);
  await t.checkout(2);
  const end=await t.step("paid-both","waiter","qr1","qr2","cook");
  assert.equal(sum(end.payments),230);
  assert.ok(end.orders.every(o=>o.vacated_at && o.payment_status==="PAID"));
  assert.equal(end.receipts.length,3);
};

const pendingPayment=async t=>{
  const p=await t.phone(1);
  await t.order(p,"Dosa");
  await t.cook(1,"Dosa");
  const intent=await t.intent(p,80);
  const before=await t.step("pending","qr1","waiter","cook");
  assert.equal(before.orders[0].pending,true);
  await t.op("Merge",[1,2],{blocked:true});
  const rejected=await t.step("merge-rejected","qr1","waiter");
  for(const key of ["orders","members","groups","groupedOrders","visits","payments","chairs"])
    assert.deepEqual(rejected[key],before[key],key);
  assert.equal(count(rejected,"CHAIR_BILLS_MERGED"),0);
  await t.w.keyboard.press("Escape");
  await t.op("Transfer",[1,8],{blocked:true});
  await t.w.keyboard.press("Escape");
  const paymentId="pay_"+uid();
  assert.equal((await capture(intent,paymentId)).duplicate,false);
  assert.equal((await capture(intent,paymentId)).duplicate,true);
  await t.paid(p,80);
  await t.checkout(1);
  const end=await t.step("settled","qr1","waiter");
  assert.equal(sum(end.payments),80);
  assert.equal(end.payments.length,1);
  assert.equal(end.receipts.length,1);
  assert.equal(end.groups.length,0);
  await simultaneousMergeAndPayment(t);
};

// Hold the two real browser submissions until both are ready, then forward
// them to Spring together. Neither response is mocked.
async function simultaneousMergeAndPayment(t) {
  const [guest,other]=await Promise.all([t.phone(3),t.phone(4)]);
  await t.order(guest,"Soup");
  await t.order(other,"Coffee");
  await t.cook(3,"Soup");
  await t.cook(4,"Coffee");
  await t.selfPay(guest,100);
  await t.chair(3);
  await click(t.w,"Chair actions for "+t.code(3));
  const dialog=t.w.getByRole("dialog",{name:/Chair actions/});
  await click(dialog,"Merge");
  await dialog.getByRole("checkbox",{name:new RegExp(t.code(4))}).check();
  await dialog.locator("textarea").fill("Family sharing the bill");
  await expect(dialog.locator("button[type=submit]")).toBeEnabled();
  await expect(button(guest,"Pay via UPI")).toBeEnabled();
  const paths=[/\/payment-intent(?:\?|$)/,/\/merge-requests$/];
  const pages=[guest,t.w];
  let release;
  const barrier=new Promise(resolve=>{release=resolve;});
  const waiting=[];
  const intercept=async route=>{
    if(route.request().method()!=="POST")return route.continue();
    console.log("Concurrent submission",new URL(route.request().url()).pathname);
    waiting.push(route);
    if(waiting.length===2) release();
    await barrier;
    await route.continue();
  };
  await Promise.all(pages.map((page,i)=>page.route(paths[i],intercept)));
  const timer=setTimeout(release,5000);
  try {
    const [payment,merge]=await Promise.all([
      guest.waitForResponse(r=>r.request().method()==="POST"&&paths[0].test(r.url()),{timeout:20000}),
      t.w.waitForResponse(r=>r.request().method()==="POST"&&paths[1].test(r.url()),{timeout:20000}),
      click(guest,"Pay via UPI"),dialog.locator("button[type=submit]").click()
    ]);
    assert.equal(waiting.length,2);
    const result=await t.step("concurrent-payment-merge","qr3","qr4","waiter");
    assert.deepEqual([payment.status(),merge.status()].sort(),[200,409]);
    assert.equal(result.payments.length,1);
    assert.equal(result.receipts.length,1);
    if(merge.ok()) {
      assert.equal(result.members.filter(m=>m.active).length,2);
      assert.equal(result.groupedOrders.filter(o=>o.active).length,2);
      assert.ok(!result.orders.some(o=>o.pending));
      assert.equal(count(result,"CHAIR_BILLS_MERGED"),1);
    } else {
      assert.equal(result.groups.length,0);
      assert.equal(result.orders.filter(o=>o.pending).length,1);
      const intent=await payment.json();
      assert.equal(intent.amountPaise,10000);
      assert.equal((await capture(intent)).duplicate,false);
      await t.paid(guest,100);
      assert.equal(sum(t.data().payments),180);
    }
  } finally {
    clearTimeout(timer);
    release();
    await Promise.all(pages.map((page,i)=>page.unroute(paths[i],intercept)));
  }
}

const hotelIsolation=async t=>{
  const other=await t.staff("other");
  await expect(t.card(7,other)).toBeVisible();
  await expect(t.card(1,other)).toHaveCount(0);
  await expect(t.card(7,t.w)).toHaveCount(0);
  await t.op("Merge",[1,2],{replay:true});
  const assigned=await t.step("assigned-merge","waiter","other");
  assert.equal(assigned.members.filter(x=>x.active).length,2);
  assert.equal(assigned.audit.find(e=>e.action==="CHAIR_BILLS_MERGED").user_id,t.h.ids.waiter);
  const {accessToken}=await api("/auth/login",t.h.staff.other);
  const denied=await api("/chair-operations/merge",{chairCodes:[t.code(1),t.code(2)],targetChairCode:t.code(1),reason:"Family meal"},accessToken,"POST",[409],{"Idempotency-Key":uid()+uid()});
  t.traffic.push({role:"other",route:"/chair-operations/merge",status:409,code:denied.code});
  const {setup}=await import("./fixture.mjs");
  const neighbor=await setup("Other hotel");
  await api("/chair-operations/"+t.code(1),undefined,neighbor.manager,"GET",[404]);
  t.traffic.push({role:"other hotel manager",route:"/chair-operations/"+t.code(1),status:404});
  assert.equal(sql(neighbor,"select count(*) n from chair_bill_group")[0].n,0);
  const blocked=await t.step("denied","other","waiter");
  assert.deepEqual(blocked.members,assigned.members);
  assert.equal(count(blocked,"CHAIR_BILLS_MERGED"),1);
  await link(t.m,"Chairs").click();
  await t.op("Split",[1],{p:t.m,replay:true});
  await t.op("Merge",[1,7],{p:t.m,replay:true});
  const managed=await t.step("manager-merge","manager","waiter","other");
  assert.deepEqual(managed.members.filter(x=>x.active).map(x=>x.chair_code).sort(),[t.code(1),t.code(7)]);
  assert.equal(count(managed,"CHAIR_BILLS_MERGED"),2);
  await t.op("Split",[1],{p:t.m});
  const end=await t.step("manager-split","manager","waiter");
  assert.ok(end.visits.every(v=>v.state==="CLOSED"));
  assert.ok(end.members.every(m=>!m.active));
};

async function requestCrossWaiterMerge(t, chairs=[1,7]) {
  const result=await t.op("Merge",chairs,{replay:true});
  assert.equal(result.state,"PENDING");
  const s=t.data();
  const record=s.mergeRequests.find(row=>row.id===result.requestId);
  assert.equal(record?.state,"PENDING");
  assert.deepEqual(s.mergeApprovals.filter(row=>row.merge_request_id===result.requestId).map(row=>row.state),
    Array(chairs.length-1).fill("PENDING"));
  return result;
}

function approvalCard(t,page,chairs=[1,7]) {
  const inbox=tid(page,"chair-merge-approval-inbox");
  const card=inbox.getByRole("article").filter({hasText:t.code(chairs[0])});
  return {inbox,card};
}

function managerId(t) {
  return sql(t.h,`select id from staff_user where username='${t.h.staff.manager.username}'`)[0].id;
}

async function addAssignedWaiter(t,name,chairNumber) {
  const staff={username:`${name}-${uid()}@example.test`,password:`${uid()}Aa#7`};
  const managerToken=(await api("/auth/login",t.h.staff.manager)).accessToken;
  const roleId=sql(t.h,"select id from hotel_role where name='WAITER'")[0].id;
  const created=await api("/users",{...staff,roleId},managerToken);
  t.h.staff[name]=staff;
  t.h.ids[name]=created.id;
  await api(`/chairs/${t.code(chairNumber)}/assignment`,{waiterId:created.id},managerToken,"PUT");
  return t.staff(name,name);
}

scenarios[2]=async t=>{
  t.other=await t.staff("other","other");
  const request=await requestCrossWaiterMerge(t);
  const token=(await api("/auth/login",t.h.staff.waiter)).accessToken;
  await api("/chair-operations/merge-requests/"+request.requestId+"/respond",
    {decision:"ACCEPT"},token,"POST",[403]);
  assert.equal(t.data().mergeRequests[0].state,"PENDING");
  const {inbox,card}=approvalCard(t,t.other);
  await expect(inbox).toContainText("PENDING",{timeout:12000});
  await expect(card).toContainText(t.code(7));
  await click(card,"Accept");
  const accepted=t.data();
  assert.equal(accepted.mergeRequests.find(row=>row.id===request.requestId)?.state,"EXECUTED");
  assert.deepEqual(accepted.mergeApprovals.filter(row=>row.merge_request_id===request.requestId).map(row=>row.state),["ACCEPTED"]);
  assert.equal(accepted.members.filter(row=>row.active).length,2);
  assert.equal(accepted.audit.filter(row=>row.action==="CHAIR_MERGE_EXECUTED_AFTER_APPROVAL").length,1);
  assert.equal(accepted.audit.filter(row=>row.action==="CHAIR_BILLS_MERGED").length,1);
  await t.step("cross-waiter-accepted","waiter","other");
};

scenarios[3]=async t=>{
  t.other=await t.staff("other","other");
  const request=await requestCrossWaiterMerge(t);
  const {card:otherCard}=approvalCard(t,t.other);
  await expect(otherCard).toBeVisible({timeout:12000});
  await click(otherCard,"Reject");
  await expect.poll(()=>t.data().mergeRequests.find(row=>row.id===request.requestId)?.state,{timeout:8000}).toBe("REJECTED");
  await t.w.reload({waitUntil:"domcontentloaded"});
  const {card:requesterCard}=approvalCard(t,t.w);
  await expect(requesterCard).toContainText("REJECTED",{timeout:12000});
  await click(requesterCard,"Ask Manager");
  await link(t.m,"Chairs").click();
  await t.m.reload({waitUntil:"domcontentloaded"});
  const {card:managerCard}=approvalCard(t,t.m);
  await expect(managerCard).toContainText("ESCALATED",{timeout:12000});
  await click(managerCard,"Approve merge");
  const approved=t.data();
  assert.equal(approved.mergeRequests.find(row=>row.id===request.requestId)?.state,"EXECUTED");
  assert.equal(approved.mergeRequests.find(row=>row.id===request.requestId)?.decided_by,managerId(t));
  assert.equal(approved.members.filter(row=>row.active).length,2);
  assert.equal(approved.audit.filter(row=>row.action==="CHAIR_MERGE_MANAGER_APPROVED").length,1);
  await t.step("rejected-then-manager-approved","waiter","other","manager");
};

scenarios[4]=async t=>{
  t.other=await t.staff("other","other");
  const request=await requestCrossWaiterMerge(t);
  await link(t.m,"Chairs").click();
  await t.m.reload({waitUntil:"domcontentloaded"});
  const {card}=approvalCard(t,t.m);
  await expect(card).toContainText("PENDING",{timeout:12000});
  await click(card,"Reject");
  const rejected=t.data();
  assert.equal(rejected.mergeRequests.find(row=>row.id===request.requestId)?.state,"REJECTED");
  assert.equal(rejected.mergeRequests.find(row=>row.id===request.requestId)?.decided_by,managerId(t));
  assert.equal(rejected.groups.length,0);
  assert.equal(rejected.members.filter(row=>row.active).length,0);
  assert.equal(rejected.audit.filter(row=>row.action==="CHAIR_BILLS_MERGED").length,0);
  await t.step("manager-rejected","waiter","other","manager");
};

scenarios[5]=async t=>{
  t.other=await t.staff("other","other");
  t.third=await addAssignedWaiter(t,"waiter_three",6);
  const request=await requestCrossWaiterMerge(t,[1,7,6]);
  const first=approvalCard(t,t.other,[1,7,6]);
  await expect(first.card).toBeVisible({timeout:12000});
  await click(first.card,"Accept");
  const afterOne=t.data();
  assert.equal(afterOne.mergeRequests.find(row=>row.id===request.requestId)?.state,"PENDING");
  assert.equal(afterOne.groups.length,0);
  assert.deepEqual(afterOne.mergeApprovals.filter(row=>row.merge_request_id===request.requestId).map(row=>row.state).sort(),["ACCEPTED","PENDING"]);
  const second=approvalCard(t,t.third,[1,7,6]);
  await expect(second.card).toBeVisible({timeout:12000});
  await click(second.card,"Accept");
  const allAccepted=t.data();
  assert.equal(allAccepted.mergeRequests.find(row=>row.id===request.requestId)?.state,"EXECUTED");
  assert.deepEqual(allAccepted.mergeApprovals.filter(row=>row.merge_request_id===request.requestId).map(row=>row.state).sort(),["ACCEPTED","ACCEPTED"]);
  assert.equal(allAccepted.members.filter(row=>row.active).length,3);
  assert.equal(allAccepted.audit.filter(row=>row.action==="CHAIR_BILLS_MERGED").length,1);
  await t.step("three-chairs-all-waiters-approved","waiter","other","third");
};

scenarios[6]=t=>family(t,{simultaneous:true});
scenarios[7]=t=>family(t,{race:true});
scenarios[8]=async t=>{
  const request=await t.op("Merge",[1,2,3],{replay:true});
  assert.equal(request.state,"EXECUTED");
  const phones=await Promise.all([1,2,3].map(n=>t.phone(n)));
  await Promise.all(phones.map((p,i)=>t.order(p,["Biryani","Fried Rice","Soup"][i])));
  await Promise.all(phones.map(p=>t.total(p,450)));
  await t.w.getByRole("button",{name:"Close table order sheet"}).click();
  await link(t.m,"Chairs").click();
  const s=t.data();
  const groupId=s.groups[0].id;
  const managerCard=tid(t.m,`pos-bill-group-card-${groupId}`);
  const waiterCard=tid(t.w,`waiter-table-bill-group-${groupId}`);
  await expect(managerCard).toBeVisible({timeout:12000});
  await expect(waiterCard).toBeVisible({timeout:12000});
  await expect(managerCard).toContainText(t.code(1));
  await expect(managerCard).toContainText(t.code(2));
  await expect(managerCard).toContainText(t.code(3));
  await expect(managerCard).toContainText(inr(450));
  await expect(waiterCard).toContainText(inr(450));
  await expect(waiterCard).toContainText(t.code(1));
  await expect(waiterCard).toContainText(t.code(2));
  await expect(waiterCard).toContainText(t.code(3));
  await expect(tid(t.w,`waiter-table-bill-group-${groupId}`)).toHaveCount(1);
  for(const n of [2,3]) {
    await expect(tid(t.m,`pos-chair-card-${t.code(n)}`)).toHaveCount(0);
    await expect(tid(t.w,`waiter-table-card-${t.code(n)}`)).toHaveCount(0);
  }
  const mobile=await t.staff("mobile","waiter",undefined,true);
  await tid(mobile,"waiter-mobile-bill-group-"+groupId).click({timeout:15000});
  const selector=tid(mobile,"waiter-merged-bill-chair-"+t.code(2));
  await selector.click();
  await expect(selector).toHaveAttribute("aria-pressed","true");
  await click(mobile,"Chair actions for "+t.code(2));
  await mobile.getByText("Merge history",{exact:true}).click();
  await expect(mobile.locator("details[open]")).toContainText("Guests requested merge");
  await t.step("one-merged-floor-card","manager","waiter","qr1","qr2","qr3","mobile");
};
scenarios[9]=split;
scenarios[10]=transfer;
scenarios[11]=courses;
scenarios[14]=pendingPayment;
scenarios[15]=lastStock;
scenarios[19]=hotelIsolation;
scenarios[20]=t=>family(t,{reuse:true});
scenarios[22]=heldTransfer;

scenarios[12]=async t=>{
  await recipe(t,"Noodles","Noodle stock",100,100,"g");
  const food=await t.phone(1);
  const paid=await t.phone(2);
  await t.order(food,"Noodles");
  await t.total(food,120);
  await t.order(paid,"Coffee");
  await t.total(paid,50);
  let s=await t.step("stock-reserved","manager","qr1","qr2");
  assert.equal(s.stock[0].available_quantity,100);
  assert.equal(s.stock[0].reserved_quantity,100);
  assert.equal(s.reservations.filter(row=>row.state==="RESERVED").length,1);
  await t.prepare("Noodles");
  s=await t.step("stock-consumed-at-prep","cook","manager");
  assert.equal(s.stock[0].available_quantity,0);
  assert.equal(s.stock[0].reserved_quantity,0);
  assert.equal(s.reservations[0].state,"CONSUMED");

  const seat=await t.chair(1);
  await click(seat,"Request void");
  const reason="Guest cancelled after preparation";
  await seat.getByLabel("Reason",{exact:true}).fill(reason);
  const [request]=await Promise.all([
    t.w.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/void-request")),
    click(seat,"Send request")
  ]);
  assert.equal(request.status(),200);
  assert.equal((await t.w.request.fetch(request.request())).status(),200);
  const requested=await t.step("waiter-void-requested","waiter","cook");
  assert.equal(count(requested,"ITEM_VOID_REQUESTED"),1);
  assert.equal(requested.reservations[0].state,"CONSUMED");
  assert.equal(requested.items.find(item=>item.name_snapshot==="Noodles").kitchen_status,"PREPARING");
  const actions=await managerOrderActions(t,1);
  await expect(actions).toContainText("Waiter requested a void for Noodles");
  await expect(actions).toContainText(reason);
  await actions.getByRole("button",{name:"Void PIN"}).click();
  await t.m.getByLabel("New 6-digit PIN").fill("194275");
  await t.m.getByRole("button",{name:"Save PIN"}).click();
  await expect(actions).toContainText("Manager void PIN saved",{timeout:12000});
  await actions.getByRole("button",{name:"Cancel item"}).click();
  const voidDialog=t.m.getByRole("dialog",{name:/Cancel Noodles/});
  await expect(voidDialog.getByLabel("Reason")).toHaveValue(reason);
  await voidDialog.getByLabel("Manager 6-digit PIN").fill("194275");
  await voidDialog.getByRole("button",{name:"Confirm cancel"}).click();
  await expect(voidDialog).toBeHidden({timeout:12000});
  await t.m.getByRole("button",{name:"Close Order Detail Drawer"}).click();
  s=t.data();
  assert.equal(s.items.find(item=>item.name_snapshot==="Noodles").kitchen_status,"CANCELLED");
  assert.equal(s.reservations[0].state,"WASTED");
  assert.equal(s.stockMovements.filter(row=>row.movement_type==="WASTE").length,1);
  assert.equal(s.stock[0].available_quantity,0);
  assert.equal(s.stock[0].reserved_quantity,0);

  await t.cook(2,"Coffee");
  const intent=await t.pay(paid,50);
  const captured=t.data();
  assert.equal(captured.payments.length,1);
  assert.equal(captured.payments[0].amount,50);
  assert.equal(captured.refunds.length,0);
  const refunded=await refundOnlineOrder(t,2,50);
  assert.equal(refunded.refunds.length,1);
  assert.equal(refunded.refunds[0].state,"SUCCEEDED");
  assert.equal(refunded.refunds[0].amount,50);
  assert.equal(refunded.payments[0].refunded_amount,50);
  assert.equal(refunded.orders.find(order=>order.id===intent.orderId).refund_status,"REFUNDED");
  assert.equal(count(refunded,"PAYMENT_REFUND_SUCCEEDED"),1);
  assert.deepEqual(refunded.items.map(item=>item.id),captured.items.map(item=>item.id));
  await t.step("waste-and-provider-refund-reconciled","manager","qr2","cook");
};

scenarios[16]=async t=>{
  const p=await t.phone(1);
  await t.order(p,"Coffee");
  await t.total(p,50);
  await t.cook(1,"Coffee");
  const intent=await t.pay(p,50);
  const before=await t.data();
  const refunded=await refundOnlineOrder(t,1,50);
  assert.equal(refunded.refunds.length,1);
  assert.equal(refunded.refunds[0].state,"SUCCEEDED");
  const refund=sql(t.h,`select id,provider_refund_id,amount from payment_refund where id='${refunded.refunds[0].id}'`)[0];
  const payload={event:"refund.processed",payload:{refund:{entity:{id:refund.provider_refund_id,
    payment_id:sql(t.h,"select reference_no from payment")[0].reference_no,receipt:refund.id,amount:Math.round(refund.amount*100)}}}};
  const first=await webhook(payload);
  const second=await webhook(payload);
  assert.equal(first.status,"REFUND_UPDATED");
  assert.equal(second.status,"REFUND_UPDATED");
  const after=t.data();
  assert.equal(after.refunds.length,1);
  assert.equal(after.refunds[0].state,"SUCCEEDED");
  assert.equal(after.payments[0].refunded_amount,50);
  assert.equal(after.orders.find(order=>order.id===intent.orderId).refund_status,"REFUNDED");
  assert.equal(count(after,"PAYMENT_REFUND_SUCCEEDED"),count(before,"PAYMENT_REFUND_SUCCEEDED")+1);
  assert.equal(after.receipts.length,before.receipts.length);
  await t.step("duplicate-refund-webhooks-idempotent","manager","qr1");
};

scenarios[13]=async t=>{
  await t.m.getByRole("button",{name:"Cash drawer and Z report"}).click();
  const cashDialog=t.m.getByRole("dialog",{name:"Cash drawer shift"});
  await cashDialog.getByLabel("Drawer code").fill("MAIN");
  await cashDialog.getByLabel("Opening float").fill("2000");
  await cashDialog.getByRole("button",{name:"Open shift"}).click();
  await expect(cashDialog).toContainText("Cash drawer shift opened.",{timeout:12000});
  await t.m.getByRole("button",{name:"Close cash drawer panel"}).click();

  await t.op("Merge",[1,2],{replay:true});
  const first=await t.phone(1);
  const second=await t.phone(2);
  await t.order(first,"Dosa");
  await t.total(first,80);
  await t.order(second,"Coffee");
  await t.total(second,130);
  await t.prepare("Dosa","Coffee");
  await t.ready("Dosa","Coffee");
  await t.serve(1);
  const groupIntent=await t.pay(first,130);
  let s=t.data();
  assert.equal(groupIntent.amountPaise,13000);
  assert.equal(s.groups[0].status,"SETTLED");
  assert.equal(s.intents.length,1);
  assert.equal(s.intents[0].amount_paise,13000);
  assert.equal(s.shares.reduce((total,row)=>total+row.amount_paise,0),13000);
  assert.equal(s.payments.length,2);

  const cashCustomer=await t.phone(3);
  await t.cart(cashCustomer,"Thali");
  await click(cashCustomer,"Increase Thali");
  await click(cashCustomer,"Increase Thali");
  await t.submit(cashCustomer);
  await t.total(cashCustomer,1800);
  await t.cook(3,"Thali");
  await managerOrderActions(t,3);
  await tid(t.m,"drawer-open-payment-btn").click();
  await tid(t.m,"waiter-pay-mode-CASH").click();
  await t.m.getByLabel(/Cash Tendered/).fill("1800");
  await t.m.getByRole("button",{name:/Confirm Cash Payment/}).click();
  await expect(tid(t.m,"drawer-open-payment-btn")).toHaveCount(0,{timeout:12000});
  s=t.data();
  const sale=s.payments.find(payment=>payment.method==="CASH");
  assert.ok(sale);
  assert.equal(sale.amount,1800);
  assert.ok(sale.cashier_shift_id);
  assert.equal(s.cash.filter(row=>row.payment_id===sale.id && row.movement_type==="CASH_SALE").length,1);

  const managerToken=await t.m.evaluate(()=>localStorage.getItem("access_token"));
  const currentShift=await api("/cashier-shifts/current",undefined,managerToken);
  assert.equal(currentShift?.id,sale.cashier_shift_id);
  const cashRefund=tid(t.m,"cash-refund-order-action");
  await expect(cashRefund).toBeVisible({timeout:12000});
  await cashRefund.getByRole("button",{name:"Refund"}).click();
  const refundDialog=t.m.getByRole("dialog",{name:"Refund cash payment"});
  await refundDialog.getByLabel("Amount").fill("500");
  await refundDialog.getByLabel("Reason").fill("Cash adjustment for guest order");
  await refundDialog.getByRole("button",{name:"Record cash refund"}).click();
  await expect(refundDialog).toBeHidden({timeout:12000});
  s=t.data();
  assert.equal(s.payments.find(payment=>payment.id===sale.id).refunded_amount,500);
  assert.equal(s.cash.filter(row=>row.payment_id===sale.id && row.movement_type==="CASH_REFUND").length,1);
  assert.equal(s.refunds.filter(row=>row.payment_id===sale.id && row.state==="SUCCEEDED").length,1);
  await t.m.getByRole("button",{name:"Close Order Detail Drawer"}).click();

  await t.m.getByRole("button",{name:"Cash drawer and Z report"}).click();
  const movement=t.m.getByLabel("Movement type");
  await movement.selectOption("PAID_OUT");
  await t.m.getByLabel("Movement amount").fill("100");
  await t.m.getByLabel("Movement reason").fill("Till cash paid out");
  await cashDialog.getByRole("button",{name:"Record"}).click();
  await expect(cashDialog).toContainText("Cash movement recorded.",{timeout:12000});
  await t.m.getByLabel("Counted cash").fill("3150");
  await t.m.getByLabel("Close note").fill("Evening close");
  await cashDialog.getByRole("button",{name:"Close & save Z"}).click();
  await expect(cashDialog).toContainText("Z report saved.",{timeout:12000});
  await expect(cashDialog).toContainText("₹3,200.00");
  await expect(cashDialog).toContainText(/50\.00/);
  s=t.data();
  const shift=s.shifts.find(row=>row.state==="CLOSED");
  assert.ok(shift);
  assert.equal(shift.opening_float,2000);
  assert.equal(shift.expected_cash,3200);
  assert.equal(shift.closing_count,3150);
  assert.equal(shift.variance,-50);
  assert.equal(s.cash.filter(row=>row.shift_id===shift.id).filter(row=>row.movement_type==="CASH_SALE").length,1);
  assert.equal(s.cash.filter(row=>row.shift_id===shift.id).filter(row=>row.movement_type==="CASH_REFUND").length,1);
  assert.equal(s.cash.filter(row=>row.shift_id===shift.id).filter(row=>row.movement_type==="PAID_OUT").length,1);
  await t.step("merged-settlement-cash-refund-z-report","manager","waiter","qr1","qr2","qr3");
};

scenarios[17]=async t=>{
  t.other=await t.staff("other","other");
  await t.other.context().setOffline(true);
  const request=await requestCrossWaiterMerge(t);
  const hidden=tid(t.other,"chair-merge-approval-inbox");
  await expect(hidden).toHaveCount(0);
  await t.other.context().setOffline(false);
  await t.other.reload({waitUntil:"domcontentloaded"});
  const {card}=approvalCard(t,t.other);
  await expect(card).toContainText("PENDING",{timeout:12000});
  await expect(card).toContainText(t.code(7));
  await click(card,"Accept");
  const resumed=t.data();
  assert.equal(resumed.mergeRequests.find(row=>row.id===request.requestId)?.state,"EXECUTED");
  assert.equal(resumed.audit.filter(row=>row.action==="CHAIR_BILLS_MERGED").length,1);
  await t.step("offline-waiter-returned","waiter","other");
};

scenarios[18]=async t=>{
  t.other=await t.staff("other","other");
  const request=await requestCrossWaiterMerge(t);
  const replacement=await addAssignedWaiter(t,"replacement_waiter",7);
  const oldWaiterToken=await t.other.evaluate(()=>localStorage.getItem("access_token"));
  const staleResponse=await api(`/chair-operations/merge-requests/${request.requestId}/respond`,
    {decision:"ACCEPT"},oldWaiterToken,"POST");
  assert.equal(staleResponse.state,"PENDING");
  assert.equal(staleResponse.canRespond,false);
  assert.equal(t.data().mergeRequests.find(row=>row.id===request.requestId)?.state,"PENDING");
  await t.other.reload({waitUntil:"domcontentloaded"});
  const refreshed=approvalCard(t,t.other);
  await expect(refreshed.card).toBeVisible({timeout:12000});
  await expect(refreshed.card.getByRole("button",{name:"Accept"})).toHaveCount(0);
  const current=approvalCard(t,replacement);
  await expect(current.card).toContainText("PENDING",{timeout:12000});
  await click(current.card,"Accept");
  const final=t.data();
  assert.equal(final.mergeRequests.find(row=>row.id===request.requestId)?.state,"EXECUTED");
  const approvals=final.mergeApprovals.filter(row=>row.merge_request_id===request.requestId);
  assert.ok(approvals.some(row=>row.waiter_id===t.h.ids.other&&row.state==="SUPERSEDED"));
  assert.ok(approvals.some(row=>row.waiter_id===t.h.ids.replacement_waiter&&row.state==="ACCEPTED"));
  assert.equal(final.audit.filter(row=>row.action==="CHAIR_BILLS_MERGED").length,1);
  await t.step("assignments-rechecked-before-approval","waiter","other","replacement");
};

scenarios[21]=async t=>{
  const seats=[1,2,3,4], dishes=["Dosa","Fried Rice","Noodles","Coffee"], prices=[80,150,120,50];
  await t.op("Merge",seats);
  assert.equal(t.data().members.filter(x=>x.active).length,4);
  await t.op("Split",[1],{replay:true});
  const empty=await t.step("split-four","manager","waiter");
  assert.ok(empty.visits.every(v=>v.state==="CLOSED"));
  assert.ok(empty.members.every(m=>!m.active));
  const phones=await Promise.all(seats.map(n=>t.phone(n)));
  await Promise.all(phones.map((p,i)=>t.order(p,dishes[i])));
  await Promise.all(phones.map((p,i)=>t.total(p,prices[i])));
  const separate=await t.step("four-independent","qr1","qr2","qr3","qr4","cook","display");
  assert.equal(new Set(separate.orders.map(o=>o.service_session_id)).size,4);
  assert.equal(separate.groupedOrders.length,0);
  await t.prepare(...dishes);
  await t.ready(...dishes);
  for(const n of seats)await t.serve(n);
  await Promise.all(phones.map((p,i)=>t.pay(p,prices[i])));
  await t.checkout(...seats);
  const end=await t.step("four-settled","qr1","qr2","qr3","qr4","waiter");
  assert.equal(sum(end.payments),400);
  assert.equal(end.receipts.length,4);
  assert.ok(end.orders.every(o=>o.vacated_at));
};

// Waiter settles individual orders while both guests remain on the same bill.
scenarios[23]=async t=>{
  await t.op("Merge",[1,2]);
  const [p,q]=await Promise.all([t.phone(1),t.phone(2)]);
  await t.order(p,"Soup");
  await t.order(q,"Coffee");
  await Promise.all([t.total(p,150),t.total(q,150)]);
  await t.cook(1,"Soup","Coffee");
  const initial=t.data();
  const first=initial.orders.find(o=>o.chair_code===t.code(1));
  await t.w.getByText("Pay separately by order",{exact:true}).click();
  await tid(t.w,"pay-order-"+first.id).click();
  const confirm=tid(t.w,"waiter-confirm-payment-btn");
  await expect(confirm).toContainText("100");
  await confirm.click();
  await expect(confirm).toBeHidden();
  const partial=await t.step("paid-one-order","waiter","qr1","qr2");
  assert.equal(partial.groups[0].status,"OPEN");
  assert.equal(partial.members.filter(m=>m.active).length,2);
  assert.equal(partial.payments.length,1);
  assert.equal(partial.payments[0].order_id,first.id);
  assert.equal(sum(partial.payments),100);
  assert.deepEqual(ids(partial.items),ids(initial.items));
  await t.total(q,50);
  await t.chair(2);
  await button(t.w,"Payment").click();
  await expect(confirm).toContainText("50");
  await confirm.click();
  await expect(confirm).toBeHidden();
  const end=await t.step("both-orders-paid","waiter","qr1","qr2");
  assert.equal(end.groups[0].status,"SETTLED");
  assert.equal(end.receipts.length,2);
  assert.equal(sum(end.payments),150);
  assert.deepEqual(end.payments[0],partial.payments[0]);
  assert.deepEqual(ids(end.orders),ids(initial.orders));
  assert.deepEqual(ids(end.visits),ids(initial.visits));
  await t.checkout(1,2);
};

scenarios[24]=async t=>{
  const other=await t.staff("other");
  const req=await requestCrossWaiterMerge(t);
  await click(approvalCard(t,t.w).card,"Withdraw request");
  await expect.poll(()=>t.data().mergeRequests[0].state).toBe("CANCELLED");
  const token=(await api("/auth/login",t.h.staff.other)).accessToken;
  const late=await api("/chair-operations/merge-requests/"+req.requestId+"/respond",
    {decision:"ACCEPT"},token,"POST");
  assert.equal(late.state,"CANCELLED");
  await expect(approvalCard(t,other).card).toHaveCount(0,{timeout:12000});
  const data=await t.step("withdrawn-late-accept","waiter","other");
  assert.equal(count(data,"CHAIR_MERGE_CANCELLED"),1);
  assert.equal(data.groups.length,0);
};

scenarios[25]=async t=>{
  await family(t);
  const initial=t.data();
  const allocation=initial.payments.find(row=>row.amount===100);
  const token=(await api("/auth/login",t.h.staff.manager)).accessToken;
  await link(t.m,"Dashboard").click();
  await t.m.locator('button[data-order-id="'+allocation.order_id+'"]').click({timeout:15000});
  const [response,partial]=await Promise.all([
    t.m.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/payments/"+allocation.id+"/refund")),
    refundOnlineOrder(t,null,30),
  ]);
  const first=await response.json();
  assert.equal(first.status,"SUCCEEDED");
  assert.equal(partial.payments.find(row=>row.id===allocation.id).refunded_amount,30);
  const replay=await t.m.request.fetch(response.request());
  assert.ok(replay.ok());
  assert.equal((await replay.json()).id,first.id);
  assert.equal(t.data().refunds.length,1);
  await api("/payments/"+allocation.id+"/refund",{amount:71,reason:"Exceeds remaining amount"},
    token,"POST",[409],{"Idempotency-Key":uid()});
  await t.step("partial-refund-after-checkout","manager");
  await refundOnlineOrder(t,null,70);
  const final=t.data();
  assert.deepEqual(ids(initial.payments),ids(final.payments));
  assert.deepEqual(ids(initial.receipts),ids(final.receipts));
  assert.equal(final.refunds.length,2);
  assert.equal(final.payments.find(row=>row.id===allocation.id).refunded_amount,100);
  assert.ok(final.payments.filter(row=>row.id!==allocation.id).every(row=>row.refunded_amount===0));
  assert.equal(count(final,"PAYMENT_REFUND_SUCCEEDED"),2);
  await t.step("two-part-merged-refund-after-checkout","manager","waiter");
};

scenarios[26]=async t=>{
  const result=await t.op("Merge",[1,8],{replay:true});
  assert.equal(result.state,"EXECUTED");
  assert.equal(result.requestId,null);
  const data=await t.step("unassigned-no-approval","waiter","manager");
  assert.equal(data.mergeRequests.length,0);
  assert.equal(data.members.filter(row=>row.active).length,2);
  assert.equal(count(data,"CHAIR_BILLS_MERGED"),1);
};
