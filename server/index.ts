import { loadConfig } from "./config.ts";
import { createApp } from "./app.ts";
import { Vault } from "./vault.ts";
import { demoProvider } from "./demo.ts";
const config = loadConfig();
const vault = new Vault(config.dataDir, config.key, config.demo);
const { app } = createApp(config, {
  vault,
  provider: config.demo ? demoProvider(vault) : undefined,
});
if (!config.production) {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
const server = app.listen(config.port, config.host, () =>
  console.log(
    `Ray.Land Kontakte läuft auf ${config.appUrl}${config.demo ? " (DEMO)" : ""}`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
