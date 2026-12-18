CREATE TABLE `agent_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`policy` text NOT NULL,
	`visit_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`arm` text NOT NULL,
	`on_call_list` integer DEFAULT 0 NOT NULL,
	`value_grosze` integer,
	`probability` real NOT NULL,
	`price_grosze` integer,
	`reason` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '{}' NOT NULL,
	`starts_at` integer NOT NULL,
	`assigned_at` integer NOT NULL,
	`outcome` text DEFAULT '' NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_agent_assignments_policy` ON `agent_assignments` (`policy`,`outcome`);--> statement-breakpoint
CREATE INDEX `idx_agent_assignments_visit` ON `agent_assignments` (`visit_id`);