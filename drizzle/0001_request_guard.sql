-- Stop invalid changes to a request.
CREATE FUNCTION guard_service_request_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'PENDING' AND NEW.status IN ('ACCEPTED', 'CANCELLED'))
    OR (OLD.status = 'ACCEPTED' AND NEW.status = 'COMPLETED')
  ) THEN
    RAISE EXCEPTION 'invalid status change from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'request_status_transition';
  END IF;

  IF OLD.provider_id IS NOT NULL AND NEW.provider_id IS DISTINCT FROM OLD.provider_id THEN
    RAISE EXCEPTION 'the provider of a request cannot be replaced or removed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'request_provider_is_final';
  END IF;

  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'the customer of a request cannot be changed'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'request_customer_is_final';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER service_requests_guard_update
BEFORE UPDATE ON service_requests
FOR EACH ROW EXECUTE FUNCTION guard_service_request_update();
