PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_page_stats` (
	`hour` integer NOT NULL,
	`kind` text NOT NULL,
	`target` text DEFAULT '' NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`device` text DEFAULT '' NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`hour`, `kind`, `target`, `source`, `device`)
);
--> statement-breakpoint
-- Edited by hand: the generated SELECT also read the two new columns, which the old table does not have.
INSERT INTO `__new_page_stats`(`hour`, `kind`, `target`, `count`) SELECT `hour`, `kind`, `target`, `count` FROM `page_stats`;--> statement-breakpoint
DROP TABLE `page_stats`;--> statement-breakpoint
ALTER TABLE `__new_page_stats` RENAME TO `page_stats`;--> statement-breakpoint
PRAGMA foreign_keys=ON;