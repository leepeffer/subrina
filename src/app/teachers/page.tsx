import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, Upload, FileText } from "lucide-react";
import { getTeachers } from "@/lib/data";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import TeachersTable from "@/components/teachers/TeachersTable";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function TeachersPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isReadOnlyDemo = isDemoReadOnlyMode();

  const teachers = await getTeachers();

  return (
    <AppShell>
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Teachers</h1>
        {isReadOnlyDemo ? (
          <div className="text-sm text-gray-500">Read-only demo mode</div>
        ) : (
          <div className="flex gap-3">
            <Link
              href="/teachers/import-schedule"
              className="flex items-center gap-2 px-4 py-2 bg-purple-50 text-purple-700 rounded-lg text-sm font-medium hover:bg-purple-100"
            >
              <FileText size={16} />
              Import Schedules
            </Link>
            <Link
              href="/teachers/import"
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200"
            >
              <Upload size={16} />
              Import Teachers
            </Link>
            <Link
              href="/teachers/new"
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
            >
              <Plus size={16} />
              Add Teacher
            </Link>
          </div>
        )}
      </div>

      {teachers.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-500 mb-4">No teachers added yet.</p>
          {!isReadOnlyDemo ? (
            <div className="flex gap-3 justify-center">
              <Link
                href="/teachers/import-schedule"
                className="px-4 py-2 bg-purple-50 text-purple-700 rounded-lg text-sm font-medium hover:bg-purple-100"
              >
                Import Schedules
              </Link>
              <Link
                href="/teachers/import"
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200"
              >
                Import Teachers
              </Link>
              <Link
                href="/teachers/new"
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
              >
                Add Manually
              </Link>
            </div>
          ) : null}
        </div>
      ) : (
        <TeachersTable teachers={teachers} />
      )}
    </div>
    </AppShell>
  );
}
