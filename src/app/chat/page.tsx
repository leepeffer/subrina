import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import SubrinaChat from "@/components/chat/SubrinaChat";
import { getSessionUser } from "@/lib/auth";
import { isDemoAIDisabled } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isAIDisabled = isDemoAIDisabled();

  return (
    <AppShell>
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Chat</h1>
          <p className="text-sm text-gray-500 mt-1">
            Talk directly to Subrina for absence operations and school coverage
            questions.
          </p>
        </div>
        {isAIDisabled ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
            Chat is disabled in this demo environment.
          </div>
        ) : (
          <SubrinaChat />
        )}
      </div>
    </AppShell>
  );
}
