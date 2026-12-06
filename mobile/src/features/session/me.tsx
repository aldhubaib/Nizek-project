import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";

const MeContext = createContext<Me | null>(null);

export function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>;
}

/** The signed-in person as the panel knows them. Only valid under MeProvider. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe() outside of MeProvider");
  return me;
}

export function useIsClient(): boolean {
  return useMe().user.systemRole === "CLIENT";
}

export const ME_QUERY_KEY = ["me"] as const;

export function useMeQuery(enabled: boolean) {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: api.me,
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: (count, err) => {
      const status = (err as { status?: number }).status ?? 0;
      if (status === 401 || status === 403) return false;
      return count < 2;
    },
  });
}
