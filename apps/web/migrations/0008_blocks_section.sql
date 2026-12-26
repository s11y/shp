-- A `links` section becomes a `blocks` section: its `items` become `blocks`, in the same order, and
-- each one says it is a link. Other sections are left alone.
UPDATE `pages`
SET `sections` = (
	SELECT json_group_array(
		CASE json_extract(`section`.`value`, '$.type')
			WHEN 'links'
			THEN json_set(json_remove(`section`.`value`, '$.items'), '$.type', 'blocks', '$.blocks', json((
				SELECT json_group_array(json_set(`item`.`value`, '$.kind', 'link'))
				FROM json_each(`section`.`value`, '$.items') AS `item`
			)))
			ELSE json(`section`.`value`)
		END
	)
	FROM json_each(`pages`.`sections`) AS `section`
)
WHERE EXISTS (
	SELECT 1
	FROM json_each(`pages`.`sections`)
	WHERE json_extract(`value`, '$.type') = 'links'
);
