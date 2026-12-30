INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('shortkit','shortkit','shp-shortkit','{"id":"shortkit","name":"shortkit","resources":{"d1":["DB"]},"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"members"}','dev');
INSERT OR REPLACE INTO app_hosts (hostname, app_id, kind) VALUES ('shortkit.apps.localhost','shortkit','subdomain');
