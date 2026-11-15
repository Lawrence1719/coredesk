-- Role names are lowercase words (Better Auth lowercases them), never a built-in name,
-- and permissions are a JSON object of resource -> list of actions.
ALTER TABLE "organization_role" ADD CONSTRAINT "organization_role_values_check"
  CHECK (
    role ~ '^[a-z0-9][a-z0-9 _-]{0,39}$'
    AND role NOT IN ('owner', 'admin', 'member')
    AND jsonb_typeof(permission::jsonb) = 'object'
    AND (description IS NULL OR char_length(description) <= 300)
  );
