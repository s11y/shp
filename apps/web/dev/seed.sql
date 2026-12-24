INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('stagekit','Stagekit','shp-stagekit','{"id":"stagekit","name":"Stagekit","resources":{"d1":["DB"],"r2":["MEDIA"]},"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"members"}','dev');
INSERT OR REPLACE INTO app_hosts VALUES ('stagekit.apps.localhost','stagekit','subdomain');
