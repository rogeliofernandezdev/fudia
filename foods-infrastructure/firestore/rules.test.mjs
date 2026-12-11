import test from "node:test";
import assert from "node:assert/strict";

const project="demo-fudia-live",uid="a".repeat(64),other="b".repeat(64);
const scope={organization:"company-a",location:"local-a",user:"user-a"};
const origin="http://127.0.0.1:18080/v1/projects/"+project+"/databases/(default)/documents/";
const token=(identity=uid,claims=scope)=>{
 const now=Math.floor(Date.now()/1000),encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
 return encode({alg:"none",typ:"JWT"})+"."+encode({iss:"https://securetoken.google.com/"+project,aud:project,sub:identity,user_id:identity,iat:now,exp:now+3600,auth_time:now,firebase:{sign_in_provider:"custom"},...claims})+".";
};
async function call(method,path,data,auth="owner"){
 const response=await fetch(origin+path,{method,headers:{"Content-Type":"application/json",...(auth?{Authorization:"Bearer "+auth}:{})},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(10000)});
 return response;
}
const future=()=>new Date(Date.now()+360000).toISOString();
const grant=(active=true,expires=future())=>({fields:{active:{booleanValue:active},expiresAt:{timestampValue:expires},...Object.fromEntries(Object.entries(scope).map(([key,value])=>[key,{stringValue:value}]))}});
const document=(expires=future())=>({fields:{payload:{stringValue:JSON.stringify({items:[{body:"Pedido listo"}]})},expiresAt:{timestampValue:expires}}});

test("reglas reales: lectura propia; deniega otras empresas, locales, usuarios, listados, escrituras y credenciales vencidas",{skip:process.env.FUDIA_FIRESTORE_RULES!=="1",timeout:30000},async()=>{
 const path=`liveUsers/${uid}/queries/source-one`;
 assert.equal((await call("PATCH","liveAccess/"+uid,grant())).status,200);
 assert.equal((await call("PATCH",path,document())).status,200);
 const own=await call("GET",path,undefined,token());assert.equal(own.status,200);assert.equal(JSON.parse((await own.json()).fields.payload.stringValue).items[0].body,"Pedido listo");
 for(const auth of ["",token(other),token(uid,{...scope,organization:"company-b"}),token(uid,{...scope,location:"local-b"}),token(uid,{...scope,user:"user-b"})])assert.equal((await call("GET",path,undefined,auth)).status,403);
 assert.equal((await call("GET",`liveUsers/${uid}/queries`,undefined,token())).status,403);
 assert.equal((await call("PATCH",path,document(),token())).status,403);
 assert.equal((await call("PATCH","liveAccess/"+uid,grant(),token())).status,403);
 await call("PATCH","liveAccess/"+uid,grant(false));assert.equal((await call("GET",path,undefined,token())).status,403);
 await call("PATCH","liveAccess/"+uid,grant(true,"2020-01-01T00:00:00Z"));assert.equal((await call("GET",path,undefined,token())).status,403);
 await call("PATCH","liveAccess/"+uid,grant());await call("PATCH",path,document("2020-01-01T00:00:00Z"));assert.equal((await call("GET",path,undefined,token())).status,403);
});
