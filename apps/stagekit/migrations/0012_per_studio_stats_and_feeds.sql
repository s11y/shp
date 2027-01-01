PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_page_stats` (
	`studio_id` text NOT NULL,
	`hour` integer NOT NULL,
	`kind` text NOT NULL,
	`target` text DEFAULT '' NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`device` text DEFAULT '' NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`studio_id`, `hour`, `kind`, `target`, `source`, `device`),
	FOREIGN KEY (`studio_id`) REFERENCES `studios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Edited by hand: the old tables have no studio_id. Their rows go to the one studio there is, or nowhere without one.
INSERT INTO `__new_page_stats`("studio_id", "hour", "kind", "target", "source", "device", "count") SELECT `studio`.`id`, "hour", "kind", "target", "source", "device", "count" FROM `page_stats`, (SELECT `id` FROM `studios` LIMIT 1) AS `studio`;--> statement-breakpoint
DROP TABLE `page_stats`;--> statement-breakpoint
ALTER TABLE `__new_page_stats` RENAME TO `page_stats`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_feeds` (
	`studio_id` text NOT NULL,
	`url` text NOT NULL,
	`feed_url` text NOT NULL,
	`items` text NOT NULL,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`studio_id`, `url`),
	FOREIGN KEY (`studio_id`) REFERENCES `studios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_feeds`("studio_id", "url", "feed_url", "items", "checked_at") SELECT `studio`.`id`, "url", "feed_url", "items", "checked_at" FROM `feeds`, (SELECT `id` FROM `studios` LIMIT 1) AS `studio`;--> statement-breakpoint
DROP TABLE `feeds`;--> statement-breakpoint
ALTER TABLE `__new_feeds` RENAME TO `feeds`;