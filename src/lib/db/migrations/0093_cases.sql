CREATE TABLE `case_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`case_id` text NOT NULL,
	`direction` text NOT NULL,
	`party` text NOT NULL,
	`author_type` text NOT NULL,
	`author_id` text DEFAULT '' NOT NULL,
	`author_name` text DEFAULT '' NOT NULL,
	`channel` text NOT NULL,
	`body` text NOT NULL,
	`status` text NOT NULL,
	`approved_by` text,
	`approved_by_name` text DEFAULT '' NOT NULL,
	`edited_from` text,
	`replaced_at` integer,
	`provider_message_id` text,
	`inbox_message_id` text,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_case_messages_case` ON `case_messages` (`case_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `cases` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`contact_id` text,
	`visit_id` text,
	`category` text NOT NULL,
	`topic` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`awaiting` text DEFAULT '' NOT NULL,
	`assignee_type` text DEFAULT 'agent' NOT NULL,
	`assignee_id` text DEFAULT '' NOT NULL,
	`doctor_name` text DEFAULT '' NOT NULL,
	`routing_confidence` real,
	`routing_basis` text DEFAULT '' NOT NULL,
	`declined_by` text DEFAULT '[]' NOT NULL,
	`due_at` integer,
	`escalation_stage` integer DEFAULT 0 NOT NULL,
	`agent_off` integer DEFAULT 0 NOT NULL,
	`channel` text DEFAULT 'sms' NOT NULL,
	`from_address` text DEFAULT '' NOT NULL,
	`candidates` text DEFAULT '[]' NOT NULL,
	`reply_token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_message_at` integer NOT NULL,
	`closed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cases_number_unique` ON `cases` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `cases_reply_token_unique` ON `cases` (`reply_token`);--> statement-breakpoint
CREATE INDEX `idx_cases_contact` ON `cases` (`contact_id`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `idx_cases_status` ON `cases` (`status`,`due_at`);--> statement-breakpoint
CREATE TABLE `doctor_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`doctor_name` text NOT NULL,
	`doctor_id` text,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`preferred_channel` text DEFAULT 'sms' NOT NULL,
	`sms_enabled` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `doctor_contacts_doctor_name_unique` ON `doctor_contacts` (`doctor_name`);--> statement-breakpoint
CREATE TABLE `patient_recommendations` (
	`id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`visit_id` text,
	`doctor` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`created_by` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_recommendations_contact` ON `patient_recommendations` (`contact_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `relay_bindings` (
	`id` text PRIMARY KEY NOT NULL,
	`doctor_contact_id` text NOT NULL,
	`relay_number` text DEFAULT '' NOT NULL,
	`reply_token` text DEFAULT '' NOT NULL,
	`case_id` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`closed_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_relay_doctor` ON `relay_bindings` (`doctor_contact_id`,`active`);