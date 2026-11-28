-- migrate:up
-- Ticket #8; US-006; ADR-0007/0014/0019. Only server-verified temporary files
-- can become evidence. The API role cannot forge or reset their lifecycle.
CREATE TABLE uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES staff_profiles(id),
  kind varchar(32) NOT NULL CHECK (kind IN ('reference_photo', 'damage_photo', 'dashboard_photo', 'client_document', 'vehicle_document')),
  declared_type varchar(32) NOT NULL,
  declared_size integer NOT NULL,
  incoming_key varchar(36) NOT NULL UNIQUE CHECK (incoming_key = id::text),
  verified_at timestamptz,
  verified_size integer,
  verified_type varchar(32),
  sha256 varchar(64) CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  rejected_at timestamptz,
  used_at timestamptz,
  used_by_table varchar(32),
  used_by_id uuid,
  CHECK ((kind IN ('reference_photo', 'damage_photo', 'dashboard_photo')
      AND declared_type = 'image/jpeg' AND declared_size BETWEEN 1 AND 5242880)
    OR (kind IN ('client_document', 'vehicle_document')
      AND declared_type IN ('image/jpeg', 'image/png', 'application/pdf')
      AND declared_size BETWEEN 1 AND 10485760)),
  CHECK ((num_nonnulls(verified_at, verified_size, verified_type, sha256) = 0)
    OR (num_nonnulls(verified_at, verified_size, verified_type, sha256) = 4
      AND verified_size = declared_size AND verified_type = declared_type)),
  CHECK (rejected_at IS NULL OR (verified_at IS NULL AND used_at IS NULL)),
  CHECK ((num_nonnulls(used_at, used_by_table, used_by_id) = 0)
    OR (num_nonnulls(used_at, used_by_table, used_by_id) = 3 AND verified_at IS NOT NULL
      AND used_by_table = CASE kind WHEN 'client_document' THEN 'client_documents'
        WHEN 'vehicle_document' THEN 'vehicle_documents' ELSE 'photos' END)),
  UNIQUE (used_by_table, used_by_id)
);
CREATE INDEX uploads_created_by ON uploads(created_by, created_at);

CREATE FUNCTION stamp_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.created_at := clock_timestamp();
  NEW.created_by := public.audit_actor();
  RETURN NEW;
END;
$$;
CREATE TRIGGER uploads_stamp BEFORE INSERT ON uploads
  FOR EACH ROW EXECUTE FUNCTION stamp_upload();
CREATE TRIGGER business_mutation_audit AFTER INSERT OR UPDATE OR DELETE ON uploads
  FOR EACH ROW EXECUTE FUNCTION audit_business_mutation();

-- SELECT FOR UPDATE requires an UPDATE grant. Keep all upload columns read-only
-- and acquire the caller's row lock through this narrowly scoped definer instead.
CREATE FUNCTION lock_upload(p_id uuid) RETURNS SETOF uploads
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor uuid := public.audit_actor();
BEGIN
  RETURN QUERY SELECT * FROM public.uploads WHERE id = p_id AND created_by = actor FOR UPDATE;
END;
$$;

CREATE FUNCTION verify_upload(p_id uuid, p_size integer, p_type text, p_sha256 text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE u public.uploads; actor uuid := public.audit_actor();
BEGIN
  SELECT * INTO u FROM public.uploads WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR u.created_by <> actor OR u.verified_at IS NOT NULL
    OR u.rejected_at IS NOT NULL OR u.used_at IS NOT NULL
    OR u.created_at <= clock_timestamp() - interval '24 hours' THEN
    RAISE EXCEPTION 'upload unavailable' USING ERRCODE = '55000';
  END IF;
  IF p_size IS NULL OR p_type IS NULL OR p_sha256 IS NULL
    OR p_size <> u.declared_size OR p_type <> u.declared_type
    OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid upload metadata' USING ERRCODE = '22023';
  END IF;
  UPDATE public.uploads SET verified_at = clock_timestamp(), verified_size = p_size,
    verified_type = p_type, sha256 = p_sha256 WHERE id = p_id;
END;
$$;

CREATE FUNCTION reject_upload(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE u public.uploads; actor uuid := public.audit_actor();
BEGIN
  SELECT * INTO u FROM public.uploads WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR u.created_by <> actor OR u.verified_at IS NOT NULL
    OR u.rejected_at IS NOT NULL OR u.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'upload unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE public.uploads SET rejected_at = clock_timestamp() WHERE id = p_id;
END;
$$;

CREATE FUNCTION use_upload(p_id uuid, p_kind text, p_table text, p_record uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE u public.uploads; actor uuid := public.audit_actor();
BEGIN
  SELECT * INTO u FROM public.uploads WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR u.created_by <> actor OR u.kind IS DISTINCT FROM p_kind
    OR u.verified_at IS NULL OR u.rejected_at IS NOT NULL OR u.used_at IS NOT NULL
    OR u.created_at <= clock_timestamp() - interval '24 hours' THEN
    RAISE EXCEPTION 'upload unavailable' USING ERRCODE = '55000';
  END IF;
  IF p_record IS NULL OR p_table IS DISTINCT FROM (CASE u.kind
    WHEN 'client_document' THEN 'client_documents'
    WHEN 'vehicle_document' THEN 'vehicle_documents' ELSE 'photos' END) THEN
    RAISE EXCEPTION 'invalid upload consumer' USING ERRCODE = '22023';
  END IF;
  UPDATE public.uploads SET used_at = clock_timestamp(), used_by_table = p_table,
    used_by_id = p_record WHERE id = p_id;
END;
$$;

REVOKE ALL ON uploads FROM PUBLIC, mcr_api;
GRANT SELECT ON uploads TO mcr_api;
GRANT INSERT (id, created_by, kind, declared_type, declared_size, incoming_key) ON uploads TO mcr_api;
REVOKE ALL ON FUNCTION stamp_upload(), lock_upload(uuid), verify_upload(uuid, integer, text, text),
  reject_upload(uuid), use_upload(uuid, text, text, uuid) FROM PUBLIC, mcr_api;
GRANT EXECUTE ON FUNCTION lock_upload(uuid), verify_upload(uuid, integer, text, text), reject_upload(uuid),
  use_upload(uuid, text, text, uuid) TO mcr_api;

-- migrate:down
DROP FUNCTION use_upload(uuid, text, text, uuid);
DROP FUNCTION reject_upload(uuid);
DROP FUNCTION verify_upload(uuid, integer, text, text);
DROP FUNCTION IF EXISTS lock_upload(uuid);
DROP TABLE uploads;
DROP FUNCTION stamp_upload();
