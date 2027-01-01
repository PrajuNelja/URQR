import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { button, click, link, tid, text } from "./flows.mjs";

async function writeThrough(p,verb,suffix,action) {
  const [r] = await Promise.all([
    p.waitForResponse(r=>r.request().method()===verb && new URL(r.url()).pathname.endsWith(suffix)), action()
  ]);
  assert.ok(r.ok(),verb+" "+suffix+" "+r.status());
  return r;
}

export async function recipe(t,dish,name,stock,perUnit,unit="g",recipeUnit=null) {
  const m=t.m;
  await link(m,"Inventory").click();
  await m.getByLabel("Ingredient name").fill(name);
  await m.getByLabel("Base unit").fill(unit);
  await m.getByLabel("Opening quantity").fill(String(stock));
  const ing = await writeThrough(m,"POST","/inventory/ingredients",()=>click(m,"Add"));
  await m.getByLabel("Menu item or add-on").selectOption({label:dish});
  if(recipeUnit)await m.getByLabel(name+" recipe unit").selectOption(recipeUnit);
  await m.getByLabel(name+" quantity per menu unit").fill(String(perUnit));
  const saved=await writeThrough(m,"PUT","/recipe",()=>click(m,"Save recipe"));
  const lines=await saved.json();
  assert.equal(lines[0].ingredientId,(await ing.json()).id);
  assert.equal(lines[0].quantityPerUnit,recipeUnit==="KG" ? perUnit*1000 : perUnit);
  await t.step("recipe","manager");
}
export async function twoPortions(t,page,dish) {
  await t.cart(page,dish);
  await click(page,"Increase "+dish);
}
export async function adjust(t,name,amount) {
  const m=t.m;
  await m.getByLabel("Stock adjustment for "+name).fill(String(amount));
  await m.getByLabel("Reason for "+name+" adjustment").fill("Supplier delivery");
  const adjusted=await writeThrough(m,"POST","/adjustments",()=>click(m,"Adjust"));
  const replay=await m.request.fetch(adjusted.request());
  assert.equal(replay.status(),adjusted.status());
  assert.equal((await replay.json()).availableQuantity,(await adjusted.json()).availableQuantity);
}

export async function lastStock(t) {
  const name="Dosa batter";
  await recipe(t,"Dosa",name,200,0.1,"g","KG");
  const pages=await Promise.all([t.phone(1),t.phone(2)]);
  await Promise.all(pages.map(p=>twoPortions(t,p,"Dosa")));
  const monitor=await t.phone(3);
  await expect(button(monitor,"Add Dosa")).toBeEnabled();
  await t.step("before-race","manager","qr1","qr2","qr3");
  const replies=await Promise.all(pages.map(async p=>{
    const [r]=await Promise.all([
      p.waitForResponse(r=>r.request().method()==="POST"&& new URL(r.url()).pathname.endsWith("/orders")),
      click(p,/^Place Order/)
    ]);
    return r;
  }));
  const winner=replies.findIndex(r=>r.ok());
  assert.equal(replies.filter(r=>r.ok()).length,1,replies.map(r=>r.status()).join(","));
  assert.ok([400,409,422].includes(replies[1-winner].status()));
  await expect(tid(pages[winner],"customer-order-page")).toBeVisible();
  await expect(pages[1-winner].locator("body")).toContainText(/stock|unavailable|sold out/i);
  for(const k of [t.k,t.d])await expect(k.getByRole("article")).toHaveCount(1,{timeout:12000});
  await expect(monitor.getByText("Sold Out",{exact:true}).first()).toBeVisible({timeout:16000});
  await expect(button(monitor,"Add Dosa")).toHaveCount(0);
  await expect(t.m.locator("article").filter({hasText:name})).toContainText("0 G available · 200 reserved",{timeout:9000});
  const retry=await pages[winner].request.fetch(replies[winner].request());
  assert.ok(retry.ok());
  const s=await t.step("one-order","waiter","manager","cook","display","qr1","qr2","qr3");
  assert.equal(s.orders.length,1);
  assert.equal(s.items.length,1);
  assert.equal(s.items[0].quantity,2);
  assert.equal(s.orders[0].grand_total,160);
  assert.equal(s.stock[0].available_quantity,200);
  assert.equal(s.stock[0].reserved_quantity,200);
  assert.equal(s.reservations.length,1);
  assert.equal(s.reservations[0].state,"RESERVED");
  assert.equal(s.stockMovements.filter(m=>m.movement_type==="RESERVE").length,1);
  assert.equal(s.menu.find(i=>i.name==="Dosa").inventory_available,false);
  assert.equal(s.menu.find(i=>i.name==="Dosa").available,true);
  const n=winner+1;
  await t.op("Merge",[n,4],{replay:true});
  await t.op("Split",[n],{replay:true});
  assert.equal(t.data().reservations.length,1);
  const seat=await t.chair(n);
  await click(seat,"Cancel");
  await seat.getByLabel("Reason",{exact:true}).fill("Customer changed their mind before preparation");
  await writeThrough(t.w,"POST","/cancel",()=>click(seat,"Confirm"));
  await expect(button(monitor,"Add Dosa")).toBeEnabled({timeout:16000});
  const released=await t.step("released","waiter","manager","cook","qr3");
  assert.equal(released.reservations[0].state,"RELEASED");
  assert.equal(released.stock[0].available_quantity,200);
  assert.equal(released.stock[0].reserved_quantity,0);
  assert.equal(released.menu.find(i=>i.name==="Dosa").inventory_available,true);
  await adjust(t,name,100);
  const end=await t.step("restocked","manager","qr3");
  assert.equal(end.stock[0].available_quantity,300);
  assert.equal(end.audit.filter(a=>a.action==="INVENTORY_STOCK_ADJUSTED").length,1);
  assert.equal(end.payments.length,0);
}
