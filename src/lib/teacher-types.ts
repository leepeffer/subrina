import type { Teacher, TeacherType } from "@/types";

export const TEACHER_TYPES: TeacherType[] = [
  "secondary_teacher",
  "elementary_teacher",
  "preschool_prek_teacher",
  "teacher_assistant",
  "ell_teacher",
  "specials_teacher",
];

export const TEACHER_TYPE_LABELS: Record<TeacherType, string> = {
  secondary_teacher: "Secondary Teacher",
  elementary_teacher: "Elementary Teacher",
  preschool_prek_teacher: "Pre-K Teacher",
  teacher_assistant: "Teacher Assistant",
  ell_teacher: "ELL Teacher",
  specials_teacher: "Specials Teacher",
};

export function inferTeacherTypeFromLegacyTeacher(teacher: {
  isTeacherAssistant?: boolean;
}): TeacherType {
  return teacher.isTeacherAssistant ? "teacher_assistant" : "secondary_teacher";
}

export function isTeacherAssistantType(teacher: Pick<Teacher, "teacherType">): boolean {
  return teacher.teacherType === "teacher_assistant";
}
