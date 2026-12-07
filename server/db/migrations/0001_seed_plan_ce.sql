-- Paket ce tanpa batas. Empat paket cloud diisi migrasi cloud, bukan migrasi inti.
INSERT INTO `plan_limits` (`plan`, `api_enabled`, `webhook_enabled`, `status`, `updated_at`)
VALUES ('ce', 1, 1, 'available', unixepoch() * 1000);
