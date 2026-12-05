import { adminClusters, ClusterCreate, createCluster } from "@/server/handlers/clusters";
import { api, readBody } from "@/server/http";

export const GET = api("admin", () => adminClusters());
export const POST = api("admin", async ({ who, req }) =>
  Response.json(await createCluster(who, await readBody(req, ClusterCreate)), { status: 201 }),
);
