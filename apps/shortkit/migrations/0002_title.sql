-- What the owner calls the link. Visitors never see it. Empty when it has no title.
ALTER TABLE links ADD COLUMN title TEXT NOT NULL DEFAULT '';
