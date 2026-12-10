import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const USERNAME_RE=/^[a-z0-9._-]{3,40}$/;
const EMAIL_RE=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPLOYEE_CODE_RE=/^[A-Z0-9_-]{2,30}$/;
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 if(!req.headers.get("content-type")?.toLowerCase().includes("application/json"))return reply({error:"Content-Type must be application/json"},415);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service){console.error("Missing Edge Function environment variable");return reply({error:"Server configuration error"},500)}
  const authHeader=req.headers.get("Authorization");if(!authHeader)return reply({error:"Unauthorized"},401);
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError}=await caller.auth.getUser();
  if(authError||!authData.user)return reply({error:"Unauthorized"},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:actor,error:actorError}=await admin.from("patrol_profiles").select("id,role,active").eq("id",authData.user.id).single();
  if(actorError||!actor||actor.role!=="admin"||actor.active!==true)return reply({error:"คุณไม่มีสิทธิ์จัดการบัญชีผู้ใช้งาน"},403);
  let body:Record<string,unknown>;try{body=await req.json()}catch{return reply({error:"Invalid JSON body"},400)}
  const action=String(body.action||"");
  if(action==="list"){
   const p=await admin.from("patrol_profiles").select("id,employee_code,full_name,role,active").order("employee_code",{ascending:true});
   if(p.error)throw p.error;
   const authUsers:any[]=[];
   for(let page=1;page<=20;page++){const {data,error}=await admin.auth.admin.listUsers({page,perPage:1000});if(error)throw error;authUsers.push(...data.users);if(data.users.length<1000)break}
   const byId=new Map(authUsers.map((u:any)=>[u.id,u]));
   return reply({users:(p.data||[]).map((x:any)=>{const u:any=byId.get(x.id),email=String(u?.email||"");return {id:x.id,employee_code:x.employee_code,full_name:x.full_name,role:x.role,active:x.active,email,username:String(u?.user_metadata?.username|| (email.includes("@")?email.split("@")[0]:""))}})});
  }
  if(action==="create"){
   const fullName=clean(body.full_name,120),username=clean(body.username,40).toLowerCase(),email=clean(body.email,254).toLowerCase(),employeeCode=clean(body.employee_code,30).toUpperCase(),password=String(body.password||""),role=parseRole(body.role);
   if(!fullName||!USERNAME_RE.test(username)||!EMAIL_RE.test(email)||!EMPLOYEE_CODE_RE.test(employeeCode)||!role)return reply({error:"กรุณาตรวจสอบชื่อ Username อีเมล รหัสพนักงาน และ Role"},400);
   if(password.length<10)return reply({error:"Password ต้องมีอย่างน้อย 10 ตัวอักษร"},400);
   const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:fullName,username}});
   if(error)return reply({error:friendlyError(error)},409);
   const profile=await admin.from("patrol_profiles").insert({id:data.user.id,employee_code:employeeCode,full_name:fullName,role,active:true});
   if(profile.error){await admin.auth.admin.deleteUser(data.user.id);return reply({error:friendlyError(profile.error)},profile.error.code==="23505"?409:400)}
   const appRole=await admin.from("user_roles").upsert({user_id:data.user.id,role:role==="admin"?"ADMIN":"SECURITY"});
   if(appRole.error){await admin.from("patrol_profiles").delete().eq("id",data.user.id);await admin.auth.admin.deleteUser(data.user.id);return reply({error:friendlyError(appRole.error)},400)}
   return reply({success:true,user_id:data.user.id});
  }
  if(!["update","update_password","set_active"].includes(action))return reply({error:"Unknown action"},400);
  const userId=String(body.user_id||"");if(!UUID_RE.test(userId))return reply({error:"Invalid user_id"},400);
  const {data:target,error:targetError}=await admin.from("patrol_profiles").select("id,role,active,full_name").eq("id",userId).single();
  if(targetError||!target)return reply({error:"ไม่พบบัญชีผู้ใช้งาน"},404);
  if(action==="update"){
   const fullName=clean(body.full_name,120),username=clean(body.username,40).toLowerCase(),requestedEmail=clean(body.email,254).toLowerCase(),role=parseRole(body.role);
   if(!fullName||!USERNAME_RE.test(username)||!role||(requestedEmail&&!EMAIL_RE.test(requestedEmail)))return reply({error:"กรุณาตรวจสอบชื่อ Username อีเมล และ Role"},400);
   if(target.id===actor.id&&role!=="admin")return reply({error:"ไม่สามารถลดสิทธิ์ Admin ของบัญชีที่กำลังใช้งานได้"},400);
   if(target.role==="admin"&&role!=="admin"&&target.active){const {count,error}=await admin.from("patrol_profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);if(error)throw error;if((count||0)<=1)return reply({error:"ต้องมี Admin ที่ใช้งานได้อย่างน้อย 1 บัญชี"},400)}
   const {data:authUser,error:getError}=await admin.auth.admin.getUserById(userId);if(getError||!authUser.user)return reply({error:"ไม่พบบัญชี Auth ที่เชื่อมโยง"},404);
   const oldEmail=authUser.user.email||"",domain=oldEmail.includes("@")?oldEmail.split("@").pop()!:"patrol.com",newEmail=requestedEmail||username+"@"+domain.toLowerCase();
   const {data:oldRole,error:oldRoleError}=await admin.from("user_roles").select("role").eq("user_id",userId).maybeSingle();if(oldRoleError)throw oldRoleError;
   const {error:profileError}=await admin.from("patrol_profiles").update({full_name:fullName,role}).eq("id",userId);if(profileError)throw profileError;
   const {error:roleError}=await admin.from("user_roles").upsert({user_id:userId,role:role==="admin"?"ADMIN":"SECURITY"});
   if(roleError){await admin.from("patrol_profiles").update({full_name:target.full_name,role:target.role}).eq("id",userId);throw roleError}
   const metadataChanged=String(authUser.user.user_metadata?.username||"")!==username||String(authUser.user.user_metadata?.full_name||"")!==fullName;
   if(oldEmail.toLowerCase()!==newEmail||metadataChanged){const {error:emailError}=await admin.auth.admin.updateUserById(userId,{email:newEmail,email_confirm:true,user_metadata:{...(authUser.user.user_metadata||{}),full_name:fullName,username}});if(emailError){await admin.from("patrol_profiles").update({full_name:target.full_name,role:target.role}).eq("id",userId);if(oldRole?.role)await admin.from("user_roles").update({role:oldRole.role}).eq("user_id",userId);else await admin.from("user_roles").delete().eq("user_id",userId);throw emailError}}
   return reply({success:true});
  }
  if(action==="update_password"){
   const password=String(body.password||"");if(password.length<10)return reply({error:"Password ต้องมีอย่างน้อย 10 ตัวอักษร"},400);
   const {error}=await admin.auth.admin.updateUserById(userId,{password});if(error)return reply({error:friendlyError(error)},400);return reply({success:true});
  }
  if(typeof body.active!=="boolean")return reply({error:"Invalid active status"},400);
  const active=body.active;
  if(userId===actor.id&&!active)return reply({error:"ไม่สามารถระงับบัญชีที่กำลังใช้งานอยู่ได้"},400);
  if(!active&&target.role==="admin"&&target.active){const {count,error}=await admin.from("patrol_profiles").select("id",{count:"exact",head:true}).eq("role","admin").eq("active",true);if(error)throw error;if((count||0)<=1)return reply({error:"ไม่สามารถระงับ Admin คนสุดท้ายได้"},400)}
  const {error:profileError}=await admin.from("patrol_profiles").update({active}).eq("id",userId);if(profileError)throw profileError;
  const {error:banError}=await admin.auth.admin.updateUserById(userId,{ban_duration:active?"none":"876000h"});
  if(banError){await admin.from("patrol_profiles").update({active:!active}).eq("id",userId);throw banError}
  return reply({success:true,active});
 }catch(error){console.error("portal-user-management:",error);return reply({error:friendlyError(error)},500)}
});
function parseRole(v:unknown):"admin"|"guard"|null{return v==="admin"||v==="guard"?v:null}
function clean(v:unknown,max:number){return String(v??"").trim().slice(0,max)}
function friendlyError(error:any){const m=String(error?.message||"");if(/already registered|already exists|duplicate key|unique constraint/i.test(m))return "Username หรือรหัสพนักงานนี้ถูกใช้งานแล้ว";if(/password/i.test(m)&&/weak|length|strength/i.test(m))return "Password ไม่ผ่านนโยบายความปลอดภัยของระบบ";return m||"เกิดข้อผิดพลาด กรุณาลองใหม่"}
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}})}
