CREATE TABLE `feeds` (
	`url` text PRIMARY KEY NOT NULL,
	`feed_url` text NOT NULL,
	`items` text NOT NULL,
	`checked_at` integer NOT NULL
);
