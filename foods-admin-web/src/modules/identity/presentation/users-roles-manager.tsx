"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./users-roles.css";
import "./roles-table.css";
import "./role-editor.css";
import {useState,useMemo} from "react";import {useFieldArray,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormDisclosure,FormField,Icon,IconButton,InlineNotice,Input,PageHeader,Pagination,RemoteModalSkeleton,RowActionButton,SearchField,Select,Status,TableSkeleton,Tabs,TabsBar,Textarea,ModalHeader,ModalForm,ModalBody,ModalFooter,FormSection,IconTile} from "@/design-system";
import {RoleActionTree,permissionSectionTone} from "./role-action-tree";
import {filterPermissionSections,permissionSections} from "./permission-navigation";
import {effectivePermissions,requiredPermissions} from "../domain/role-requirements";
import {roleResolver,userResolver} from "../domain/access-schema";import type {AccessScope,Location,PermissionGroup,Role,RoleDraft,User,UserDraft} from "../domain/types";
import {getPermissionCatalog,listLocations,listRoles,listUsers,saveRole as persistRole,saveUser as persistUser,setRoleActive,setUserActive} from "../infrastructure/identity-api";
import {useFeedback} from "@/providers/feedback-provider";
import {useSession} from "@/providers/session-context";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {useSubscriptionCapacity} from "../application/use-subscription-capacity";
import {useAccessScope} from "../application/use-access-scope";

const blankUser:UserDraft={fullName:"",email:"",password:"",assignments:[{roleId:"",locationId:""}]};
const blankRole:RoleDraft={name:"",description:"",menuAccess:[],permissions:[]};
const userColumns=["Usuario","Roles y locales","Estado","Acciones"];
const roleColumns=["Rol","Tipo","Accesos","Permisos","Usuarios","Estado","Acciones"];

function useEffectiveRoleCatalog(){
 const session=useSession();
 return useQuery({queryKey:["permission-catalog",session.organization?.id,session.user?.platformAdmin,session.modules],queryFn:getPermissionCatalog});
}

export function UsersRolesManager(){
 const qc=useQueryClient();const{notify}=useFeedback();const{can,organization}=useSession();const canManage=can("users.manage");const[tab,setTab]=useState<"users"|"roles">("users");const[q,setQ]=useState("");const debouncedQ=useDebouncedValue(q);const[page,setPage]=useState(1);const[size,setSize]=useState(10);const[userDraft,setUserDraft]=useState<UserDraft|null>(null);const[editingUserActive,setEditingUserActive]=useState<boolean|undefined>(undefined);const[roleDraft,setRoleDraft]=useState<RoleDraft|null>(null);const[userTarget,setUserTarget]=useState<User|null>(null);const[roleTarget,setRoleTarget]=useState<Role|null>(null);
 const users=useQuery({queryKey:["users",organization?.id,debouncedQ,page,size],queryFn:()=>listUsers(debouncedQ,page,size)});
 const session=useSession();const planScope=[session.organization?.id,session.user?.platformAdmin,session.modules];
 const roles=useQuery({queryKey:["roles",...planScope],queryFn:listRoles});
 const locations=useQuery({queryKey:["locations","user-options",organization?.id],queryFn:listLocations});
 const permissions=useEffectiveRoleCatalog();
 // Solo se ofrecen los locales y roles que el usuario administra; el backend lo vuelve a validar.
 const scope=useAccessScope();
 const scopeLocations=(scope.data?.locations??[]).filter(l=>l.active&&l.manageUsers);
 const saveUser=useMutation({mutationFn:(v:UserDraft)=>persistUser(v),onSuccess:()=>{setUserDraft(null);setEditingUserActive(undefined);notify({tone:"success",title:"Usuario guardado",message:"El acceso y sus asignaciones quedaron actualizados."});void qc.invalidateQueries({queryKey:["users"]});void qc.invalidateQueries({queryKey:["roles"]});void qc.invalidateQueries({queryKey:["session-context"]});void qc.invalidateQueries({queryKey:["available-locations"]});void qc.invalidateQueries({queryKey:["access-scope"]});void qc.invalidateQueries({queryKey:["my-profile"]});void qc.invalidateQueries({queryKey:["organization-subscription"]})},onError:e=>{void qc.invalidateQueries({queryKey:["organization-subscription"]});notify({tone:"danger",title:"No se pudo guardar",message:e.message});}});
 const saveRole=useMutation({mutationFn:(v:RoleDraft)=>persistRole(v),onSuccess:()=>{setRoleDraft(null);void qc.invalidateQueries({queryKey:["roles"]});void qc.invalidateQueries({queryKey:["session-context"]});void qc.invalidateQueries({queryKey:["available-locations"]});void qc.invalidateQueries({queryKey:["access-scope"]});void qc.invalidateQueries({queryKey:["my-profile"]});notify({tone:"success",title:"Rol guardado",message:"Los permisos del rol quedaron configurados."})},onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message})});
 const userStatus=useMutation({mutationFn:(v:User)=>setUserActive(v.id,!v.active),onSuccess:()=>{setUserTarget(null);notify({tone:"success",title:"Estado actualizado",message:"El acceso del usuario fue actualizado."});void qc.invalidateQueries({queryKey:["users"]});void qc.invalidateQueries({queryKey:["session-context"]});void qc.invalidateQueries({queryKey:["available-locations"]});void qc.invalidateQueries({queryKey:["access-scope"]});void qc.invalidateQueries({queryKey:["my-profile"]});void qc.invalidateQueries({queryKey:["organization-subscription"]})},onError:e=>{void qc.invalidateQueries({queryKey:["organization-subscription"]});notify({tone:"danger",title:"No se pudo actualizar",message:e.message});}});
 const roleStatus=useMutation({mutationFn:(v:Role)=>setRoleActive(v.id,!v.active),onSuccess:()=>{setRoleTarget(null);void qc.invalidateQueries({queryKey:["roles"]});void qc.invalidateQueries({queryKey:["session-context"]});void qc.invalidateQueries({queryKey:["available-locations"]});void qc.invalidateQueries({queryKey:["access-scope"]});void qc.invalidateQueries({queryKey:["my-profile"]});notify({tone:"success",title:"Estado actualizado",message:"El rol fue actualizado."})},onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message})});
 const userItems=users.data?.items??[];const roleItems=roles.data?.items??[];
 const capacity=useSubscriptionCapacity("users");
 const usersBlocked=!canManage||capacity.blocked||saveUser.isPending||userStatus.isPending;
 const maxUsers=capacity.subscription.data?.plan.maxUsers;
 const activeUsersUsage=capacity.subscription.data?.usage.users;
 const showQuota=Boolean(capacity.canRead&&capacity.subscription.data&&maxUsers!=null&&activeUsersUsage!=null);
 const quotaReached=Boolean(showQuota&&maxUsers!=null&&activeUsersUsage!=null&&activeUsersUsage>=maxUsers);
 function create(){
  if(!canManage)return;
  if(tab==="roles"){setRoleDraft({...blankRole});return;}
  if(!usersBlocked){const first=scopeLocations[0];setEditingUserActive(undefined);setUserDraft({...blankUser,assignments:[{roleId:first?.assignableRoleIds[0]??"",locationId:first?.id??""}]});}
 }
 const editUser=(u:User)=>{setEditingUserActive(u.active);setUserDraft({id:u.id,fullName:u.fullName,email:u.email,password:"",assignments:u.assignments.map(a=>({roleId:a.roleId,locationId:a.locationId}))});};
 const closeUserDialog=()=>{setUserDraft(null);setEditingUserActive(undefined);};
 const userActions=(u:User)=>canManage&&!u.platformAdmin&&u.manageable!==false&&<><RowActionButton action="edit" onClick={()=>editUser(u)}/><RowActionButton action={u.active?"deactivate":"activate"} stateLabel={`Estado de ${u.fullName}`} disabled={!u.active&&usersBlocked} title={!u.active?capacity.reason||undefined:undefined} onClick={()=>{if(u.active||!usersBlocked)setUserTarget(u)}}/></>;
 const renderAssignments=(u:User)=>u.assignments.length?<div className="assignment-chips">{u.assignments.map((a,n)=><span className="assignment-chip" key={`${a.roleId}-${a.locationId}-${n}`}><span className="assignment-role">{a.roleName}</span>{a.locationName&&<><span className="assignment-sep" aria-hidden="true">·</span><span className="assignment-location">{a.locationName}</span></>}</span>)}</div>:<span className="assignment-empty">Sin accesos asignados</span>;
 return <><PageHeader title="Usuarios y roles" description={tab==="users"&&capacity.reason?capacity.reason:"Administra accesos, roles y alcance por local."}/><TabsBar action={<>{canManage&&<Button icon="plus" disabled={tab==="users"&&usersBlocked} title={tab==="users"?capacity.reason||undefined:undefined} onClick={create}>{tab==="users"?"Nuevo usuario":"Nuevo rol"}</Button>}{tab==="users"&&canManage&&capacity.canRead&&capacity.subscription.isError&&<Button kind="secondary" icon="refresh" onClick={()=>capacity.subscription.refetch()}>Reintentar</Button>}</>}><Tabs label="Usuarios y roles" value={tab} onChange={setTab} items={[{value:"users",label:"Usuarios",icon:"users",count:users.data?.total??0},{value:"roles",label:"Roles",icon:"lock",count:roles.data?.total??0}]}/></TabsBar>
 {tab==="users"?<section className="panel management standardized-management access-panel"><div className="toolbar"><SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar por nombre o correo…" label="Buscar usuarios"/>{q.trim()&&<Button kind="secondary" icon="close" onClick={()=>{setQ("");setPage(1)}}>Limpiar</Button>}{showQuota&&<span className={`access-quota${quotaReached?" is-reached":""}`} title={capacity.reason||undefined}><Icon name="users" size={14}/><span>{activeUsersUsage} de {maxUsers} activos</span></span>}</div>{users.isLoading||capacity.canRead&&capacity.subscription.isLoading?<TableSkeleton columns={userColumns} label="Cargando usuarios"/>:users.isError?<ErrorState title="No pudimos cargar los usuarios" text={users.error.message} onRetry={()=>void users.refetch()} retrying={users.isFetching}/>:!userItems.length?(q.trim()?<EmptyState icon="search" title="Sin coincidencias" text="Ningún usuario coincide con la búsqueda." action={<Button kind="secondary" icon="close" onClick={()=>{setQ("");setPage(1)}}>Limpiar búsqueda</Button>}/>:<EmptyState icon="users" title="Aún no hay usuarios" text="Registra el primer usuario para asignarle roles por local." action={canManage?<Button icon="plus" disabled={usersBlocked} title={capacity.reason||undefined} onClick={create}>Nuevo usuario</Button>:undefined}/>):<><DataTable label="Usuarios del local" containerClassName="hover-scroll"><thead><tr>{userColumns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{userItems.map((u,i)=><tr className={i%2?"alternate":""} key={u.id}><td><span className={`row-icon r${i%3}`}><Icon name="users"/></span><b>{u.fullName}</b><small>{u.email}</small></td><td>{renderAssignments(u)}</td><td><Status active={u.active}>{u.active?"Activo":"Inactivo"}</Status></td><td><div className="table-actions">{userActions(u)}</div></td></tr>)}</tbody></DataTable><div className="management-cards">{userItems.map(u=><article key={u.id}><header><span className="row-icon"><Icon name="users"/></span><div><b>{u.fullName}</b><small>{u.email}</small></div><Status active={u.active}>{u.active?"Activo":"Inactivo"}</Status></header>{renderAssignments(u)}<footer>{userActions(u)}</footer></article>)}</div></>}<Pagination page={page} size={size} total={users.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/></section>:<RolesTable items={roleItems} menuGroups={permissions.data?.menuGroups??[]} groups={permissions.data?.groups??[]} loading={roles.isLoading} error={roles.error?.message} retry={()=>void roles.refetch()} canManage={canManage} create={create} edit={setRoleDraft} changeStatus={setRoleTarget}/>} {userDraft&&(roles.isLoading||locations.isLoading||scope.isLoading?<RemoteModalSkeleton className="access-modal" label="Cargando accesos del usuario" title={userDraft.id?"Editar usuario":"Nuevo usuario"} close={closeUserDialog}/>:scope.isError?<UserScopeError title={userDraft.id?"Editar usuario":"Nuevo usuario"} message={scope.error.message} retry={()=>void scope.refetch()} close={closeUserDialog}/>:<UserDialog value={userDraft} active={editingUserActive} roles={roleItems.filter(r=>r.active)} locations={(locations.data?.items??[]).filter(l=>l.active&&scopeLocations.some(s=>s.id===l.id))} scope={scopeLocations} busy={saveUser.isPending} close={closeUserDialog} save={v=>saveUser.mutate(v)}/>)} {roleDraft&&(permissions.isLoading?<RemoteModalSkeleton className="role-editor-modal" label="Cargando permisos del rol" rows={8} title={roleDraft.name?.trim()||"Nuevo rol"} close={()=>setRoleDraft(null)}/>:<RoleDialog value={roleDraft} menuGroups={permissions.data?.menuGroups??[]} groups={permissions.data?.groups??[]} busy={saveRole.isPending} close={()=>setRoleDraft(null)} save={v=>saveRole.mutate(v)}/>)}<ConfirmDialog open={Boolean(userTarget)} title={userTarget?.active?"Desactivar usuario":"Activar usuario"} subject={userTarget?{label:"Usuario",name:userTarget.fullName}:undefined} description={userTarget?.active?"El usuario perderá acceso, pero se conservará su historial.":capacity.blocked?capacity.reason||"Comprobando el límite de usuarios…":"El usuario recuperará el acceso asignado."} tone={userTarget?.active?"danger":"success"} confirmLabel={userTarget?.active?"Desactivar":"Activar"} pending={userStatus.isPending} confirmDisabled={Boolean(userTarget&&!userTarget.active&&usersBlocked)} onCancel={()=>setUserTarget(null)} onConfirm={()=>userTarget&&(userTarget.active||!usersBlocked)&&userStatus.mutate(userTarget)}/><ConfirmDialog open={Boolean(roleTarget)} title={roleTarget?.active?"Desactivar rol":"Activar rol"} subject={roleTarget?{label:"Rol",name:roleTarget.name}:undefined} description="El cambio afecta las nuevas validaciones de acceso de sus usuarios." tone={roleTarget?.active?"danger":"success"} confirmLabel={roleTarget?.active?"Desactivar":"Activar"} pending={roleStatus.isPending} onCancel={()=>setRoleTarget(null)} onConfirm={()=>roleTarget&&roleStatus.mutate(roleTarget)}/></>;
}

function RolesTable({items,menuGroups,groups,loading,error,retry,canManage,create,edit,changeStatus}:{items:Role[];menuGroups:PermissionGroup[];groups:PermissionGroup[];loading:boolean;error?:string;retry:()=>void;canManage:boolean;create:()=>void;edit:(v:RoleDraft)=>void;changeStatus:(v:Role)=>void}){
 const catalog=useEffectiveRoleCatalog();loading=loading||catalog.isLoading;error=error??catalog.error?.message;
 const[page,setPage]=useState(1);const[size,setSize]=useState(10);const[detail,setDetail]=useState<Role|null>(null);const visible=items.slice((page-1)*size,page*size);
 const editable=(role:Role)=>canManage&&role.systemKey!=="administrator";
 const editRole=(role:Role)=>edit({id:role.id,systemKey:role.systemKey,name:role.name,description:role.description,menuAccess:role.menuAccess,permissions:role.permissions});
 return <><section className="panel management standardized-management roles-table-panel">{loading?<TableSkeleton columns={roleColumns} label="Cargando roles"/>:error?<ErrorState title="No pudimos cargar los roles" text={error} onRetry={()=>{retry();if(catalog.isError)void catalog.refetch()}}/>:!items.length?<EmptyState icon="lock" title="Aún no hay roles" text="Crea un rol para definir accesos y permisos por local." action={canManage?<Button icon="plus" onClick={create}>Nuevo rol</Button>:undefined}/>:<><DataTable label="Roles y permisos" containerClassName="hover-scroll"><thead><tr>{roleColumns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{visible.map((role,i)=><tr className={i%2?"alternate":""} key={role.id}><td><span className={`row-icon r${i%3}`}><Icon name={role.systemKey==="administrator"?"lock":"users"}/></span><b>{role.name}</b><small>{role.description}</small></td><td>{role.systemKey?"Predeterminado":"Personalizado"}</td><td><b>{role.menuAccess.includes("*")?"Todos":role.menuAccess.length}</b></td><td><b>{role.permissions.includes("*")?"Todos":role.permissions.length}</b></td><td>{role.userCount}</td><td><Status active={role.active}>{role.active?"Activo":"Inactivo"}</Status></td><td><div className="table-actions"><RowActionButton action="view" onClick={()=>setDetail(role)}/>{editable(role)&&<><RowActionButton action="edit" onClick={()=>editRole(role)}/><RowActionButton action={role.active?"deactivate":"activate"} stateLabel={`Estado de ${role.name}`} onClick={()=>changeStatus(role)}/></>}</div></td></tr>)}</tbody></DataTable><div className="management-cards">{visible.map(role=><article key={role.id}><header><span className="row-icon"><Icon name={role.systemKey==="administrator"?"lock":"users"}/></span><div><b>{role.name}</b><small>{role.systemKey?"Predeterminado":"Personalizado"}</small></div><Status active={role.active}>{role.active?"Activo":"Inactivo"}</Status></header><p>{role.menuAccess.includes("*")?"Todos los accesos":`${role.menuAccess.length} accesos`} · {role.permissions.includes("*")?"Todos los permisos":`${role.permissions.length} permisos`} · {role.userCount} usuarios</p><footer><RowActionButton action="view" onClick={()=>setDetail(role)}/>{editable(role)&&<><RowActionButton action="edit" onClick={()=>editRole(role)}/><RowActionButton action={role.active?"deactivate":"activate"} stateLabel={`Estado de ${role.name}`} onClick={()=>changeStatus(role)}/></>}</footer></article>)}</div></>}<Pagination page={page} size={size} total={items.length} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/></section>{detail&&<RoleDetail role={detail} menuGroups={menuGroups} groups={groups} close={()=>setDetail(null)}/>}</>;
}

function RoleDetail({role,menuGroups,groups,close}:{role:Role;menuGroups:PermissionGroup[];groups:PermissionGroup[];close:()=>void}){
 const catalog=useEffectiveRoleCatalog();
 const fullAccess=role.permissions.includes("*");
 const allMenus=role.menuAccess.includes("*");
 const visibleMenus=allMenus?menuGroups:menuGroups.map(group=>({...group,items:group.items.filter(access=>role.menuAccess.includes(access.value))})).filter(group=>group.items.length);
 const visibleGroups=fullAccess?groups:groups.map(group=>({...group,items:group.items.filter(permission=>role.permissions.includes(permission.value))})).filter(group=>group.items.length);
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal role-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="role-detail-title"><ModalHeader title={role.name} titleId="role-detail-title" onClose={close} closeLabel="Cerrar"/><div className="role-detail-body"><div className="role-detail-intro"><div><b>Alcance del rol</b><p>{role.description||"Sin descripción registrada."}</p></div><Status active={role.active}>{role.active?"Activo":"Inactivo"}</Status></div><div className="role-detail-summary"><article><span><Icon name="grid" size={18}/></span><div><small>Opciones del menú</small><b>{allMenus?"Todas":role.menuAccess.length}</b></div></article><article><span><Icon name="lock" size={18}/></span><div><small>Permisos de acción</small><b>{fullAccess?"Todos":role.permissions.length}</b></div></article><article><span><Icon name="users" size={18}/></span><div><small>Usuarios</small><b>{role.userCount}</b></div></article></div>{fullAccess&&allMenus&&<section className="full-access"><span><Icon name="check"/></span><div><b>Acceso total al sistema</b><p>Puede ingresar a todas las opciones y realizar todas las acciones habilitadas para la empresa.</p></div></section>}<div className="permission-preview-heading"><div><small>Accesos al sistema</small><h3>Opciones del menú</h3></div><span>{allMenus?"Todas las opciones":`${role.menuAccess.length} habilitadas`}</span></div><div className="permission-preview">{visibleMenus.map(group=><section key={group.group}><header><h3>{group.group}</h3><b>{group.items.length}</b></header><div>{group.items.map(access=><span key={access.value}><i><Icon name="check" size={14}/></i>{access.label}</span>)}</div></section>)}</div><div className="permission-preview-heading"><div><small>Permisos de acción</small><h3>Operaciones permitidas</h3></div><span>{fullAccess?"Todos los permisos":`${role.permissions.length} habilitados`}</span></div><div className="permission-preview-actions"><RoleActionTree sections={permissionSections(visibleGroups,menuGroups,catalog.data?.screenActions)} selected={role.permissions.includes("*")?groups.flatMap(group=>group.items.map(item=>item.value)):role.permissions} readOnly/></div></div></Dialog></div>
}

function UserScopeError({title,message,retry,close}:{title:string;message:string;retry:()=>void;close:()=>void}){
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal access-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="user-scope-error-title"><ModalHeader title={title} titleId="user-scope-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="No pudimos cargar los locales que administras" text={message} onRetry={retry}/></Dialog></div>;
}

function UserDialog({value:initial,active,roles,locations,scope,busy,close,save}:{value:UserDraft;active?:boolean;roles:Role[];locations:Location[];scope:AccessScope["locations"];busy:boolean;close:()=>void;save:(v:UserDraft)=>void}){
 const editing=Boolean(initial.id);
 const{register,control,setValue,clearErrors,handleSubmit,formState:{errors,isDirty,isSubmitted}}=useForm<UserDraft>({defaultValues:initial,resolver:userResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const assignments=useFieldArray({control,name:"assignments"});
 const rows=useWatch({control,name:"assignments"});
 const passwordValue=useWatch({control,name:"password"})??"";
 const[showPassword,setShowPassword]=useState(false);
 const[showPasswordSection,setShowPasswordSection]=useState(false);
 const[confirmDiscard,setConfirmDiscard]=useState(false);
 // Roles que se pueden asignar en el local elegido: nunca más permisos que los propios.
 const rolesFor=(locationId:string)=>{const allowed=scope.find(l=>l.id===locationId)?.assignableRoleIds;return allowed?roles.filter(r=>allowed.includes(r.id)):[]};
 const hasErrors=Object.keys(errors).length>0;
 const removable=assignments.fields.length>1;
 const usedPairs=new Set((rows??[]).map(row=>`${row.roleId}@${row.locationId}`));
 const nextAvailablePair=(()=>{
  for(const location of locations){
   for(const role of rolesFor(location.id)){
    if(!usedPairs.has(`${role.id}@${location.id}`))return {roleId:role.id,locationId:location.id};
   }
  }
  return null;
 })();
 function requestClose(){
  if(busy)return;
  if(isDirty){setConfirmDiscard(true);return}
  close();
 }
 function addAssignment(){
  if(nextAvailablePair){assignments.append(nextAvailablePair);return}
  const fallbackLocation=locations[0]?.id??"";
  assignments.append({roleId:rolesFor(fallbackLocation)[0]?.id??"",locationId:fallbackLocation});
 }
 function clearPassword(){
  setValue("password","",{shouldDirty:true});
  clearErrors("password");
  setShowPassword(false);
 }
 function handleLocationChange(index:number,nextLocationId:string){
  const allowed=rolesFor(nextLocationId);
  const currentRoleId=rows?.[index]?.roleId??"";
  if(currentRoleId&&!allowed.some(role=>role.id===currentRoleId)){
   setValue(`assignments.${index}.roleId`,allowed[0]?.id??"",{shouldDirty:true,shouldValidate:isSubmitted});
  }
 }
 const submit=handleSubmit(
  values=>save(values),
  invalid=>{if(editing&&invalid.password)setShowPasswordSection(true)},
 );
 const passwordControl=<span className="ds-input-shell has-leading-icon access-password-shell">
  <Icon name="lock" size={16}/>
  <input className="ds-input" type={showPassword?"text":"password"} autoComplete="new-password" placeholder={editing?"Ingresa la nueva contraseña":"Ingresa una contraseña"} aria-invalid={Boolean(errors.password)||undefined} {...register("password")}/>
  <button type="button" className="access-password-toggle" aria-label={showPassword?"Ocultar contraseña":"Mostrar contraseña"} aria-pressed={showPassword} disabled={busy} onClick={()=>setShowPassword(visible=>!visible)}>
   <Icon name={showPassword?"eyeOff":"eye"} size={16}/>
  </button>
 </span>;
 return <><div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal access-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="user-dialog-title" aria-busy={busy||undefined}>
  <ModalHeader title={initial.id?"Editar usuario":"Nuevo usuario"} titleId="user-dialog-title" onClose={requestClose} busy={busy} closeLabel="Cerrar"/>
  <ModalForm onSubmit={submit} noValidate inert={busy}>
   <ModalBody className="access-modal-body">
    <div className="form-sections-flow access-form-flow">
     <FormSection icon="user" tone="primary" appearance="vivid" title="Datos de acceso" bare>
      <div className="form-grid access-form-grid">
       <FormField className={editing?"":"span-2"} label="Nombre completo" error={errors.fullName?.message}>
        <Input icon="user" maxLength={180} placeholder="Ej. Ana Morales" {...register("fullName")}/>
       </FormField>
       <FormField label="Correo electrónico" help={editing?undefined:"Será su usuario de acceso."} error={errors.email?.message}>
        <Input icon="mail" type="email" inputMode="email" autoComplete="off" placeholder="ana@restaurante.pe" {...register("email")}/>
       </FormField>
       {!editing&&<FormField label="Contraseña temporal" help="Mínimo 8 caracteres." error={errors.password?.message}>
        {passwordControl}
       </FormField>}
      </div>
      {editing&&<FormDisclosure className="access-password-disclosure" title="Cambiar contraseña" summary={<span className={`access-summary-pill${passwordValue?" is-primary":""}`}>{passwordValue?"Se actualizará":"Opcional"}</span>} open={showPasswordSection} onToggle={()=>setShowPasswordSection(open=>!open)}>
       <div className="access-password-panel">
        <FormField label="Nueva contraseña" help="Mínimo 8 caracteres. El usuario ingresará con esta clave." error={errors.password?.message}>
         {passwordControl}
        </FormField>
        {passwordValue&&<div className="access-password-actions">
         <button type="button" className="access-password-clear" disabled={busy} onClick={clearPassword}>Mantener contraseña actual</button>
        </div>}
       </div>
      </FormDisclosure>}
     </FormSection>

     <section className="form-section is-vivid access-assignments-section">
      <div className="access-section-head">
       <h3 className="form-section-title"><IconTile name="key" tone="brand" appearance="vivid" size="sm"/>Roles por local</h3>
       <Button kind="secondary" icon="plus" disabled={busy||!locations.length||!nextAvailablePair} title={!nextAvailablePair&&locations.length?"Todos los accesos disponibles ya están asignados":undefined} onClick={addAssignment}>Agregar acceso</Button>
      </div>
      {!locations.length&&<InlineNotice tone="warning">No administras locales activos para asignar accesos.</InlineNotice>}
      {errors.assignments?.root?.message&&<InlineNotice tone="danger">{errors.assignments.root.message}</InlineNotice>}
      <div className="assignment-list">
       {assignments.fields.map((field,i)=>{
        const locationId=rows?.[i]?.locationId??field.locationId;
        const roleId=rows?.[i]?.roleId??field.roleId;
        const availableRoles=rolesFor(locationId);
        const selectedRole=availableRoles.find(r=>r.id===roleId);
        const locationField=register(`assignments.${i}.locationId`,{onChange:event=>handleLocationChange(i,event.target.value)});
        return <div className="assignment-item" key={field.id}>
         <div className={`assignment-row${removable?" is-removable":""}`}>
          <FormField label="Rol" error={errors.assignments?.[i]?.roleId?.message}>
           <Select {...register(`assignments.${i}.roleId`)}>
            <option value="">Seleccionar</option>
            {availableRoles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
           </Select>
          </FormField>
          <FormField label="Local" error={errors.assignments?.[i]?.locationId?.message}>
           <Select {...locationField}>
            <option value="">Seleccionar</option>
            {locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
           </Select>
          </FormField>
          {removable&&<RowActionButton className="assignment-remove" action="remove" label="Quitar acceso" onClick={()=>assignments.remove(i)}/>}
         </div>
         {selectedRole?.description&&<p className="assignment-role-summary">{selectedRole.description}</p>}
        </div>;
       })}
      </div>
     </section>

     {isSubmitted&&hasErrors&&<InlineNotice tone="danger">Revisa los campos marcados antes de guardar.</InlineNotice>}
    </div>
   </ModalBody>
   <ModalFooter status={editing&&typeof active==="boolean"?<Status active={active}>{active?"Activo":"Inactivo"}</Status>:undefined}>
    <Button action="cancel" onClick={requestClose} disabled={busy}>Cancelar</Button>
    <Button type="submit" icon="check" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button>
   </ModalFooter>
  </ModalForm>
 </Dialog></div>
 <ConfirmDialog open={confirmDiscard} title="¿Descartar los cambios?" description="Los datos que ingresaste no se guardarán." confirmLabel="Descartar" onCancel={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);close()}}/></>;
}

function RoleDialog({value:initial,menuGroups,groups,busy,close,save}:{value:RoleDraft;menuGroups:PermissionGroup[];groups:PermissionGroup[];busy:boolean;close:()=>void;save:(v:RoleDraft)=>void}){
 const catalog=useEffectiveRoleCatalog();
 const[v,setV]=useState({...initial,menuAccess:initial.menuAccess??[]});
 const{register,handleSubmit,control,formState:{errors}}=useForm<RoleDraft>({defaultValues:initial,resolver:roleResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const[permTab,setPermTab]=useState<"menu"|"actions">("menu");
 const[search,setSearch]=useState("");
 const[show,setShow]=useState<"all"|"assigned"|"unassigned">("all");
 const[openGroups,setOpenGroups]=useState<Record<string,boolean>>({});
 const toggle=(permission:string)=>setV(current=>({...current,permissions:current.permissions.includes(permission)?current.permissions.filter(value=>value!==permission):[...current.permissions,permission]}));
 const toggleActionModule=(values:string[])=>setV(current=>{const complete=values.every(value=>current.permissions.includes(value));return {...current,permissions:complete?current.permissions.filter(value=>!values.includes(value)):[...new Set([...current.permissions,...values])]}});
 const toggleAccess=(access:string)=>setV(current=>({...current,menuAccess:current.menuAccess.includes(access)?current.menuAccess.filter(value=>value!==access):[...current.menuAccess,access]}));
 const toggleAccessGroup=(group:PermissionGroup)=>{const values=group.items.map(item=>item.value);const complete=values.every(value=>v.menuAccess.includes(value));setV(current=>({...current,menuAccess:complete?current.menuAccess.filter(value=>!values.includes(value)):[...new Set([...current.menuAccess,...values])]}))};
 const toggleOpen=(key:string)=>setOpenGroups(s=>({...s,[key]:!(s[key]??true)}));
 // Acciones que exigen las pantallas y acciones marcadas: se guardan siempre y no se pueden quitar.
 const labels=useMemo(()=>Object.fromEntries([...menuGroups.flatMap(group=>group.items.map(item=>[`menu:${item.value}`,item.label])),...groups.flatMap(group=>group.items.map(item=>[item.value,item.label]))]),[menuGroups,groups]);
 const required=useMemo(()=>requiredPermissions(v.menuAccess,v.permissions,catalog.data?.requirements,labels),[v.menuAccess,v.permissions,catalog.data?.requirements,labels]);
 const permissions=useMemo(()=>effectivePermissions(v.permissions,required),[v.permissions,required]);
 const predefined=Boolean(v.systemKey);
 // La cabecera fija nombra el rol: al desplazar la lista de permisos siempre se sabe qué rol se edita.
 const typedName=useWatch({control,name:"name"});
 const roleName=(predefined?initial.name:typedName)?.trim();
 const editorTitle=roleName||"Nuevo rol";
 const q=search.toLowerCase().trim();
 const selected=permTab==="menu"?v.menuAccess:permissions;
 const sourceGroups=menuGroups;
 const screenActions=catalog.data?.screenActions;
 const actionSections=useMemo(()=>permissionSections(groups,menuGroups,screenActions),[groups,menuGroups,screenActions]);
 const visibleActions=filterPermissionSections(actionSections,search,show,selected);
 // Búsqueda y filtro solo deciden qué se ve; el conteo «x de y» del grupo usa siempre el grupo completo.
 const activeGroups=useMemo(()=>sourceGroups.map(group=>({group,items:group.items.filter(item=>(!q||item.label.toLowerCase().includes(q))&&(show==="all"||(show==="assigned")===selected.includes(item.value)))})).filter(entry=>entry.items.length),[sourceGroups,q,show,selected]);
 const emptyText=q?`No hay resultados para «${search}».`:show==="assigned"?"Este rol aún no tiene permisos asignados en esta pestaña.":"Este rol ya tiene asignados todos los permisos de esta pestaña.";
 if(catalog.isError)return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal role-editor-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="role-catalog-error-title"><ModalHeader title={v.id?"Editar rol":"Nuevo rol"} titleId="role-catalog-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="No pudimos cargar los permisos" text={catalog.error.message} onRetry={()=>void catalog.refetch()}/></Dialog></div>;
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal role-editor-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="role-editor-title"><ModalHeader title={editorTitle} titleId="role-editor-title" onClose={close} busy={busy} closeLabel="Cerrar"/><form onSubmit={handleSubmit(fields=>save({...v,permissions,name:predefined?initial.name:fields.name,description:predefined?initial.description:fields.description}))} noValidate><div className="role-editor-body">{predefined?<section className="role-editor-identity" aria-label="Rol predeterminado"><p>{initial.description||"Sin descripción registrada."}</p><Status tone="gray" icon="lock">Protegido</Status></section>:<section className="role-editor-information"><div className="form-grid"><FormField label="Nombre del rol" error={errors.name?.message}><Input maxLength={100} {...register("name")} placeholder="Ej. Encargado de delivery"/></FormField><FormField label="Descripción" error={errors.description?.message}><Textarea rows={2} maxLength={240} {...register("description")} placeholder="Responsabilidades principales del rol"/></FormField></div></section>}<section className="role-editor-perms-panel"><div className="re-perm-tabs"><Tabs label="Tipo de permiso" value={permTab} onChange={tab=>{setPermTab(tab);setSearch("")}} items={[{value:"menu",label:"Menú",icon:"layout",count:v.menuAccess.length},{value:"actions",label:"Acciones",icon:"circleCheck",count:permissions.length}]}/><Select className="re-perm-show" aria-label="Mostrar permisos" value={show} onChange={e=>setShow(e.target.value as typeof show)}><option value="all">Todos</option><option value="assigned">Asignados</option><option value="unassigned">Sin asignar</option></Select><div className="re-perm-search"><SearchField value={search} onChange={e=>{setSearch(e.target.value);setOpenGroups({})}} placeholder={permTab==="menu"?"Buscar opción…":"Buscar permiso…"}/>{search&&<IconButton icon="close" label="Limpiar búsqueda" onClick={()=>setSearch("")}/>}</div></div><div className="re-perm-accordion">{permTab==="actions"&&<p className="re-shared-note">Las acciones compartidas se actualizan en todos los módulos donde aparecen.</p>}{(permTab==="menu"?activeGroups.length===0:visibleActions.length===0)&&<EmptyState icon={q?"search":"circleCheck"} title={q?"Sin coincidencias":"Nada que mostrar"} text={emptyText}/>}{permTab==="actions"?<RoleActionTree sections={actionSections} selected={selected} required={required} search={search} show={show} openGroups={openGroups} onOpen={toggleOpen} onToggle={toggle} onToggleModule={toggleActionModule}/>:activeGroups.map(({group,items})=>{const key=`${permTab}-${group.group}`;const isOpen=openGroups[key]!==false;const sel=group.items.filter(i=>selected.includes(i.value)).length;const complete=sel===group.items.length;return <section key={key} className={`re-acc-group re-menu-group${isOpen?" open":""}`} data-tone={permissionSectionTone(group.group)} aria-label={group.group}><div className="re-acc-header"><button type="button" className="re-acc-heading" aria-expanded={isOpen} onClick={()=>toggleOpen(key)}><span className="re-acc-chevron"><Icon name="chevron" size={14}/></span><span className="re-acc-name">{group.group}</span><span className={`re-acc-count${sel?" has-selection":""}`}><b>{sel}</b> de {group.items.length}</span></button><button type="button" className={`re-acc-toggle${complete?" remove":""}`} aria-label={`${complete?"Quitar":"Marcar"} todos en ${group.group}`} onClick={e=>{e.stopPropagation();toggleAccessGroup(group)}}>{complete?"Quitar":"Todos"}</button></div>{isOpen&&<div className="re-acc-items">{items.map(item=>{const checked=selected.includes(item.value);return <label key={item.value} className={`re-acc-item${checked?" checked":""}`}><input type="checkbox" checked={checked} onChange={()=>toggleAccess(item.value)}/><i><Icon name="check" size={14}/></i><span className="re-acc-item-copy">{item.label}</span></label>})}</div>}</section>})}</div></section></div><ModalFooter className="re-form-footer"><Button kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy||!v.name.trim()||!v.description.trim()||!v.menuAccess.length||!permissions.length} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></form></Dialog></div>
}

