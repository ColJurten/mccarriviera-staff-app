-- Only loaded by the disposable browser harness, never a production migration/seed.
BEGIN;
SELECT set_config('app.actor_id', '00000000-0000-4000-8000-000000000001', true);
INSERT INTO vehicles (id, created_by, plate, make_model, colour, current_km, current_fuel, status, notes) VALUES
('00000000-0000-4000-9000-000000000100', '00000000-0000-4000-8000-000000000001', 'AB-123-CD', 'Évasion synthétique', 'Bleu', 12000, 6, 'available', 'Véhicule fictif de démonstration.'),
('00000000-0000-4000-9000-000000000101', '00000000-0000-4000-8000-000000000001', 'MN-456-OP', 'Berline synthétique', NULL, 8500, 4, 'maintenance', NULL),
('00000000-0000-4000-9000-000000000102', '00000000-0000-4000-8000-000000000001', 'RT-789-UV', 'Location synthétique', NULL, 5600, 5, 'rented', NULL),
('00000000-0000-4000-9000-000000000103', '00000000-0000-4000-8000-000000000001', 'AR-000-CH', 'Archive synthétique', NULL, 150000, 1, 'archived', NULL);
INSERT INTO condition_baselines (id, vehicle_id, created_by, reason, taken_at, taken_by) VALUES
('00000000-0000-4000-9000-000000000200', '00000000-0000-4000-9000-000000000100', '00000000-0000-4000-8000-000000000001', 'initial', '2026-01-01T10:00:00Z', '00000000-0000-4000-8000-000000000001');
UPDATE vehicles SET current_baseline_id = '00000000-0000-4000-9000-000000000200' WHERE id = '00000000-0000-4000-9000-000000000100';
INSERT INTO vehicles (created_by, plate, make_model, current_km, current_fuel)
SELECT '00000000-0000-4000-8000-000000000001', 'ZZ-PAGE-' || lpad(i::text, 2, '0'), 'Pagination synthétique ' || i, i * 100, 8 FROM generate_series(1, 27) AS i;
COMMIT;
