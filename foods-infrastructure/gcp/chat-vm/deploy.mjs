import {spawnSync} from "node:child_process";
import {writeFileSync,mkdtempSync,rmSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {migratedChat} from "./configuration.mjs";

function run(binary,args,capture=false){
 const result=spawnSync(binary,args,{encoding:"utf8",stdio:capture?"pipe":"inherit"});
 if(result.error||result.status!==0)throw new Error(`${binary} failed; deployment stopped`);
 return capture?result.stdout.trim():"";
}

export function vmConfiguration(env){
 const config=migratedChat(env);
 if(!config)throw new Error("This project has no active chatbot VM migration");
 const sha=env.GITHUB_SHA,repository=env.GCP_ARTIFACT_REPOSITORY;
 if(!/^[a-f0-9]{40}$/.test(sha??"")||!/^[a-z][a-z0-9_-]+$/.test(repository??""))throw new Error("Invalid release identity");
 const account=env.GCP_DEPLOY_SERVICE_ACCOUNT||"";
 if(account&&!new RegExp(`^[a-z][a-z0-9-]+@${config.project}\\.iam\\.gserviceaccount\\.com$`).test(account))throw new Error("Invalid deploy service account");
 const image=`${config.region}-docker.pkg.dev/${config.project}/${repository}/fudia-concierge:${sha}-${env.GITHUB_RUN_ID||"manual"}-${env.GITHUB_RUN_ATTEMPT||"1"}`;
 return {...config,sha,image,account};
}

export async function deployVM(mode,env,exec=run){
 const config=vmConfiguration(env);
 if(mode==="validate"){console.log("Chatbot VM configuration validated; other modules retain Firestore");return}
 if(mode==="build"){exec("docker",["build","--platform","linux/amd64","-t",config.image,"./fudia-concierge"]);return}
 if(mode!=="deploy"||env.GCP_CONCIERGE_DEPLOY_APPROVED!=="true")throw new Error("Explicit deploy authorization required");
 exec("gcloud",["auth","configure-docker",`${config.region}-docker.pkg.dev`,"--quiet"]);
 if(env.GCP_IMAGE_BUILT!=="true")exec("docker",["build","--platform","linux/amd64","-t",config.image,"./fudia-concierge"]);
 exec("docker",["push",config.image]);
 const digest=exec("docker",["image","inspect",config.image,"--format","{{index .RepoDigests 0}}"],true);
 if(!digest.startsWith(config.image.split(":")[0]+"@sha256:")||!/@sha256:[a-f0-9]{64}$/.test(digest))throw new Error("Invalid immutable digest");
 const directory=mkdtempSync(join(tmpdir(),"fudia-chat-release-"));
 const descriptor=join(directory,"release.json");
 writeFileSync(descriptor,JSON.stringify({image:digest,sha:config.sha}));
 try{
  exec("gcloud",["compute","instances","add-metadata",config.instance,"--project",config.project,"--zone",config.zone,"--quiet","--metadata-from-file",`chat-release=${descriptor}`]);
  // The root-owned updater validates the registry, waits for readiness, and
  // restores the previous image automatically if the candidate fails.
  exec("gcloud",["compute","ssh",config.instance,"--project",config.project,"--zone",config.zone,...(config.account?["--account",config.account]:[]),"--tunnel-through-iap","--ssh-key-expire-after=10m","--quiet","--command","sudo /usr/local/sbin/fudia-chat-release"]);
  exec("gcloud",["compute","instances","add-labels",config.instance,"--project",config.project,"--zone",config.zone,"--quiet","--labels",`fudia-commit=${config.sha},fudia-component=concierge`]);
 }finally{rmSync(descriptor,{force:true});rmdirSync(directory)}
 console.log(`Chatbot VM deployed: ${digest}`);
}
