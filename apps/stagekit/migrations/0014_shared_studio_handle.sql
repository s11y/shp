-- The shared studio is at `/`, so it must not hold a name that someone could want. Until now it had one made from the
-- first operator's name. Same value as SHARED_HANDLE in src/domain/handle.ts.
UPDATE `studios` SET `handle` = '/' WHERE `id` = (SELECT `id` FROM `studios` WHERE `owner_id` IS NULL LIMIT 1);
