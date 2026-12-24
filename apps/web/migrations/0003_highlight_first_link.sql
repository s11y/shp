-- Themes used to style the first link of a links section by position. That is now the item's
-- `highlight` flag, so set it where the highlight was showing. Items that already have the flag
-- are left alone.
UPDATE `pages`
SET `sections` = (
	SELECT json_group_array(
		CASE
			WHEN json_extract(`value`, '$.type') = 'links'
				AND json_type(`value`, '$.items[0]') = 'object'
				AND json_type(`value`, '$.items[0].highlight') IS NULL
			THEN json_set(`value`, '$.items[0].highlight', json('true'))
			ELSE json(`value`)
		END
	)
	FROM json_each(`pages`.`sections`)
)
WHERE EXISTS (
	SELECT 1
	FROM json_each(`pages`.`sections`)
	WHERE json_extract(`value`, '$.type') = 'links'
		AND json_type(`value`, '$.items[0]') = 'object'
		AND json_type(`value`, '$.items[0].highlight') IS NULL
);
