INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('slotkit','slotkit','shp-slotkit','{"id":"slotkit","name":"slotkit","resources":{"d1":["DB"]},"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"members"}','dev');
INSERT OR REPLACE INTO app_hosts (hostname, app_id, kind) VALUES ('slotkit.apps.localhost','slotkit','subdomain');
