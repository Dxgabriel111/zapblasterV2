-- Contact lists
CREATE TABLE contact_lists (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Members of each list
CREATE TABLE contact_list_members (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  list_id UUID NOT NULL REFERENCES contact_lists(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  UNIQUE(list_id, contact_id)
);

-- Indexes
CREATE INDEX contact_lists_workspace_idx ON contact_lists(workspace_id);
CREATE INDEX contact_list_members_list_idx ON contact_list_members(list_id);

-- RLS
ALTER TABLE contact_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_list_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "workspace members manage contact_lists"
  ON contact_lists FOR ALL
  USING (workspace_id IN (SELECT workspace_id FROM profiles WHERE id = auth.uid()));

CREATE POLICY "workspace members manage contact_list_members"
  ON contact_list_members FOR ALL
  USING (list_id IN (
    SELECT id FROM contact_lists
    WHERE workspace_id IN (SELECT workspace_id FROM profiles WHERE id = auth.uid())
  ));
