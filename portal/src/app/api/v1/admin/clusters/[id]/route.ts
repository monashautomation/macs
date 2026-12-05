import { deleteCluster, updateCluster } from "@/server/handlers/clusters";
import { api, readBody } from "@/server/http";
import { ClusterInput } from "@/server/services/clusters";

export const PUT = api<{ id: string }>("admin", async ({ who, params, req }) =>
  updateCluster(who, params.id, await readBody(req, ClusterInput)),
);
export const DELETE = api<{ id: string }>("admin", ({ who, params }) => deleteCluster(who, params.id));
