-- migrate:up
-- US-006, ADR-0007, F-18: awaiting signature holds the vehicle too.
-- Keep writes blocked between the conflict check and index replacement.
LOCK TABLE public.contracts IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT vehicle_id FROM public.contracts
    WHERE status IN ('awaiting_signature', 'active')
    GROUP BY vehicle_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce vehicle holds: existing contracts share a vehicle in awaiting_signature or active status'
      USING ERRCODE = '23505',
        HINT = 'Resolve conflicting contracts before retrying this migration.';
  END IF;
END;
$$;

-- Internal helpers: future preview/signing functions compose them as owner.
REVOKE EXECUTE ON FUNCTION public.reserve_contract_number(uuid, integer, uuid), public.confirm_contract_number(uuid, varchar) FROM mcr_api;

DROP INDEX public.contracts_one_active_vehicle;
CREATE UNIQUE INDEX contracts_one_active_vehicle ON public.contracts(vehicle_id)
  WHERE status IN ('awaiting_signature', 'active');

-- migrate:down
LOCK TABLE public.contracts IN SHARE ROW EXCLUSIVE MODE;
DROP INDEX public.contracts_one_active_vehicle;
CREATE UNIQUE INDEX contracts_one_active_vehicle ON public.contracts(vehicle_id)
  WHERE status = 'active';
-- Do not restore helper grants: US-007 already made them owner-only.
