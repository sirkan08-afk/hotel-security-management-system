import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const EMPLOYEE_CODE_RE=/^[A-Z0-9_-]{2,30}$/;
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEGACY_CONTRACTOR_EMAILS:Record<string,string>={ADMIN001:"admin001@contractor.local",SEC001:"sec001@contractor.local",SEC002:"sec002@contractor.local",SEC003:"sec003@contractor.local"};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(!req.headers.get("content-type")?.toLowerCase().includes("application/json"))return reply({error:"Content-Type must be application/json"},415);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)return reply({error:"Server configuration error"},500);
  const authHeader=req.headers.get("Authorization");if(!authHeader)return reply({error:"Unauthorized"},401);
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError}=await caller.auth.getUser();
  if(authError||!authData.user)return reply({error:"Unauthorized"},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:actor,error:actorError}=await admin.from("patrol_profiles").select("id,role,active").eq("id",authData.user.id).single();
  if(actorError||!actor||actor.role!=="admin"||actor.active!==true)return reply({error:"คุณไม่มีสิทธิ์จัดการบัญชีผู้ใช้งาน"},403);
  let body:Record<string,unknown>;try{body=await req.json()}catch{return reply({error:"Invalid JSON body"},400)}
  const action=String(body.action||"");
  const contractorUrl=Deno.env.get("CONTRACTOR_SUPABASE_URL")||"https://aclsqitjruccxkzjtxbl.supabase.co";
  const contractorKey=Deno.env.get("CONTRACTOR_SUPABASE_SERVICE_ROLE_KEY");
  const contractor=contractorKey?createClient(contractorUrl,contractorKey,{auth:{persistSession:false,autoRefreshToken:false}}):null;
  if(action==="list"){
   const [p,r]=await Promise.all([
    admin.from("patrol_profiles").select("id,employee_code,full_name,role,active").order("employee_code",{ascending:true}),
    admin.from("employee_code_registry").select("employee_code,state,deleted_at")
   ]);
   if(p.error)throw p.error;if(r.error)throw r.error;
   const registry=new Map((r.data||[]).map((x:any)=>[x.employee_code,x]));
   const authUsers=await listUsers(admin);
   const byId=new Map(authUsers.map((u:any)=>[u.id,u]));
   const contractorEmails=contractor?new Set((await listUsers(contractor)).map((u:any)=>String(u.email||"").toLowerCase())):null;
   return reply({users:(p.data||[]).map((x:any)=>{
    const u:any=byId.get(x.id),email=String(u?.email||""),reg:any=registry.get(x.employee_code);
    const contractorEmail=LEGACY_CONTRACTOR_EMAILS[String(x.employee_code).toUpperCase()]||String(x.employee_code).toLowerCase()+"@contractor.com";
    const contractorLinked=contractorEmails?contractorEmails.has(contractorEmail.toLowerCase()):null;
    return {id:x.id,employee_code:x.employee_code,full_name:x.full_name,role:x.role,active:x.active&&reg?.state!=="deleted",state:reg?.state|| (x.active?"active":"disabled"),deleted_at:reg?.deleted_at||null,email,username:x.employee_code,contractor_linked:contractorLinked};
   })});
  }
  if(action==="create"){
   if(!contractor)return reply({error:"ยังไม่ได้ตั้งค่า Contractor service-role secret ใน Supabase จึงยังสร้างบัญชีคู่ไม่ได้"},503);
   const fullName=clean(body.full_name,120),employeeCode=clean(body.employee_code,30).toUpperCase(),password=String(body.password||""),role=parseRole(body.role);
   if(!fullName||!EMPLOYEE_CODE_RE.test(employeeCode)||!role)return reply({error:"กรุณาตรวจสอบชื่อ รหัสพนักงาน และ Role"},400);
   if(password.length<10)return reply({error:"Password ต้องมีอย่างน้อย 10 ตัวอักษร"},400);
   const portalEmail=employeeCode.toLowerCase()+"@patrol.com",contractorEmail=employeeCode.toLowerCase()+"@contractor.com";
   const {data:reserved,error:reserveError}=await admin.from("employee_code_registry").insert({employee_code:employeeCode,state:"active"}).select("employee_code").single();
   if(reserveError)return reply({error:reserveError.code==="23505"?"รหัสพนักงานนี้เคยถูกใช้แล้ว ไม่สามารถนำกลับมาใช้ซ้ำได้":friendlyError(reserveError)},409);
   let contractorId:string|null=null,portalId:string|null=null;
   try{
    const existingC=await findUserByEmail(contractor,contractorEmail);
    if(existingC)return replyAndRelease(admin,employeeCode,"พบ Contractor Auth ของรหัสนี้อยู่ก่อนแล้ว กรุณาตรวจสอบบัญชีเดิมก่อน ไม่สร้างบัญชีซ้ำ",409);
    const c=await contractor.auth.admin.createUser({email:contractorEmail,password,email_confirm:true,user_metadata:{full_name:fullName,employee_code:employeeCode,username:employeeCode}});
    if(c.error)throw c.error;contractorId=c.data.user.id;
    const p=await admin.auth.admin.createUser({email:portalEmail,password,email_confirm:true,user_metadata:{full_name:fullName,employee_code:employeeCode,username:employeeCode}});
    if(p.error)throw p.error;portalId=p.data.user.id;
    const profile=await admin.from("patrol_profiles").insert({id:portalId,employee_code:employeeCode,full_name:fullName,role,active:true});
    if(profile.error)throw profile.error;
    const appRole=await admin.from("user_roles").upsert({user_id:portalId,role:role==="admin"?"ADMIN":"SECURITY"});
    if(appRole.error)throw appRole.error;
    return reply({success:true,user_id:portalId,accounts:{portal:portalEmail,contractor:contractorEmail}});
   }catch(e){
    if(portalId){await admin.from("user_roles").delete().eq("user_id",portalId);await admin.from("patrol_profiles").delete().eq("id",portalId);await admin.auth.admin.deleteUser(portalId);}
    if(contractorId)await contractor.auth.admin.deleteUser(contractorId);
    await admin.from("employee_code_registry").delete().eq("employee_code",employeeCode);
    throw e;
   }
  }
  if(!["update","update_password","set_active","delete"].includes(action))return reply({error:"Unknown action"},400);
  const userId=String(body.user_id||"");if(!UUID_RE.test(userId))return reply({error:"Invalid user_id"},400);
  const {data:target,error:targetError}=await admin.from("patrol_profiles").select("id,employee_code,role,active,full_name").eq("id",userId).single();
  if(targetError||!target)return reply({error:"ไม่พบบัญชีผู้ใช้งาน"},404);
  const {data:registry,error:registryError}=await admin.from("employee_code_registry").select("state").eq("employee_code",target.employee_code).single();
  if(registryError||!registry)return reply({error:"ไม่พบประวัติการจองรหัสพนักงาน"},409);
  if(registry.state==="deleted")return reply({error:"บัญชีนี้ถูกลบแล้วและไม่สามารถนำกลับมาใช้งานได้"},409);
  const {data:portalUser,error:portalGetError}=await admin.auth.admin.getUserById(userId);
  if(portalGetError||!portalUser.user)return reply({error:"ไม่พบบัญชี Portal Auth ที่เชื่อมโยง"},404);
  const contractorEmail=LEGACY_CONTRACTOR_EMAILS[target.employee_code.toUpperCase()]||target.employee_code.toLowerCase()+"@contractor.com";
  if(!contractor)return reply({error:"ยังไม่ได้ตั้งค่า Contractor service-role secret จึงไม่สามารถดำเนินการทั้งสองระบบได้"},503);
  const contractorUser=await findUserByEmail(contractor,contractorEmail);
  if(!contractorUser)return reply({error:"ไม่พบบัญชี Contractor ที่เชื่อมโยงกับรหัสนี้ จึงยกเลิกการเปลี่ยนแปลงเพื่อป้องกันสถานะสองระบบไม่ตรงกัน"},409);
  if(action==="update"){
   const fullName=clean(body.full_name,120),role=parseRole(body.role);
   if(!fullName||!role)return reply({error:"กรุณาตรวจสอบชื่อและ Role"},400);
   if(target.id===actor.id&&role!=="admin")return reply({error:"ไม่สามารถลดสิทธิ์ Admin ของบัญชีที่กำลังใช้งานได้"},400);
   if(target.role==="admin"&&role!=="admin"&&target.active){const {count,error}=await admin.from("patrol_profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);if(error)throw error;if((count||0)<=1)return reply({error:"ต้องมี Admin ที่ใช้งานได้อย่างน้อย 1 บัญชี"},400)}
   const cMeta=await contractor.auth.admin.updateUserById(contractorUser.id,{user_metadata:{...(contractorUser.user_metadata||{}),full_name:fullName,employee_code:target.employee_code,username:target.employee_code}});
   if(cMeta.error)return reply({error:"อัปเดตข้อมูล Contractor ไม่สำเร็จ: "+friendlyError(cMeta.error)},400);
   const pMeta=await admin.auth.admin.updateUserById(userId,{user_metadata:{...(portalUser.user.user_metadata||{}),full_name:fullName,employee_code:target.employee_code,username:target.employee_code}});
   if(pMeta.error){await contractor.auth.admin.updateUserById(contractorUser.id,{user_metadata:contractorUser.user_metadata||{}});return reply({error:"อัปเดต Contractor แล้ว แต่ Portal ไม่สำเร็จ กรุณาตรวจสอบ: "+friendlyError(pMeta.error)},500)}
   const profile=await admin.from("patrol_profiles").update({full_name:fullName,role}).eq("id",userId);
   if(profile.error)return reply({error:"อัปเดต Auth ทั้งสองระบบแล้ว แต่ Profile ไม่สำเร็จ: "+friendlyError(profile.error)},500);
   const roleUpdate=await admin.from("user_roles").upsert({user_id:userId,role:role==="admin"?"ADMIN":"SECURITY"});
   if(roleUpdate.error)return reply({error:"อัปเดตชื่อและ Profile แล้ว แต่ Role ไม่สำเร็จ: "+friendlyError(roleUpdate.error)},500);
   return reply({success:true});
  }
  if(action==="update_password"){
   const password=String(body.password||"");if(password.length<10)return reply({error:"Password ต้องมีอย่างน้อย 10 ตัวอักษร"},400);
   const c=await contractor.auth.admin.updateUserById(contractorUser.id,{password});
   if(c.error)return reply({error:"เปลี่ยน Password Contractor ไม่สำเร็จ: "+friendlyError(c.error)},400);
   const p=await admin.auth.admin.updateUserById(userId,{password});
   if(p.error)return reply({error:"เปลี่ยน Password Contractor แล้ว แต่ Portal ไม่สำเร็จ กรุณาตั้งรหัสผ่านซ้ำอีกครั้ง: "+friendlyError(p.error)},500);
   return reply({success:true});
  }
  if(userId===actor.id)return reply({error:"ไม่สามารถปิดหรือลบบัญชีที่กำลังใช้งานอยู่ได้"},400);
  if(target.role==="admin"&&target.active){const {count,error}=await admin.from("patrol_profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);if(error)throw error;if((count||0)<=1)return reply({error:"ไม่สามารถปิดหรือลบ Admin คนสุดท้ายได้"},400)}
  if(action==="delete"){
   const c=await contractor.auth.admin.updateUserById(contractorUser.id,{ban_duration:"876000h"});
   if(c.error)return reply({error:"ปิด Contractor ไม่สำเร็จ: "+friendlyError(c.error)},400);
   const p=await admin.auth.admin.updateUserById(userId,{ban_duration:"876000h"});
   if(p.error){await contractor.auth.admin.updateUserById(contractorUser.id,{ban_duration:"none"});return reply({error:"ปิด Contractor แล้ว แต่ Portal ไม่สำเร็จ ระบบพยายามคืนสถานะ Contractor แล้ว กรุณาตรวจสอบ"},500)}
   const prof=await admin.from("patrol_profiles").update({active:false}).eq("id",userId);
   if(prof.error)return reply({error:"ปิด Auth ทั้งสองระบบแล้ว แต่ปรับ Profile ไม่สำเร็จ: "+friendlyError(prof.error)},500);
   const reg=await admin.from("employee_code_registry").update({state:"deleted",deleted_at:new Date().toISOString()}).eq("employee_code",target.employee_code);
   if(reg.error)return reply({error:"บัญชีถูกปิดทั้งสองระบบแล้ว แต่บันทึกสถานะลบไม่สำเร็จ: "+friendlyError(reg.error)},500);
   return reply({success:true,deleted:true,employee_code:target.employee_code});
  }
  if(typeof body.active!=="boolean")return reply({error:"Invalid active status"},400);
  const active=body.active;
  if(!active&&target.role==="admin"&&target.active){const {count,error}=await admin.from("patrol_profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);if(error)throw error;if((count||0)<=1)return reply({error:"ไม่สามารถระงับ Admin คนสุดท้ายได้"},400)}
  const c=await contractor.auth.admin.updateUserById(contractorUser.id,{ban_duration:active?"none":"876000h"});
  if(c.error)return reply({error:"ปรับสถานะ Contractor ไม่สำเร็จ: "+friendlyError(c.error)},400);
  const p=await admin.auth.admin.updateUserById(userId,{ban_duration:active?"none":"876000h"});
  if(p.error){await contractor.auth.admin.updateUserById(contractorUser.id,{ban_duration:active?"876000h":"none"});return reply({error:"ปรับสถานะ Contractor แล้ว แต่ Portal ไม่สำเร็จ ระบบพยายามคืนสถานะ Contractor แล้ว กรุณาตรวจสอบ"},500)}
  const prof=await admin.from("patrol_profiles").update({active}).eq("id",userId);
  if(prof.error)return reply({error:"ปรับ Auth ทั้งสองระบบแล้ว แต่ Profile ไม่สำเร็จ: "+friendlyError(prof.error)},500);
  const reg=await admin.from("employee_code_registry").update({state:active?"active":"disabled"}).eq("employee_code",target.employee_code);
  if(reg.error)return reply({error:"ปรับบัญชีทั้งสองระบบแล้ว แต่ Registry ไม่สำเร็จ: "+friendlyError(reg.error)},500);
  return reply({success:true,active});
 }catch(error){console.error("portal-user-management:",error);return reply({error:friendlyError(error)},500)}
});
async function listUsers(client:any){const out:any[]=[];for(let page=1;page<=20;page++){const {data,error}=await client.auth.admin.listUsers({page,perPage:1000});if(error)throw error;out.push(...data.users);if(data.users.length<1000)break}return out}
async function findUserByEmail(client:any,email:string){return (await listUsers(client)).find((u:any)=>String(u.email||"").toLowerCase()===email.toLowerCase())||null}
async function replyAndRelease(admin:any,code:string,message:string,status:number){await admin.from("employee_code_registry").delete().eq("employee_code",code);return reply({error:message},status)}
function parseRole(v:unknown):"admin"|"guard"|null{return v==="admin"||v==="guard"?v:null}
function clean(v:unknown,max:number){return String(v??"").trim().slice(0,max)}
function friendlyError(error:any){const m=String(error?.message||"");if(/already registered|already exists|duplicate key|unique constraint/i.test(m))return "รหัสพนักงานนี้ถูกใช้งานแล้ว";if(/password/i.test(m)&&/weak|length|strength/i.test(m))return "Password ไม่ผ่านนโยบายความปลอดภัยของระบบ";return m||"เกิดข้อผิดพลาด กรุณาลองใหม่"}
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}})}
