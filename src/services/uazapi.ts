import { supabase } from "@/integrations/supabase/client";

export interface UazapiCredentials {
  baseUrl: string;
  apiKey: string;
  instanceId: string;
}

async function getCredentials(): Promise<UazapiCredentials | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("workspace_id")
    .eq("id", user.id)
    .single();

  if (!profile?.workspace_id) return null;

  const { data: workspace } = await supabase
    .from("workspaces")
    .select("uazapi_base_url, uazapi_api_key, uazapi_instance_id")
    .eq("id", profile.workspace_id)
    .single();

  if (!workspace?.uazapi_base_url || !workspace?.uazapi_api_key) return null;

  return {
    baseUrl: workspace.uazapi_base_url,
    apiKey: workspace.uazapi_api_key,
    instanceId: workspace.uazapi_instance_id || "",
  };
}

async function apiRequest(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>
) {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");

  const url = `${creds.baseUrl.replace(/\/$/, "")}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${creds.apiKey}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Uazapi error ${res.status}: ${text}`);
  }

  return res.json();
}

export async function getQRCode() {
  return apiRequest("GET", "/instance/qrcode");
}

export async function getStatus() {
  return apiRequest("GET", "/instance/status");
}

export async function disconnect() {
  return apiRequest("POST", "/instance/logout");
}

export async function sendText(phone: string, message: string) {
  return apiRequest("POST", "/message/sendText", { phone, message });
}

export async function sendImage(phone: string, imageUrl: string, caption?: string) {
  return apiRequest("POST", "/media/sendImage", { phone, imageUrl, caption });
}

export async function getGroups() {
  return apiRequest("GET", "/group/list");
}

export async function checkNumber(phone: string) {
  return apiRequest("POST", "/contact/check", { phone });
}

export async function saveCredentials(
  workspaceId: string,
  credentials: { baseUrl: string; apiKey: string; instanceId: string }
) {
  const { error } = await supabase
    .from("workspaces")
    .update({
      uazapi_base_url: credentials.baseUrl,
      uazapi_api_key: credentials.apiKey,
      uazapi_instance_id: credentials.instanceId,
    })
    .eq("id", workspaceId);

  if (error) throw error;
}
