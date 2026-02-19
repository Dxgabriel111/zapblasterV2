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
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: Record<string, unknown>
) {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");

  // Remove trailing slash and ensure base URL is clean
  const base = creds.baseUrl.replace(/\/$/, "");

  // Replace {instance} or :instance placeholders in path with the actual instance ID
  const resolvedPath = path.replace(/\{instance\}|:instance/g, encodeURIComponent(creds.instanceId));

  const url = `${base}${resolvedPath}`;

  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      // Uazapi accepts both apikey header and Authorization Bearer
      "apikey": creds.apiKey,
      "Authorization": `Bearer ${creds.apiKey}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Uazapi error ${res.status}: ${text}`);
  }

  return res.json();
}

/** GET /v1/instance/qr  — returns QR code for the instance */
export async function getQRCode() {
  return apiRequest("GET", "/v1/instance/qr");
}

/** GET /v1/instance/connectionState — returns connection status */
export async function getStatus() {
  return apiRequest("GET", "/v1/instance/connectionState");
}

/** DELETE /v1/instance/logout — disconnects instance */
export async function disconnect() {
  return apiRequest("DELETE", "/v1/instance/logout");
}

/** POST /v1/message/sendText */
export async function sendText(phone: string, message: string) {
  return apiRequest("POST", "/v1/message/sendText", { number: phone, text: message });
}

/** POST /v1/message/sendMedia (image) */
export async function sendImage(phone: string, imageUrl: string, caption?: string) {
  return apiRequest("POST", "/v1/message/sendMedia", {
    number: phone,
    mediatype: "image",
    media: imageUrl,
    caption,
  });
}

/** GET /v1/group/fetchAllGroups */
export async function getGroups() {
  return apiRequest("GET", "/v1/group/fetchAllGroups");
}

/** POST /v1/chat/whatsappNumbers — check if number has WhatsApp */
export async function checkNumber(phone: string) {
  return apiRequest("POST", "/v1/chat/whatsappNumbers", { numbers: [phone] });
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
