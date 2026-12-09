"use client";

import { useEffect, useState } from "react";
import { apiBlob } from "@/lib/api";

type State = {
  url: string | null;
  loading: boolean;
  error: string | null;
};

/**
 * Load a protected attachment as an object URL. Private files require a bearer
 * token, so they cannot be rendered with a plain <img src>. The object URL is
 * revoked automatically when the component unmounts or the source changes.
 */
export function useProtectedBlob(path?: string | null): State {
  const [state, setState] = useState<State>({
    url: null,
    loading: Boolean(path),
    error: null,
  });

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!path) {
      setState({ url: null, loading: false, error: null });
      return;
    }

    setState({ url: null, loading: true, error: null });
    apiBlob(path)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setState({
          url: null,
          loading: false,
          error: err instanceof Error ? err.message : "Unable to load file",
        });
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return state;
}
