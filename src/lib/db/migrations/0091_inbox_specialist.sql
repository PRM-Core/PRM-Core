ALTER TABLE `inbox_threads` ADD `triage_doctor` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `inbox_threads` ADD `triage_doctor_basis` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `inbox_threads` ADD `triage_doctor_visit_at` integer;