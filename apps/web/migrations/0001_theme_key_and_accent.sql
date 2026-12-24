-- Rows in the old shape ({colors, font}, theme_key 'default') become the 'soft' theme
-- keeping only the old accent. Rows already in the new shape are left alone.
UPDATE `themes_settings`
SET
	`theme_key` = 'soft',
	`settings` = json_object(
		'accent',
		CASE
			WHEN length(json_extract(`settings`, '$.colors.accent')) = 7
				AND substr(json_extract(`settings`, '$.colors.accent'), 1, 1) = '#'
				AND substr(json_extract(`settings`, '$.colors.accent'), 2) NOT GLOB '*[^0-9a-fA-F]*'
			THEN json_extract(`settings`, '$.colors.accent')
			ELSE '#B4533A'
		END
	)
WHERE json_type(`settings`, '$.colors') IS NOT NULL OR `theme_key` = 'default';
