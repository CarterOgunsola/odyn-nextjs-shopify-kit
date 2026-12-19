import type { ReactNode } from "react";

export default function Template({ children }: { children: ReactNode }) {
  return <div data-page="">{children}</div>;
}
