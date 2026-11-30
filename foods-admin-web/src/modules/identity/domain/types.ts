export type Assignment={roleId:string;roleName?:string;locationId:string;locationName?:string};
/** manageable: quien consulta puede editarlo, cambiar su contraseña o desactivarlo. */
export type User={id:string;fullName:string;email:string;active:boolean;platformAdmin:boolean;assignments:Assignment[];manageable?:boolean};
/** Lo que el usuario administra por local (GET /v1/admin/access-scope). */
export type AccessScope={companyAdministrator:boolean;locations:{id:string;name:string;active:boolean;manageLocation:boolean;manageUsers:boolean;assignableRoleIds:string[]}[]};
export type Role={
  id:string;
  name:string;
  systemKey:string|null;
  description:string;
  menuAccess:string[];
  permissions:string[];
  active:boolean;
  userCount:number;
};
export type Location={id:string;name:string;active:boolean};
export type PermissionGroup={group:string;items:{value:string;label:string}[]};
/** Acciones por clave del Menú (una pantalla del menú lateral), con la etiqueta en palabras de esa pantalla. */
export type ScreenActions=Record<string,{value:string;label:string}[]>;
export type UserDraft={id?:string;fullName:string;email:string;password:string;assignments:Assignment[]};
export type RoleDraft={id?:string;systemKey?:string|null;name:string;description:string;menuAccess?:string[];permissions:string[]};

export type MyProfile={fullName:string;email:string;platformAdmin:boolean;roleNames:string[];permissions:string[];currentPlan:{id:string;code:string;name:string;status:"trial"|"active"|"past_due"|"cancelled"}|null};
export type MyProfileDraft={fullName:string;currentPassword:string;newPassword:string};
