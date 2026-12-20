CREATE TABLE `slot_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`release_id` text NOT NULL,
	`visit_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`channel` text NOT NULL,
	`wave_no` integer DEFAULT 1 NOT NULL,
	`sent_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'sent' NOT NULL,
	`responded_at` integer,
	`raw_response` text DEFAULT '' NOT NULL,
	`staff_reason` text DEFAULT '' NOT NULL,
	`days_earlier` integer DEFAULT 0 NOT NULL,
	`clarified_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_slot_offers_release` ON `slot_offers` (`release_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_slot_offers_contact` ON `slot_offers` (`contact_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_slot_offers_visit` ON `slot_offers` (`visit_id`);--> statement-breakpoint
CREATE TABLE `slot_releases` (
	`id` text PRIMARY KEY NOT NULL,
	`visit_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`doctor` text DEFAULT '' NOT NULL,
	`service` text DEFAULT '' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`starts_at` integer NOT NULL,
	`duration_min` integer,
	`released_at` integer NOT NULL,
	`release_reason` text NOT NULL,
	`release_window` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`filled_by_visit_id` text,
	`filled_by_contact_id` text,
	`filled_at` integer,
	`filled_via` text DEFAULT '' NOT NULL,
	`days_earlier` integer,
	`lost_reason` text DEFAULT '' NOT NULL,
	`closed_at` integer,
	`value_grosze` integer,
	`paused` integer DEFAULT 0 NOT NULL,
	`wave_no` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `slot_releases_visit_id_unique` ON `slot_releases` (`visit_id`);--> statement-breakpoint
CREATE INDEX `idx_slot_releases_status` ON `slot_releases` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `idx_slot_releases_released` ON `slot_releases` (`released_at`);--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `earlier_slot_opt_in` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `same_day_call_opt_in` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `opt_in_source` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `opt_in_at` integer;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `consent_dialog` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `consent_asked_at` integer;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `offers_without_response` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `last_offer_at` integer;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `duration_min` integer;