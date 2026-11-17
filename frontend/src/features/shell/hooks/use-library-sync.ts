import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { LIBRARY_KEY } from "../../documents/hooks/use-library";

// "Le mie patch" changed on the server (a save, a rename, a delete, from this page or another):
// the list is asked again. `events` grows with every "document" message of the live session.
export function useLibrarySync(events: number) {
  const client = useQueryClient();
  useEffect(() => {
    if (events > 0) void client.invalidateQueries({ queryKey: LIBRARY_KEY });
  }, [events, client]);
}
