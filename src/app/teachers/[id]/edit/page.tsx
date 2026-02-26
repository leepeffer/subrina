import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTeacher } from "@/lib/data";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import TeacherForm from "@/components/teachers/TeacherForm";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function EditTeacherPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (isDemoReadOnlyMode()) redirect(`/teachers/${id}`);
  const teacher = await getTeacher(id);
  if (!teacher) notFound();

  return (
    <AppShell>
    <div>
      <div className="flex items-center gap-3 mb-6">
        <Link
          href={`/teachers/${teacher.id}`}
          className="text-gray-400 hover:text-gray-600"
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">
          Edit {teacher.name}
        </h1>
      </div>
      <TeacherForm teacher={teacher} />
    </div>
    </AppShell>
  );
}
