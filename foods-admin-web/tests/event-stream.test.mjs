import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import ts from "typescript";

const root=new URL("../src/",import.meta.url);
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(new URL(e.name+"/",dir)):/\.tsx?$/.test(e.name)?[new URL(e.name,dir)]:[])}

test("Firestore es el único transporte y ninguna pantalla configura polling",()=>{
 const offenders=[];
 for(const file of files(root)){
  const source=readFileSync(file,"utf8");
  const tree=ts.createSourceFile(file.pathname,source,ts.ScriptTarget.Latest,true);
  function visit(node){
   if(ts.isPropertyAssignment(node)){
    const key=node.name.getText(tree).replace(/["']/g,"");
    if(key==="poll")offenders.push(file.pathname+": meta.poll");
    if(key==="refetchInterval"&&node.initializer.kind!==ts.SyntaxKind.FalseKeyword&&node.initializer.getText(tree)!=="liveRefetchInterval")offenders.push(file.pathname+": intervalo HTTP");
   }
   if(ts.isNewExpression(node)&&node.expression.getText(tree)==="EventSource")offenders.push(file.pathname+": EventSource");
   ts.forEachChild(node,visit);
  }
  visit(tree);
 }
 assert.deepEqual(offenders,[]);
 const channel=readFileSync(new URL("shared/live/live-channel.ts",root),"utf8");
 assert.match(channel,/openFirestoreChannel/);
 assert.doesNotMatch(channel,/EventSource|NEXT_PUBLIC_LIVE_TRANSPORT|openLiveChannel.*from.*event-stream/);
 const policy=readFileSync(new URL("shared/live/live-state.ts",root),"utf8");
 assert.match(policy,/function liveRefetchInterval\(\):false\{return false\}/);
});

test("reanudar el broker solo renueva suscripciones y credenciales",()=>{
 const broker=readFileSync(new URL("shared/live/firestore-channel.ts",root),"utf8");
 assert.doesNotMatch(broker,/invalidateLiveResponses|queueLiveRefresh|invalidateQueries|refetchQueries/);
});
