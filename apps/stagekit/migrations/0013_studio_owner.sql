ALTER TABLE `studios` ADD `owner_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `studios_owner_id_unique` ON `studios` (`owner_id`);