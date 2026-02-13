import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Verify caller is authenticated
    const authHeader = req.headers.get("Authorization")!;
    const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await callerClient.auth.getUser();
    if (!caller) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify caller is admin
    const { data: callerRole } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .single();

    if (callerRole?.role !== "admin") {
      return new Response(JSON.stringify({ error: "Apenas admins podem convidar membros" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get caller's workspace
    const { data: callerProfile } = await supabaseAdmin
      .from("profiles")
      .select("workspace_id")
      .eq("id", caller.id)
      .single();

    if (!callerProfile?.workspace_id) {
      return new Response(JSON.stringify({ error: "Workspace não encontrado" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { email, role } = await req.json();

    if (!email || !role) {
      return new Response(JSON.stringify({ error: "Email e papel são obrigatórios" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!["admin", "operator", "viewer"].includes(role)) {
      return new Response(JSON.stringify({ error: "Papel inválido" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check if user already exists
    const { data: existingUsers } = await supabaseAdmin.auth.admin.listUsers();
    const existingUser = existingUsers?.users?.find((u) => u.email === email);

    let userId: string;

    if (existingUser) {
      userId = existingUser.id;

      // Check if already in workspace
      const { data: existingProfile } = await supabaseAdmin
        .from("profiles")
        .select("workspace_id")
        .eq("id", userId)
        .single();

      if (existingProfile?.workspace_id === callerProfile.workspace_id) {
        // Just update role
        await supabaseAdmin
          .from("user_roles")
          .upsert({ user_id: userId, role }, { onConflict: "user_id,role" });

        return new Response(JSON.stringify({ success: true, message: "Papel atualizado" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Move to this workspace
      await supabaseAdmin
        .from("profiles")
        .update({ workspace_id: callerProfile.workspace_id })
        .eq("id", userId);

      // Update role
      await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", userId);
      await supabaseAdmin
        .from("user_roles")
        .insert({ user_id: userId, role });
    } else {
      // Create new user with a random password - they'll reset it
      const tempPassword = crypto.randomUUID();
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: email.split("@")[0], invited_by: caller.id },
      });

      if (createError || !newUser.user) {
        return new Response(JSON.stringify({ error: createError?.message || "Erro ao criar usuário" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      userId = newUser.user.id;

      // The handle_new_user trigger will create profile and workspace, 
      // but we need to reassign to caller's workspace
      await supabaseAdmin
        .from("profiles")
        .update({ workspace_id: callerProfile.workspace_id })
        .eq("id", userId);

      // Update role (trigger creates as admin, we need to change)
      await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", userId);
      await supabaseAdmin
        .from("user_roles")
        .insert({ user_id: userId, role });

      // Send password reset email so they can set their own password
      await supabaseAdmin.auth.admin.generateLink({
        type: "recovery",
        email,
      });
    }

    return new Response(JSON.stringify({ success: true, message: "Membro convidado com sucesso" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
