import {PasswordLinkForm} from "@/modules/auth";

export const metadata={title:"Recuperar contraseña",robots:{index:false,follow:false}};

export default function RecoverPassword(){
  return <PasswordLinkForm mode="request"/>;
}
