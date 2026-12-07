CREATE TABLE `storage_configs` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`driver` text NOT NULL,
	`endpoint` text,
	`region` text,
	`bucket` text,
	`public_domain` text,
	`path_style` integer DEFAULT true NOT NULL,
	`access_key_enc` text,
	`secret_key_enc` text,
	`retention_days` integer,
	`status` text DEFAULT 'untested' NOT NULL,
	`last_error` text,
	`verified_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
