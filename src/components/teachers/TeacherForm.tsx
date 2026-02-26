"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ScheduleGrid from "./ScheduleGrid";
import { DEFAULT_SUBJECTS, PERIODS } from "@/lib/constants";
import { cleanTeacherNotesForDisplay } from "@/lib/teacher-notes";
import { TEACHER_TYPE_LABELS, TEACHER_TYPES } from "@/lib/teacher-types";
import type {
  Period,
  ScheduleEntry,
  ScheduleProfile,
  Teacher,
  TeacherType,
} from "@/types";

interface TeacherFormProps {
  teacher?: Teacher;
}

export default function TeacherForm({ teacher }: TeacherFormProps) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [name, setName] = useState(teacher?.name ?? "");
  const [nickname, setNickname] = useState(teacher?.nickname ?? "");
  const [email, setEmail] = useState(teacher?.email ?? "");
  const [phone, setPhone] = useState(teacher?.phone ?? "");
  const [subjects, setSubjects] = useState<string[]>(teacher?.subjects ?? []);
  const [customSubject, setCustomSubject] = useState("");
  const [teacherType, setTeacherType] = useState<TeacherType>(
    teacher?.teacherType ?? "secondary_teacher"
  );
  const [scheduleProfileId, setScheduleProfileId] = useState(
    teacher?.scheduleProfileId ?? ""
  );
  const [schedule, setSchedule] = useState<ScheduleEntry[]>(
    teacher?.schedule ?? []
  );
  const [scheduleProfiles, setScheduleProfiles] = useState<ScheduleProfile[]>([]);
  const [defaultProfileByTeacherType, setDefaultProfileByTeacherType] = useState<
    Partial<Record<TeacherType, string>>
  >({});
  const [subjectCatalog, setSubjectCatalog] = useState<string[]>(DEFAULT_SUBJECTS);
  const [maxSubs, setMaxSubs] = useState(teacher?.maxSubsPerWeek ?? 5);
  const [notes, setNotes] = useState(
    cleanTeacherNotesForDisplay(teacher?.notes ?? "")
  );

  useEffect(() => {
    let isMounted = true;

    fetch("/api/semester")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted || !data) return;
        setScheduleProfiles(Array.isArray(data.scheduleProfiles) ? data.scheduleProfiles : []);
        setDefaultProfileByTeacherType(
          data.defaultScheduleProfileByTeacherType ?? {}
        );
      })
      .catch(() => {
        if (!isMounted) return;
        setScheduleProfiles([]);
        setDefaultProfileByTeacherType({});
      });

    fetch("/api/settings/subjects")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted) return;
        const subjects = Array.isArray(data?.subjects)
          ? data.subjects.filter((subject: unknown): subject is string => typeof subject === "string")
          : [];
        if (subjects.length > 0) {
          setSubjectCatalog(subjects);
        } else {
          setSubjectCatalog(DEFAULT_SUBJECTS);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setSubjectCatalog(DEFAULT_SUBJECTS);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const effectiveProfileId =
    scheduleProfileId ||
    defaultProfileByTeacherType[teacherType] ||
    "secondary";
  const effectiveProfile = useMemo(
    () =>
      scheduleProfiles.find((profile) => profile.id === effectiveProfileId) ??
      scheduleProfiles[0],
    [effectiveProfileId, scheduleProfiles]
  );
  const periodNumbers = useMemo(
    () =>
      effectiveProfile
        ? (effectiveProfile.periodTimes.map((_, index) => index + 1) as Period[])
        : PERIODS,
    [effectiveProfile]
  );

  function toggleSubject(subject: string) {
    setSubjects((prev) =>
      prev.includes(subject)
        ? prev.filter((s) => s !== subject)
        : [...prev, subject]
    );
  }

  function addCustomSubject() {
    const trimmed = customSubject.trim();
    const key = trimmed.toLowerCase();
    const exists = subjects.some((subject) => subject.toLowerCase() === key);
    if (trimmed && !exists) {
      setSubjects((prev) => [...prev, trimmed]);
      setCustomSubject("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");

    const body = {
      name,
      nickname: nickname.trim(),
      email: email.trim(),
      phone: phone.trim(),
      teacherType,
      scheduleProfileId: scheduleProfileId || undefined,
      subjects,
      schedule,
      availabilityPreferences: teacher?.availabilityPreferences ?? {
        preferNot: [],
        preferYes: [],
      },
      maxSubsPerWeek: maxSubs,
      notes,
    };

    try {
      const url = teacher ? `/api/teachers/${teacher.id}` : "/api/teachers";
      const method = teacher ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save teacher");
      }

      const saved = await res.json();
      router.push(`/teachers/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8 max-w-4xl">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Basic Info */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Basic Information
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Nickname
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Optional nickname"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Phone (WhatsApp)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1234567890"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Teacher Type *
            </label>
            <select
              value={teacherType}
              onChange={(e) => setTeacherType(e.target.value as TeacherType)}
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              {TEACHER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {TEACHER_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Schedule Profile Override
            </label>
            <select
              value={scheduleProfileId}
              onChange={(e) => setScheduleProfileId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="">
                Default ({defaultProfileByTeacherType[teacherType] ?? "secondary"})
              </option>
              {scheduleProfiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name} ({profile.id})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Max Subs Per Week
            </label>
            <input
              type="number"
              value={maxSubs}
              onChange={(e) => setMaxSubs(Number(e.target.value))}
              min={0}
              max={40}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        </div>
      </section>

      {/* Subjects */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-2">
          Cannot Substitute Subjects
        </h2>
        <p className="text-sm text-gray-600 mb-3">
          Select subjects this teacher cannot substitute for. Leave empty if
          this teacher can sub all subjects.
        </p>
        <div className="flex flex-wrap gap-2 mb-3">
          {subjectCatalog.map((subject) => (
            <button
              key={subject}
              type="button"
              onClick={() => toggleSubject(subject)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                subjects.includes(subject)
                  ? "bg-blue-100 text-blue-800 border border-blue-300"
                  : "bg-gray-100 text-gray-600 border border-gray-200 hover:bg-gray-200"
              }`}
            >
              {subject}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={customSubject}
            onChange={(e) => setCustomSubject(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustomSubject())}
            placeholder="Add custom subject..."
            className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="button"
            onClick={addCustomSubject}
              className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
          >
            Add
          </button>
        </div>
        {subjects.length > 0 && (
          <div className="mt-3">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-2">
              Selected Restrictions
            </p>
            <div className="flex flex-wrap gap-2">
              {subjects.map((subject) => (
                <button
                  key={subject}
                  type="button"
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
                  onClick={() => toggleSubject(subject)}
                >
                  {subject} x
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Schedule */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Weekly Schedule
        </h2>
        <p className="text-sm text-gray-600 mb-3">
          Mark the periods when this teacher is busy (teaching their own
          classes). Use right-click on filled cells to mark hybrid periods that
          do not require a sub. Recess/lunch rows are placeholders and are
          treated as available unless you fill them.
        </p>
        <ScheduleGrid
          schedule={schedule}
          onChange={setSchedule}
          periodNumbers={periodNumbers}
          periodLabels={effectiveProfile?.periodLabels}
          periodTimes={effectiveProfile?.periodTimes}
          subjectOptions={subjectCatalog}
        />
      </section>

      {/* Notes */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Notes</h2>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          placeholder="Any additional notes about this teacher..."
        />
      </section>

      {/* Submit */}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Saving..." : teacher ? "Update Teacher" : "Add Teacher"}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
