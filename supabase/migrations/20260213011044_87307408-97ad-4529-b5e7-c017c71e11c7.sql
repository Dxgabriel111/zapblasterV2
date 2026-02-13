
-- Role enum
CREATE TYPE public.app_role AS ENUM ('admin', 'operator', 'viewer');

-- Workspaces
CREATE TABLE public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  uazapi_api_key text,
  uazapi_instance_id text,
  uazapi_base_url text,
  connection_status text NOT NULL DEFAULT 'disconnected',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- User roles (separate table for security)
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role app_role NOT NULL DEFAULT 'admin',
  UNIQUE (user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Contacts
CREATE TABLE public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  phone text NOT NULL,
  name text,
  custom_fields jsonb DEFAULT '{}',
  has_whatsapp boolean DEFAULT null,
  is_blacklisted boolean DEFAULT false,
  source text DEFAULT 'import',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

-- Campaigns
CREATE TABLE public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  message_text text,
  image_url text,
  message_type text DEFAULT 'text',
  status text NOT NULL DEFAULT 'draft',
  delay_min integer DEFAULT 8,
  delay_max integer DEFAULT 25,
  scheduled_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;

-- Dispatches
CREATE TABLE public.dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  error_message text,
  attempts integer DEFAULT 0,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz
);
ALTER TABLE public.dispatches ENABLE ROW LEVEL SECURITY;

-- Templates
CREATE TABLE public.templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  message_text text,
  image_url text,
  message_type text DEFAULT 'text',
  tags text[],
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.templates ENABLE ROW LEVEL SECURITY;

-- Blacklist
CREATE TABLE public.blacklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  phone text NOT NULL,
  reason text,
  added_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.blacklist ENABLE ROW LEVEL SECURITY;

-- Activity logs
CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id),
  action text,
  entity_type text,
  entity_id uuid,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Helper function: get user's workspace_id
CREATE OR REPLACE FUNCTION public.get_user_workspace_id(_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT workspace_id FROM public.profiles WHERE id = _user_id
$$;

-- Helper function: check role
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  )
$$;

-- RLS Policies: workspaces
CREATE POLICY "Users access own workspace" ON public.workspaces
  FOR ALL TO authenticated
  USING (id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (id = public.get_user_workspace_id(auth.uid()));

-- RLS Policies: profiles
CREATE POLICY "Users access own workspace profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()));

CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid());

-- RLS Policies: user_roles
CREATE POLICY "Users view own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- RLS for workspace-scoped tables (contacts, campaigns, templates, blacklist, activity_logs)
CREATE POLICY "Workspace access" ON public.contacts FOR ALL TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (workspace_id = public.get_user_workspace_id(auth.uid()));

CREATE POLICY "Workspace access" ON public.campaigns FOR ALL TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (workspace_id = public.get_user_workspace_id(auth.uid()));

CREATE POLICY "Workspace access" ON public.templates FOR ALL TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (workspace_id = public.get_user_workspace_id(auth.uid()));

CREATE POLICY "Workspace access" ON public.blacklist FOR ALL TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (workspace_id = public.get_user_workspace_id(auth.uid()));

CREATE POLICY "Workspace access" ON public.activity_logs FOR ALL TO authenticated
  USING (workspace_id = public.get_user_workspace_id(auth.uid()))
  WITH CHECK (workspace_id = public.get_user_workspace_id(auth.uid()));

-- Dispatches: access via campaign's workspace
CREATE POLICY "Workspace access via campaign" ON public.dispatches FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_id
      AND c.workspace_id = public.get_user_workspace_id(auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_id
      AND c.workspace_id = public.get_user_workspace_id(auth.uid())
    )
  );

-- Updated_at trigger
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-create workspace + profile + role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_workspace_id uuid;
BEGIN
  INSERT INTO public.workspaces (name)
  VALUES (COALESCE(NEW.raw_user_meta_data->>'full_name', 'Meu Workspace'))
  RETURNING id INTO new_workspace_id;

  INSERT INTO public.profiles (id, full_name, workspace_id)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name', new_workspace_id);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'admin');

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Indexes
CREATE INDEX idx_contacts_workspace ON public.contacts(workspace_id);
CREATE INDEX idx_campaigns_workspace ON public.campaigns(workspace_id);
CREATE INDEX idx_dispatches_campaign ON public.dispatches(campaign_id);
CREATE INDEX idx_dispatches_contact ON public.dispatches(contact_id);
CREATE INDEX idx_templates_workspace ON public.templates(workspace_id);
CREATE INDEX idx_blacklist_workspace ON public.blacklist(workspace_id);
CREATE INDEX idx_blacklist_phone ON public.blacklist(workspace_id, phone);
CREATE INDEX idx_activity_logs_workspace ON public.activity_logs(workspace_id);
