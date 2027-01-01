import {base, setup, browser, open, login, scan, kds, sql} from "./fixture.mjs";
import fs from "node:fs";
const file = base + "/debug.json";
const h = fs.existsSync(file) && !process.env.NEW ? JSON.parse(fs.readFileSync(file)) : await setup("Lab");
fs.writeFileSync(file,JSON.stringify(h),{mode:0o600});
console.log("Temporary hotel",h.hotelId,h.prefix,"chairs",h.chairs.length);
const b = await browser();
const pages={};
try {
await Promise.allSettled(["waiter","manager","cook","kitchen","customer"].map(async role=>{
  const page=pages[role]=await open(b,role,role==="customer");
  try {if(role==="customer")await scan(page,h,1);else await login(page,h.staff[role==="kitchen"?"cook":role],role==="kitchen"?kds:undefined);}
  catch(e) { console.log(role,e.message.slice(0,250)); }
}));
await new Promise(resolve=>setTimeout(resolve,2200));
for(const [role,p] of Object.entries(pages)) console.log(role,new URL(p.url()).pathname,(await p.locator("body").ariaSnapshot()).replace(/(value|textbox.*?): .*/g,"$1").slice(0,1550));
console.log(sql(h,"select table_name, string_agg(column_name,',') cols from information_schema.columns where table_schema='public' and table_name in ('pos_order','order_item','pos_order_item','service_session','dining_chair','payment','payment_allocation','chair_bill_group','customer_payment_group','audit_log','inventory_movement','order_course','cashier_shift','cash_movement','session_location_history') group by table_name"));
} finally {await b.close();}
