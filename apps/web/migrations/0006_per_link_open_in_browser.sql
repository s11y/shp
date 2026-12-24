-- `openInBrowser` moves from the theme settings to each link and SNS account. A studio that had it on
-- gets it on all of them. The pages go first: they read the setting that the second statement removes.
UPDATE `pages`
SET `sections` = (
	SELECT json_group_array(
		CASE json_extract(`section`.`value`, '$.type')
			WHEN 'links'
			THEN json_set(`section`.`value`, '$.items', json((
				SELECT json_group_array(json_set(`item`.`value`, '$.openInBrowser', json('true')))
				FROM json_each(`section`.`value`, '$.items') AS `item`
			)))
			WHEN 'sns'
			THEN json_set(`section`.`value`, '$.accounts', json((
				SELECT json_group_array(json_set(`account`.`value`, '$.openInBrowser', json('true')))
				FROM json_each(`section`.`value`, '$.accounts') AS `account`
			)))
			ELSE json(`section`.`value`)
		END
	)
	FROM json_each(`pages`.`sections`) AS `section`
)
WHERE EXISTS (
	SELECT 1
	FROM `themes_settings` AS `theme`
	WHERE `theme`.`studio_id` = `pages`.`studio_id` AND json_type(`theme`.`settings`, '$.openInBrowser') = 'true'
);
--> statement-breakpoint
UPDATE `themes_settings`
SET `settings` = json_remove(`settings`, '$.openInBrowser')
WHERE json_type(`settings`, '$.openInBrowser') IS NOT NULL;
