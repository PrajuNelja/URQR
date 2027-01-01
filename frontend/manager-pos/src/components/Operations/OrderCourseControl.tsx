import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3, Flame, LoaderCircle } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import { fireOrderCourse, listOrderCourses } from "../../pages/Table_Management/Components/Operations/operationsApi";

export function OrderCourseControl({ orderId, orderNumber }: { orderId: string; orderNumber?: string }) {
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase());
  const query = useQuery({
    queryKey: ["order-courses", orderId],
    queryFn: () => listOrderCourses(orderId),
    enabled: Boolean(orderId) && ["MANAGER", "ROLE_MANAGER", "WAITER", "ROLE_WAITER"].includes(role ?? ""),
    staleTime: 10_000,
  });
  const fire = useMutation({
    mutationFn: (courseNumber: number) => fireOrderCourse(orderId, courseNumber),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["order-courses", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
        queryClient.invalidateQueries({ queryKey: ["kitchen"] }),
      ]);
    },
  });

  if (query.isLoading) return null;
  if (query.isError) return <p className="mt-2 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-xs font-semibold text-[#92400E]">Course status could not be loaded.</p>;
  const courses = (query.data ?? []).filter((course) => course.itemCount > 0);
  if (courses.length === 0) return null;
  const heldCount = courses.filter((course) => course.state === "HELD").length;
  return (
    <section aria-label={`Order courses${orderNumber ? ` for ${orderNumber}` : ""}`} className="mt-2 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-3 dark:border-[#43352A] dark:bg-[#251D17]" data-testid={`order-courses-${orderId}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div><h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D26] dark:text-[#F5EEE0]">Courses</h3>{orderNumber && <p className="mt-0.5 text-[11px] text-[#78695B]">Order #{orderNumber}</p>}</div>
        {heldCount > 0 && <span className="rounded-full border border-[#F3D9A4] bg-[#FEF6E7] px-2 py-1 text-[10px] font-bold text-[#92400E]">{heldCount} held</span>}
      </div>
      <div className="space-y-1.5">
        {courses.map((course) => {
          const held = course.state === "HELD";
          return <div key={course.courseNumber} className="flex items-center justify-between gap-3 rounded-lg border border-[#EEE5D7] px-2.5 py-2 dark:border-[#43352A]">
            <div className="min-w-0"><p className="truncate text-xs font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">{course.label || `Course ${course.courseNumber}`}</p><p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#78695B]"><Clock3 size={11} aria-hidden="true" />{course.itemCount} {course.itemCount === 1 ? "item" : "items"} · {course.state.toLowerCase()}</p></div>
            {held ? <button type="button" disabled={fire.isPending} onClick={() => fire.mutate(course.courseNumber)} className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#8A5634] px-2.5 text-[11px] font-bold text-white transition hover:bg-[#74472B] disabled:cursor-wait disabled:opacity-60" aria-label={`Fire ${course.label || `course ${course.courseNumber}`} to kitchen`}>{fire.isPending ? <LoaderCircle size={13} className="animate-spin" /> : <Flame size={13} />}Fire</button> : <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${course.state === "COMPLETED" ? "bg-[#EEF7F0] text-[#2A7B46]" : "bg-[#F1F5F9] text-[#475569]"}`}>{course.state === "COMPLETED" ? "Served" : "In kitchen"}</span>}
          </div>;
        })}
      </div>
      {fire.isError && <p role="alert" className="mt-2 text-xs font-semibold text-[#B91C1C]">Course could not be fired. Complete earlier courses first.</p>}
    </section>
  );
}
