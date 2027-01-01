import type { LoginCredentials } from "../domain/types";

export class ActiveSessionError extends Error {
  constructor(public readonly userName: string) {
    super("Ya existe una sesión activa en este navegador.");
    this.name = "ActiveSessionError";
  }
}

export async function login(credentials: LoginCredentials): Promise<void> {
  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as {code?:string;message?:string;userName?:string};
    if(response.status===409&&body.code==="session_already_active")throw new ActiveSessionError(body.userName??"Usuario");
    throw new Error(body.message ?? "Correo o contraseña incorrectos.");
  }
}

export async function logout(): Promise<void> {
  await fetch("/api/session", { method: "DELETE" }).catch(() => {});
}

export class PasswordLinkError extends Error {
  constructor(message:string,public readonly code?:string){
    super(message);
  }
}

async function postPasswordLink(action:"request"|"confirm",data:{email:string}|{token:string;password:string}){
  const response=await fetch(`/api/session/password-link/${action}`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify(data),
  });
  if(!response.ok){
    const body=await response.json().catch(()=>({})) as {message?:string;code?:string};
    throw new PasswordLinkError(body.message??"No pudimos procesar la solicitud. Intenta nuevamente.",body.code);
  }
}

export function requestPasswordLink(email:string){
  return postPasswordLink("request",{email});
}

export function confirmPasswordLink(token:string,password:string){
  return postPasswordLink("confirm",{token,password});
}
