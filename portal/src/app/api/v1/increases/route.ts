import { IncreaseRequest, requestIncrease } from "@/server/handlers/clusters";
import { api, readBody } from "@/server/http";

/** Ask for higher limits on a cluster. */
export const POST = api("member", async ({ who, req }) =>
  Response.json(await requestIncrease(who, await readBody(req, IncreaseRequest)), { status: 201 }),
);
