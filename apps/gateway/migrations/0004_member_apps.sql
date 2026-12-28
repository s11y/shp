CREATE TABLE `member_apps` (
	`user_id` text NOT NULL,
	`app_id` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`user_id`, `app_id`),
	FOREIGN KEY (`user_id`) REFERENCES `members`(`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Until now every member could open every app that lets members in. Keep that for the people already here.
INSERT INTO `member_apps` (`user_id`, `app_id`, `role`)
SELECT m.`user_id`, a.`id`, 'member' FROM `members` m, `apps` a
WHERE m.`role` = 'member' AND json_extract(a.`manifest`, '$.access') = 'members';
