import "server-only";

import { MOCK_GRADE, MOCK_SUBJECT } from "@/lib/mock-exam";
import type { Student } from "@/server/session";

/**
 * Mock exams are hidden unless MOCK_EXAMS_ENABLED is exactly "true".
 * While off, the Revision card is hidden and every mock page and API returns 404.
 */
export function mockExamsEnabled() {
  return process.env.MOCK_EXAMS_ENABLED === "true";
}

/** Whether this student may see and sit mock exams: switch on, Grade 9, studies Mathematics. */
export function canUseMocks(student: Pick<Student, "profile" | "subjects">): boolean {
  return mockExamsEnabled() && student.profile.grade === MOCK_GRADE && student.subjects.includes(MOCK_SUBJECT);
}
