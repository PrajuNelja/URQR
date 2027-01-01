export function applyOrderCourseAssignment<T extends object>(
  lines: T[],
  staged: boolean,
  courseNumber: number,
): Array<T & { courseNumber?: number }> {
  return staged
    ? lines.map((line) => ({ ...line, courseNumber }))
    : lines;
}
