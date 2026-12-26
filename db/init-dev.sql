-- Marks the development database. Run as a database admin.
COMMENT ON DATABASE service_requests IS 'service-requests:development';
REVOKE CONNECT ON DATABASE service_requests FROM PUBLIC;
