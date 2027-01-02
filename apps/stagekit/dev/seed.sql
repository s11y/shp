INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('stagekit','stagekit','shp-stagekit','{"id":"stagekit","name":"stagekit","resources":{"d1":["DB"],"r2":["MEDIA"]},"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"members","spaces":true}','dev');
INSERT OR REPLACE INTO app_hosts (hostname, app_id, kind) VALUES ('stagekit.apps.localhost','stagekit','subdomain');
