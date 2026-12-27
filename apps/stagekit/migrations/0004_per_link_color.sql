-- A link's `highlight` flag becomes a color of its own. A highlighted link gets the color it was
-- showing: the studio's highlight color, else its theme's default highlight (soft: the accent,
-- pop: #2f5fe0, editorial: no fill, so no color). `highlight` is then removed from every item.
-- The pages go first: they read the highlight color that the second statement removes.
UPDATE `pages`
SET `sections` = (
	SELECT json_group_array(
		CASE
			WHEN json_extract(`section`.`value`, '$.type') = 'links'
			THEN json_set(`section`.`value`, '$.items', json((
				SELECT json_group_array(
					CASE
						WHEN json_extract(`item`.`value`, '$.highlight') AND `shown`.`color` IS NOT NULL
						THEN json_set(json_remove(`item`.`value`, '$.highlight'), '$.color', `shown`.`color`)
						ELSE json_remove(`item`.`value`, '$.highlight')
					END
				)
				FROM json_each(`section`.`value`, '$.items') AS `item`,
				(
					-- A studio without a settings row renders as soft with its default accent.
					SELECT COALESCE(
						json_extract(`theme`.`settings`, '$.highlightColor'),
						CASE COALESCE(`theme`.`theme_key`, 'soft')
							WHEN 'soft' THEN COALESCE(json_extract(`theme`.`settings`, '$.accent'), '#B4533A')
							WHEN 'pop' THEN '#2f5fe0'
						END
					) AS `color`
					FROM (SELECT 1)
					LEFT JOIN `themes_settings` AS `theme` ON `theme`.`studio_id` = `pages`.`studio_id`
				) AS `shown`
			)))
			ELSE json(`section`.`value`)
		END
	)
	FROM json_each(`pages`.`sections`) AS `section`
)
WHERE EXISTS (
	SELECT 1
	FROM json_each(`pages`.`sections`) AS `section`, json_each(`section`.`value`, '$.items') AS `item`
	WHERE json_extract(`section`.`value`, '$.type') = 'links'
		AND json_type(`item`.`value`, '$.highlight') IS NOT NULL
);
--> statement-breakpoint
UPDATE `themes_settings`
SET `settings` = json_remove(`settings`, '$.highlightColor')
WHERE json_type(`settings`, '$.highlightColor') IS NOT NULL;
