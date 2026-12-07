-- Buckets are always read through presigned URLs, so the public domain of a team's own bucket was never used.
ALTER TABLE `storage_configs` DROP COLUMN `public_domain`;
