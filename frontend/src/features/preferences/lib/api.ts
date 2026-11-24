// The user's preferences on the server: GET and PUT /api/me/preferences.
import { apiCall } from "../../../lib/api-client";
import type { Preferences } from "./features";

/** The user's preferences; empty features until the first change. */
export function fetchPreferences(): Promise<Preferences> {
  return apiCall<Preferences>("/api/me/preferences");
}

/** Replaces the user's preferences and returns them as stored. */
export function savePreferences(preferences: Preferences): Promise<Preferences> {
  return apiCall<Preferences>("/api/me/preferences", {
    method: "PUT",
    body: JSON.stringify(preferences),
  });
}
