-- The theme settings lose `accent`, `linkColor` and `profileBox`. A link without a color of its own
-- was showing the studio's `linkColor`, so it gets that color first. The pages go first: they read
-- the setting that the second statement removes.
UPDATE `pages`
SET `sections` = (
	SELECT json_group_array(
		CASE
			WHEN json_extract(`section`.`value`, '$.type') = 'links'
			THEN json_set(`section`.`value`, '$.items', json((
				SELECT json_group_array(
					CASE
						WHEN json_type(`item`.`value`, '$.color') IS NULL
						THEN json_set(`item`.`value`, '$.color', json_extract(`theme`.`settings`, '$.linkColor'))
						ELSE json(`item`.`value`)
					END
				)
				FROM json_each(`section`.`value`, '$.items') AS `item`,
					`themes_settings` AS `theme`
				WHERE `theme`.`studio_id` = `pages`.`studio_id`
			)))
			ELSE json(`section`.`value`)
		END
	)
	FROM json_each(`pages`.`sections`) AS `section`
)
WHERE EXISTS (
		SELECT 1
		FROM `themes_settings` AS `theme`
		WHERE `theme`.`studio_id` = `pages`.`studio_id` AND json_type(`theme`.`settings`, '$.linkColor') IS NOT NULL
	)
	AND EXISTS (
		SELECT 1
		FROM json_each(`pages`.`sections`) AS `section`, json_each(`section`.`value`, '$.items') AS `item`
		WHERE json_extract(`section`.`value`, '$.type') = 'links'
			AND json_type(`item`.`value`, '$.color') IS NULL
	);
--> statement-breakpoint
UPDATE `themes_settings`
SET `settings` = json_remove(`settings`, '$.accent', '$.linkColor', '$.profileBox')
WHERE json_type(`settings`, '$.accent') IS NOT NULL
	OR json_type(`settings`, '$.linkColor') IS NOT NULL
	OR json_type(`settings`, '$.profileBox') IS NOT NULL;
