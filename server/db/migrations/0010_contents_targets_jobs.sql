CREATE TABLE `contents` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`brand_id` text,
	`kind` text DEFAULT 'video' NOT NULL,
	`title` text,
	`text` text,
	`caption` text,
	`hashtags` text,
	`platform_json` text,
	`media_json` text,
	`storage_ref` text,
	`video_path` text,
	`video_bytes` integer,
	`duration_sec` real,
	`mime` text,
	`cover_path` text,
	`thumb_path` text,
	`source` text NOT NULL,
	`idempotency_key` text,
	`created_by` text,
	`media_deleted_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contents_workspace_idempotency` ON `contents` (`workspace_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `contents_workspace_created` ON `contents` (`workspace_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`target_id` text NOT NULL,
	`run_at` integer NOT NULL,
	`state` text NOT NULL,
	`attempt` integer NOT NULL,
	`locked_at` integer,
	`locked_by` text,
	`checkpoint_json` text,
	`error_code` text,
	`error` text,
	`finished_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`target_id`) REFERENCES `targets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jobs_state_run` ON `jobs` (`state`,`run_at`);--> statement-breakpoint
CREATE INDEX `jobs_target` ON `jobs` (`target_id`);--> statement-breakpoint
CREATE TABLE `target_events` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`target_id` text NOT NULL,
	`event` text NOT NULL,
	`source` text NOT NULL,
	`from_json` text,
	`to_json` text,
	`actor_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `targets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `target_events_target` ON `target_events` (`target_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `targets` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`content_id` text NOT NULL,
	`channel_id` text,
	`platform` text NOT NULL,
	`format` text NOT NULL,
	`scheduled_at` integer NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`last_error` text,
	`platform_post_id` text,
	`platform_post_url` text,
	`stats_json` text,
	`stats_at` integer,
	`published_at` integer,
	`manual_confirmed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`content_id`) REFERENCES `contents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `targets_content_channel` ON `targets` (`content_id`,`channel_id`);--> statement-breakpoint
CREATE INDEX `targets_status_scheduled` ON `targets` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `targets_workspace_scheduled` ON `targets` (`workspace_id`,`scheduled_at`);