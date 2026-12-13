import "server-only";

/**
 * Students are asked for their school only when STUDENT_SCHOOL_PICKER_ENABLED is exactly "true".
 * Keep it off in production until the Ministry's official school list replaces the test schools.
 */
export function schoolPickerEnabled() {
  return process.env.STUDENT_SCHOOL_PICKER_ENABLED === "true";
}
