-- Synthetic records for the disposable browser stack only.
BEGIN;
SELECT set_config('app.actor_id', '00000000-0000-4000-8000-000000000001', true);
INSERT INTO clients (id, created_by, last_name, first_name, birth_date, city, phone, licence_number, id_doc_number) VALUES
('00000000-0000-4000-9000-000000000301', '00000000-0000-4000-8000-000000000001', 'Aérolune', 'Éloïse', '1990-01-01', 'Lunaville', '0600000065', 'TEST-LIC-301', 'TEST-ID-301'),
('00000000-0000-4000-9000-000000000302', '00000000-0000-4000-8000-000000000001', 'Aérolune', 'Éloïse', '1984-05-06', 'Solbourg', NULL, NULL, NULL);
INSERT INTO clients (created_by, last_name)
SELECT '00000000-0000-4000-8000-000000000001', 'Zpagination' || lpad(i::text, 2, '0')
FROM generate_series(1, 27) AS i;
COMMIT;
