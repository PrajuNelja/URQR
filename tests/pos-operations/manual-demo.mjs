import fs from "node:fs";
import { base, setup, pos, customer, kds } from "./fixture.mjs";
const hotel=await setup("Manual Verification");
const result={hotelId:hotel.hotelId,hotelCode:hotel.prefix,chairCodes:hotel.chairs.map(c=>c.chairCode),
  accounts:Object.fromEntries(["manager","waiter","cook","cashier"].map(role=>[role,hotel.staff[role]])),
  urls:{managerPos:pos,customerQr:customer,kitchen:kds,backend:"http://127.0.0.1:18087/swagger-ui/index.html"}};
const path=base+"/manual-demo.json";
fs.writeFileSync(path,JSON.stringify(result,null,2),{mode:0o600});
console.log(JSON.stringify(result,null,2));
