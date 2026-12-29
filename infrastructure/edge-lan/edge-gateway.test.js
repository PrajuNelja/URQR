'use strict';
// These tests use isolated ephemeral loopback stubs. They prove gateway behaviour,
// not production business logic, actual LAN failover or cloud synchronization.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createGateway,safePath,localRedirect}=require('./edge-gateway');
const listen=s=>new Promise((resolve,reject)=>{
  s.once('error',reject);s.listen(0,'127.0.0.1',()=>resolve(s.address().port));
});
const close=async s=>{s.destroyConnections?.();s.closeAllConnections?.();await new Promise(resolve=>s.close(resolve));};
function raw(port,options={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path:options.path||'/',method:options.method||'GET',headers:options.headers||{},timeout:3000},res=>{
      let data='';res.on('data',d=>data+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data}));
    });req.on('error',reject);req.on('timeout',()=>req.destroy(new Error('Test timed out')));req.end(options.body);
  });
}
test('gateway scenarios: same local upstream, isolation, recovery and UI access',async t=>{
  const stored=[];
  const upstream=http.createServer((req,res)=>{
    if(req.url==='/actuator/health/readiness'){res.writeHead(200,{'Content-Type':'application/json'});return res.end('{"status":"UP"}');}
    if(req.url==='/api/v1/external-redirect'){res.writeHead(302,{Location:'https://pos.neljatech.in/'});return res.end();}
    if(req.url==='/api/v1/local-redirect'){res.writeHead(302,{Location:'http://127.0.0.1:'+upstream.address().port+'/api/v1/kitchen/orders'});return res.end();}
    if(req.headers.authorization!=='Bearer synthetic-test-session'){res.writeHead(401);return res.end('unauthorized');}
    if(req.method==='POST'&&req.url==='/api/v1/synthetic-order'){
      let body='';req.on('data',d=>body+=d);req.on('end',()=>{
        const input=JSON.parse(body);stored.push(input);
        res.writeHead(201,{'Content-Type':'application/json'});res.end(JSON.stringify(input));
      });return;
    }
    if(req.url==='/api/v1/kitchen/orders'){
      res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(stored));
    }
    res.writeHead(404);res.end();
  });
  const realtime=http.createServer();
  const remoteSockets=new Set();
  realtime.on('upgrade',(req,socket)=>{
    remoteSockets.add(socket);socket.on('close',()=>remoteSockets.delete(socket));
    assert.equal(req.url,'/connection/websocket');
    const accept=crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  });
  const apiPort=await listen(upstream), realtimePort=await listen(realtime);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'edge-gateway-test-'));
  fs.writeFileSync(path.join(dir,'index.html'),'<html><title>QA fixture</title></html>');
  fs.writeFileSync(path.join(dir,'app.js'),'console.log("QA")');
  let owned=true;
  const a={port:0,apiPort,realtimePort,authorized:()=>owned,portal:'pos',uiDir:dir,maxBody:128,timeout:1000};
  const b={port:0,apiPort,realtimePort,authorized:()=>owned,portal:'customer',maxBody:128,timeout:1000};
  const pos=createGateway(a),customer=createGateway(b);
  a.port=await listen(pos);b.port=await listen(customer);
  const auth={Authorization:'Bearer synthetic-test-session','Content-Type':'application/json'};
  t.after(async()=>{
    for(const socket of remoteSockets)socket.destroy();
    await close(pos);await close(customer);await close(upstream);await close(realtime);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  await t.test('T1-02 local ownership readiness routes',async()=>{
    for(const port of [a.port,b.port]){
      const health=await raw(port,{path:'/edge/health'});
      assert.equal(health.status,200);assert.equal(JSON.parse(health.data).mode,'local_qa_gateway');
      const backend=await raw(port,{path:'/actuator/health/readiness'});
      assert.equal(backend.status,200);assert.equal(JSON.parse(backend.data).status,'UP');
    }
  });
  await t.test('T1-05 / T1-07 two independent gateway portals share one upstream',async()=>{
    const order={id:'QA-ORDER-1',item:'Lime Soda',quantity:2};
    const created=await raw(b.port,{path:'/api/v1/synthetic-order',method:'POST',headers:auth,body:JSON.stringify(order)});
    assert.equal(created.status,201);assert.deepEqual(JSON.parse(created.data),order);
    const kds=await raw(a.port,{path:'/api/v1/kitchen/orders',headers:auth});
    assert.equal(kds.status,200);assert.deepEqual(JSON.parse(kds.data),[order]);
  });
  await t.test('T1-21 backend authorization remains enforced',async()=>{
    const r=await raw(a.port,{path:'/api/v1/kitchen/orders'});
    assert.equal(r.status,401);
  });
  await t.test('T1-24 invalid Host and cross-origin requests are rejected',async()=>{
    assert.equal((await raw(a.port,{path:'/api/v1/kitchen/orders',headers:{Host:'pos.neljatech.in'}})).status,403);
    assert.equal((await raw(a.port,{path:'/api/v1/kitchen/orders',headers:{Origin:'https://pos.neljatech.in'}})).status,403);
    assert.equal((await raw(a.port,{path:'/api/v1/kitchen/orders',headers:{...auth,Origin:'http://127.0.0.1:'+a.port}})).status,200);
  });
  await t.test('unapproved actuator, API and websocket routes do not fall back to UI',async()=>{
    for(const p of ['/actuator/env','/api/internal','/connection/other','/edge/private'])
      assert.equal((await raw(a.port,{path:p})).status,404);
  });
  await t.test('external redirects are blocked, upstream local redirect rewritten',async()=>{
    assert.equal((await raw(a.port,{path:'/api/v1/external-redirect'})).status,502);
    const x=await raw(a.port,{path:'/api/v1/local-redirect'});
    assert.equal(x.status,302);assert.equal(x.headers.location,'http://127.0.0.1:'+a.port+'/api/v1/kitchen/orders');
  });
  await t.test('ownership becomes unverified: no gateway API traffic',async()=>{
    owned=false;
    assert.equal((await raw(a.port,{path:'/api/v1/kitchen/orders',headers:auth})).status,503);
    owned=true;
  });
  await t.test('body limit rejects oversized request without forwarding it',async()=>{
    const n=stored.length;
    const r=await raw(a.port,{path:'/api/v1/synthetic-order',method:'POST',headers:{...auth,'Content-Length':256},body:'x'.repeat(256)});
    assert.equal(r.status,413);assert.equal(stored.length,n);
  });
  await t.test('UI is only served from explicitly configured local fixture',async()=>{
    const home=await raw(a.port,{path:'/pos/dashboard'});
    assert.equal(home.status,200);assert.match(home.data,/QA fixture/);
    assert.match(home.headers['content-security-policy'],/connect-src 'self'/);
    assert.equal((await raw(a.port,{path:'/app.js'})).status,200);
    assert.equal((await raw(b.port,{path:'/'})).status,404);
    assert.equal((await raw(a.port,{path:'/%2e%2e/private'})).status,403);
  });
  await t.test('local realtime WebSocket upgrade reaches only the configured upstream',async()=>{
    const socket=net.connect(a.port,'127.0.0.1');
    await new Promise((resolve,reject)=>{
      let data='';socket.setTimeout(2500,()=>reject(new Error('websocket handshake timed out')));
      socket.on('error',reject);
      socket.once('connect',()=>socket.write('GET /connection/websocket HTTP/1.1\r\nHost: 127.0.0.1:'+a.port+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: '+crypto.randomBytes(16).toString('base64')+'\r\n\r\n'));
      socket.on('data',buf=>{data+=buf.toString();if(data.includes('\r\n\r\n')){assert.match(data,/^HTTP\/1.1 101/);resolve();}});
    }).finally(()=>socket.destroy());
  });
  await t.test('unavailable backend never returns false order success',async()=>{
    upstream.closeAllConnections?.();
    await new Promise(resolve=>upstream.close(resolve));
    const r=await raw(a.port,{path:'/api/v1/synthetic-order',method:'POST',headers:auth,body:'{}'});
    assert.equal(r.status,503);assert.equal(JSON.parse(r.data).error,'local_backend_unavailable');
  });
});
test('reject confusing paths and external redirect destinations',()=>{
  for(const p of ['//evil.example/path','http://evil.example/api/v1','/api/%2e%2e/admin','/api/%2fadmin','/x/../api','/x\\y'])
    assert.equal(safePath(p),null);
  assert.equal(safePath('/api/v1/menu?query=a%2fb'),'/api/v1/menu');
  assert.equal(localRedirect('https://pos.neljatech.in/',18080,18173),null);
  assert.equal(localRedirect('//pos.neljatech.in/',18080,18173),null);
  assert.equal(localRedirect('/\\pos.neljatech.in/',18080,18173),null);
});
