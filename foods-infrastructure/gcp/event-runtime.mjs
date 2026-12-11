import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {httpsURL} from "./deploy.mjs";

const resource=/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
export function eventRuntime(env){
 const project=env.GCP_PROJECT_ID,region=env.GCP_REGION;
 if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project??"")||!/^[a-z]+-[a-z]+\d+$/.test(region??""))throw new Error("Proyecto/región inválidos.");
 const account=new RegExp(`^[a-z][a-z0-9-]+@${project}\\.iam\\.gserviceaccount\\.com$`);
 const identities=["GCP_BACKEND_SERVICE_ACCOUNT","GCP_CONCIERGE_HTTP_SERVICE_ACCOUNT","GCP_CONCIERGE_WORKER_SERVICE_ACCOUNT","GCP_DEPLOY_SERVICE_ACCOUNT","GCP_CONCIERGE_TASKS_IDENTITY"].map(key=>{if(!account.test(env[key]??""))throw new Error(`Configura ${key}.`);return env[key]});
 if(new Set(identities).size!==identities.length)throw new Error("Las identidades deben ser independientes.");
 const queue=env.GCP_CONCIERGE_TASKS_QUEUE,liveQueue=env.GCP_LIVE_TASKS_QUEUE,job=env.GCP_CONCIERGE_SCHEDULER_JOB;
 if(!resource.test(queue??"")||!resource.test(liveQueue??"")||queue===liveQueue||!resource.test(job??""))throw new Error("Cola/job inválido.");
 return {project,region,identities,queue,liveQueue,job,concierge:httpsURL(env.GCP_CONCIERGE_TASKS_TARGET,"Procesador HTTP"),api:httpsURL(env.GCP_BACKEND_LIVE_TASKS_TARGET,"Backend")};
}

/** Reviewed shell-free resource commands. New jobs/queues stay paused until all
 * three candidate services pass checks. No VM, database or Redis is replaced. */
export function eventRuntimePlan(c){
 const [backend,http,worker,deploy,caller]=c.identities;
 const common=["--project",c.project,"--quiet"],member=sa=>`serviceAccount:${sa}`;
 const commands=[];const add=(...args)=>commands.push([...args,...common]);
 add("services","enable","cloudtasks.googleapis.com","cloudscheduler.googleapis.com","firestore.googleapis.com","firebase.googleapis.com","firebaserules.googleapis.com","identitytoolkit.googleapis.com","securetoken.googleapis.com","iamcredentials.googleapis.com","apikeys.googleapis.com");
 add("iam","service-accounts","create",caller.split("@")[0],"--display-name","Fudia event task caller");
 for(const queue of [c.queue,c.liveQueue]){
   add("tasks","queues","create",queue,"--location",c.region,"--max-dispatches-per-second","20","--max-concurrent-dispatches","8","--max-attempts=-1","--max-retry-duration","0s","--min-backoff","1s","--max-backoff","60s");
   add("tasks","queues","pause",queue,"--location",c.region);
 }
 for(const sa of [backend,http,worker]){
   for(const queue of [c.queue,c.liveQueue])add("tasks","queues","add-iam-policy-binding",queue,"--location",c.region,"--member",member(sa),"--role","roles/cloudtasks.enqueuer");
   add("iam","service-accounts","add-iam-policy-binding",caller,"--member",member(sa),"--role","roles/iam.serviceAccountUser");
   add("projects","add-iam-policy-binding",c.project,"--member",member(sa),"--role","roles/datastore.user","--condition=None");
 }
 add("iam","roles","create","fudiaTaskCutover","--title","Fudia queue cutover","--permissions","cloudtasks.queues.get,cloudtasks.queues.pause,cloudtasks.queues.resume","--stage","GA");
 for(const queue of [c.queue,c.liveQueue])add("tasks","queues","add-iam-policy-binding",queue,"--location",c.region,"--member",member(deploy),"--role",`projects/${c.project}/roles/fudiaTaskCutover`);
 add("iam","service-accounts","add-iam-policy-binding",caller,"--member",member(deploy),"--role","roles/iam.serviceAccountUser");
 for(const signer of [backend,http])add("iam","service-accounts","add-iam-policy-binding",signer,"--member",member(signer),"--role","roles/iam.serviceAccountTokenCreator");
 add("firestore","databases","create","--database=(default)","--type=firestore-native","--edition=standard","--location",c.region,"--delete-protection");
 for(const field of ["payload","source","topics","expiresAt"])add("firestore","indexes","fields","update",field,"--collection-group","queries","--database=(default)","--disable-indexes","--async");
 for(const collection of ["queries","liveAccess"])add("firestore","fields","ttls","update","expiresAt","--collection-group",collection,"--database=(default)","--enable-ttl","--async");
 for(const [name,target,path,schedule] of [[c.job,c.concierge,"/internal/tasks/reconcile","* * * * *"],["fudia-live-reconcile-dev",c.api,"/internal/live/reconcile","* * * * *"],["fudia-live-housekeeping-dev",c.api,"/internal/live/housekeeping","17 * * * *"]]){
   add("scheduler","jobs","create","http",name,"--location",c.region,"--uri",target+path,"--http-method","POST","--message-body","{}","--schedule",schedule,"--time-zone","Etc/UTC","--oidc-service-account-email",caller,"--oidc-token-audience",target,"--attempt-deadline","300s");
   add("scheduler","jobs","pause",name,"--location",c.region);
 }
 return commands;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const env=Object.assign({},...process.argv.slice(2).map(path=>JSON.parse(readFileSync(path,"utf8"))));
  const plan=eventRuntimePlan(eventRuntime(env));
  // This command only renders the plan. Apply each create after checking that
  // the named resource is absent; permissions/network errors must fail closed.
  console.log(JSON.stringify({commands:plan,remaining:["Enable Firebase on the existing project and initialize custom-token authentication","Create a restricted Firebase browser API key and publish the checked firestore.rules","Deploy backend, Concierge and frontend candidates; then resume the three jobs"]},null,2));
 }catch(error){console.error(error.message);process.exitCode=1}
}
