import { getSettings, SettingsUpdate, updateSettings } from "@/server/handlers/settings";
import { api, readBody } from "@/server/http";

export const GET = api("admin", () => getSettings());
export const PUT = api("admin", async ({ who, req }) =>
  updateSettings(who, await readBody(req, SettingsUpdate)),
);
