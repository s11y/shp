INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('dummya','A','shp-dummy-a','{"id":"dummya","name":"A","resources":{},"protected":["/admin/**"],"access":"admins"}','1'),
 ('dummyb','B','shp-dummy-b','{"id":"dummyb","name":"B","resources":{},"protected":["/admin/**"],"access":"admins"}','1');
INSERT OR REPLACE INTO app_hosts (hostname, app_id, kind) VALUES ('a.apps.localhost','dummya','subdomain'),('b.apps.localhost','dummyb','subdomain');
