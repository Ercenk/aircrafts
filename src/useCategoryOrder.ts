import { useEffect, useState } from "react";
import { fetchCategoryOrder } from "./api";
import { DEFAULT_CATEGORY_ORDER, type CategoryId } from "./categories";

/** Loads GET /categories once per session; keeps the built-in order until then or if it fails. */
export function useCategoryOrder(): readonly CategoryId[] {
  const [order, setOrder] = useState<readonly CategoryId[]>(DEFAULT_CATEGORY_ORDER);

  useEffect(() => {
    const controller = new AbortController();
    fetchCategoryOrder(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setOrder(loaded);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.warn("Unable to load category order", error);
      });
    return () => controller.abort();
  }, []);

  return order;
}
