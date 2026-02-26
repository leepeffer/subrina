import Sidebar from "./Sidebar";
import { AppModeProvider } from "./AppModeProvider";
import { getAppModeFlags } from "@/lib/demo-mode";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const flags = getAppModeFlags();

  return (
    <AppModeProvider flags={flags}>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1 p-8 overflow-auto">
          {flags.demoReadOnly ? (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Demo mode is read-only. Create, update, and delete actions are disabled.
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </AppModeProvider>
  );
}
