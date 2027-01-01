"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./users-roles.css";
import "./roles-table.css";
import "./role-editor.css";
import {useMemo,useState} from "react";
import {useFieldArray,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormDisclosure,FormField,FormSection,Icon,IconButton,IconTile,InlineNotice,Input,ModalBody,ModalFooter,ModalForm,ModalHeader,MoneyInput,PageHeader,Pagination,RemoteModalSkeleton,RowActionButton,SearchField,Select,Status,TableSkeleton,Tabs,TabsBar,Tag,Textarea} from "@/design-system";
import {BasicPersonDialog} from "./basic-person-dialog";
import {BeneficiaryAssignment} from "@/modules/benefits";
import {RoleActionTree,permissionSectionTone} from "./role-action-tree";
import {filterPermissionSections,permissionSections} from "./permission-navigation";
import {effectivePermissions,requiredPermissions} from "../domain/role-requirements";
import {roleResolver,staffResolver} from "../domain/access-schema";
import type {AccessScope,Location,PermissionGroup,Role,RoleDraft,StaffCatalogOption,StaffDraft,StaffEmployment,StaffEmploymentTerms,StaffMember,StaffPayload} from "../domain/types";
import {getPermissionCatalog,listLocations,listRoles,listStaff,saveRole as persistRole,saveStaff as persistStaff,setRoleActive,setStaffActive} from "../infrastructure/identity-api";
import {useFeedback} from "@/providers/feedback-provider";
import {useSession} from "@/providers/session-context";
import {useMoney} from "@/providers/use-money";
import {useSettings} from "@/providers/settings-context";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {useSubscriptionCapacity} from "../application/use-subscription-capacity";
import {useAccessScope} from "../application/use-access-scope";

const blankRole:RoleDraft={name:"",description:"",menuAccess:[],permissions:[]};
const baseStaffColumns=["Integrante","Roles y locales","Estado","Acciones"];
const unifiedStaffColumns=["Integrante","Acceso y roles","Condiciones laborales","Estado","Acciones"];
const roleColumns=["Rol","Tipo","Accesos","Permisos","Usuarios","Estado","Acciones"];

function currentTermsAt(employment:StaffEmployment|undefined,today:string):StaffEmploymentTerms|undefined{
  if(!employment?.terms.length)return undefined;
  return [...employment.terms].filter(t=>!today||t.effectiveFrom<=today).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom))[0]??employment.terms[employment.terms.length-1];
}

function defaultToday(fallback?:string,timezone?:string){
  if(fallback)return fallback;
  try{
    return new Intl.DateTimeFormat("en-CA",{timeZone:timezone||"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  }catch{
    return new Date().toISOString().slice(0,10);
  }
}

function splitDocument(raw:string|undefined,documentTypes:StaffCatalogOption[]):{documentType:string;document:string}{
  const clean=(raw??"").trim();
  const fallback=documentTypes[0]?.value??"";
  if(!clean)return {documentType:fallback,document:""};
  const upper=clean.toUpperCase();
  for(const opt of documentTypes){
    const prefix=`${opt.value.toUpperCase()} `;
    if(upper.startsWith(prefix)){
      return {documentType:opt.value,document:clean.slice(prefix.length).trim()};
    }
  }
  return {documentType:fallback,document:clean};
}

function formatDocument(documentType:string,document:string){
  const type=documentType.trim();
  const num=document.trim();
  if(!num)return "";
  return type?`${type} ${num}`:num;
}

function buildStaffPayload(draft:StaffDraft,canManageUsers:boolean,canManageAttendance:boolean):StaffPayload{
  const payload:StaffPayload={
    fullName:draft.fullName.trim(),
    userId:draft.userId||undefined,
    employeeId:draft.employeeId||undefined,
  };
  if(draft.hasAccess&&canManageUsers){
    const sendActivationEmail=!draft.userId&&Boolean(draft.sendActivationEmail);
    payload.access={
      email:draft.email.trim(),
      password:sendActivationEmail?"":draft.password,
      sendActivationEmail,
      assignments:draft.assignments.map(a=>({roleId:a.roleId,locationId:a.locationId})),
    };
  }
  if(draft.hasEmployment&&canManageAttendance){
    const weekdayRates:Record<number,number>={};
    for(const [day,raw] of Object.entries(draft.employment.weekdayRates??{})){
      if(raw&&raw.trim()!==""){
        weekdayRates[Number(day)]=Math.round(Number(raw)*100);
      }
    }
    payload.employment={
      document:formatDocument(draft.employment.documentType,draft.employment.document),
      contact:draft.employment.contact.trim(),
      jobTitle:draft.employment.jobTitle.trim(),
      locationId:draft.employment.locationId,
      active:draft.employment.active,
      mode:draft.employment.mode,
      rate:Math.round(Number(draft.employment.rate)*100),
      effectiveFrom:draft.employment.effectiveFrom,
      weekdayRates,
    };
  }
  return payload;
}

function useEffectiveRoleCatalog(){
  const session=useSession();
  return useQuery({queryKey:["permission-catalog",session.organization?.id,session.user?.platformAdmin,session.modules],queryFn:getPermissionCatalog});
}

export function UsersRolesManager(){
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const session=useSession();
  const money=useMoney();
  const{can,organization,location}=session;
  const canManage=can("users.manage");
  const canManageAttendance=can("attendance.manage");
  const canReadRoles=can("users.read")||canManage;
  const[tab,setTab]=useState<"users"|"roles">("users");
  const[q,setQ]=useState("");
  const debouncedQ=useDebouncedValue(q);
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const[basicPerson,setBasicPerson]=useState<StaffMember|null|undefined>(undefined);
  const[benefitPerson,setBenefitPerson]=useState<StaffMember|null>(null);
  const[staffDraft,setStaffDraft]=useState<StaffDraft|null>(null);
  const[editingActive,setEditingActive]=useState<boolean|undefined>(undefined);
  const[roleDraft,setRoleDraft]=useState<RoleDraft|null>(null);
  const[staffTarget,setStaffTarget]=useState<StaffMember|null>(null);
  const[roleTarget,setRoleTarget]=useState<Role|null>(null);

  const staff=useQuery({queryKey:["staff",organization?.id,debouncedQ,page,size],queryFn:()=>listStaff(debouncedQ,page,size),meta:{live:["access","attendance"]}});
  const planScope=[session.organization?.id,session.user?.platformAdmin,session.modules];
  const roles=useQuery({queryKey:["roles",...planScope],queryFn:listRoles,enabled:canReadRoles});
  const locations=useQuery({queryKey:["locations","user-options",organization?.id],queryFn:listLocations});
  const permissions=useEffectiveRoleCatalog();
  // Solo se ofrecen los locales y roles que el usuario administra; el backend lo vuelve a validar.
  const scope=useAccessScope();
  const scopeLocations=(scope.data?.locations??[]).filter(l=>l.active&&l.manageUsers);

  const attendanceEnabled=Boolean(staff.data?.attendanceEnabled);
  const today=defaultToday(staff.data?.today,location?.timezone);
  const modeCatalog=staff.data?.catalogs?.modes??[];
  const weekdayCatalog=staff.data?.catalogs?.weekdays??[];
  const documentTypeCatalog=staff.data?.catalogs?.documentTypes??[];

  const saveStaff=useMutation({
    mutationFn:(v:StaffDraft)=>persistStaff(v.id,buildStaffPayload(v,canManage,canManageAttendance)),
    onSuccess:(_result,draft)=>{
      setStaffDraft(null);
      setEditingActive(undefined);
      notify({tone:"success",title:"Integrante guardado",message:canManage&&!draft.userId&&draft.hasAccess&&draft.sendActivationEmail
        ?"Enviaremos un enlace de activación a su correo."
        :"Los datos, accesos y condiciones quedaron actualizados."});
      void qc.invalidateQueries({queryKey:["staff"]});
      void qc.invalidateQueries({queryKey:["users"]});
      void qc.invalidateQueries({queryKey:["roles"]});
      void qc.invalidateQueries({queryKey:["attendance"]});
      void qc.invalidateQueries({queryKey:["personnel-payments"]});
      void qc.invalidateQueries({queryKey:["session-context"]});
      void qc.invalidateQueries({queryKey:["available-locations"]});
      void qc.invalidateQueries({queryKey:["access-scope"]});
      void qc.invalidateQueries({queryKey:["my-profile"]});
      void qc.invalidateQueries({queryKey:["organization-subscription"]});
    },
    onError:e=>{
      void qc.invalidateQueries({queryKey:["organization-subscription"]});
      notify({tone:"danger",title:"No se pudo guardar",message:e.message});
    },
  });

  const saveRole=useMutation({
    mutationFn:(v:RoleDraft)=>persistRole(v),
    onSuccess:()=>{
      setRoleDraft(null);
      void qc.invalidateQueries({queryKey:["roles"]});
      void qc.invalidateQueries({queryKey:["session-context"]});
      void qc.invalidateQueries({queryKey:["available-locations"]});
      void qc.invalidateQueries({queryKey:["access-scope"]});
      void qc.invalidateQueries({queryKey:["my-profile"]});
      notify({tone:"success",title:"Rol guardado",message:"Los permisos del rol quedaron configurados."});
    },
    onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message}),
  });

  const staffStatus=useMutation({
    mutationFn:(v:StaffMember)=>setStaffActive(v.id,!v.active),
    onSuccess:()=>{
      setStaffTarget(null);
      notify({tone:"success",title:"Estado actualizado",message:"El estado del integrante fue actualizado."});
      void qc.invalidateQueries({queryKey:["staff"]});
      void qc.invalidateQueries({queryKey:["users"]});
      void qc.invalidateQueries({queryKey:["roles"]});
      void qc.invalidateQueries({queryKey:["attendance"]});
      void qc.invalidateQueries({queryKey:["personnel-payments"]});
      void qc.invalidateQueries({queryKey:["session-context"]});
      void qc.invalidateQueries({queryKey:["available-locations"]});
      void qc.invalidateQueries({queryKey:["access-scope"]});
      void qc.invalidateQueries({queryKey:["my-profile"]});
      void qc.invalidateQueries({queryKey:["organization-subscription"]});
    },
    onError:e=>{
      void qc.invalidateQueries({queryKey:["organization-subscription"]});
      notify({tone:"danger",title:"No se pudo actualizar",message:e.message});
    },
  });

  const roleStatus=useMutation({
    mutationFn:(v:Role)=>setRoleActive(v.id,!v.active),
    onSuccess:()=>{
      setRoleTarget(null);
      void qc.invalidateQueries({queryKey:["roles"]});
      void qc.invalidateQueries({queryKey:["session-context"]});
      void qc.invalidateQueries({queryKey:["available-locations"]});
      void qc.invalidateQueries({queryKey:["access-scope"]});
      void qc.invalidateQueries({queryKey:["my-profile"]});
      notify({tone:"success",title:"Estado actualizado",message:"El rol fue actualizado."});
    },
    onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message}),
  });

  const staffItems=staff.data?.items??[];
  const roleItems=roles.data?.items??[];
  const capacity=useSubscriptionCapacity("users");
  const accessBlocked=!canManage||capacity.blocked||saveStaff.isPending||staffStatus.isPending;
  const canCreateNoAccess=attendanceEnabled&&canManageAttendance;
  const canCreateStaff=canManage||canCreateNoAccess;
  const createStaffBlocked=canCreateNoAccess?(saveStaff.isPending||staffStatus.isPending):accessBlocked;
  const maxUsers=capacity.subscription.data?.plan.maxUsers;
  const activeUsersUsage=capacity.subscription.data?.usage.users;
  const showQuota=Boolean(capacity.canRead&&capacity.subscription.data&&maxUsers!=null&&activeUsersUsage!=null);
  const quotaReached=Boolean(showQuota&&maxUsers!=null&&activeUsersUsage!=null&&activeUsersUsage>=maxUsers);

  const activeLocations=(locations.data?.items??[]).filter(l=>l.active);
  const accessLocations=activeLocations.filter(l=>scopeLocations.some(s=>s.id===l.id));
  const staffColumns=attendanceEnabled?unifiedStaffColumns:baseStaffColumns;

  function blankEmployment(locationId:string,jobTitle=""):StaffDraft["employment"]{
    return {
      documentType:documentTypeCatalog[0]?.value??"",
      document:"",
      contact:"",
      jobTitle,
      locationId:locationId||location?.id||activeLocations[0]?.id||"",
      active:true,
      mode:modeCatalog[0]?.value??"",
      rate:"",
      effectiveFrom:today,
      weekdayRates:Object.fromEntries(weekdayCatalog.map(d=>[d.value,""])),
    };
  }

  function create(){
    if(tab==="roles"){
      if(!canManage)return;
      setRoleDraft({...blankRole});
      return;
    }
    if(!canCreateStaff||createStaffBlocked)return;
    const first=scopeLocations[0];
    const defaultRoleId=first?.assignableRoleIds[0]??"";
    const defaultRole=roleItems.find(r=>r.id===defaultRoleId);
    const defaultRoleName=defaultRole&&defaultRole.systemKey!=="administrator"?defaultRole.name:"";
    const startWithAccess=canManage&&!accessBlocked;
    const startWithEmployment=attendanceEnabled&&canManageAttendance&&!startWithAccess;
    setEditingActive(undefined);
    setStaffDraft({
      hasAccess:startWithAccess,
      hasEmployment:startWithEmployment,
      fullName:"",
      email:"",
      password:"",
      sendActivationEmail:true,
      assignments:[{roleId:defaultRoleId,locationId:first?.id??""}],
      employment:blankEmployment(first?.id??"",startWithAccess?defaultRoleName:""),
    });
  }

  const editStaff=(m:StaffMember)=>{
    if(!m.hasAccess&&m.employeeId&&!m.employment?.terms.length){setBasicPerson(m);return}
    const terms=currentTermsAt(m.employment,today);
    const first=scopeLocations[0];
    const fallbackAssignments=m.assignments.length?m.assignments.map(a=>({roleId:a.roleId,locationId:a.locationId})):[{roleId:first?.assignableRoleIds[0]??"",locationId:first?.id??""}];
    const firstRole=roleItems.find(r=>r.id===fallbackAssignments[0]?.roleId);
    const firstRoleName=m.hasAccess&&firstRole?.systemKey!=="administrator"?(m.assignments[0]?.roleName??firstRole?.name??""):"";
    const parsedDoc=splitDocument(m.employment?.document,documentTypeCatalog);
    setEditingActive(m.active);
    setStaffDraft({
      id:m.id,
      userId:m.userId||undefined,
      employeeId:m.employeeId||undefined,
      hasAccess:m.hasAccess,
      hasEmployment:Boolean(m.employment),
      fullName:m.fullName,
      email:m.email??"",
      password:"",
      sendActivationEmail:!m.userId,
      assignments:fallbackAssignments,
      employment:{
        documentType:parsedDoc.documentType,
        document:parsedDoc.document,
        contact:m.employment?.contact??"",
        jobTitle:terms?.jobTitle??firstRoleName,
        locationId:terms?.locationId??m.assignments[0]?.locationId??location?.id??activeLocations[0]?.id??"",
        active:terms?.active??true,
        mode:terms?.mode??modeCatalog[0]?.value??"",
        rate:terms?String(terms.rate/100):"",
        effectiveFrom:today,
        weekdayRates:Object.fromEntries(weekdayCatalog.map(d=>[d.value,terms?.weekdayRates?.[d.value]!=null?String(terms.weekdayRates[d.value]/100):""])),
      },
      previousTerms:m.employment?.terms,
    });
  };

  const closeStaffDialog=()=>{setStaffDraft(null);setEditingActive(undefined)};

  const canEditMember=(u:StaffMember)=>{
    if(u.hasAccess){
      return (canManage&&!u.platformAdmin&&u.manageable!==false)||(attendanceEnabled&&canManageAttendance&&!u.platformAdmin);
    }
    return !u.platformAdmin&&((attendanceEnabled&&canManageAttendance)||(canManage&&Boolean(u.employeeId)&&!u.employment?.terms.length));
  };

  const canToggleMember=(u:StaffMember)=>{
    if(u.hasAccess)return canManage&&!u.platformAdmin&&u.manageable!==false;
    return !u.platformAdmin&&((attendanceEnabled&&canManageAttendance)||(canManage&&Boolean(u.employeeId)&&!u.employment?.terms.length));
  };

  const activationBlocked=(m:StaffMember)=>Boolean(!m.active&&m.hasAccess&&accessBlocked);

  const staffActions=(m:StaffMember)=><>
    {m.employeeId&&session.can("benefits.associate")&&<RowActionButton action="manage-benefit" onClick={()=>setBenefitPerson(m)}/>}
    {canEditMember(m)&&<RowActionButton action="edit" onClick={()=>editStaff(m)}/>}
    {canToggleMember(m)&&<RowActionButton action={m.active?"deactivate":"activate"} stateLabel={`Estado de ${m.fullName}`} disabled={activationBlocked(m)} title={activationBlocked(m)?capacity.reason||undefined:undefined} onClick={()=>{if(!activationBlocked(m))setStaffTarget(m)}}/>}
  </>;

  const renderAccess=(m:StaffMember)=>{
    if(!m.hasAccess)return <Tag>Sin acceso a FudIA</Tag>;
    return m.assignments.length?<div className="assignment-chips">{m.assignments.map((a,n)=><span className="assignment-chip" key={`${a.roleId}-${a.locationId}-${n}`}><span className="assignment-role">{a.roleName}</span>{a.locationName&&<><span className="assignment-sep" aria-hidden="true">·</span><span className="assignment-location">{a.locationName}</span></>}</span>)}</div>:<span className="assignment-empty">Sin accesos asignados</span>;
  };

  const renderEmployment=(m:StaffMember)=>{
    if(!m.employment)return <Tag>Solo acceso</Tag>;
    const terms=currentTermsAt(m.employment,today);
    const modeLabel=modeCatalog.find(o=>o.value===terms?.mode)?.label;
    return <div className="staff-employment-cell"><b>{terms?.jobTitle||"Sin cargo vigente"}</b><small>{modeLabel?`${modeLabel} · `:""}{terms?money(terms.rate/100):"Sin tarifa vigente"}</small></div>;
  };

  const renderIdentitySubtitle=(m:StaffMember)=>{
    const parts:string[]=[];
    if(m.hasAccess&&m.email)parts.push(m.email);
    if(m.employment?.document)parts.push(m.employment.document);
    if(!m.hasAccess&&m.employment?.contact)parts.push(m.employment.contact);
    return parts.join(" · ");
  };

  const statusConfirmBlocked=Boolean(staffTarget&&!staffTarget.active&&staffTarget.hasAccess&&accessBlocked);

  return <>
    <PageHeader title="Personal y roles" description={tab==="users"&&capacity.reason?capacity.reason:"Administra tu equipo, accesos, roles y condiciones laborales."}/>
    <TabsBar action={<>{tab==="users"&&canManage&&<Button kind="secondary" onClick={()=>setBasicPerson(null)}>Registrar sin acceso ni asistencia</Button>}{(tab==="users"?canCreateStaff:canManage)&&<Button icon="plus" disabled={tab==="users"&&createStaffBlocked} title={tab==="users"&&createStaffBlocked?capacity.reason||undefined:undefined} onClick={create}>{tab==="users"?"Nuevo integrante":"Nuevo rol"}</Button>}{tab==="users"&&canManage&&capacity.canRead&&capacity.subscription.isError&&<Button kind="secondary" icon="refresh" onClick={()=>capacity.subscription.refetch()}>Reintentar</Button>}</>}>
      <Tabs label="Personal y roles" value={tab} onChange={setTab} items={[{value:"users",label:"Personal",icon:"users",count:staff.data?.total??0},...(canReadRoles?[{value:"roles" as const,label:"Roles",icon:"lock" as const,count:roles.data?.total??0}]:[])]}/>
    </TabsBar>

    {tab==="users"?<section className="panel management standardized-management access-panel">
      <div className="toolbar">
        <SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder={attendanceEnabled?"Buscar por nombre, correo, documento o cargo…":"Buscar por nombre o correo…"} label="Buscar personal"/>
        {q.trim()&&<Button kind="secondary" icon="close" onClick={()=>{setQ("");setPage(1)}}>Limpiar</Button>}
        {showQuota&&<span className={`access-quota${quotaReached?" is-reached":""}`} title={capacity.reason||undefined}><Icon name="users" size={14}/><span>{activeUsersUsage} de {maxUsers} accesos activos</span></span>}
      </div>
      {staff.isLoading||(capacity.canRead&&capacity.subscription.isLoading)?<TableSkeleton columns={staffColumns} label="Cargando personal"/>:staff.isError?<ErrorState title="No pudimos cargar el personal" text={staff.error.message} onRetry={()=>void staff.refetch()} retrying={staff.isFetching}/>:!staffItems.length?(q.trim()?<EmptyState icon="search" title="Sin coincidencias" text="Ningún integrante coincide con la búsqueda." action={<Button kind="secondary" icon="close" onClick={()=>{setQ("");setPage(1)}}>Limpiar búsqueda</Button>}/>:<EmptyState icon="users" title="Aún no hay personal registrado" text={attendanceEnabled?"Registra a tu equipo con acceso a FudIA o solo para control de asistencias.":"Registra el primer integrante para asignarle roles por local."} action={canCreateStaff?<Button icon="plus" disabled={createStaffBlocked} title={createStaffBlocked?capacity.reason||undefined:undefined} onClick={create}>Nuevo integrante</Button>:undefined}/>):<>
        <DataTable label="Personal del restaurante" containerClassName="hover-scroll">
          <thead><tr>{staffColumns.map(column=><th key={column}>{column}</th>)}</tr></thead>
          <tbody>
            {staffItems.map((m,i)=><tr className={i%2?"alternate":""} key={m.id}>
              <td><span className={`row-icon r${i%3}`}><Icon name="users"/></span><b>{m.fullName}</b><small>{renderIdentitySubtitle(m)}</small></td>
              <td>{renderAccess(m)}</td>
              {attendanceEnabled&&<td>{renderEmployment(m)}</td>}
              <td><Status active={m.active}>{m.active?"Activo":"Inactivo"}</Status></td>
              <td><div className="table-actions staff-table-actions">{staffActions(m)}</div></td>
            </tr>)}
          </tbody>
        </DataTable>
        <div className="management-cards">
          {staffItems.map(m=><article key={m.id}>
            <header>
              <span className="row-icon"><Icon name="users"/></span>
              <div><b>{m.fullName}</b><small>{renderIdentitySubtitle(m)}</small></div>
              <Status active={m.active}>{m.active?"Activo":"Inactivo"}</Status>
            </header>
            {renderAccess(m)}
            {attendanceEnabled&&renderEmployment(m)}
            <footer>{staffActions(m)}</footer>
          </article>)}
        </div>
      </>}
      <Pagination page={page} size={size} total={staff.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>
    </section>:<RolesTable items={roleItems} menuGroups={permissions.data?.menuGroups??[]} groups={permissions.data?.groups??[]} loading={roles.isLoading} error={roles.error?.message} retry={()=>void roles.refetch()} canManage={canManage} create={create} edit={setRoleDraft} changeStatus={setRoleTarget}/>}

    {basicPerson!==undefined&&<BasicPersonDialog initial={basicPerson} close={()=>setBasicPerson(undefined)}/>}
    {benefitPerson&&<BeneficiaryAssignment subjectId={benefitPerson.employeeId!} name={benefitPerson.fullName} close={()=>setBenefitPerson(null)}/>}
    {staffDraft&&(roles.isLoading||locations.isLoading||(canManage&&scope.isLoading)?<RemoteModalSkeleton className="access-modal" label="Cargando datos del integrante" title={staffDraft.id?"Editar integrante":"Nuevo integrante"} close={closeStaffDialog}/>:canManage&&scope.isError?<UserScopeError title={staffDraft.id?"Editar integrante":"Nuevo integrante"} message={scope.error.message} retry={()=>void scope.refetch()} close={closeStaffDialog}/>:<StaffDialog value={staffDraft} active={editingActive} roles={roleItems.filter(r=>r.active)} locations={accessLocations} allLocations={activeLocations} scope={scopeLocations} attendanceEnabled={attendanceEnabled} canManageUsers={canManage} canManageAttendance={canManageAttendance} accessBlocked={accessBlocked} accessBlockedReason={capacity.reason} today={today} modes={modeCatalog} weekdays={weekdayCatalog} documentTypes={documentTypeCatalog} busy={saveStaff.isPending} close={closeStaffDialog} save={v=>saveStaff.mutate(v)}/>)}

    {roleDraft&&(permissions.isLoading?<RemoteModalSkeleton className="role-editor-modal" label="Cargando permisos del rol" rows={8} title={roleDraft.name?.trim()||"Nuevo rol"} close={()=>setRoleDraft(null)}/>:<RoleDialog value={roleDraft} menuGroups={permissions.data?.menuGroups??[]} groups={permissions.data?.groups??[]} busy={saveRole.isPending} close={()=>setRoleDraft(null)} save={v=>saveRole.mutate(v)}/>)}

    <ConfirmDialog
      open={Boolean(staffTarget)}
      title={staffTarget?.active?"Desactivar integrante":"Activar integrante"}
      subject={staffTarget?{label:"Integrante",name:staffTarget.fullName}:undefined}
      description={staffTarget?.active?(staffTarget.hasAccess?"El integrante perderá acceso a FudIA, pero se conservará su historial.":"El colaborador quedará inactivo en Asistencias, conservando sus jornadas y pagos anteriores."):statusConfirmBlocked?capacity.reason||"Comprobando el límite de accesos…":staffTarget?.hasAccess?"El integrante recuperará el acceso asignado.":"El colaborador volverá a estar activo para programar turnos."}
      tone={staffTarget?.active?"danger":"success"}
      confirmLabel={staffTarget?.active?"Desactivar":"Activar"}
      pending={staffStatus.isPending}
      confirmDisabled={statusConfirmBlocked}
      onCancel={()=>setStaffTarget(null)}
      onConfirm={()=>staffTarget&&!statusConfirmBlocked&&staffStatus.mutate(staffTarget)}
    />
    <ConfirmDialog open={Boolean(roleTarget)} title={roleTarget?.active?"Desactivar rol":"Activar rol"} subject={roleTarget?{label:"Rol",name:roleTarget.name}:undefined} description="El cambio afecta las nuevas validaciones de acceso de sus usuarios." tone={roleTarget?.active?"danger":"success"} confirmLabel={roleTarget?.active?"Desactivar":"Activar"} pending={roleStatus.isPending} onCancel={()=>setRoleTarget(null)} onConfirm={()=>roleTarget&&roleStatus.mutate(roleTarget)}/>
  </>;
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
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal role-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="role-detail-title"><ModalHeader title={role.name} titleId="role-detail-title" onClose={close} closeLabel="Cerrar"/><div className="role-detail-body"><div className="role-detail-intro"><div><b>Alcance del rol</b><p>{role.description||"Sin descripción registrada."}</p></div><Status active={role.active}>{role.active?"Activo":"Inactivo"}</Status></div><div className="role-detail-summary"><article><span><Icon name="grid" size={18}/></span><div><small>Opciones del menú</small><b>{allMenus?"Todas":role.menuAccess.length}</b></div></article><article><span><Icon name="lock" size={18}/></span><div><small>Permisos de acción</small><b>{fullAccess?"Todos":role.permissions.length}</b></div></article><article><span><Icon name="users" size={18}/></span><div><small>Usuarios</small><b>{role.userCount}</b></div></article></div>{fullAccess&&allMenus&&<section className="full-access"><span><Icon name="check"/></span><div><b>Acceso total al sistema</b><p>Puede ingresar a todas las opciones y realizar todas las acciones habilitadas para la empresa.</p></div></section>}<div className="permission-preview-heading"><div><small>Accesos al sistema</small><h3>Opciones del menú</h3></div><span>{allMenus?"Todas las opciones":`${role.menuAccess.length} habilitadas`}</span></div><div className="permission-preview">{visibleMenus.map(group=><section key={group.group}><header><h3>{group.group}</h3><b>{group.items.length}</b></header><div>{group.items.map(access=><span key={access.value}><i><Icon name="check" size={14}/></i>{access.label}</span>)}</div></section>)}</div><div className="permission-preview-heading"><div><small>Permisos de acción</small><h3>Operaciones permitidas</h3></div><span>{fullAccess?"Todos los permisos":`${role.permissions.length} habilitados`}</span></div><div className="permission-preview-actions"><RoleActionTree sections={permissionSections(visibleGroups,menuGroups,catalog.data?.screenActions)} selected={role.permissions.includes("*")?groups.flatMap(group=>group.items.map(item=>item.value)):role.permissions} readOnly/></div></div></Dialog></div>;
}

function UserScopeError({title,message,retry,close}:{title:string;message:string;retry:()=>void;close:()=>void}){
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal access-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="user-scope-error-title"><ModalHeader title={title} titleId="user-scope-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="No pudimos cargar los locales que administras" text={message} onRetry={retry}/></Dialog></div>;
}

type StaffDialogProps={
  value:StaffDraft;
  active?:boolean;
  roles:Role[];
  locations:Location[];
  allLocations:Location[];
  scope:AccessScope["locations"];
  attendanceEnabled:boolean;
  canManageUsers:boolean;
  canManageAttendance:boolean;
  accessBlocked:boolean;
  accessBlockedReason?:string;
  today:string;
  modes:StaffCatalogOption[];
  weekdays:StaffCatalogOption[];
  documentTypes:StaffCatalogOption[];
  busy:boolean;
  close:()=>void;
  save:(v:StaffDraft)=>void;
};

function StaffDialog({value:initial,active,roles,locations,allLocations,scope,attendanceEnabled,canManageUsers,canManageAttendance,accessBlocked,accessBlockedReason,today,modes,weekdays,documentTypes,busy,close,save}:StaffDialogProps){
  const editing=Boolean(initial.id);
  const existingUser=Boolean(initial.userId);
  const existingEmployee=Boolean(initial.employeeId);
  const settings=useSettings();
  const{register,control,setValue,getValues,clearErrors,handleSubmit,formState:{errors,isDirty,isSubmitted}}=useForm<StaffDraft>({defaultValues:initial,resolver:staffResolver,mode:"onSubmit",reValidateMode:"onChange"});
  const assignments=useFieldArray({control,name:"assignments"});
  const rows=useWatch({control,name:"assignments"});
  const passwordValue=useWatch({control,name:"password"})??"";
  const sendActivationEmail=useWatch({control,name:"sendActivationEmail"});
  const hasAccess=useWatch({control,name:"hasAccess"});
  const hasEmployment=useWatch({control,name:"hasEmployment"});
  const employmentMode=useWatch({control,name:"employment.mode"});
  const documentType=useWatch({control,name:"employment.documentType"})??"";
  const documentMaxLength=documentType==="DNI"?8:documentType==="CE"?12:documentType==="PASAPORTE"?20:25;
  const documentPlaceholder=documentType==="DNI"?"Ej. 45891234":documentType==="CE"?"Ej. 001234567":documentType==="PASAPORTE"?"Ej. AB123456":"Número de documento";
  const[showPassword,setShowPassword]=useState(false);
  const[showPasswordSection,setShowPasswordSection]=useState(false);
  const[showTermsHistory,setShowTermsHistory]=useState(false);
  const[confirmDiscard,setConfirmDiscard]=useState(false);
  const[jobTitleManual,setJobTitleManual]=useState(Boolean(existingEmployee));
  const[locationManual,setLocationManual]=useState(Boolean(existingEmployee));

  // Roles que se pueden asignar en el local elegido: nunca más permisos que los propios.
  const rolesFor=(locationId:string)=>{const allowed=scope.find(l=>l.id===locationId)?.assignableRoleIds;return allowed?roles.filter(r=>allowed.includes(r.id)):[]};
  const hasErrors=Object.keys(errors).length>0;
  const removable=assignments.fields.length>1;
  const usedPairs=new Set((rows??[]).map(row=>`${row.roleId}@${row.locationId}`));
  const nextAvailablePair=(()=>{
    for(const loc of locations){
      for(const role of rolesFor(loc.id)){
        if(!usedPairs.has(`${role.id}@${loc.id}`))return {roleId:role.id,locationId:loc.id};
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
  function syncJobTitleFromRole(roleId:string){
    if(jobTitleManual)return;
    const role=roles.find(r=>r.id===roleId);
    if(role&&role.systemKey!=="administrator"){
      setValue("employment.jobTitle",role.name,{shouldDirty:false});
    }
  }
  function handleLocationChange(index:number,nextLocationId:string){
    const allowed=rolesFor(nextLocationId);
    const currentRoleId=rows?.[index]?.roleId??"";
    let nextRoleId=currentRoleId;
    if(currentRoleId&&!allowed.some(role=>role.id===currentRoleId)){
      nextRoleId=allowed[0]?.id??"";
      setValue(`assignments.${index}.roleId`,nextRoleId,{shouldDirty:true,shouldValidate:isSubmitted});
    }
    if(index===0){
      if(!locationManual&&nextLocationId){
        setValue("employment.locationId",nextLocationId,{shouldDirty:false});
      }
      if(nextRoleId)syncJobTitleFromRole(nextRoleId);
    }
  }
  function handleRoleChange(index:number,nextRoleId:string){
    if(index===0&&nextRoleId){
      syncJobTitleFromRole(nextRoleId);
    }
  }
  function toggleAccess(checked:boolean){
    if(checked&&accessBlocked)return;
    setValue("hasAccess",checked,{shouldDirty:true});
    if(!checked&&attendanceEnabled&&canManageAttendance){
      setValue("hasEmployment",true,{shouldDirty:true});
      if(!jobTitleManual){
        setValue("employment.jobTitle","",{shouldDirty:false});
      }
    }
    if(checked&&!rows?.length){
      const first=scope[0];
      assignments.append({roleId:first?.assignableRoleIds[0]??"",locationId:first?.id??""});
    }
    clearErrors(["email","password","assignments","hasAccess"]);
  }
  function toggleEmployment(checked:boolean){
    if(!checked&&!hasAccess)return;
    setValue("hasEmployment",checked,{shouldDirty:true});
    if(checked){
      const currentJob=getValues("employment.jobTitle");
      if(!currentJob&&rows?.[0]?.roleId){
        syncJobTitleFromRole(rows[0].roleId);
      }
      const currentLoc=getValues("employment.locationId");
      if(!currentLoc&&rows?.[0]?.locationId){
        setValue("employment.locationId",rows[0].locationId,{shouldDirty:false});
      }
    }
    clearErrors(["employment","hasAccess"]);
  }

  const submit=handleSubmit(
    values=>save(values),
    invalid=>{if(existingUser&&invalid.password)setShowPasswordSection(true)},
  );

  const showAccessToggle=attendanceEnabled&&canManageAttendance&&canManageUsers&&!existingUser;
  const showEmploymentSection=attendanceEnabled&&(canManageAttendance||existingEmployee);
  const showEmploymentToggle=canManageAttendance&&hasAccess&&!existingEmployee;

  const passwordControl=<span className="ds-input-shell has-leading-icon access-password-shell">
    <Icon name="lock" size={16}/>
    <input className="ds-input" type={showPassword?"text":"password"} autoComplete="new-password" placeholder={existingUser?"Ingresa la nueva contraseña":"Ingresa una contraseña"} aria-invalid={Boolean(errors.password)||undefined} {...register("password")}/>
    <button type="button" className="access-password-toggle" aria-label={showPassword?"Ocultar contraseña":"Mostrar contraseña"} aria-pressed={showPassword} disabled={busy} onClick={()=>setShowPassword(visible=>!visible)}>
      <Icon name={showPassword?"eyeOff":"eye"} size={16}/>
    </button>
  </span>;

  const newAccountAccess=<>
    <label className="switch-row span-2">
      <input type="checkbox" {...register("sendActivationEmail")}/>
      <span aria-hidden="true"/>
      <b>Enviar enlace de activación<small>La persona define su contraseña desde el correo.</small></b>
    </label>
    {!sendActivationEmail&&<FormField label="Contraseña temporal" help="Mínimo 8 caracteres." error={errors.password?.message}>
      {passwordControl}
    </FormField>}
  </>;

  return <><div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal access-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="user-dialog-title" aria-busy={busy||undefined}>
    <ModalHeader title={editing?"Editar integrante":"Nuevo integrante"} titleId="user-dialog-title" onClose={requestClose} busy={busy} closeLabel="Cerrar"/>
    <ModalForm onSubmit={submit} noValidate inert={busy}>
      <ModalBody className="access-modal-body">
        <div className="form-sections-flow access-form-flow">
          <FormSection icon="user" tone="primary" appearance="vivid" title={attendanceEnabled?"Datos del integrante":"Datos de acceso"} bare>
            <div className="form-grid access-form-grid">
              <FormField className={!attendanceEnabled&&existingUser?"":"span-2"} label="Nombre completo" error={errors.fullName?.message}>
                <Input icon="user" maxLength={180} placeholder="Ej. Ana Morales" {...register("fullName")}/>
              </FormField>
              {!attendanceEnabled&&<>
                <FormField label="Correo electrónico" help={existingUser?undefined:"Será su usuario de acceso."} error={errors.email?.message}>
                  <Input icon="mail" type="email" inputMode="email" autoComplete="off" placeholder="ana@restaurante.pe" {...register("email")}/>
                </FormField>
                {!existingUser&&newAccountAccess}
              </>}
            </div>
            {!attendanceEnabled&&existingUser&&<FormDisclosure className="access-password-disclosure" title="Cambiar contraseña" summary={<span className={`access-summary-pill${passwordValue?" is-primary":""}`}>{passwordValue?"Se actualizará":"Opcional"}</span>} open={showPasswordSection} onToggle={()=>setShowPasswordSection(open=>!open)}>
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

          {attendanceEnabled&&(canManageUsers||existingUser)&&<section className="form-section is-vivid access-assignments-section">
            <div className="access-section-head">
              <h3 className="form-section-title"><IconTile name="key" tone="brand" appearance="vivid" size="sm"/>Acceso a FudIA</h3>
            </div>
            {showAccessToggle&&<label className="switch-row staff-switch-row">
              <input type="checkbox" checked={hasAccess} disabled={busy||(!hasAccess&&accessBlocked)} onChange={e=>toggleAccess(e.target.checked)}/>
              <span/>
              <b>Permitir acceso a FudIA<small>Crea cuenta para ingresar al sistema y marcar asistencia. Cuenta en el límite del plan.</small></b>
            </label>}
            {showAccessToggle&&!hasAccess&&accessBlocked&&accessBlockedReason&&<InlineNotice tone="warning">{accessBlockedReason} Puedes registrarlo solo para Asistencias sin consumir un acceso.</InlineNotice>}
            {hasAccess&&!canManageUsers&&<InlineNotice tone="info">Cuenta vinculada ({initial.email}). Solo un administrador de personal puede editar sus credenciales o roles.</InlineNotice>}
            {hasAccess&&canManageUsers&&<>
              <div className="form-grid access-form-grid">
                <FormField className={existingUser?"span-2":""} label="Correo electrónico" help={existingUser?undefined:"Será su usuario de acceso."} error={errors.email?.message}>
                  <Input icon="mail" type="email" inputMode="email" autoComplete="off" placeholder="ana@restaurante.pe" {...register("email")}/>
                </FormField>
                {!existingUser&&newAccountAccess}
              </div>
              {existingUser&&<FormDisclosure className="access-password-disclosure" title="Cambiar contraseña" summary={<span className={`access-summary-pill${passwordValue?" is-primary":""}`}>{passwordValue?"Se actualizará":"Opcional"}</span>} open={showPasswordSection} onToggle={()=>setShowPasswordSection(open=>!open)}>
                <div className="access-password-panel">
                  <FormField label="Nueva contraseña" help="Mínimo 8 caracteres. El usuario ingresará con esta clave." error={errors.password?.message}>
                    {passwordControl}
                  </FormField>
                  {passwordValue&&<div className="access-password-actions">
                    <button type="button" className="access-password-clear" disabled={busy} onClick={clearPassword}>Mantener contraseña actual</button>
                  </div>}
                </div>
              </FormDisclosure>}
              <div className="staff-subgroup">
                <div className="staff-subgroup-head">
                  <h4 className="staff-subgroup-title">Roles por local</h4>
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
                    const roleField=register(`assignments.${i}.roleId`,{onChange:event=>handleRoleChange(i,event.target.value)});
                    const locationField=register(`assignments.${i}.locationId`,{onChange:event=>handleLocationChange(i,event.target.value)});
                    return <div className="assignment-item" key={field.id}>
                      <div className={`assignment-row${removable?" is-removable":""}`}>
                        <FormField label="Rol" error={errors.assignments?.[i]?.roleId?.message}>
                          <Select {...roleField}>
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
              </div>
            </>}
          </section>}

          {!attendanceEnabled&&<section className="form-section is-vivid access-assignments-section">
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
          </section>}

          {showEmploymentSection&&<FormSection icon="calendar" tone="primary" appearance="vivid" title="Condiciones laborales" bare>
            {showEmploymentToggle&&<label className="switch-row staff-switch-row">
              <input type="checkbox" checked={hasEmployment} disabled={busy} onChange={e=>toggleEmployment(e.target.checked)}/>
              <span/>
              <b>Incluir en Asistencias y planilla<small>Permite programar horarios, registrar marcaciones y calcular remuneraciones.</small></b>
            </label>}
            {hasEmployment&&!canManageAttendance&&<InlineNotice tone="info">Solo lectura. Necesitas el permiso de gestionar asistencias para modificar las condiciones laborales.</InlineNotice>}
            {hasEmployment&&canManageAttendance&&<>
              <div className="form-grid access-form-grid">
                <FormField label="Tipo de documento" icon={false} error={errors.employment?.documentType?.message}>
                  <Select {...register("employment.documentType",{onChange:()=>clearErrors("employment.document")})}>
                    {documentTypes.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </FormField>
                <FormField label="Número de documento" error={errors.employment?.document?.message}>
                  <Input icon="badge" maxLength={documentMaxLength} inputMode={documentType==="DNI"?"numeric":undefined} placeholder={documentPlaceholder} {...register("employment.document")}/>
                </FormField>
                <FormField label="Cargo laboral" help="No concede permisos de seguridad." error={errors.employment?.jobTitle?.message}>
                  <Input icon="userCheck" maxLength={100} placeholder="Ej. Mozo, Cocinero" {...register("employment.jobTitle",{onChange:()=>setJobTitleManual(true)})}/>
                </FormField>
                <FormField label="Local principal" error={errors.employment?.locationId?.message}>
                  <Select {...register("employment.locationId",{onChange:()=>setLocationManual(true)})}>
                    <option value="">Seleccionar</option>
                    {allLocations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
                  </Select>
                </FormField>
                <FormField className="span-2" label="Contacto" optional error={errors.employment?.contact?.message}>
                  <Input icon="phone" maxLength={180} placeholder="Celular o correo alterno" {...register("employment.contact")}/>
                </FormField>
              </div>

              <div className="staff-subgroup">
                <h4 className="staff-subgroup-title">Remuneración y vigencia</h4>
                <div className="form-grid access-form-grid">
                  <FormField label="Modalidad" error={errors.employment?.mode?.message}>
                    <Select {...register("employment.mode")}>
                      <option value="">Seleccionar</option>
                      {modes.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </FormField>
                  <FormField label="Importe o tarifa" error={errors.employment?.rate?.message}>
                    <MoneyInput symbol={settings.currencySymbol} {...register("employment.rate")}/>
                  </FormField>
                  <FormField className="span-2" label="Vigente desde" help={existingEmployee?"Al cambiar modalidad o tarifa se conserva el historial anterior.":undefined} error={errors.employment?.effectiveFrom?.message}>
                    <Input type="date" min={existingEmployee?today:undefined} {...register("employment.effectiveFrom")}/>
                  </FormField>
                  {employmentMode==="daily"&&weekdays.map(o=><FormField key={o.value} label={`Tarifa ${o.label.toLowerCase()}`} optional help="Vacío usa la tarifa diaria general." error={errors.employment?.weekdayRates?.[o.value]?.message}>
                    <MoneyInput symbol={settings.currencySymbol} {...register(`employment.weekdayRates.${o.value}`)}/>
                  </FormField>)}
                </div>
              </div>

              {existingEmployee&&<label className="switch-row staff-switch-row">
                <input type="checkbox" {...register("employment.active")}/>
                <span/>
                <b>Colaborador activo en Asistencias<small>Inactivar conserva jornadas y pagos anteriores sin permitir nuevos turnos.</small></b>
              </label>}

              {initial.previousTerms&&initial.previousTerms.length>0&&<FormDisclosure className="staff-terms-disclosure" title="Condiciones anteriores" summary={<span className="access-summary-pill">{initial.previousTerms.length} {initial.previousTerms.length===1?"versión":"versiones"}</span>} open={showTermsHistory} onToggle={()=>setShowTermsHistory(open=>!open)}>
                <ul className="staff-terms-list">
                  {initial.previousTerms.map(t=><li key={t.effectiveFrom}><span><b>{t.jobTitle}</b> · desde {t.effectiveFrom}</span><span>{modes.find(o=>o.value===t.mode)?.label??t.mode} · {settings.currencySymbol} {(t.rate/100).toFixed(2)} · {t.active?"Activo":"Inactivo"}</span></li>)}
                </ul>
              </FormDisclosure>}
            </>}
          </FormSection>}

          {errors.hasAccess?.message&&<InlineNotice tone="danger">{errors.hasAccess.message}</InlineNotice>}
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
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal role-editor-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="role-editor-title"><ModalHeader title={editorTitle} titleId="role-editor-title" onClose={close} busy={busy} closeLabel="Cerrar"/><form onSubmit={handleSubmit(fields=>save({...v,permissions,name:predefined?initial.name:fields.name,description:predefined?initial.description:fields.description}))} noValidate><div className="role-editor-body">{predefined?<section className="role-editor-identity" aria-label="Rol predeterminado"><p>{initial.description||"Sin descripción registrada."}</p><Status tone="gray" icon="lock">Protegido</Status></section>:<section className="role-editor-information"><div className="form-grid"><FormField label="Nombre del rol" error={errors.name?.message}><Input maxLength={100} {...register("name")} placeholder="Ej. Encargado de delivery"/></FormField><FormField label="Descripción" error={errors.description?.message}><Textarea rows={2} maxLength={240} {...register("description")} placeholder="Responsabilidades principales del rol"/></FormField></div></section>}<section className="role-editor-perms-panel"><div className="re-perm-tabs"><Tabs label="Tipo de permiso" value={permTab} onChange={tab=>{setPermTab(tab);setSearch("")}} items={[{value:"menu",label:"Menú",icon:"layout",count:v.menuAccess.length},{value:"actions",label:"Acciones",icon:"circleCheck",count:permissions.length}]}/><Select className="re-perm-show" aria-label="Mostrar permisos" value={show} onChange={e=>setShow(e.target.value as typeof show)}><option value="all">Todos</option><option value="assigned">Asignados</option><option value="unassigned">Sin asignar</option></Select><div className="re-perm-search"><SearchField value={search} onChange={e=>{setSearch(e.target.value);setOpenGroups({})}} placeholder={permTab==="menu"?"Buscar opción…":"Buscar permiso…"}/>{search&&<IconButton icon="close" label="Limpiar búsqueda" onClick={()=>setSearch("")}/>}</div></div><div className="re-perm-accordion">{permTab==="actions"&&<p className="re-shared-note">Las acciones compartidas se actualizan en todos los módulos donde aparecen.</p>}{(permTab==="menu"?activeGroups.length===0:visibleActions.length===0)&&<EmptyState icon={q?"search":"circleCheck"} title={q?"Sin coincidencias":"Nada que mostrar"} text={emptyText}/>}{permTab==="actions"?<RoleActionTree sections={actionSections} selected={selected} required={required} search={search} show={show} openGroups={openGroups} onOpen={toggleOpen} onToggle={toggle} onToggleModule={toggleActionModule}/>:activeGroups.map(({group,items})=>{const key=`${permTab}-${group.group}`;const isOpen=openGroups[key]!==false;const sel=group.items.filter(i=>selected.includes(i.value)).length;const complete=sel===group.items.length;return <section key={key} className={`re-acc-group re-menu-group${isOpen?" open":""}`} data-tone={permissionSectionTone(group.group)} aria-label={group.group}><div className="re-acc-header"><button type="button" className="re-acc-heading" aria-expanded={isOpen} onClick={()=>toggleOpen(key)}><span className="re-acc-chevron"><Icon name="chevron" size={14}/></span><span className="re-acc-name">{group.group}</span><span className={`re-acc-count${sel?" has-selection":""}`}><b>{sel}</b> de {group.items.length}</span></button><button type="button" className={`re-acc-toggle${complete?" remove":""}`} aria-label={`${complete?"Quitar":"Marcar"} todos en ${group.group}`} onClick={e=>{e.stopPropagation();toggleAccessGroup(group)}}>{complete?"Quitar":"Todos"}</button></div>{isOpen&&<div className="re-acc-items">{items.map(item=>{const checked=selected.includes(item.value);return <label key={item.value} className={`re-acc-item${checked?" checked":""}`}><input type="checkbox" checked={checked} onChange={()=>toggleAccess(item.value)}/><i><Icon name="check" size={14}/></i><span className="re-acc-item-copy">{item.label}</span></label>})}</div>}</section>})}</div></section></div><ModalFooter className="re-form-footer"><Button kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy||!v.name.trim()||!v.description.trim()||!v.menuAccess.length||!permissions.length} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></form></Dialog></div>;
}
