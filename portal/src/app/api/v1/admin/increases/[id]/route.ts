import { IncreaseReview, reviewIncrease, revokeIncrease } from "@/server/handlers/clusters";
import { api, readBody } from "@/server/http";

export const POST = api<{ id: string }>("admin", async ({ who, params, req }) =>
  reviewIncrease(who, params.id, await readBody(req, IncreaseReview)),
);
export const DELETE = api<{ id: string }>("admin", ({ who, params }) => revokeIncrease(who, params.id));
