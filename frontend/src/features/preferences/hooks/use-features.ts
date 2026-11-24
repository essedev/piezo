// Which optional features are on, read once from the server and shared by every component
// through TanStack Query; a change shows at once and goes back if the server refuses it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchPreferences, savePreferences } from "../lib/api";
import { featureOn, type FeatureId, type Preferences } from "../lib/features";

const PREFERENCES_KEY = ["preferences"] as const;

/** Whether each feature is on, the way to turn one on or off, and the last failed change. */
export interface Features {
  on: (id: FeatureId) => boolean;
  set: (id: FeatureId, on: boolean) => void;
  error: Error | null;
}

export function useFeatures(): Features {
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
  return {
    on: (id) => featureOn(query.data, id),
    set: (id, on) => {
      const current = client.getQueryData<Preferences>(PREFERENCES_KEY) ?? { features: {} };
      mutation.mutate({ features: { ...current.features, [id]: on } });
    },
    error: mutation.error,
  };
}
