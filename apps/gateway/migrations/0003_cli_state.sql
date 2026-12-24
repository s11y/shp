CREATE TABLE `adoptions` (
	`app_id` text NOT NULL,
	`kind` text NOT NULL,
	`binding` text NOT NULL,
	`resource_name` text NOT NULL,
	PRIMARY KEY(`app_id`, `kind`, `binding`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
