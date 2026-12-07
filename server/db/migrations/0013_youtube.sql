CREATE TABLE `platform_quota` (
	`day` text NOT NULL,
	`platform` text NOT NULL,
	`project` text NOT NULL,
	`units_used` integer DEFAULT 0 NOT NULL,
	`uploads` integer DEFAULT 0 NOT NULL,
	`deferred_count` integer DEFAULT 0 NOT NULL,
	`early_count` integer DEFAULT 0 NOT NULL,
	`exhausted_at` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`day`, `platform`, `project`)
);
--> statement-breakpoint
ALTER TABLE `targets` ADD `warning_code` text;--> statement-breakpoint
ALTER TABLE `targets` ADD `warning` text;