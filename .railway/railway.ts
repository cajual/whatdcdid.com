import { defineRailway, github, postgres, project, service } from "railway/iac";

// Apply with `railway config plan`, then `railway config apply`. Variables are
// not managed here: they are set on each service, so no value reaches this
// public repository. docs/wiki/infrastructure.md lists their names.
export default defineRailway(() => {
  // Railway's ID for US East. The config file needs the ID; the alias "us-east" is accepted but never deploys.
  const region = "us-east4-eqdc4a";
  const repository = github("cajual/whatdcdid.com", { branch: "main" });

  const database = postgres("Postgres", {
    region,
    volume: {
      alerts: { usage: { "100": {}, "80": {}, "95": {} } },
      allowOnlineResize: true,
      region,
      sizeMB: 5000,
    },
  });
  database.deploy = { multiRegionConfig: { [region]: { numReplicas: 1 } } };
  database.networking = { privateNetworkEndpoint: "postgres" };

  const web = service("web", {
    source: repository,
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    start: "npm run start",
    // Only the web service applies migrations. A failed migration stops the deploy.
    preDeploy: "npm run db:migrate",
    healthcheck: "/healthz",
    replicas: { [region]: 1 },
  });

  const ingest = service("ingest", {
    source: repository,
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    start: "npm run ingest",
    // Every 30 minutes, UTC. Railway skips a run while the previous one is still going.
    deploy: { cronSchedule: "*/30 * * * *", restartPolicyType: "NEVER" },
    replicas: { [region]: 1 },
  });

  return project("whatdcdid", {
    variables: { managed: false },
    resources: [database, web, ingest],
  });
});
