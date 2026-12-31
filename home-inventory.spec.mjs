import {test,expect} from 'vitest';
import {projectHomeInventory,createHomeInventoryRouter} from './home-inventory.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const fixture={schema_version:1,checked_at:'2027-01-01T16:00:00Z',complete:true,
 nodes:[{node_id:'fixture-private-address',hostname:'fixture-private-host',self:true,status:'ok',
 coverage:[{source:'plugin-tasks',status:'ok',checked_at:'2027-01-01T16:00:00Z',error:'nonce secret'}],
 automations:[{id:'plugin-tasks:0123456789abcdef0123',source:'plugin-tasks',name:'Refresh film archive',intent:'Refresh film archive',state:'scheduled',enabled:true,runner_available:true,placement:'local',
 trigger:{kind:'cron',summary:'0 9 * * *',raw_args:'nonce secret'},origin:'nonce secret',command:'nonce secret',account:'nonce secret',receipt:'nonce secret',
 last_run:{state:'success',at:'2027-01-01T15:00:00Z',exit_code:0,stderr:'nonce secret'},actions:[{command:'cancel',args:['nonce secret'],effect:'write'}]}]}]};
test('owner projection retains only intended schedule fields; no peers, arbitrary fields or action payloads',()=>{
 const data=projectHomeInventory(fixture), node=data.nodes[0], item=node.automations[0];
 expect(node.node_id).toBe('host-local');expect(item.name).toBe('Refresh film archive');expect(item.trigger.summary).toBe('0 9 * * *');
 expect(item.actions).toEqual([]);expect(JSON.stringify(data)).not.toContain('nonce');expect(JSON.stringify(data)).not.toContain('fixture-private');
 expect(()=>projectHomeInventory({...fixture,nodes:[...fixture.nodes,{self:false}]})).toThrow('Local owner');
 expect(()=>projectHomeInventory({...fixture,nodes:[{...fixture.nodes[0],self:false}]})).toThrow('Local owner');
 const fallback={...fixture.nodes[0].automations[0],intent:'',name:'Film · private invocation',command:'private invocation',plugin_name:'Film'};
 const redacted=projectHomeInventory({...fixture,nodes:[{...fixture.nodes[0],automations:[fallback]}]});
 expect(redacted.nodes[0].automations[0].name).toBe('Film');expect(JSON.stringify(redacted)).not.toContain('private invocation');
});

test.skipIf(!process.env.PRESENT_AUTOMATIONS_AUTH_HOST || !process.env.PRESENT_AUTOMATIONS_CORE_ROOT)('actual Auth signed-cookie owner route rejects forged, foreign, peer and selector requests',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'automation-home-http-')), authRoot=process.env.PRESENT_AUTOMATIONS_AUTH_HOST,coreRoot=process.env.PRESENT_AUTOMATIONS_CORE_ROOT;
 const require=createRequire(path.join(coreRoot,'package.json')),express=require('express'),cookieParser=require('cookie-parser');
 const brainDir=path.join(root,'auth'),env={TR_SECRETS_PASSWORD:randomBytes(32).toString('hex'),TR_SECRETS_NO_KEYCHAIN:'1',TR_ENV_FILE:path.join(brainDir,'nonexistent')};
 const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 let server;
 try{
  await fs.mkdir(brainDir,{mode:0o700});
  const load=n=>import(pathToFileURL(path.join(authRoot,'src',n+'.mjs')).href);
  const {createSessionCredentials}=await load('session-credentials'),{createServerAuth}=await load('server-auth');
  await createSessionCredentials({brainDir}).setDashboardPassword(randomBytes(24).toString('hex'));
  const native=createServerAuth({brainDir,authBrainDir:brainDir,nodeEnv:'test',watchdog:{isIpBlocked:()=>false,recordAuthFailure(){}},findValidKeyByToken:()=>null,keyHasAnyScope:()=>false,recordKeyUsage:()=>false,logger:{error(){},warn(){},info(){}}});
  const owner=native.signSessionToken({user:'admin',auth_type:'gateway'},{ttlSeconds:300});
  const other=native.signSessionToken({user:'other@example.invalid',auth_type:'google_oauth2',google_sub:'other-fixture'},{ttlSeconds:300});
  let reads=0,fail=false;
  const app=express().use(express.json()).use(cookieParser()).use(createHomeInventoryRouter({Router:express.Router,requireAuth:native.requireAuth,readInventory:async()=>{reads++;if(fail)throw Error('nonce secret');return fixture}}));
  server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.once('error',reject);});
  const origin='http://127.0.0.1:'+server.address().port,endpoint=origin+'/api/automations/home-inventory';
  const post=(token,body={},headers={},query='')=>fetch(endpoint+query,{method:'POST',headers:{'content-type':'application/json',origin,...(token?{cookie:'session='+token}:{}),...headers},body:JSON.stringify(body)});
  expect((await post(null)).status).toBe(401);
  expect((await post('forged')).status).toBe(401);
  expect((await post(other)).status).toBe(403);
  expect((await post(owner,{}, {origin:'https://foreign.invalid'})).status).toBe(403);
  expect((await post(owner,{}, {'sec-fetch-site':'cross-site'})).status).toBe(403);
  expect((await post(owner,{scope:'peer'})).status).toBe(400);
  expect((await post(owner,{}, {},'?node=peer')).status).toBe(400);
  expect(reads).toBe(0);
  const ok=await post(owner);
  expect(ok.status).toBe(200);expect(ok.headers.get('cache-control')).toMatch(/private.*no-store/);
  expect(await ok.json()).toEqual(projectHomeInventory(fixture));expect(reads).toBe(1);
  expect((await fetch(endpoint,{headers:{cookie:'session='+owner}})).status).toBe(404);
  expect((await post(owner,{action:'cancel'})).status).toBe(400);
  fail=true;const bad=await post(owner);expect(bad.status).toBe(503);expect(await bad.json()).toEqual({ok:false,code:'automation-inventory-unavailable'});
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;
  await fs.rm(root,{recursive:true,force:true});
 }
},30000);
