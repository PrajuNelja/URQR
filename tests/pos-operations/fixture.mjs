import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium, expect } from "@playwright/test";

export const base = path.resolve("test-results/pos-operations");
if (!fs.existsSync(path.join(base, "ready"))) throw new Error("Start the isolated POS stack first");
export const state = JSON.parse(fs.readFileSync(path.join(base, "stack.json"), "utf8"));
assert.equal(state.api, "http://127.0.0.1:18087");
assert.match(state.db, /^[a-f0-9]{64}$/);
export const pos = "http://127.0.0.1:15173";
export const customer = "http://127.0.0.1:15174";
export const kds = "http://127.0.0.1:15176";
export const uid = () => randomBytes(5).toString("hex");
export async function api(route, data, token, method, statuses = [200,201,204], additional = {}) {
  const res = await fetch(state.api + "/api/v1" + route,{
    method: method || (data === undefined ? "GET" : "POST"),
    headers: {"Content-Type":"application/json", ...(token ? {Authorization:"Bearer " + token} : {}),...additional},
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const raw = await res.text();
  let body;
  try {body = JSON.parse(raw);} catch {body = {};}
  if (!statuses.includes(res.status)) {
    throw new Error(route.split("?")[0] + " HTTP " + res.status + " " + (body.code || "") + " " + (body.message || body.detail || ""));
  }
  return body;
}

export async function setup(name, unassignedLastChair=false) {
  const suffix = uid();
  const staff = {};
  for(const role of ["manager","cook","waiter","other","cashier"]) {
    const names = {waiter:"waiter_1",cook:"qa_cook_day13",manager:"pos_manager_1"};
    staff[role] = {username:(names[role] || role) + "-" + suffix + "@example.test",password:uid() + uid() + "#Aa1"};
  }
  const platform = (await api("/platform/auth/login",state.admin)).accessToken;
  const {hotelId} = await api("/platform/hotels", {
    hotelName: "URQR " + name + " " + suffix,
    currency:"INR",timezone:"Asia/Kolkata",dayCutoff:"04:00:00",receiptDetails:{},
    managerUsername:staff.manager.username,managerPassword:staff.manager.password,
    countryCode:"IN",stateCode:"KA"
  },platform);
  const manager = (await api("/auth/login",staff.manager)).accessToken;
  const post = (route,data,method)=>api(route,data,manager,method);
  const ids = {};
  for(const role of ["WAITER","COOK"]) {
    const {id:roleId} = await post("/roles",{name:role});
    for(const key of role === "WAITER" ? ["waiter","other"] : ["cook"]) {
      ids[key] = (await post("/users",{...staff[key],roleId})).id;
    }
  }
  await api("/platform/hotels/" + hotelId + "/users",{...staff.cashier,role:"CASHIER"},platform);
  let prefix;
  for(let attempt=0;attempt<5;attempt++) {
    prefix=Array.from({length:3},()=>String.fromCharCode(65+randomInt(26))).join("");
    try {
      await post("/hotel/chair-code",{chairCode:prefix});
      break;
    } catch (error) {
      if(attempt===4 || !error.message.includes("409") || !error.message.includes("already used by another hotel")) throw error;
    }
  }
  const chairs = await post("/chairs/bulk",{section:"A",firstNumber:1,lastNumber:8});
  for(const chair of chairs) {
    if (unassignedLastChair && chair.chairCode.endsWith("8")) continue;
    await post("/chairs/" + chair.chairCode + "/assignment",{waiterId:chair.chairCode.endsWith("7")?ids.other:ids.waiter},"PUT");
  }
  const {id:categoryId} = await post("/menu/categories",{name:"Dining"});
  const items = {};
  for(const [name,price] of Object.entries({Biryani:200,"Fried Rice":150,Soup:100,Dosa:80,Coffee:50,Noodles:120,Thali:600,"Ice Cream":100,"Family Meal":500})) {
    items[name] = (await post("/menu/items",{categoryId,name,price,discountPercent:0,cgstRate:0,sgstRate:0,vatRate:0})).id;
  }
  const fixture = {hotelId,staff,items,chairs,ids,prefix,manager};
  assert.equal(sql(fixture,"select current_user as role, bool_and(relrowsecurity and relforcerowsecurity) as forced from pg_class where relname in ('dining_chair','pos_order','payment')")[0].forced,true);
  assert.equal(sql(fixture,"select count(*) as n from dining_chair")[0].n,8);
  return fixture;
}
export function sql({hotelId},query) {
  assert.match(hotelId,/^[a-z0-9_-]+$/i);
  const input = "BEGIN READ ONLY; SET LOCAL app.hotel_id = '" + hotelId + "'; SET LOCAL app.platform_admin = 'false'; SET LOCAL app.hotel_group_id = ''; SELECT coalesce(json_agg(r),'[]') FROM (" + query + ") r; COMMIT;";
  return JSON.parse(execFileSync("docker",["exec","-i",state.db,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","urqr_app","-d","urqr"],{input,encoding:"utf8",windowsHide:true}));
}
export async function browser() {
  const channel=process.env.POS_BROWSER || (process.platform==="win32"?"msedge":undefined);
  return chromium.launch({headless: !process.env.HEADED, channel});
}
export const code = (hotel,n) => hotel.prefix + "A" + n;
export async function open(b, role, phone=false, blockWorkers=false) {
  const page = await b.newPage({serviceWorkers:blockWorkers?'block':'allow',viewport:phone ? {width:412,height:878} : {width:1440,height:960},locale:"en-IN",timezoneId:"Asia/Kolkata"});
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  page.on("pageerror",error=>console.log(role,"browser error",error.message.slice(0,200)));
  page.on("response",res=>{
    const url = new URL(res.url());
    if(url.pathname.startsWith("/api/") && res.status() >= 400) console.log(role,res.status(),res.request().method(),url.pathname);
  });
  return page;
}
export async function login(page,staff,origin=pos) {
  await page.goto(origin + (origin === pos ? "/login" : "/"),{waitUntil:"domcontentloaded"});
  await page.locator('input[name="username"], #kds-username, input[type="text"], input[type="email"]').first().fill(staff.username,{timeout:40000});
  await page.locator('input[type="password"]').first().fill(staff.password);
  const res = page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/auth/login"),{timeout:18000});
  await page.locator('button[type="submit"]').first().click();
  assert.equal((await res).status(),200);
  await expect(page.locator('input[type="password"]')).not.toBeVisible({timeout:20000});
}
export async function scan(page,hotel,n) {
  const chair = hotel.chairs.find(x=>x.chairCode===code(hotel,n));
  const url = new URL(chair.qrUrl,customer);
  await page.goto(customer + url.pathname + url.search,{waitUntil:"domcontentloaded"});
}
