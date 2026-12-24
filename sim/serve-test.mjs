import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url)),script=join(root,'tools/serve.py');
const dir=fs.mkdtempSync(join(tmpdir(),'serve-')),opened=join(dir,'opened'),browser=join(dir,'browser.sh');
// 실제 브라우저 대신 열려는 주소만 적는다.
fs.writeFileSync(browser,'#!/bin/sh\necho "$1" >> "$SERVE_TEST_OPENED"\n',{mode:0o755});
const env={...process.env,BROWSER:`${browser} %s`,SERVE_TEST_OPENED:opened};
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const start=(port,cwd=root,...args)=>spawn('python3',[script,String(port),...args],{cwd,env});
function open(port){
 return new Promise((resolve,reject)=>{
  fs.rmSync(opened,{force:true});
  const child=start(port,root,'--open'),began=Date.now();let output='';
  child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>output+=x);child.on('error',reject);
  const timer=setTimeout(()=>child.kill(),10000);
  child.on('close',code=>{clearTimeout(timer);resolve({code,output,ms:Date.now()-began,urls:fs.existsSync(opened)?fs.readFileSync(opened,'utf8').trim().split('\n'):[]});});
 });
}
async function withGame(cwd,check){
 const probe=net.createServer(),port=await listen(probe);await new Promise(resolve=>probe.close(resolve));
 const child=start(port,cwd);
 try{
  await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('close',()=>reject(Error('서버가 시작하지 못함')));});
  await check(port);
 }finally{child.kill();}
}
try{
 await withGame(root,async port=>{
  const headers=JSON.stringify([...(await fetch(`http://127.0.0.1:${port}/`)).headers]);
  assert.match(headers,/x-euclid-server/);assert(!headers.includes(fs.realpathSync(root).replace(/\/$/,'')));
  const result=await open(port);
  assert.equal(result.code,0,result.output);assert.deepEqual(result.urls,[`http://localhost:${port}`]);
 });
 console.log('PASS serve reopens the browser when this folder is already served');
 await withGame(dir,async port=>{
  const result=await open(port);
  assert.equal(result.code,1);assert.match(result.output,/다른 폴더/);assert.deepEqual(result.urls,[]);
 });
 console.log('PASS serve tells a copy in another folder apart');
 const other=http.createServer((request,response)=>response.end('other')),silent=net.createServer(socket=>socket.on('error',()=>{}));
 for(const [name,server] of [['another program',other],['a port that never answers',silent]]){
  const sockets=new Set();server.on('connection',socket=>sockets.add(socket));
  const result=await open(await listen(server));
  for(const socket of sockets)socket.destroy();
  server.close();
  assert.equal(result.code,1);assert.match(result.output,/쓰는 프로그램이 이미 있습니다/);assert.deepEqual(result.urls,[]);
  assert(result.ms<5000,`${name}: ${result.ms}ms`);
  console.log(`PASS serve leaves ${name} alone (${result.ms}ms)`);
 }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
