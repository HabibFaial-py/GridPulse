import type { ReactNode } from "react";
import { WorkspaceNav } from "./workspace-nav";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="workspace-frame">
      <WorkspaceNav />
      <div className="workspace-content">{children}</div>
    </div>
  );
}
