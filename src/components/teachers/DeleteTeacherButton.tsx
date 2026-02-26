"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

interface Props {
  teacherId: string;
  teacherName: string;
}

export default function DeleteTeacherButton({ teacherId, teacherName }: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);

  async function handleDelete() {
    const res = await fetch(`/api/teachers/${teacherId}`, { method: "DELETE" });
    if (res.ok) {
      router.push("/teachers");
    }
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-red-600">Delete {teacherName}?</span>
        <button
          onClick={handleDelete}
          className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm hover:bg-red-700"
        >
          Yes
        </button>
        <button
          onClick={() => setConfirming(false)}
          className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
        >
          No
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-600 rounded-lg text-sm font-medium hover:bg-red-100"
    >
      <Trash2 size={14} />
      Delete
    </button>
  );
}
