import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import TeacherForm from "@/components/teachers/TeacherForm";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export default async function NewTeacherPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isDemoReadOnlyMode()) redirect("/teachers");

  return (
    <AppShell>
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Add Teacher</h1>
      <TeacherForm />
    </div>
    </AppShell>
  );
}
