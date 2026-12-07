-- Announcements from the instance admin, kept as a history. Written by hand-numbered order after 0019, the journal
-- snapshot also catches up on 0019's dropped storage_configs.public_domain.
CREATE TABLE `announcements` (
	`id` text PRIMARY KEY NOT NULL,
	`text_id` text NOT NULL,
	`text_en` text NOT NULL,
	`tone` text DEFAULT 'info' NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer,
	`stopped_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `announcements_starts` ON `announcements` (`starts_at`);
