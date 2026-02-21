-- Soft delete: add deleted_at column to contacts
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Index for filtering non-deleted contacts efficiently
CREATE INDEX IF NOT EXISTS contacts_deleted_at_idx ON contacts(deleted_at) WHERE deleted_at IS NULL;
