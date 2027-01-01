"use client";

import "./login.css";
import Image from "next/image";
import Link from "next/link";
import {useState,useSyncExternalStore,type FormEvent} from "react";
import {Button,FormField,Input,InlineNotice} from "@/design-system";
import {pageRoutes} from "@/shared/routing/page-routes";
import {confirmPasswordLink,PasswordLinkError,requestPasswordLink} from "../infrastructure/auth-api";

function subscribeToFragment(notify:()=>void){
  window.addEventListener("hashchange",notify);
  return ()=>window.removeEventListener("hashchange",notify);
}

function readToken(){
  return new URLSearchParams(window.location.hash.slice(1)).get("token")??"";
}

export function PasswordLinkForm({mode}:{mode:"request"|"confirm"}){
  const requesting=mode==="request";
  const token=useSyncExternalStore(subscribeToFragment,readToken,()=>null);
  const [pending,setPending]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState("");
  const [expired,setExpired]=useState(false);
  const invalidLink=!requesting&&!sent&&(expired||(token!==null&&!/^[A-Za-z0-9_-]{43}$/.test(token)));
  const title=requesting?"Recuperar contraseña":"Define tu contraseña";

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending||invalidLink)return;
    const form=new FormData(event.currentTarget);
    const password=String(form.get("password")??"");
    if(!requesting){
      if(!token)return;
      if([...password].length<8||new TextEncoder().encode(password).length>72){
        setError("Usa al menos 8 caracteres y hasta 72 bytes.");
        return;
      }
      if(password!==form.get("confirmation")){
        setError("Las contraseñas no coinciden.");
        return;
      }
    }
    setError("");
    setPending(true);
    try{
      if(requesting)await requestPasswordLink(String(form.get("email")??"").trim());
      else if(token){
        await confirmPasswordLink(token,password);
        window.history.replaceState(null,"",pageRoutes.setPassword);
      }
      setSent(true);
    }catch(reason){
      if(reason instanceof PasswordLinkError&&reason.code==="invalid_password_link")setExpired(true);
      else setError(reason instanceof PasswordLinkError?reason.message:"No pudimos procesar la solicitud. Intenta nuevamente.");
    }finally{
      setPending(false);
    }
  }

  return <main className="admin-auth-page">
    <section className="admin-auth-shell" aria-labelledby="password-link-title">
      <div className="admin-auth-card">
        <div className="admin-auth-body">
          <div className="admin-auth-brand">
            <Image src="/assets/images/login-brand.png" alt="fudIA" width={360} height={240} sizes="120px" priority/>
          </div>
          <div className="admin-auth-form">
            <header className="admin-auth-heading"><h1 id="password-link-title">{title}</h1></header>
            {sent?<InlineNotice tone="success">{requesting
              ?"Si hay una cuenta habilitada para ese correo, recibirás un enlace. Revisa también el correo no deseado."
              :"Tu contraseña está lista. Ya puedes iniciar sesión."}</InlineNotice>
              :invalidLink?<InlineNotice tone="warning">Este enlace venció o ya fue usado. Solicita uno nuevo.</InlineNotice>
              :<form className="admin-auth-password-form" onSubmit={submit} aria-busy={pending}>
                {error&&<div className="admin-auth-error" role="alert">{error}</div>}
                {requesting?<FormField label="Correo electrónico">
                  <Input name="email" type="email" autoComplete="email" maxLength={254} required disabled={pending}/>
                </FormField>:<>
                  <FormField label="Nueva contraseña" help="Mínimo 8 caracteres.">
                    <Input name="password" type="password" autoComplete="new-password" required disabled={pending}/>
                  </FormField>
                  <FormField label="Confirma tu contraseña">
                    <Input name="confirmation" type="password" autoComplete="new-password" required disabled={pending}/>
                  </FormField>
                </>}
                <Button type="submit" loading={pending} disabled={pending||(!requesting&&token===null)}>
                  {requesting?(pending?"Enviando…":"Enviar enlace"):(pending?"Guardando…":"Guardar contraseña")}
                </Button>
              </form>}
            <Link className="admin-auth-recovery" href={invalidLink?pageRoutes.requestPasswordLink:pageRoutes.login} prefetch={false}>
              {invalidLink?"Solicitar un enlace nuevo":sent&&!requesting?"Iniciar sesión":"Volver a iniciar sesión"}
            </Link>
          </div>
        </div>
      </div>
    </section>
  </main>;
}
