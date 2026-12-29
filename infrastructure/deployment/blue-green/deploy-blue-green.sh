#!/usr/bin/env bash
# Task 4: real QA backend + temporary Nginx switch rehearsal, NOT a production deployer.
set -euo pipefail
# Node is already required by the URQR frontend. Do not echo container environments.
exec node - "$@" <<'NODE'
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const net = require('node:net');
const assert = require('node:assert/strict');

const [action, qa, ...extra] = process.argv.slice(2);
const PORT = 18082;
const READY = '/actuator/health/readiness';
const ALLOWED = ['init', 'init-distinct', 'status', 'promote', 'rollback', 'test', 'cleanup'];
const QA_RE = /^urqr-task3-qa-([0-9a-f]{8})$/;
const NAME_RE = /^[a-z0-9][a-z0-9-]{1,100}$/;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function fail(message) { throw new Error(message); }
function need(condition, message) { if (!condition) fail(message); }
function routeText(slot, target) {
  need(['blue', 'green'].includes(slot) && NAME_RE.test(target), 'Invalid route target');
  return [
    'upstream urqr_qa_active {',
    '  server ' + target + ':8080;',
    '  keepalive 8;',
    '}',
    'server {',
    '  listen 8080;',
    '  server_name localhost;',
    '  location = /actuator/health/readiness {',
    '    limit_except GET { deny all; }',
    '    proxy_pass http://urqr_qa_active;',
    '    proxy_http_version 1.1;',
    '    proxy_set_header Host 127.0.0.1;',
    '    proxy_set_header Connection "";',
    '    proxy_connect_timeout 3s;',
    '    proxy_read_timeout 5s;',
    '    proxy_next_upstream off;',
    '    add_header X-URQR-BG-Slot "' + slot + '" always;',
    '  }',
    '  location / { return 404; }',
    '}',
    ''
  ].join('\n');
}
function staticCheck() {
  assert(QA_RE.test('urqr-task3-qa-00a00563'));
  for (const bad of ['urqr-prod', 'urqr-server', '../urqr-task3-qa-00a00563', 'urqr-task3-qa-00a00563;rm']) assert(!QA_RE.test(bad));
  assert.throws(() => routeText('blue', 'backend; injected'));
  assert.throws(() => routeText('red', 'valid-api'));
  const blue = routeText('blue', 'urqr-task3-qa-00a00563-api-1');
  const green = routeText('green', 'urqr-task4-bg-00a00563-green');
  assert(blue.includes('server urqr-task3-qa-00a00563-api-1:8080;'));
  assert(green.includes('server urqr-task4-bg-00a00563-green:8080;'));
  assert(blue.includes('location / { return 404; }'));
  assert(green.includes('X-URQR-BG-Slot "green"'));
  assert(!green.includes('server urqr-task3-qa-00a00563-api-1'));
  console.log('[TASK4 STATIC] PASS: QA-only guard, route validation, slot switching and health-only routing.');
}
if (action === 'static-check' && !qa && extra.length === 0) { staticCheck(); process.exit(0); }
if (!ALLOWED.includes(action) || !QA_RE.test(qa || '') || extra.length !== 0) {
  console.error('Usage: deploy-blue-green.sh (init|init-distinct|status|promote|rollback|test|cleanup) urqr-task3-qa-<8hex>');
  console.error('Production, default development and arbitrary Docker projects are intentionally rejected.');
  process.exit(2);
}
const match = QA_RE.exec(qa);
const suffix = match[1];
const lab = 'urqr-task4-bg-' + suffix;
const blue = qa + '-api-1';
const green = lab + '-green';
const router = lab + '-router';
const network = qa + '_default';
const state = path.join(os.tmpdir(), lab);
const routeName = path.join(state, 'default.conf');
const ownership = path.join(state, 'owner.json');
const lock = path.join(state, 'lock');
const composeFile = path.resolve('infrastructure/deployment/blue-green/compose.blue-green.yaml');

function docker(args, opts = {}) {
  // All output captured in memory. Never echo inspect output, compose config or secrets.
  const result = cp.spawnSync('docker', args, {
    encoding: 'utf8', timeout: opts.timeout || 30000,
    input: opts.input, env: opts.env || process.env,
    maxBuffer: 16 * 1024 * 1024, windowsHide: true
  });
  if (result.error || result.status !== 0) {
    if (opts.optional && (!opts.notFoundOnly || /no such (container|object)/i.test(result.stderr || ''))) return null;
    fail('Docker operation failed: ' + (opts.label || args.slice(0, 2).join(' ')) + '. Inspect only the isolated QA service locally; no secret output was printed.');
  }
  return result.stdout;
}
function inspect(name, optional = false) {
  const data = docker(['container', 'inspect', name], {optional, notFoundOnly: true, label: 'container inspection'});
  return data ? JSON.parse(data)[0] : null;
}
function ensureLocalDocker() {
  const explicit = process.env.DOCKER_HOST;
  if (explicit) need(/^(?:npipe|unix):\/\//i.test(explicit), 'Only local Docker socket endpoints allowed');
  const current = docker(['context', 'show']).trim();
  const ctx = JSON.parse(docker(['context', 'inspect', current]))[0];
  const host = ctx?.Endpoints?.docker?.Host || '';
  need(/^(?:npipe|unix):\/\//i.test(host), 'Only local Docker Desktop/Unix socket contexts allowed; remote VPS forbidden');
}
function label(item, key) { return item?.Config?.Labels?.[key]; }
function checkSource() {
  // Names alone are not trusted: validate Compose labels, network and exact QA image.
  const source = inspect(blue);
  need(label(source, 'com.docker.compose.project') === qa &&
       label(source, 'com.docker.compose.service') === 'api' &&
       source.State?.Running === true, 'Existing isolated Task 3 QA API not running or ownership mismatch');
  need(source.Config.Image === 'urqr-task3-qa-api:' + suffix, 'Source image is not the isolated QA image');
  const image = JSON.parse(docker(['image','inspect',source.Config.Image]))[0];
  need(image.Id === source.Image, 'QA image tag no longer matches the running blue release');
  const nw = JSON.parse(docker(['network','inspect',network]))[0];
  need(nw.Labels?.['com.docker.compose.project'] === qa, 'QA network ownership mismatch');
  need(Boolean(source.NetworkSettings?.Networks?.[network]), 'QA API is not attached to its own network');
  for (const service of ['postgres', 'redis', 'centrifugo']) {
    const item = inspect(qa + '-' + service + '-1');
    need(label(item,'com.docker.compose.project') === qa &&
      label(item,'com.docker.compose.service') === service &&
      item.State?.Running &&
      Boolean(item.NetworkSettings?.Networks?.[network]), 'Missing isolated QA dependency: ' + service);
  }
  for (const container of Object.values(nw.Containers || {})) {
    const item = inspect(container.Name);
    const project = label(item,'com.docker.compose.project');
    need(project === qa || project === lab, 'Unexpected container attached to QA network; refuse rehearsal');
  }
  return source;
}
function selectCandidate(source, distinct) {
  if (!distinct) return {candidateImage:source.Config.Image,candidateImageId:source.Image,mode:'same'};
  // Inspect only the earlier local container's IMAGE and ownership metadata.
  // Never inspect or copy its environment, network, volumes, database or application configuration.
  const old='urqr-server-api-1';
  const field=(template)=>docker(['container','inspect','--format',template,old],{label:'earlier local image metadata'}).trim();
  need(field('{{ index .Config.Labels "com.docker.compose.project" }}')==='urqr-server' &&
       field('{{ index .Config.Labels "com.docker.compose.service" }}')==='api',
       'Earlier image source is not the expected local development API');
  const imageId=field('{{.Image}}');
  const image=field('{{.Config.Image}}');
  need(/^sha256:[0-9a-f]{64}$/.test(imageId) && imageId!==source.Image,'Expected distinct immutable image ID');
  need(['urqr-server-api','urqr-server-api:latest'].includes(image),'Unexpected earlier local image reference');
  need(docker(['image','inspect','--format','{{.Id}}',image],{label:'verify earlier local image ID'}).trim()===imageId,
       'Earlier local image tag no longer matches its running container');
  return {candidateImage:image,candidateImageId:imageId,mode:'distinct'};
}
function candidateMeta(source) {
  const owner=readOwner();
  const meta={
    candidateImage:owner.candidateImage || source.Config.Image,
    candidateImageId:owner.candidateImageId || owner.imageId,
    mode:owner.mode || 'same'
  };
  need(/^sha256:[0-9a-f]{64}$/.test(meta.candidateImageId),'Invalid persisted candidate image ID');
  if(meta.mode==='same') {
    need(meta.candidateImage===source.Config.Image && meta.candidateImageId===source.Image,
         'Unexpected same-image candidate metadata');
  } else {
    need(meta.mode==='distinct' && ['urqr-server-api','urqr-server-api:latest'].includes(meta.candidateImage)
         && meta.candidateImageId!==source.Image,'Unexpected distinct-image candidate metadata');
  }
  return meta;
}
function assertCandidatePolicy(item,source) {
  const meta=candidateMeta(source);
  need(item.Image===meta.candidateImageId,'Candidate image differs from selected immutable QA artifact');
  const env=new Set(item.Config.Env || []);
  need(env.has('SPRING_FLYWAY_ENABLED=false') && env.has('OUTBOX_ENABLED=false') &&
       env.has('URQR_KITCHEN_PRINT_CONFIG='),'Candidate migration, outbox or KOT policy mismatch');
}
function appEnv(source) {
  const data = Object.create(null);
  for (const entry of source.Config.Env || []) {
    const index = entry.indexOf('=');
    if (index <= 0) continue;
    const key = entry.slice(0,index);
    if (/^(APP_DB_|DB_|JWT_|CENTRIFUGO_|REDIS_|CORS_|PLATFORM_ADMIN_|IDEMPOTENCY_|URQR_|SPRING_|API_PORT$|OUTBOX_|RAZORPAY_|PUBLIC_API_|LOGIN_RATE_|RATE_LIMIT_)/.test(key)) {
      data[key] = entry.slice(index + 1);
    }
  }
  need(/^jdbc:postgresql:\/\/postgres(?::5432)?\//.test(data.DB_URL || ''), 'Database URL is not internal QA postgres');
  need(/^redis:\/\/(?:[^/@]*@)?redis(?::6379)?(?:\/|$)/.test(data.REDIS_URL || ''), 'Redis URL is not internal QA redis');
  need(/^https?:\/\/centrifugo(?::[0-9]+)?(?:\/|$)/.test(data.CENTRIFUGO_API_URL || ''), 'Centrifugo URL is not internal QA service');
  if (data.CENTRIFUGO_ADMIN_URL) need(/^https?:\/\/centrifugo(?::[0-9]+)?(?:\/|$)/.test(data.CENTRIFUGO_ADMIN_URL), 'Centrifugo admin endpoint is not internal QA service');
  // Keep candidate passive for readiness rehearsal. Do not use it for business writes.
  data.OUTBOX_ENABLED = 'false';
  data.SPRING_FLYWAY_ENABLED = 'false';
  data.URQR_KITCHEN_PRINT_CONFIG = '';
  data.SENTRY_DSN = '';
  const literal = Object.create(null);
  for (const [key, value] of Object.entries(data)) literal[key] = value.replace(/\$/g, () => '$$');
  return literal;
}
function owned(name, service, optional = false) {
  const item = inspect(name, optional);
  if (!item) return null;
  need(label(item, 'com.docker.compose.project') === lab &&
       label(item,'com.docker.compose.service') === service,
       'Lab container ownership mismatch: ' + service);
  return item;
}
function vars(source) {
  return {
    ...process.env, URQR_BG_IMAGE: candidateMeta(source).candidateImage,
    URQR_BG_GREEN: green, URQR_BG_ROUTER: router,
    URQR_BG_ROUTES: state, URQR_BG_NETWORK: network
  };
}
function compose(source, args, includeEnv = false) {
  const cli = ['compose','-p',lab,'-f',composeFile];
  let input;
  if (includeEnv) {
    cli.push('-f','-');
    input = JSON.stringify({services:{green:{environment:appEnv(source)}}});
  }
  // Compose reads the candidate's isolated QA configuration from stdin only.
  const output = docker([...cli,...args], {env:vars(source),input,timeout:120000,label:'isolated QA compose ' + args[0]});
  return output;
}
function atomicFile(text) {
  const temp = path.join(state, 'route-' + process.pid + '.tmp');
  fs.writeFileSync(temp,text,{flag:'wx',mode:0o600});
  try { fs.renameSync(temp,routeName); }
  finally { try {fs.unlinkSync(temp);} catch(e) {if(e.code!=='ENOENT') throw e;} }
}
function readOwner() {
  let metadata;
  try { metadata=JSON.parse(fs.readFileSync(ownership,'utf8')); }
  catch { fail('No initialized QA rehearsal state; run init first.'); }
  need(metadata.qa === qa && metadata.lab === lab && metadata.port === PORT, 'QA rehearsal ownership mismatch');
  return metadata;
}
function verifyState(source) {
  const metadata=readOwner();
  need(metadata.imageId===source.Image,'Blue image changed since init; cleanup and reinitialize before proceeding.');
  candidateMeta(source);
  const route = fs.readFileSync(routeName,'utf8');
  need([routeText('blue',blue),routeText('green',green)].includes(route),'Unexpected nginx route file; refuse action');
  return route;
}
async function portFree() {
  return new Promise(resolve=>{
    const server=net.createServer();
    server.once('error',()=>resolve(false));
    server.listen(PORT,'127.0.0.1',()=>server.close(()=>resolve(true)));
  });
}
async function throughRouter() {
  try {
    const response=await fetch('http://127.0.0.1:'+PORT+READY,{signal:AbortSignal.timeout(6000),cache:'no-store'});
    const slot=response.headers.get('x-urqr-bg-slot');
    const body=await response.json();
    return {ok:response.ok && body.status==='UP' && ['blue','green'].includes(slot),slot};
  } catch { return {ok:false,slot:null}; }
}
async function awaitSlot(slot, seconds = 15) {
  const deadline=Date.now()+seconds*1000;
  do {
    const result=await throughRouter();
    if (result.ok && result.slot===slot) return true;
    await sleep(350);
  } while(Date.now()<deadline);
  return false;
}
function directReady(backend) {
  // Probe actual Spring readiness from the isolated router, before changing traffic.
  const result=docker(['exec',router,'wget','-T','4','-q','-O','-','http://'+backend+':8080'+READY],{optional:true,timeout:7000});
  if (!result) return false;
  try { return JSON.parse(result).status==='UP'; } catch { return false; }
}
async function waitCandidate(seconds = 100) {
  const deadline=Date.now()+seconds*1000;
  do {
    const item=owned(green,'green',true);
    if (item?.State?.Running && directReady(green)) return true;
    if (!item?.State?.Running) return false;
    await sleep(1500);
  } while(Date.now()<deadline);
  return false;
}
function reload() {
  docker(['exec',router,'nginx','-t'],{label:'temporary router config validation'});
  docker(['exec',router,'nginx','-s','reload'],{label:'temporary router graceful reload'});
}
async function switchSlot(source,target) {
  const previous=verifyState(source);
  const current=await throughRouter();
  need(current.ok,'Current router state not healthy; refuse unverified switch');
  need(previous===routeText(current.slot,current.slot==='blue'?blue:green),'Runtime route differs from persisted route; reconcile before switching');
  if (current.slot===target) { console.log('[TASK4] Already healthy on '+target.toUpperCase()); return; }
  const dest=target==='blue'?blue:green;
  if (target==='green') {
    const item=owned(green,'green',true);
    need(item?.State?.Running,'Green not running with verified QA image; promotion blocked');
    assertCandidatePolicy(item,source);
  }
  need(directReady(dest),target.toUpperCase()+' readiness failed; switch blocked');
  atomicFile(routeText(target,dest));
  try {
    reload();
    if (!(await awaitSlot(target))) fail('New active route did not pass readiness and slot verification');
  } catch {
    // Restore previous configuration, reload, then verify actual runtime state.
    try {
      atomicFile(previous);
      reload();
      need(await awaitSlot(current.slot),'Previous route verification failed');
      console.log('[TASK4] Previous healthy route restored after rejected switch.');
    } catch {
      fail('Route recovery could not be verified. Stop and inspect isolated QA router; do not claim rollback success.');
    }
    fail('Switch failed and previous route restored.');
  }
  console.log('[TASK4] PASS: active '+target.toUpperCase()+' returned UP through Nginx.');
}
function startContinuityProbe() {
  const program = `
const {setTimeout: sleep}=require('node:timers/promises');
let stop=false, samples=0, failures=0;
const seen=new Set();
process.stdin.on('data',()=>{stop=true});
process.stdin.on('end',()=>{stop=true});
(async()=>{
  process.stdout.write('READY\\n');
  const deadline=Date.now()+60000;
  while(!stop && Date.now()<deadline){
    try{
      const r=await fetch('http://127.0.0.1:18082/actuator/health/readiness',{signal:AbortSignal.timeout(2500),cache:'no-store'});
      const slot=r.headers.get('x-urqr-bg-slot');
      const body=await r.json();
      samples++;
      if(!r.ok || body.status!=='UP' || !['blue','green'].includes(slot)) failures++;
      else seen.add(slot);
    }catch{samples++;failures++}
    await sleep(90);
  }
  process.stdin.pause();
  process.stdout.write(JSON.stringify({samples,failures,slots:[...seen]})+'\\n',()=>process.exit(0));
})().catch(()=>process.exit(2));
`;
  const child=cp.spawn(process.execPath,['-e',program],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  let output='', readyResolve, readyReject, exitedResolve, finished=false;
  const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject;});
  const exited=new Promise(resolve=>{exitedResolve=resolve;});
  const timer=setTimeout(()=>{if(!finished){child.kill();readyReject(new Error('Continuity probe could not start'));}},6000);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',part=>{
    output+=part;
    if(output.includes('READY\n')){clearTimeout(timer);readyResolve();}
  });
  child.once('error',()=>{clearTimeout(timer);readyReject(new Error('Continuity probe failed to start'));finished=true;exitedResolve(-1);});
  child.once('close',code=>{clearTimeout(timer);finished=true;readyReject(new Error('Continuity probe exited early'));exitedResolve(code);});
  return {ready,stop:async()=>{
    if(!finished) {
      child.stdin.on('error',()=>{});
      child.stdin.end('stop');
    }
    const code=await exited;
    need(code===0,'Continuity probe failed');
    const row=output.trim().split('\n').at(-1);
    const result=JSON.parse(row);
    return result;
  }};
}
async function run() {
  ensureLocalDocker();
  need(fs.existsSync(composeFile),'Run from the URQR repository root');
  const source=action==='cleanup' ? null : checkSource();
  fs.mkdirSync(state,{recursive:true,mode:0o700});
  try { fs.mkdirSync(lock); } catch { fail('Existing rehearsal lock. Verify no process is running before manually removing the temp lock.'); }
  try {
    if (action==='init' || action==='init-distinct') {
      need(!fs.existsSync(ownership),'QA rehearsal already initialized; use status or cleanup');
      need(!inspect(green,true) && !inspect(router,true),'Lab container names already occupied; refuse startup');
      need(await portFree(),'Loopback test port 18082 is occupied');
      // Validate inherited endpoints before creating any Docker resources.
      appEnv(source);
      const selection=selectCandidate(source,action==='init-distinct');
      atomicFile(routeText('blue',blue));
      fs.writeFileSync(ownership,JSON.stringify({qa,lab,port:PORT,imageId:source.Image,...selection})+'\n',{flag:'wx',mode:0o600});
      console.log('[TASK4] Mode: '+selection.mode+' artifact readiness rehearsal.');
      console.log('[TASK4] BLUE image: '+source.Image);
      console.log('[TASK4] GREEN image: '+selection.candidateImageId);
      compose(source,['config','-q'],true);
      compose(source,['up','-d','--no-build','--no-deps','router'],true);
      owned(router,'router');
      need(await awaitSlot('blue',30),'Initial BLUE readiness through QA router failed');
      console.log('[TASK4] PASS: BLUE already serving through temporary router.');
      need(docker(['image','inspect','--format','{{.Id}}',selection.candidateImage],{label:'recheck candidate tag before startup'}).trim()===selection.candidateImageId,
           'Candidate image tag changed before startup');
      compose(source,['up','-d','--no-build','--no-deps','green'],true);
      const candidate=owned(green,'green');
      assertCandidatePolicy(candidate,source);
      need(await waitCandidate(),'GREEN failed readiness. BLUE remains active; inspect QA candidate locally.');
      console.log('[TASK4] PASS: GREEN ready on '+selection.mode+' isolated QA artifact with Flyway/outbox/KOT capture disabled; BLUE still active.');
      need(await awaitSlot('blue'),'BLUE not healthy after candidate startup');
      console.log('[TASK4] READY: http://127.0.0.1:18082'+READY);
    } else if (action==='cleanup') {
      readOwner();
      // Remove only verified lab containers; never remove the existing QA network or volumes.
      for (const [name,service] of [[router,'router'],[green,'green']]) {
        if (owned(name,service,true)) docker(['rm','-f',name],{label:'remove owned rehearsal '+service});
      }
      fs.unlinkSync(ownership);
      if (fs.existsSync(routeName)) fs.unlinkSync(routeName);
      console.log('[TASK4] Cleanup complete. Existing QA project/network/volumes were not removed.');
    } else {
      verifyState(source);
      owned(router,'router');
      if (action==='status') {
        const observed=await throughRouter();
        console.log('ACTIVE SLOT: '+(observed.slot || 'UNKNOWN'));
        console.log('ACTIVE READINESS: '+(observed.ok?'UP':'UNVERIFIED'));
        console.log('GREEN READINESS: '+(directReady(green)?'UP':'NOT READY'));
        need(observed.ok, 'Active route is not healthy');
      } else if (action==='promote') await switchSlot(source,'green');
      else if (action==='rollback') await switchSlot(source,'blue');
      else if (action==='test') {
        need(await awaitSlot('blue'),'Start test with healthy BLUE active');
        need(await waitCandidate(10),'GREEN must already be ready; initialize first');
        console.log('[TASK4 TEST] PASS: initial BLUE healthy; candidate GREEN healthy.');
        const probe=startContinuityProbe();
        let result;
        try {
          await probe.ready;
          await sleep(650);
          await switchSlot(source,'green');
          console.log('[TASK4 TEST] PASS: health-gated BLUE to GREEN switch.');
          await sleep(1200);
          await switchSlot(source,'blue');
          console.log('[TASK4 TEST] PASS: GREEN to BLUE rollback.');
          await sleep(650);
          const item=owned(green,'green');
          assertCandidatePolicy(item,source);
          docker(['stop','-t','3',green],{label:'stop isolated Green candidate only'});
          let blocked=false;
          try {await switchSlot(source,'green');} catch(e) {if (e.message.includes('promotion blocked')) blocked=true; else throw e;}
          need(blocked,'Unhealthy candidate was not rejected as expected');
          need(await awaitSlot('blue'),'BLUE not healthy after rejected promotion');
          console.log('[TASK4 TEST] PASS: stopped GREEN blocked; BLUE still healthy.');
          await sleep(650);
        } finally {result=await probe.stop();}
        console.log('[TASK4 TEST] Continuous readiness requests: '+result.samples+'; failed: '+result.failures+'; observed slots: '+result.slots.join(','));
        need(result.samples>=8 && result.failures===0 && result.slots.includes('blue') && result.slots.includes('green'),'Readiness continuity sampling did not meet the rehearsal gate');
        console.log('[TASK4 TEST] PASS: no failed readiness samples across observed switches.');
        console.log('[TASK4 TEST] 5/5 checks passed. GREEN left stopped; BLUE route remains active.');
      }
    }
  } finally { fs.rmdirSync(lock); }
}
run().catch(error=>{console.error('[TASK4] ERROR: '+error.message); process.exitCode=1;});
NODE
