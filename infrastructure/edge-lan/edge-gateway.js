'use strict';
// Task 1: localhost-only QA edge rehearsal using the existing ISOLATED Task 3 services.
// No new business rules, no production fallback, no database/worker/config modifications.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');

const QA = 'urqr-task3-qa-00a00563';
const API = 18080;
const REALTIME = 18000;
const POS = 18173;
const CUSTOMER = 18174;
const ROOT = path.resolve(__dirname,'..','..');
const MAX_BODY = 4 * 1024 * 1024;
const LOOPBACK = '127.0.0.1';
const OWN = /^urqr-task3-qa-[0-9a-f]{8}$/;
const MIME = {
  '.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8',
  '.mjs':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp',
  '.svg':'image/svg+xml','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2',
  '.txt':'text/plain; charset=utf-8','.avif':'image/avif'
};
const requireOK=(ok,message)=>{if(!ok)throw new Error(message);};
const origin = port => 'http://'+LOOPBACK+':'+port;
function safeDocker(args){
  const result=cp.spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:8*1024*1024});
  requireOK(result.status===0 && !result.error,'Local Docker ownership inspection failed (details withheld).');
  return result.stdout;
}
function inspectContainer(name){
  return JSON.parse(safeDocker(['container','inspect',name]))[0];
}
function verifyQA(){
  requireOK(OWN.test(QA),'Invalid QA project name');
  const socket=/^(?:npipe|unix):\/\//i;
  if(process.env.DOCKER_HOST)requireOK(socket.test(process.env.DOCKER_HOST),'Remote Docker forbidden');
  const context=safeDocker(['context','show']).trim();
  const ctx=JSON.parse(safeDocker(['context','inspect',context]))[0];
  requireOK(socket.test(ctx?.Endpoints?.docker?.Host || ''),'Remote Docker context forbidden');
  const network=QA+'_default';
  const checked={};
  for(const service of ['api','centrifugo','postgres','redis']){
    const item=inspectContainer(QA+'-'+service+'-1');
    requireOK(item.Config?.Labels?.['com.docker.compose.project']===QA &&
         item.Config?.Labels?.['com.docker.compose.service']===service &&
         item.State?.Running===true && Boolean(item.NetworkSettings?.Networks?.[network]),
         'Missing or incorrect isolated QA '+service);
    checked[service]=item;
  }
  const binding=(item,target,published)=> {
    const values=item.NetworkSettings?.Ports?.[target+'/tcp'] || [];
    return values.some(v=>v.HostIp===LOOPBACK && Number(v.HostPort)===published)
      && values.every(v=>v.HostIp===LOOPBACK || v.HostIp==='::1');
  };
  requireOK(binding(checked.api,8080,API),'Unexpected QA API port mapping');
  requireOK(binding(checked.centrifugo,8000,REALTIME),'Unexpected QA Centrifugo port mapping');
  const env=Object.fromEntries((checked.api.Config.Env||[]).map(x=>{
    const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];
  }));
  requireOK(/^jdbc:postgresql:\/\/postgres(?::5432)?\//.test(env.DB_URL||''),'QA database is not internal');
  requireOK(/^redis:\/\/(?:[^/@]*@)?redis(?::6379)?(?:\/|$)/.test(env.REDIS_URL||''),'QA Redis is not internal');
  requireOK(/^https?:\/\/centrifugo(?::[0-9]+)?(?:\/|$)/.test(env.CENTRIFUGO_API_URL||''),'QA realtime service is not internal');
  const n=JSON.parse(safeDocker(['network','inspect',network]))[0];
  requireOK(n.Labels?.['com.docker.compose.project']===QA,'QA network ownership mismatch');
  return true;
}
function json(res,status,data,port){
  if(res.headersSent){res.destroy();return;}
  const body=JSON.stringify(data);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    ...(port?{'Content-Security-Policy':policy(port)}:{})});
  res.end(body);
}
function policy(port){
  // Constrain frontend network requests without weakening existing backend authorization.
  return "connect-src 'self' ws://127.0.0.1:"+port+" ws://localhost:"+port+"; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' data: blob:; frame-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'";
}
function gatewayHost(req,port){
  return [LOOPBACK+':'+port,'localhost:'+port].includes(String(req.headers.host||'').toLowerCase());
}
function gatewayOrigin(req,port){
  const value=req.headers.origin;
  return !value || [origin(port),'http://localhost:'+port].includes(value);
}
function safePath(raw){
  if(typeof raw!=='string'||!raw.startsWith('/')||raw.startsWith('//')||/[\x00-\x1f\\]/.test(raw))return null;
  const pathname=raw.split('?')[0];
  // Block encoded path separators, dot traversal, and ambiguous over-encoded paths.
  if(/%(?:2f|5c|2e|00|25)/i.test(pathname)||pathname.split('/').some(x=>x==='.'||x==='..'))return null;
  try{
    const parsed=new URL(raw,'http://127.0.0.1');
    if(parsed.origin!=='http://127.0.0.1')return null;
    return parsed.pathname;
  }catch{return null;}
}
function isApi(p){return p==='/api/v1'||p.startsWith('/api/v1/');}
function hopHeaders(headers,upgrade=false){
  const banned=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
  for(const part of String(headers.connection||'').split(','))banned.add(part.trim().toLowerCase());
  const result={};
  for(const [key,value] of Object.entries(headers)){
    const k=key.toLowerCase();
    if(banned.has(k)||k==='forwarded'||k.startsWith('x-forwarded-')||k==='x-real-ip')continue;
    result[k]=value;
  }
  if(upgrade){
    result.connection='Upgrade';result.upgrade='websocket';
  }
  return result;
}
function collectBody(req,limit){
  return new Promise((resolve,reject)=>{
    const len=req.headers['content-length'];
    if(len!==undefined&&(!/^\d+$/.test(String(len))||Number(len)>limit)){
      req.resume();reject(Object.assign(new Error('Body limit'),{status:413}));return;
    }
    let size=0,parts=[],tooLarge=false;
    req.on('data',chunk=>{
      size+=chunk.length;
      if(size>limit){tooLarge=true;parts=[];return;}
      if(!tooLarge)parts.push(chunk);
    });
    req.on('end',()=>tooLarge?reject(Object.assign(new Error('Body limit'),{status:413})):resolve(Buffer.concat(parts)));
    req.on('aborted',()=>reject(Object.assign(new Error('Client aborted'),{status:400})));
    req.on('error',reject);
  });
}
function localRedirect(value,targetPort,listenPort){
  if(!value)return value;
  if(/[\x00-\x1f\\]/.test(value))return null;
  if(value.startsWith('/'))return safePath(value)===null?null:value;
  try{
    const u=new URL(value);
    if(u.username||u.password)return null;
    if(u.protocol==='http:'&&[LOOPBACK,'localhost'].includes(u.hostname)&&Number(u.port)===targetPort){
      return origin(listenPort)+u.pathname+u.search+u.hash;
    }
    if(u.origin===origin(listenPort)||u.origin==='http://localhost:'+listenPort)return value;
  }catch{}
  return null;
}
async function proxy(req,res,opts){
  let body;
  try{body=await collectBody(req,opts.maxBody||MAX_BODY);}
  catch(e){json(res,e.status||400,{error:'request_rejected'},opts.port);return;}
  const headers=hopHeaders(req.headers);
  // Forward the already-validated *local* gateway Host/Origin. Same-origin browser
  // requests remain same-origin; authorization/cookies stay intact for the QA service.
  headers.host=req.headers.host;
  delete headers['transfer-encoding'];
  if(body.length||req.headers['content-length']!==undefined)headers['content-length']=String(body.length);
  const upstream=http.request({hostname:LOOPBACK,port:opts.apiPort,method:req.method,path:req.url,headers,timeout:opts.timeout||15000},up=>{
    const out=hopHeaders(up.headers);
    if(out.location){
      const loc=localRedirect(String(out.location),opts.apiPort,opts.port);
      if(!loc){up.resume();json(res,502,{error:'external_redirect_blocked'},opts.port);return;}
      out.location=loc;
    }
    out['content-security-policy']=policy(opts.port);
    out['x-content-type-options']='nosniff';
    out['cache-control']='no-store';
    res.writeHead(up.statusCode||502,out);
    up.on('error',()=>res.destroy());
    up.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy(new Error('Local upstream timeout')));
  upstream.on('error',()=>json(res,503,{error:'local_backend_unavailable',message:'No order success acknowledgement was generated by the gateway.'},opts.port));
  res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
  upstream.end(body);
}
function deniedUpgrade(socket,status='403 Forbidden'){
  if(!socket.destroyed)socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
}
function proxyUpgrade(req,client,head,opts,sockets){
  if(!gatewayHost(req,opts.port)||!gatewayOrigin(req,opts.port)||safePath(req.url)!=='/connection/websocket'||
     String(req.headers.upgrade||'').toLowerCase()!=='websocket'||!opts.authorized()){
    deniedUpgrade(client);return;
  }
  const headers=hopHeaders(req.headers,true);
  headers.host=req.headers.host;
  const up=http.request({hostname:LOOPBACK,port:opts.realtimePort,path:req.url,method:'GET',headers,timeout:10000});
  const fail=()=>deniedUpgrade(client,'503 Service Unavailable');
  up.on('timeout',()=>up.destroy());
  up.on('error',fail);
  up.on('response',r=>{r.resume();deniedUpgrade(client,'502 Bad Gateway');});
  client.on('error',()=>up.destroy());
  client.on('close',()=>up.destroy());
  up.on('upgrade',(response,remote,remoteHead)=>{
    if(response.statusCode!==101){remote.destroy();fail();return;}
    sockets.add(remote);
    remote.on('close',()=>{sockets.delete(remote);client.destroy();});
    remote.on('error',()=>client.destroy());
    client.on('close',()=>remote.destroy());
    // All headers originate from the verified local Centrifugo.
    let handshake='HTTP/1.1 101 Switching Protocols\r\n';
    for(let i=0;i<response.rawHeaders.length;i+=2)handshake+=response.rawHeaders[i]+': '+response.rawHeaders[i+1]+'\r\n';
    client.write(handshake+'\r\n');
    if(remoteHead.length)client.write(remoteHead);
    if(head.length)remote.write(head);
    client.pipe(remote);remote.pipe(client);
  });
  up.end();
}
function serveFile(req,res,p,opts){
  if(!opts.uiDir){json(res,404,{error:'ui_not_prepared',message:'Prepare dedicated QA UI builds first.'},opts.port);return;}
  if(!['GET','HEAD'].includes(req.method)){json(res,405,{error:'method_not_allowed'},opts.port);return;}
  try{
    const root=fs.realpathSync(opts.uiDir);
    const decoded=decodeURIComponent(p);
    let file=path.resolve(root,'.'+decoded);
    if(p==='/'||!fs.existsSync(file)||fs.statSync(file).isDirectory()){
      if(p!=='/'&&path.extname(decoded)){json(res,404,{error:'asset_not_found'},opts.port);return;}
      file=path.join(root,'index.html');
    }
    file=fs.realpathSync(file);
    requireOK(file.startsWith(root+path.sep)&&fs.statSync(file).isFile(),'Unsafe static file');
    const stat=fs.statSync(file);
    res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream',
      'Content-Length':stat.size,'Content-Security-Policy':policy(opts.port),'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD'){res.end();return;}
    const stream=fs.createReadStream(file);
    stream.on('error',()=>res.destroy());stream.pipe(res);
  }catch{json(res,404,{error:'asset_unavailable'},opts.port);}
}
function createGateway(opts){
  requireOK(Number.isInteger(opts.port)&&Number.isInteger(opts.apiPort)&&Number.isInteger(opts.realtimePort),'Invalid local port');
  requireOK(typeof opts.authorized==='function','Missing ownership validator');
  const sockets=new Set();
  const server=http.createServer({requestTimeout:20000,headersTimeout:10000},async(req,res)=>{
    const p=safePath(req.url);
    if(!gatewayHost(req,opts.port)||!gatewayOrigin(req,opts.port)||p===null){
      json(res,403,{error:'gateway_request_rejected'},opts.port);return;
    }
    if(!opts.authorized()){
      json(res,503,{error:'qa_ownership_unverified'},opts.port);return;
    }
    if(p==='/edge/health'){
      if(req.method!=='GET'){json(res,405,{error:'method_not_allowed'},opts.port);return;}
      json(res,200,{status:'UP',mode:'local_qa_gateway',portal:opts.portal,cloudSync:'not_verified',uiReady:Boolean(opts.uiDir)},opts.port);return;
    }
    if(p==='/actuator/health/readiness'){
      if(req.method!=='GET'){json(res,405,{error:'method_not_allowed'},opts.port);return;}
      await proxy(req,res,opts);return;
    }
    if(isApi(p)){
      if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)){json(res,405,{error:'method_not_allowed'},opts.port);return;}
      await proxy(req,res,opts);return;
    }
    if(p.startsWith('/actuator')||p.startsWith('/connection')||p.startsWith('/api/')||p.startsWith('/edge/')){
      json(res,404,{error:'route_not_allowed'},opts.port);return;
    }
    serveFile(req,res,p,opts);
  });
  server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});
  server.on('upgrade',(req,socket,head)=>proxyUpgrade(req,socket,head,opts,sockets));
  server.destroyConnections=()=>{for(const s of sockets)s.destroy();};
  return server;
}
function resolveVite(app){
  const pkgPath=require.resolve('vite/package.json',{paths:[app,path.join(ROOT,'frontend'),ROOT]});
  const pkg=JSON.parse(fs.readFileSync(pkgPath,'utf8'));
  const bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin?.vite;
  requireOK(bin,'Vite executable missing');
  return path.join(path.dirname(pkgPath),bin);
}
function buildPortal(app,out,port){
  const env={...process.env};
  for(const k of Object.keys(env))if(k.startsWith('VITE_'))delete env[k];
  // Extract only environment KEY names; never copy actual credentials/endpoint values.
  for(const dir of [ROOT,path.join(ROOT,'frontend'),app])for(const file of fs.readdirSync(dir).filter(x=>/^\.env(?:\.|$)/.test(x))){
    const full=path.join(dir,file);
    if(fs.statSync(full).isFile())for(const m of fs.readFileSync(full,'utf8').matchAll(/^\s*(VITE_[A-Z0-9_]+)\s*=/gm))env[m[1]]='';
  }
  Object.assign(env,{
    VITE_API_MODE:'live',VITE_ENABLE_MOCKS:'false',VITE_ENABLE_OFFLINE_REPLAY:'false',
    VITE_API_BASE_URL:origin(port)+'/api/v1',VITE_HEALTH_PROBE_URL:origin(port)+'/actuator/health/readiness',
    VITE_CENTRIFUGO_URL:'ws://127.0.0.1:'+port+'/connection/websocket',
    VITE_CENTRIFUGO_WS_URL:'ws://127.0.0.1:'+port+'/connection/websocket',
    VITE_CUSTOMER_WEB_ORIGIN:origin(CUSTOMER),VITE_POS_WEB_ORIGIN:origin(POS),
    VITE_BRIDGE_WS_URL:'ws://127.0.0.1:19111/ws',VITE_SENTRY_DSN:''
  });
  const result=cp.spawnSync(process.execPath,[resolveVite(app),'build','--outDir',out,'--emptyOutDir'],
    {cwd:app,env,encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:32*1024*1024});
  requireOK(result.status===0&&!result.error&&fs.existsSync(path.join(out,'index.html')),'Dedicated QA UI build failed (existing dist not used).');
}
function prepareUI(){
  verifyQA();
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'urqr-edge-ui-'));
  try{
    // Sequential builds to minimize memory pressure. No existing dist is overwritten.
    buildPortal(path.join(ROOT,'frontend/manager-pos'),path.join(root,'pos'),POS);
    buildPortal(path.join(ROOT,'frontend/apps/customer-web'),path.join(root,'customer'),CUSTOMER);
    fs.writeFileSync(path.join(root,'edge-ui.json'),JSON.stringify({mode:'qa-only',qa:QA,pos:POS,customer:CUSTOMER})+'\n',{mode:0o600});
    console.log('[EDGE QA] Dedicated UI path: '+root);
  }catch(e){fs.rmSync(root,{recursive:true,force:true});throw e;}
}
function uiRoots(input){
  if(!input)return {};
  const actual=fs.realpathSync(input), tmp=fs.realpathSync(os.tmpdir());
  requireOK(path.dirname(actual)===tmp&&path.basename(actual).startsWith('urqr-edge-ui-'),'Use only an output created by prepare-ui');
  const meta=JSON.parse(fs.readFileSync(path.join(actual,'edge-ui.json'),'utf8'));
  requireOK(meta.mode==='qa-only'&&meta.qa===QA&&meta.pos===POS&&meta.customer===CUSTOMER,'Incorrect QA UI manifest');
  const roots={};
  for(const role of ['pos','customer']){
    const dir=fs.realpathSync(path.join(actual,role));
    requireOK(dir.startsWith(actual+path.sep)&&fs.existsSync(path.join(dir,'index.html')),'Missing dedicated QA UI');
    roots[role]=dir;
  }
  return roots;
}
function listen(server,port){
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,LOOPBACK,()=>{server.removeListener('error',reject);resolve();});
  });
}
async function cli(){
  const [action,...args]=process.argv.slice(2);
  requireOK(['preflight','prepare-ui','serve'].includes(action||''),'Usage: node edge-gateway.js preflight | prepare-ui | serve [prepared-ui-directory]');
  requireOK(args.length<=(action==='serve'?1:0),'Unexpected arguments');
  if(action==='preflight'){
    verifyQA();
    const r=await fetch(origin(API)+'/actuator/health/readiness',{signal:AbortSignal.timeout(6000),redirect:'manual'});
    requireOK(r.ok&&(await r.json()).status==='UP','QA backend is not ready');
    console.log('[EDGE QA] PASS: verified local Docker, isolated project and internal dependencies; backend ready.');
    return;
  }
  if(action==='prepare-ui'){prepareUI();return;}
  verifyQA();
  const roots=uiRoots(args[0]);
  let verified=true;
  // Reject requests if the isolated target is stopped/replaced or ownership becomes uncertain.
  const valid=()=>verified;
  const timer=setInterval(()=>{try{verifyQA();verified=true;}catch{verified=false;}},10000);
  timer.unref();
  const servers=[
    createGateway({port:POS,apiPort:API,realtimePort:REALTIME,authorized:valid,portal:'pos',uiDir:roots.pos}),
    createGateway({port:CUSTOMER,apiPort:API,realtimePort:REALTIME,authorized:valid,portal:'customer',uiDir:roots.customer})
  ];
  const close=()=>{clearInterval(timer);for(const s of servers){s.destroyConnections();s.close();}};
  try{await listen(servers[0],POS);await listen(servers[1],CUSTOMER);}
  catch(e){close();throw e;}
  process.on('SIGINT',close);process.on('SIGTERM',close);
  console.log('[EDGE QA] POS / waiter / KDS: '+origin(POS));
  console.log('[EDGE QA] Customer: '+origin(CUSTOMER));
  console.log('[EDGE QA] Loopback only; cloud sync not verified; UI '+(roots.pos?'prepared':'not prepared (API rehearsal only)'));
}
module.exports={createGateway,safePath,localRedirect};
if(require.main===module)cli().catch(e=>{console.error('[EDGE QA] ERROR: '+e.message);process.exitCode=1;});
