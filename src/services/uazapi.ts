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

  // Ensure base URL has https:// protocol
  let base = creds.baseUrl.replace(/\/$/, "");
  if (!base.startsWith("http://") && !base.startsWith("https://")) {
    base = `https://${base}`;
  }

  const url = `${base}${path}`;
  console.log(`[Uazapi] ${method} ${url}`, { instanceId: creds.instanceId });

  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      // Uazapi v2: instance token in 'token' header
      "token": creds.apiKey,
      // Also send as common alternatives
      "apikey": creds.apiKey,
      "Authorization": `Bearer ${creds.apiKey}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const responseText = await res.text();
  console.log(`[Uazapi] Response ${res.status}:`, responseText.substring(0, 500));

  if (!res.ok) {
    if (responseText.trim().startsWith("<")) {
      throw new Error(`Erro ${res.status}: servidor retornou HTML. Verifique a URL Base.`);
    }
    throw new Error(`Uazapi error ${res.status}: ${responseText}`);
  }

  if (responseText.trim().startsWith("<")) {
    throw new Error("A API retornou HTML. Verifique a URL Base configurada.");
  }

  try {
    return JSON.parse(responseText);
  } catch {
    throw new Error(`Resposta inválida: ${responseText.substring(0, 100)}`);
  }
}

/**
 * Uazapi v2 endpoints
 * Auth: header "token" = instance token (apiKey)
 *
 * POST /instance/connect  → generates QR code / pair code
 * GET  /instance/status   → connection state + QR updates
 * POST /instance/disconnect → disconnects instance
 */
export async function getQRCode() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  // POST /instance/connect generates QR code for the instance
  return apiRequest("POST", "/instance/connect", { instanceName: creds.instanceId });
}

export async function getStatus() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  // GET /instance/status returns connection state
  return apiRequest("GET", `/instance/status`);
}

export async function disconnect() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  if (!creds.instanceId) throw new Error("INSTANCE_ID_REQUIRED");
  // POST /instance/disconnect
  return apiRequest("POST", "/instance/disconnect", { instanceName: creds.instanceId });
}

export async function sendText(phone: string, message: string) {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  return apiRequest("POST", "/send/text", {
    number: phone,
    text: message,
  });
}

export async function sendImage(phone: string, imageUrl: string, caption?: string) {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");

  // Fetch image and convert to raw base64 (Uazapi expects base64 in "file" field)
  const imgRes = await fetch(imageUrl);
  if (!imgRes.ok) throw new Error(`Falha ao baixar imagem: ${imgRes.status}`);
  const arrayBuffer = await imgRes.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);

  const body: Record<string, unknown> = {
    number: phone,
    type: "image",
    file: base64,
  };
  if (caption) {
    body.text = caption;
  }
  return apiRequest("POST", "/send/media", body);
}

export async function getGroups() {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  return apiRequest("GET", "/group/list");
}

export async function checkNumber(phone: string) {
  const creds = await getCredentials();
  if (!creds) throw new Error("API_NOT_CONFIGURED");
  return apiRequest("POST", "/chat/check-number", {
    number: phone,
  });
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
