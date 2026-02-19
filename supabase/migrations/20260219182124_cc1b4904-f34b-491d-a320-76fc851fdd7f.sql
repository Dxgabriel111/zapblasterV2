-- Add uazapi_instance_token column to workspaces
ALTER TABLE public.workspaces 
ADD COLUMN IF NOT EXISTS uazapi_instance_token text;

-- Move existing uazapi_instance_id data to uazapi_instance_token if it looks like a token (short alphanumeric)
-- and clear uazapi_instance_id to be used as instance name going forward
-- (users can re-enter the correct values)
