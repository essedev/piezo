// Which optional features are on, read once from the server and shared by every component
// through TanStack Query; a change shows at once and goes back if the server refuses it.
import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Locale } from "@engine/locale";
import { chooseLocale, rememberLocale, takeLocaleChoice } from "../../../lib/locale";
import { fetchPreferences, savePreferences } from "../lib/api";
import { featureOn, type FeatureId, type Preferences } from "../lib/features";

const PREFERENCES_KEY = ["preferences"] as const;

/** Whether each feature is on, the way to turn one on or off, and the last failed change. */
export interface Features {
  on: (id: FeatureId) => boolean;
  set: (id: FeatureId, on: boolean) => void;
  error: Error | null;
}

/** The user's preferences and the way to change some of them, shown at once. */
function usePreferences() {
  const client = useQueryClient();
  // Until the answer comes, and if it never does, every feature is on, as for a new user.
  const query = useQuery({ queryKey: PREFERENCES_KEY, queryFn: fetchPreferences });
  const mutation = useMutation({
    mutationFn: savePreferences,
    onMutate: async (next: Preferences) => {
      await client.cancelQueries({ queryKey: PREFERENCES_KEY });
      const previous = client.getQueryData<Preferences>(PREFERENCES_KEY);
      client.setQueryData(PREFERENCES_KEY, next);
      return { previous };
    },
    onError: (_error, _next, context) => {
      client.setQueryData(PREFERENCES_KEY, context?.previous);
    },
    onSuccess: (stored) => client.setQueryData(PREFERENCES_KEY, stored),
  });
  // The whole preferences go back to the server: what is not changed stays as it is.
  const update = (change: (current: Preferences) => Preferences) =>
    mutation.mutate(change(client.getQueryData<Preferences>(PREFERENCES_KEY) ?? { features: {} }));
  return { data: query.data, update, error: mutation.error };
}

export function useFeatures(): Features {
  const preferences = usePreferences();
  return {
    on: (id) => featureOn(preferences.data, id),
    set: (id, on) =>
      preferences.update((current) => ({
        ...current,
        features: { ...current.features, [id]: on },
      })),
    error: preferences.error,
  };
}

/** The way to change the language of the page and keep the choice with the account. */
export function useLanguage() {
  const preferences = usePreferences();
  return {
    set: (language: Locale) => {
      chooseLocale(language);
      preferences.update((current) => ({ ...current, language }));
    },
    error: preferences.error,
  };
}

/**
 * Brings the page and the account to the same language, once the preferences are here: a choice
 * made on this browser before the login goes to the account, otherwise the account's is shown.
 */
export function useAccountLanguage(): void {
  const { data, update } = usePreferences();
  const settled = useRef(false);
  useEffect(() => {
    if (!data || settled.current) return;
    settled.current = true;
    const chosen = takeLocaleChoice();
    if (chosen && chosen !== data.language) update((current) => ({ ...current, language: chosen }));
    else if (data.language) rememberLocale(data.language);
  }, [data, update]);
}

/** The user's novelty threshold of drafts, once known, and the way to change it. */
export function useNoveltyThreshold(fallback: number) {
  const preferences = usePreferences();
  return {
    value: preferences.data?.novelty_threshold ?? fallback,
    set: (value: number) =>
      preferences.update((current) => ({ ...current, novelty_threshold: value })),
    error: preferences.error,
  };
}
