INSERT OR REPLACE INTO apps (id, name, worker_name, manifest, version) VALUES
 ('mailkit','mailkit','shp-mailkit','{"id":"mailkit","name":"mailkit","resources":{"d1":["DB"]},"secrets":["RESEND_API_KEY"],"protected":["/admin/**","/admin.data"],"admin":"/admin","access":"admins"}','dev');
INSERT OR REPLACE INTO app_hosts (hostname, app_id, kind, public_only) VALUES ('mailkit.apps.localhost','mailkit','subdomain',0);
