"use client";

import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, type ComponentProps } from "react";
import { boot, committed } from "./engine";
import { hold } from "./ready";

export function MotionStage() {
  const router = useRouter();
  const pathname = usePathname();

  useLayoutEffect(() => {
    boot(router);
  }, [router]);

  useLayoutEffect(() => {
    committed(pathname);
  }, [pathname]);

  return null;
}

export type MotionLinkProps = ComponentProps<typeof NextLink> & {
  transition?: string;
  picture?: string;
};

export function MotionLink({
  transition,
  picture,
  replace,
  scroll,
  ...props
}: MotionLinkProps) {
  return (
    <NextLink
      replace={replace}
      scroll={scroll}
      data-transition={transition}
      data-replace={replace ? "" : undefined}
      data-scroll={scroll === false ? "false" : undefined}
      data-picture={picture}
      {...props}
    />
  );
}

export function Hold() {
  useLayoutEffect(() => hold(), []);
  return null;
}
