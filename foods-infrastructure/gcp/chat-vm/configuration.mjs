import {readFileSync} from "node:fs";

export function migratedChat(env){
 const config=JSON.parse(readFileSync(new URL("./config.json",import.meta.url),"utf8"));
 if(!config.active||config.project!==env.GCP_PROJECT_ID)return undefined;
 if(new URL(config.publicURL).origin!==config.publicURL||!config.publicURL.startsWith("https://"))throw new Error("Invalid chatbot VM HTTPS origin");
 return config;
}
