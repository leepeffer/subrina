import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import AbsenceForm from "@/components/absences/AbsenceForm";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export default async function NewAbsencePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isDemoReadOnlyMode()) redirect("/absences");

  return (
    <AppShell>
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">
        Report Absence
      </h1>
      <AbsenceForm />
    </div>
    </AppShell>
  );
}
