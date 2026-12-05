import { ClusterTest, testCluster } from "@/server/handlers/clusters";
import { api, readBody } from "@/server/http";

/** Try a cluster's connection with the settings as typed; nothing is saved. */
export const POST = api("admin", async ({ req }) => testCluster(await readBody(req, ClusterTest)));
