import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("Server configuration error");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return reply({ error: "Unauthorized" }, 401);

    const caller = createClient(url, anon, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) return reply({ error: "Unauthorized" }, 401);

    const admin = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: actor, error: actorError } = await admin
      .from("patrol_profiles")
      .select("id, role, active")
      .eq("id", authData.user.id)
      .single();

    if (actorError || !actor || actor.role !== "admin" || actor.active !== true) {
      return reply({ error: "คุณไม่มีสิทธิ์จัดการบัญชีผู้ใช้งาน" }, 403);
    }

    const body = await req.json();
    const action = String(body.action || "");

    if (action === "list") {
      const profilesResult = await admin.from("patrol_profiles")
        .select("id, employee_code, full_name, role, active")
        .order("employee_code", { ascending: true });
      if (profilesResult.error) throw profilesResult.error;

      const authUsers: any[] = [];
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        authUsers.push(...data.users);
        if (data.users.length < 1000) break;
      }
      const byId = new Map(authUsers.map((u: any) => [u.id, u]));
      const users = (profilesResult.data || []).map((p: any) => {
        const u: any = byId.get(p.id);
        return {
          id: p.id,
          employee_code: p.employee_code,
          full_name: p.full_name,
          role: p.role,
          active: p.active,
          username: String(u?.email || "").split("@")[0],
        };
      });
      return reply({ users });
    }

    if (action === "create") {
      const fullName = clean(body.full_name, 120);
      const username = clean(body.username, 40).toLowerCase();
      const password = String(body.password || "");
      const role = body.role === "admin" ? "admin" : "guard";
      if (!fullName || !/^[a-z0-9._-]{3,40}$/.test(username)) {
        return reply({ error: "กรุณาตรวจสอบชื่อและ Username" }, 400);
      }
      if (password.length < 10) return reply({ error: "Password ต้องมีอย่างน้อย 10 ตัวอักษร" }, 400);
      const email = username + "@patrol.com";
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name: fullName },
      });
      if (error) throw error;

      const profile = await admin.from("patrol_profiles").insert({
        id: data.user.id, employee_code: username.toUpperCase(),
        full_name: fullName, role, active: true,
      });
      if (profile.error) {
        await admin.auth.admin.deleteUser(data.user.id);
        throw profile.error;
      }
      const appRole = await admin.from("user_roles").upsert({
        user_id: data.user.id, role: role === "admin" ? "ADMIN" : "SECURITY",
      });
      if (appRole.error) {
        await admin.from("patrol_profiles").delete().eq("id", data.user.id);
        await admin.auth.admin.deleteUser(data.user.id);
        throw appRole.error;
      }
      return reply({ success: true, user_id: data.user.id });
    }

    const userId = String(body.user_id || "");
    if (!userId) return reply({ error: "Missing user_id" }, 400);
    const { data: target, error: targetError } = await admin
      .from("patrol_profiles").select("id, role, active")
      .eq("id", userId).single();
    if (targetError || !target) return reply({ error: "ไม่พบบัญชีผู้ใช้งาน" }, 404);

    if (action === "update") {
      const fullName = clean(body.full_name, 120);
      const role = body.role === "admin" ? "admin" : "guard";
      const username = clean(body.username, 40).toLowerCase();
      if (!fullName || !/^[a-z0-9._-]{3,40}$/.test(username)) {
        return reply({ error: "กรุณาตรวจสอบชื่อและ Username" }, 400);
      }
      if (target.id === actor.id && role !== "admin") {
        return reply({ error: "ไม่สามารถลดสิทธิ์ Admin ของบัญชีที่กำลังใช้งานได้" }, 400);
      }
      if (target.role === "admin" && role !== "admin" && target.active) {
        const { count, error } = await admin.from("patrol_profiles")
          .select("id", { count: "exact", head: true })
          .eq("role", "admin").eq("active", true);
        if (error) throw error;
        if ((count || 0) <= 1) return reply({ error: "ต้องมี Admin ที่ใช้งานได้อย่างน้อย 1 บัญชี" }, 400);
      }
      const { data: authUser, error: getUserError } = await admin.auth.admin.getUserById(userId);
      if (getUserError || !authUser.user) throw getUserError || new Error("User not found");
      const newEmail = username + "@patrol.com";
      if (authUser.user.email?.toLowerCase() !== newEmail) {
        const { error } = await admin.auth.admin.updateUserById(userId, { email: newEmail, email_confirm: true });
        if (error) throw error;
      }
      const { error: profileError } = await admin.from("patrol_profiles")
        .update({ full_name: fullName, role }).eq("id", userId);
      if (profileError) throw profileError;
      const { error: roleError } = await admin.from("user_roles").upsert({
        user_id: userId, role: role === "admin" ? "ADMIN" : "SECURITY",
      });
      if (roleError) throw roleError;
      return reply({ success: true });
    }

    if (action === "update_password") {
      const password = String(body.password || "");
      if (password.length < 10) return reply({ error: "Password ต้องมีอย่างน้อย 10 ตัวอักษร" }, 400);
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (error) throw error;
      return reply({ success: true });
    }

    if (action === "set_active") {
      const active = body.active === true;
      if (userId === actor.id && !active) {
        return reply({ error: "ไม่สามารถระงับบัญชีที่กำลังใช้งานอยู่ได้" }, 400);
      }
      if (!active && target.role === "admin" && target.active) {
        const { count, error } = await admin.from("patrol_profiles")
          .select("id", { count: "exact", head: true })
          .eq("role", "admin").eq("active", true);
        if (error) throw error;
        if ((count || 0) <= 1) return reply({ error: "ไม่สามารถระงับ Admin คนสุดท้ายได้" }, 400);
      }
      const { error: profileError } = await admin.from("patrol_profiles")
        .update({ active }).eq("id", userId);
      if (profileError) throw profileError;
      const { error: banError } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: active ? "none" : "876000h",
      });
      if (banError) {
        await admin.from("patrol_profiles").update({ active: !active }).eq("id", userId);
        throw banError;
      }
      return reply({ success: true, active });
    }

    return reply({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("portal-user-management:", error);
    return reply({ error: error instanceof Error ? error.message : "Internal server error" }, 400);
  }
});

function clean(value: unknown, max: number) {
  return String(value || "").trim().slice(0, max);
}
function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });
}
