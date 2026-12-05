import { reloadClusters } from "@/server/handlers/clusters";
import { api } from "@/server/http";

export const POST = api("admin", ({ who }) => reloadClusters(who));
