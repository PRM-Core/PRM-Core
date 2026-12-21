ALTER TABLE `contact_visits` ADD `confirm_status` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `confirm_asked_at` integer;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `confirm_repeated_at` integer;--> statement-breakpoint
ALTER TABLE `contact_visits` ADD `confirm_answered_at` integer;--> statement-breakpoint
ALTER TABLE `doctor_contacts` ADD `substitute_id` text DEFAULT '' NOT NULL;