import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, generateKeyPairSync } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "../../frontend/node_modules/vite/dist/node/index.js";

const base = path.resolve("test-results/pos-operations");
fs.mkdirSync(base, { recursive: true });
const secret = () => randomBytes(24).toString("hex");
const api = "http://127.0.0.1:18087";
const apps = [["manager-pos", 15173], ["apps/customer-web", 15174], ["apps/Kitchen_Display_System", 15176]];
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", windowsHide: true }).trim();
const containers = [];
const servers = [];
const lock = path.join(base, "stack.json");
const serverDir = path.resolve("backend/urqr-server");
const readyPath = path.join(base, "ready");
const stopPath = path.join(base, "stop");
const restartPath = path.join(base, "restart");
let java;
let exiting = false;
function launch(image, ports, vars = {}, args = [], command = []) {
  const id = execFileSync("docker", ["run", "--rm", "-d", "--pull=never", "--label", "urqr.pos.browser-test=true",
    ...ports.flatMap(port => ["-p", "127.0.0.1:" + port]),
    ...Object.keys(vars).flatMap(key => ["-e", key]), ...args, image, ...command],
    { env: { ...process.env, ...vars }, windowsHide: true, encoding: "utf8" }).trim();
  containers.push(id);
  return id;
}
async function cleanup() {
  if (exiting) return;
  exiting = true;
  await Promise.allSettled(servers.map(server => server.close()));
  if (java && java.exitCode == null && java.signalCode == null) java.kill();
  for (const id of containers.reverse()) {
    try { docker("stop", "-t", "3", id); } catch { console.error("Unable to stop test container", id.slice(0, 12)); }
  }
  for (const file of [readyPath, lock, restartPath, stopPath]) fs.rmSync(file, {force:true});
}
if (fs.existsSync(lock)) throw new Error("An isolated test stack already has a lock file in " + base);
fs.writeFileSync(lock, JSON.stringify({pid:process.pid}), {flag:"wx"});
process.on("SIGTERM", cleanup);
process.on("SIGINT", cleanup);
try {
  const dbPassword = secret(), appPassword = secret(), webhook = secret(), token = secret(), apiKey = secret();
  const db = launch("postgres:18.7-alpine", ["15487:5432"], { POSTGRES_DB: "urqr", POSTGRES_USER: "urqr", POSTGRES_PASSWORD: dbPassword });
  launch("redis:8.2.11-alpine", ["16387:6379"]);
  launch("centrifugo/centrifugo:v6.10.3", ["18088:8000", "19088:9000"], {
    CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET_KEY: token, CENTRIFUGO_HTTP_API_KEY: apiKey,
    CENTRIFUGO_ADMIN_PASSWORD: secret(), CENTRIFUGO_ADMIN_SECRET: secret()
  }, ["-v", path.resolve("infrastructure/docker/centrifugo/config.json") + ":/centrifugo/config.json:ro"],
    ["centrifugo", "--config=/centrifugo/config.json"]);
  const pair = generateKeyPairSync("rsa", {modulusLength: 2048});
  const admin = {username: "browser-admin@example.test", password: secret() + "Ty7!"};
  const env = { ...process.env, API_PORT:"18087", SERVER_ADDRESS:"127.0.0.1",
    DB_URL:"jdbc:postgresql://127.0.0.1:15487/urqr", DB_MIGRATION_USER:"urqr", DB_MIGRATION_PASSWORD:dbPassword,
    APP_DB_USER:"urqr_app", APP_DB_PASSWORD:appPassword, DB_POOL_MIN_IDLE:"2", DB_POOL_MAX_SIZE:"24",
    JWT_PRIVATE_KEY:pair.privateKey.export({type:"pkcs8",format:"der"}).toString("base64"),
    JWT_PUBLIC_KEY:pair.publicKey.export({type:"spki",format:"der"}).toString("base64"),
    PLATFORM_ADMIN_USERNAME:admin.username, PLATFORM_ADMIN_PASSWORD:admin.password,
    PAYMENT_WEBHOOK_SECRET:webhook, REDIS_URL:"redis://127.0.0.1:16387/0",
    CENTRIFUGO_API_URL:"http://127.0.0.1:18088/api", CENTRIFUGO_ADMIN_URL:"http://127.0.0.1:19088",
    CENTRIFUGO_API_KEY:apiKey, CENTRIFUGO_TOKEN_SECRET:token, OUTBOX_ENABLED:"true",
    CORS_ALLOWED_ORIGINS:["http://localhost:5173", ...apps.map(([,port]) => "http://127.0.0.1:" + port)].join(","),
    LOGIN_RATE_LIMIT_PER_MINUTE:"500", PUBLIC_API_RATE_LIMIT_PER_MINUTE:"6000", SPRING_PROFILES_ACTIVE:"default",
    MAVEN_OPTS:"-Xmx384m -XX:TieredStopAtLevel=1 -XX:CICompilerCount=1" };
  const options = {cwd:serverDir, env, windowsHide:true};
  const compile = () => {
    const out = fs.openSync(path.join(base, "compile.log"), "w");
    try {
      const args = ["-o", "-B", "compile"];
      if (process.platform === "win32") execFileSync("cmd.exe", ["/d", "/c", "mvnw.cmd", ...args], {...options, stdio:["ignore",out,out]});
      else execFileSync("./mvnw", args, {...options, stdio:["ignore",out,out]});
    } finally {fs.closeSync(out);}
  };
  const start = async () => {
    console.log("Compiling current Spring source");
    compile();
    const reports = path.join(serverDir, "target/surefire-reports");
    const report = fs.readFileSync(path.join(reports,"TEST-com.nelja.urqr.UrqrServerApplicationTests.xml"), "utf8");
    const classpath = report.match(/<property name="java\.class\.path" value="([^"]+)"/)[1].replaceAll("&amp;","&")
      .split(path.delimiter).filter(entry=>!entry.endsWith("test-classes") && !entry.includes("spring-boot-devtools")).join(path.delimiter);
    const argPath = path.join(base,"classpath.args");
    fs.writeFileSync(argPath, '-cp "' + classpath.replaceAll("\\", "/") + '"\n');
    const out = fs.openSync(path.join(base, "backend.log"), "a");
    java = spawn("java", ["-Xmx512m", "-XX:TieredStopAtLevel=1", "@" + argPath, "com.nelja.urqr.UrqrServerApplication"],
      {...options, stdio:["ignore",out,out]});
    fs.closeSync(out);
    for(let i=0;i<150;i++){
      if(java.exitCode!=null || java.signalCode!=null) throw new Error("Backend failed, inspect backend.log");
      try {if((await fetch(api+"/actuator/health")).ok) return;} catch {}
      await delay(1000);
    }
    throw new Error("Health endpoint did not become ready");
  };
  process.env.VITE_API_BASE_URL="/api/v1";
  process.env.VITE_ENABLE_MOCKS="false";
  process.env.VITE_API_MODE="live";
  process.env.VITE_CUSTOMER_WEB_ORIGIN="http://127.0.0.1:15174";
  process.env.VITE_CENTRIFUGO_URL="ws://127.0.0.1:18088/connection/websocket";
  for(const [dir,port] of apps) {
    const root = path.resolve("frontend",dir);
    const server = await createServer({root,configFile:path.join(root,"vite.config.ts"),logLevel:"error",
      cacheDir:path.join(base,"vite-"+port),server:{host:"127.0.0.1",port,strictPort:true,open:false,proxy:{
        "/api/v1":{target:api}, "/actuator":{target:api}, "/connection/websocket":{target:"http://127.0.0.1:18088",ws:true}
      }}});
    servers.push(server);
    await server.listen();
    console.log("Live " + dir + " at http://127.0.0.1:" + port);
  }
  await start();
  fs.writeFileSync(lock, JSON.stringify({pid:process.pid, db, api, admin, webhook, containers}),{mode:0o600});
  fs.writeFileSync(readyPath, "ready");
  console.log("Isolated backend ready",api);
  while(!exiting && !fs.existsSync(stopPath)) {
    await delay(1200);
    if (fs.existsSync(restartPath)) {
      fs.rmSync(restartPath);
      fs.rmSync(readyPath,{force:true});
      if(java.exitCode==null && java.signalCode==null) {
        const exited = new Promise(resolve => java.once("exit", resolve));
        java.kill();
        await exited;
      }
      try { await start();fs.writeFileSync(readyPath,"ready");console.log("Backend reloaded"); }
      catch(error) { console.error(error.message); }
    }
  }
} finally {await cleanup();}
