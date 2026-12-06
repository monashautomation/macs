import { myRequests } from "@/server/handlers/manage";
import { api } from "@/server/http";

/** What of mine is waiting on a decision. */
export const GET = api("member", ({ who }) => myRequests(who));
