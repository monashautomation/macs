import { activeIncreases } from "@/server/handlers/clusters";
import { api } from "@/server/http";

/** Raised limits currently in force. Pending requests are under /admin/approvals. */
export const GET = api("admin", () => activeIncreases());
