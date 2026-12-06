import { testWebhook } from "@/server/handlers/settings";
import { api } from "@/server/http";

export const POST = api("admin", ({ who }) => testWebhook(who));
