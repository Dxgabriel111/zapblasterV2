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

  const base = creds.baseUrl.replace(/\/$/, "");
  // Replace {instanceId} placeholder with actual value
  const resolvedPath = path.replace(/\{instanceId\}/g, encodeURIComponent(creds.instanceId));
  const url = `${base}${resolvedPath}`;

  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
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

/**
 * GET /instance/qr/{instanceId}
 * Returns QR code for connection
 */
export async function getQRCode() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  return apiRequest("GET", `/instance/qr/${encodeURIComponent(creds.instanceId)}`);
}

/**
 * GET /instance/connectionState/{instanceId}
 * Returns current connection state
 */
export async function getStatus() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  return apiRequest("GET", `/instance/connectionState/${encodeURIComponent(creds.instanceId)}`);
}

/**
 * DELETE /instance/logout/{instanceId}
 */
export async function disconnect() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  return apiRequest("DELETE", `/instance/logout/${encodeURIComponent(creds.instanceId)}`);
}

/** POST /message/sendText */
export async function sendText(phone: string, message: string) {
  return apiRequest("POST", "/message/sendText", { number: phone, text: message });
}

/** POST /message/sendMedia (image) */
export async function sendImage(phone: string, imageUrl: string, caption?: string) {
  return apiRequest("POST", "/message/sendMedia", {
    number: phone,
    mediatype: "image",
    media: imageUrl,
    caption,
  });
}

/** GET /group/fetchAllGroups */
export async function getGroups() {
  return apiRequest("GET", "/group/fetchAllGroups");
}

/** POST /chat/whatsappNumbers */
export async function checkNumber(phone: string) {
  return apiRequest("POST", "/chat/whatsappNumbers", { numbers: [phone] });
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
