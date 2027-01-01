import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { expect } from "@playwright/test";
import { api, base, code, customer, kds, login, open, pos, scan, setup, sql, state, uid } from "./fixture.mjs";

export const button = (p, name) => p.getByRole("button", {name, exact:typeof name === "string"});
export const click = (p, name) => button(p,name).click();
export const link = (p, name) => p.getByRole("link",{name,exact:true});
export const tid = (p, id) => p.getByTestId(id);
export const text = p => p.locator("body").innerText();
export const inr = amount => "₹" + amount.toLocaleString("en-IN",{minimumFractionDigits:2, maximumFractionDigits:2});
export function clean(value) {
  return value.replace(/\?[^ \n]+/g,"").replace(/\b[\w-]{38,}(?:\.[\w-]+)*/g,"[redacted]")
    .replace(/(?:token|password|secret)\s*[:=]\s*\S+/gi,"[redacted]");
}
export function webhook(data) {
  const signature = createHmac("sha256",state.webhook).update(JSON.stringify(data)).digest("hex");
  return api("/webhooks/payments",data,null,"POST",[200],{"X-Razorpay-Signature":signature});
}
export function capture(intent, id = "pay_" + uid()) {
  assert.match(intent.providerTransactionId,/^test_/);
  return webhook({event:"payment.captured",payload:{payment:{entity:{
    id,amount:intent.amountPaise,method:intent.method.toLowerCase(),
    payment_link_id:intent.providerTransactionId,
    notes:{urqr_intent_id:intent.intentId,urqr_order_id:intent.orderIds ? intent.intentId : intent.orderId}
  }}}});
}

const records = {
  chairs:"select chair_code,active_session_token_hash is not null locked from dining_chair order by 1",
  visits:"select s.id,c.chair_code,s.state,s.version,s.closed_at from service_session s join dining_chair c on c.hotel_id=s.hotel_id and c.id=s.chair_id order by s.opened_at",
  movements:"select service_session_id,action,source_chair_id,target_chair_id,actor_id,reason from session_location_history order by created_at",
  groups:"select id,status,version,closed_at from chair_bill_group order by created_at",
  mergeRequests:"select id,state,requested_by,chair_codes,target_chair_code,decided_by,bill_group_id from chair_merge_request order by created_at,id",
  mergeApprovals:"select merge_request_id,waiter_id,state from chair_merge_approval order by merge_request_id,waiter_id",
  members:"select m.bill_group_id,c.chair_code,m.active from chair_bill_group_member m join dining_chair c on c.hotel_id=m.hotel_id and c.id=m.chair_id order by m.added_at",
  groupedOrders:"select bill_group_id,order_id,active from chair_bill_group_order order by added_at",
  orders:"select o.id,o.order_number,o.service_session_id,o.status,o.kitchen_status,o.payment_status,o.grand_total,o.refunded_amount,o.refund_status,c.chair_code,src.chair_code origin,o.vacated_at,o.active_customer_payment_id is not null pending from pos_order o left join dining_chair c on c.hotel_id=o.hotel_id and c.id=o.chair_id left join dining_chair src on src.hotel_id=o.hotel_id and src.id=o.origin_chair_id order by o.created_at,o.id",
  items:"select id,order_id,name_snapshot,quantity,kitchen_status,course_number,kitchen_queued_at,line_total,discount_amount,tax_cgst,tax_sgst,cancelled_from_status from order_item order by created_at,id",
  courses:"select order_id,course_number,state,fired_by,fired_at,completed_at from order_course order by created_at,course_number",
  menu:"select name,available,inventory_available from menu_item order by name",
  stock:"select ingredient_id,available_quantity,reserved_quantity from inventory_balance order by 1",
  reservations:"select ingredient_id,order_item_id,quantity,state from inventory_reservation order by reserved_at",
  stockMovements:"select ingredient_id,order_item_id,quantity_delta,movement_type from inventory_movement order by created_at",
  payments:"select id,order_id,method,amount,cashier_shift_id,refunded_amount,refund_status from payment order by created_at,id",
  receipts:"select id,order_id from receipt order by id",
  intents:"select id,chair_bill_group_id,amount_paise,payment_method,status from customer_payment_group order by created_at",
  shares:"select payment_group_id,order_id,amount_paise from customer_payment_group_order order by order_id",
  allocations:"select order_item_id,payment_id,amount from payment_item_allocation order by created_at",
  refunds:"select id,payment_id,amount,state,requested_by from payment_refund order by created_at",
  shifts:"select id,operator_id,drawer_code,state,business_date,opening_float,expected_cash,closing_count,variance,close_reason from cashier_shift order by opened_at",
  cash:"select id,shift_id,movement_type,amount,payment_id from cash_movement order by created_at",
  audit:"select action,entity,entity_id,user_id,created_at from audit_record where action !~ 'LOGIN|USER_CREATED|ROLE_CREATED|MENU|AUTH|CATEGORY' order by created_at",
  events:"select event_type,aggregate_id,count(*) n from outbox_events group by 1,2 order by 1,2"
};
export function snapshot(hotel) {
  const columns = Object.entries(records).map(([key,query]) =>
    "(select coalesce(json_agg(x),'[]') from (" + query + ') x) as "' + key + '"');
  return sql(hotel,"select " + columns.join(","))[0];
}
export class Dining {
  constructor(browser, dir, id) {
    this.browser = browser;
    this.id = id;
    this.dir = path.join(dir,String(id).padStart(2,"0"));
    fs.mkdirSync(this.dir,{recursive:true});
    this.pages = {};
    this.errors = [];
    this.steps = [];
    this.traffic = [];
  }
  async page(role,phone=false) {
    const p = this.pages[role] = await open(this.browser,role,phone,this.id===14);
    p.on("pageerror",e=>this.errors.push(role + " " + clean(e.message)));
    p.on("response",r=>{
      const route=new URL(r.url()).pathname;
      if(route.startsWith("/api/") && (r.request().method() !== "GET" || r.status()>=400))
        this.traffic.push({role,method:r.request().method(),route,status:r.status()});
    });
    return p;
  }
  async staff(role,account=role,origin=pos,phone=false) {
    const p = await this.page(role,phone);
    await login(p,this.h.staff[account],origin);
    return p;
  }
  async start() {
    this.h=await setup("Scenario " + this.id,this.id===26);
    const [w,m,k,d]=await Promise.all([this.staff("waiter"),this.staff("manager"),this.staff("cook"),this.staff("display","cook",kds)]);
    Object.assign(this,{w,m,k,d});
    await Promise.all([tid(w,"waiter-floor-page").waitFor(),link(m,"Chairs").waitFor(),k.getByRole("region",{name:"Queued column"}).waitFor(),d.getByRole("region",{name:"Queued orders"}).waitFor()]);
    assert.equal(this.data().orders.length,0);
    console.log(this.id,"Staff signed in",this.h.prefix);
  }
  data() {return snapshot(this.h);}
  code(n) {return code(this.h,n);}
  async step(name, ...roles) {
    const file = String(this.steps.length+1).padStart(2,"0")+"-"+name;
    const data = this.data();
    const screens = {};
    for(const role of roles) {
      const p=this.pages[role];
      if(!p || p.isClosed())continue;
      screens[role] = clean(await text(p)).slice(0,5500);
      await p.screenshot({path:path.join(this.dir,file+"-"+role+".png"),animations:"disabled",timeout:12000});
    }
    fs.writeFileSync(path.join(this.dir,file+".json"), JSON.stringify({time:new Date(),hotel:this.h.hotelId,db:data,screens,requests:this.traffic.splice(0),errors:this.errors},null,2));
    this.steps.push(file);
    console.log(this.id,file, data.orders.length+" orders", data.payments.length+" payments");
    return data;
  }
  async finish() {
    await Promise.allSettled(Object.values(this.pages).map(p=>p.context().close()));
  }
  async phone(n,key="qr"+n) {
    const p=await this.page(key,true);
    await scan(p,this.h,n);
    await click(p,"Skip for Now");
    await tid(p,"customer-menu-page").waitFor();
    return p;
  }
  async cart(p,...dishes) {
    if(await link(p,"Add Items").isVisible())await link(p,"Add Items").click();
    for(const dish of dishes)await click(p,"Add "+dish);
    await link(p,"View Order").click();
    await tid(p,"customer-cart-page").waitFor();
  }
  async submit(p) {
    await click(p,/^Place Order/);
    await tid(p,"customer-order-page").waitFor({timeout:12000});
  }
  async order(p,...dishes) {await this.cart(p,...dishes);await this.submit(p);}
  async total(p,amount) {await expect(tid(p,"tracked-order-total")).toHaveText(inr(amount),{timeout:12000});}
  card(n,p=this.w) {return tid(p,"waiter-table-card-"+this.code(n));}
  async close(p=this.w) {
    const close = button(p,"Close table order sheet");
    if(await close.isVisible())await close.click();
  }
  async chair(n,p=this.w) {
    const chairCode=this.code(n);
    const sheet=p.getByRole("region",{name:"Chair workspace for "+chairCode});
    if(!(await sheet.isVisible())) {
      const selector=tid(p,"waiter-merged-bill-chair-"+chairCode);
      if(!(await selector.isVisible())) {
        await this.close(p);
        const member=this.data().members.find(m=>m.chair_code===chairCode && m.active);
        if(member)await tid(p,"waiter-table-bill-group-"+member.bill_group_id).click();
        else await this.card(n,p).click();
      }
      if(!(await sheet.isVisible()))await selector.click();
    }
    await expect(sheet).toBeVisible();
    return sheet;
  }
  async op(action,chairs,{p=this.w,blocked=false,replay=false}={}) {
    if(p!==this.m)await this.chair(chairs[0],p);
    await click(p,"Chair actions for "+this.code(chairs[0]));
    const dialog=p.getByRole("dialog",{name:/Chair actions/});
    await click(dialog,action);
    if(action==="Merge") {
      for(const n of chairs.slice(1)) {
        const candidate=dialog.getByRole("checkbox",{name:new RegExp(this.code(n))});
        if(await candidate.count()) {
          await candidate.check();
        } else {
          await dialog.getByRole("textbox",{name:"Add another chair code"}).fill(this.code(n));
          await click(dialog,"Add");
        }
      }
    } else if(action==="Transfer") {
      await dialog.getByRole("combobox").selectOption(this.code(chairs[1]));
    }
    await dialog.locator("textarea").fill("Guests requested "+action.toLowerCase());
    const [res]=await Promise.all([
      p.waitForResponse(r=>r.request().method()==="POST" && r.url().includes("/chair-operations/")),
      dialog.locator("button[type=submit]").click()
    ]);
    if(blocked) {
      assert.equal(res.status(),409);
      await expect(tid(p,"waiter-chair-operation-error")).toBeVisible();
      return;
    }
    assert.equal(res.status(),200,(await res.json()).message);
    if(replay) {
      const r=await p.request.fetch(res.request());
      assert.equal(r.status(),200);
      assert.deepEqual(await r.json(),await res.json());
    }
    if(action==="Transfer" && p===this.w) {
      await expect(dialog).toBeHidden();
    } else {
      await expect(tid(p,"waiter-chair-operation-success")).toBeVisible();
      await click(p,"Done");
    }
    return res.json();
  }
  async advance(label,dishes) {
    for(const dish of dishes) {
      const [response]=await Promise.all([
        this.k.waitForResponse(r=>r.request().method()==="PATCH" && r.url().includes("/kitchen/orders/")),
        button(this.k,label+" — "+dish).first().click()
      ]);
      assert.equal(response.status(),200);
    }
  }
  async prepare(...dishes) {await this.advance("Preparing",dishes);}
  async ready(...dishes) {await this.advance("Mark Ready",dishes);}
  async serve(n) {
    const sheet = await this.chair(n);
    await expect(sheet.getByText("Cooking",{exact:true})).toHaveCount(0,{timeout:10000});
    await button(sheet,/^Serve( All)?$/).first().click();
    await expect(button(sheet,"Payment")).toBeEnabled({timeout:12000});
  }
  async cook(n,...dishes) {
    await this.prepare(...dishes);
    await this.ready(...dishes);
    await this.serve(n);
  }
  async selfPay(p,amount) {
    await link(p,"Proceed to Pay").click({timeout:15000});
    await expect(p.getByRole("region",{name:"Tax breakdown"})).toContainText(inr(amount),{timeout:10000});
    await click(p,/UPI · Card Self Pay/);
  }
  async startPayment(p) {
    const [r] = await Promise.all([p.waitForResponse(r=>r.request().method()==="POST"&&r.url().includes("payment-intent")),click(p,"Pay via UPI")]);
    return {status:r.status(),intent:await r.json()};
  }
  async intent(p,amount) {
    await this.selfPay(p,amount);
    const {status,intent}=await this.startPayment(p);
    assert.equal(status,200,intent.message);
    assert.equal(intent.amountPaise,amount*100);
    assert.equal(intent.status,"PENDING");
    await expect(p.getByRole("img",{name:/UPI payment QR code/})).toBeVisible();
    return intent;
  }
  async paid(p,amount) {
    await expect(p.getByRole("heading",{name:"Payment Confirmed!"})).toBeVisible({timeout:16000});
    await expect(p.getByRole("region",{name:"Payment celebration"})).toContainText(inr(amount));
  }
  async pay(p,amount) {
    const intent=await this.intent(p,amount);
    assert.deepEqual(await capture(intent),{status:"CAPTURED",duplicate:false});
    await this.paid(p,amount);
    return intent;
  }
  async checkout(...seats) {
    for(const n of seats) {
      await this.chair(n);
      await tid(this.w,"waiter-vacate-table-btn").click({timeout:12000});
      await this.close();
      await expect(this.card(n)).toContainText(/Free/i,{timeout:12000});
    }
    const s=this.data();
    for(const n of seats) {
      assert.ok(!s.visits.some(v=>v.chair_code===this.code(n) && v.state==="ACTIVE"));
      assert.equal(s.chairs.find(v=>v.chair_code===this.code(n)).locked,false);
      assert.ok(!s.members.some(v=>v.chair_code===this.code(n) && v.active));
    }
  }
}
