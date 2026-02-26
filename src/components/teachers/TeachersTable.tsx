"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TEACHER_TYPE_LABELS, TEACHER_TYPES } from "@/lib/teacher-types";
import type { Teacher, TeacherType } from "@/types";

type SortOption =
  | "name_asc"
  | "name_desc"
  | "busy_desc"
  | "busy_asc"
  | "max_subs_desc"
  | "max_subs_asc";

interface TeachersTableProps {
  teachers: Teacher[];
}

function typeBadgeClass(type: TeacherType): string {
  switch (type) {
    case "teacher_assistant":
      return "bg-purple-50 text-purple-700";
    case "secondary_teacher":
      return "bg-green-50 text-green-700";
    case "elementary_teacher":
      return "bg-blue-50 text-blue-700";
    case "ell_teacher":
      return "bg-amber-50 text-amber-700";
    case "specials_teacher":
      return "bg-pink-50 text-pink-700";
    default:
      return "bg-gray-50 text-gray-700";
  }
}

export default function TeachersTable({ teachers }: TeachersTableProps) {
  const [sortBy, setSortBy] = useState<SortOption>("name_asc");
  const [search, setSearch] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<TeacherType[]>([]);

  function toggleType(type: TeacherType) {
    setSelectedTypes((previous) =>
      previous.includes(type)
        ? previous.filter((existing) => existing !== type)
        : [...previous, type]
    );
  }

  const filteredTeachers = useMemo(() => {
    const query = search.trim().toLowerCase();

    let rows = teachers.filter((teacher) => {
      const matchesSearch =
        query.length === 0 ||
        teacher.name.toLowerCase().includes(query) ||
        teacher.email.toLowerCase().includes(query);
      if (!matchesSearch) return false;

      const matchesType =
        selectedTypes.length === 0 || selectedTypes.includes(teacher.teacherType);
      if (!matchesType) return false;

      return true;
    });

    rows = [...rows].sort((left, right) => {
      switch (sortBy) {
        case "name_asc":
          return left.name.localeCompare(right.name);
        case "name_desc":
          return right.name.localeCompare(left.name);
        case "busy_desc":
          return right.schedule.length - left.schedule.length;
        case "busy_asc":
          return left.schedule.length - right.schedule.length;
        case "max_subs_desc":
          return right.maxSubsPerWeek - left.maxSubsPerWeek;
        case "max_subs_asc":
          return left.maxSubsPerWeek - right.maxSubsPerWeek;
        default:
          return left.name.localeCompare(right.name);
      }
    });

    return rows;
  }, [
    search,
    selectedTypes,
    sortBy,
    teachers,
  ]);

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="border-b border-gray-200 bg-gray-50 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Search Name/Email
            </label>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search..."
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Sort
            </label>
            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortOption)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="name_asc">Name A-Z</option>
              <option value="name_desc">Name Z-A</option>
              <option value="busy_desc">Busiest to Least Busy</option>
              <option value="busy_asc">Least Busy to Busiest</option>
              <option value="max_subs_desc">Max Subs High-Low</option>
              <option value="max_subs_asc">Max Subs Low-High</option>
            </select>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-gray-600 mb-2">Teacher Type</p>
          <div className="flex flex-wrap gap-2">
            {TEACHER_TYPES.map((type) => {
              const selected = selectedTypes.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                    selected
                      ? "bg-blue-100 text-blue-800 border-blue-300"
                      : "bg-white text-gray-600 border-gray-300 hover:bg-gray-100"
                  }`}
                >
                  {TEACHER_TYPE_LABELS[type]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {filteredTeachers.length === 0 ? (
        <div className="p-8 text-center text-sm text-gray-500">
          No teachers match the current filters.
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-left px-4 py-3 font-medium text-gray-600">
                Name
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">
                Email
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">
                Cannot Sub
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">
                Type
              </th>
              <th className="text-center px-4 py-3 font-medium text-gray-600">
                Busy Periods
              </th>
              <th className="text-center px-4 py-3 font-medium text-gray-600">
                Max Subs/Week
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredTeachers.map((teacher) => (
              <tr
                key={teacher.id}
                className="border-b border-gray-100 hover:bg-gray-50"
              >
                <td className="px-4 py-3">
                  <Link
                    href={`/teachers/${teacher.id}`}
                    className="text-blue-600 font-medium hover:underline"
                  >
                    {teacher.name}
                  </Link>
                </td>
                <td className="px-4 py-3 text-gray-600">{teacher.email}</td>
                <td className="px-4 py-3">
                  {teacher.subjects.length === 0 ? (
                    <span className="text-xs text-gray-500">Can sub all</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {teacher.subjects.slice(0, 3).map((subject) => (
                        <span
                          key={subject}
                          className="px-2 py-0.5 bg-red-50 text-red-700 rounded text-xs"
                        >
                          {subject}
                        </span>
                      ))}
                      {teacher.subjects.length > 3 && (
                        <span className="text-xs text-gray-400">
                          +{teacher.subjects.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded text-xs ${typeBadgeClass(
                      teacher.teacherType
                    )}`}
                  >
                    {TEACHER_TYPE_LABELS[teacher.teacherType]}
                  </span>
                </td>
                <td className="px-4 py-3 text-center text-gray-600">
                  {teacher.schedule.length}
                </td>
                <td className="px-4 py-3 text-center text-gray-600">
                  {teacher.maxSubsPerWeek}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
