import type { ReactNode } from "react";
import { WorkspaceNav } from "./workspace-nav";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <WorkspaceNav />
      {children}
    </>
  );
}
