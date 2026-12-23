-- An owner may share an investigation, and its follow-ups with it. Null is private.
ALTER TABLE app.investigation_owners ADD COLUMN shared_at timestamptz;

-- History lists one owner's investigations; opening one finds its follow-ups.
CREATE INDEX investigation_owners_user ON app.investigation_owners (user_id);
CREATE INDEX investigations_parent ON app.investigations ((record->>'parentInvestigationId'));
