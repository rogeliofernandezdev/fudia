import {PasswordLinkForm} from "@/modules/auth";

export const metadata={title:"Define tu contraseña",robots:{index:false,follow:false},referrer:"no-referrer" as const};

export default function SetPassword(){
  return <PasswordLinkForm mode="confirm"/>;
}
