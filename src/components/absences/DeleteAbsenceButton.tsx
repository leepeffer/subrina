"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

interface Props {
  absenceId: string;
  teacherName: string;
  dateLabel: string;
}

export default function DeleteAbsenceButton({
  absenceId,
  teacherName,
  dateLabel,
}: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    setDeleting(true);
    setError("");

    try {
      const response = await fetch(`/api/absences/${absenceId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "Failed to delete absence");
      }

      router.push("/absences");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete absence");
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-red-600">
          Delete {teacherName} on {dateLabel}?
        </span>
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm hover:bg-red-700 disabled:opacity-60"
        >
          {deleting ? "Deleting..." : "Yes"}
        </button>
        <button
          onClick={() => {
            setConfirming(false);
            setError("");
          }}
          disabled={deleting}
          className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200 disabled:opacity-60"
        >
          No
        </button>
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-600 rounded-lg text-sm font-medium hover:bg-red-100"
    >
      <Trash2 size={14} />
      Delete Absence
    </button>
  );
}
