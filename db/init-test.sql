-- Creates the test user and database. Run as a database admin, with TEST_DB_PASSWORD set.
\getenv password TEST_DB_PASSWORD
CREATE ROLE sr_test LOGIN PASSWORD :'password';
CREATE DATABASE service_requests_test OWNER sr_test;
COMMENT ON DATABASE service_requests_test IS 'service-requests:test';
