import {
  catchNavigations,
  configureMotion,
  fade,
  routerStarted,
} from "@odyn/next-motion";
import { isPageRoute } from "@/lib/commerce/app-routes";

configureMotion({
  isPageRoute,
  defaultTransition: fade,
});

catchNavigations();

export const onRouterTransitionStart = routerStarted;
