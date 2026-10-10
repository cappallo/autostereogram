# Deployment on Ash

The authoritative checkout is `/home/tc/autostereogram` on Ash (Ubuntu WSL, SSH 2222). https://magic.by.tc serves its `build/` directory. Source, existing dependencies, configuration and the compiled site were preserved during migration on October 10, 2026.

Run `npm run build` in this checkout on Ash to publish; use `npm ci` first when dependencies need installation. Building in the retained Phoenix copy no longer changes the public site. There is no deployment CI or application backend.

Phoenix retains public HTTPS and certificate renewal during migration and proxies this site to Ash port 18081. The current Ash vhost is `deploy/magic.by.tc.migration.conf`; the full HTTPS template is `deploy/magic.by.tc.conf` for the later gateway handoff. Validate nginx before reloading. The normal Ash static-site backup includes this source and compiled site.
