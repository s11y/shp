INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('slotkit','Slotkit','shp-slotkit','{"id":"slotkit","name":"Slotkit","resources":{"d1":["DB"]},"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"members"}','dev');
INSERT OR REPLACE INTO app_hosts VALUES ('slotkit.apps.localhost','slotkit','subdomain');
