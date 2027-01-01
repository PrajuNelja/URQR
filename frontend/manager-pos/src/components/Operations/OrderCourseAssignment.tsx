const COURSE_OPTIONS = [1, 2, 3, 4, 5] as const;

export function OrderCourseStagingToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-3 py-2.5 text-xs text-[#5C3D26] dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#F5EEE0]">
      <input
        type="checkbox"
        aria-label="Stage courses"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 accent-[#8A5634]"
      />
      <span className="min-w-0">
        <span className="block font-bold">Stage courses</span>
        <span className="mt-0.5 block text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
          Keep these items off the kitchen queue until a waiter fires each course.
        </span>
      </span>
    </label>
  );
}

export function OrderCourseSelector({
  itemName,
  value,
  onChange,
}: {
  itemName: string;
  value: number;
  onChange: (courseNumber: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs text-[#5C3D26] dark:text-[#F5EEE0]">
      <span className="font-semibold">Course</span>
      <select
        aria-label={`Course for ${itemName}`}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="min-h-8 rounded-lg border border-[#E4D8C3] bg-white px-2.5 text-xs font-semibold text-[#3B2A1E] dark:border-[#43352A] dark:bg-[#1E1712] dark:text-[#F5EEE0]"
      >
        {COURSE_OPTIONS.map((courseNumber) => (
          <option key={courseNumber} value={courseNumber}>
            Course {courseNumber}
          </option>
        ))}
      </select>
    </label>
  );
}
