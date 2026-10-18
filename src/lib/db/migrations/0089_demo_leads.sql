CREATE TABLE `demo_leads` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`phone` text NOT NULL,
	`phone_country` text DEFAULT '' NOT NULL,
	`position` text NOT NULL,
	`facility` text NOT NULL,
	`country` text NOT NULL,
	`consent_text` text NOT NULL,
	`marketing_consent` integer DEFAULT 0 NOT NULL,
	`marketing_text` text DEFAULT '' NOT NULL,
	`locale` text DEFAULT '' NOT NULL,
	`visits` integer DEFAULT 1 NOT NULL,
	`last_user_id` text,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `demo_leads_email_unique` ON `demo_leads` (`email`);--> statement-breakpoint
CREATE INDEX `idx_demo_leads_created` ON `demo_leads` (`created_at`);