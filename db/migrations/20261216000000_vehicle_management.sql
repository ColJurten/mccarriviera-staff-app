-- migrate:up
-- Ticket #34; US-022/025; ADR-0007/0019. Never guess a legacy fuel value.
LOCK TABLE public.vehicles IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.vehicles WHERE current_fuel IS NULL) THEN
    RAISE EXCEPTION 'Cannot require vehicle fuel: existing vehicles have no current_fuel'
      USING ERRCODE = '23502', HINT = 'Correct missing fuel values before retrying this migration.';
  END IF;
END;
$$;
ALTER TABLE public.vehicles ALTER COLUMN current_fuel SET NOT NULL;

CREATE FUNCTION archive_vehicle(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE vehicle_status text;
BEGIN
  PERFORM public.audit_actor();
  SELECT status INTO vehicle_status FROM public.vehicles WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vehicle not found' USING ERRCODE = 'P0002';
  END IF;
  IF vehicle_status NOT IN ('available', 'maintenance') THEN
    RAISE EXCEPTION 'vehicle cannot be archived' USING ERRCODE = '55000';
  END IF;
  UPDATE public.vehicles SET status = 'archived' WHERE id = p_id;
END;
$$;

CREATE FUNCTION restore_vehicle(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE vehicle_status text;
BEGIN
  PERFORM public.audit_actor();
  SELECT status INTO vehicle_status FROM public.vehicles WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vehicle not found' USING ERRCODE = 'P0002';
  END IF;
  IF vehicle_status <> 'archived' THEN
    RAISE EXCEPTION 'vehicle cannot be restored' USING ERRCODE = '55000';
  END IF;
  UPDATE public.vehicles SET status = 'available' WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION archive_vehicle(uuid), restore_vehicle(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION archive_vehicle(uuid), restore_vehicle(uuid) TO mcr_api;

-- migrate:down
DROP FUNCTION public.restore_vehicle(uuid);
DROP FUNCTION public.archive_vehicle(uuid);
ALTER TABLE public.vehicles ALTER COLUMN current_fuel DROP NOT NULL;
