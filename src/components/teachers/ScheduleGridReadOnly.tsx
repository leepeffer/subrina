import { DAYS_OF_WEEK, DAY_LABELS, PERIODS } from "@/lib/constants";
import { isNonPeriodLabel } from "@/lib/bell-schedules";
import type { DayOfWeek, Period, PeriodTime, ScheduleEntry } from "@/types";

interface Props {
  schedule: ScheduleEntry[];
  periodNumbers?: Period[];
  periodLabels?: string[];
  periodTimes?: PeriodTime[];
}

export default function ScheduleGridReadOnly({
  schedule,
  periodNumbers = PERIODS,
  periodLabels,
  periodTimes,
}: Props) {
  function getEntry(day: DayOfWeek, period: Period) {
    return schedule.find((e) => e.day === day && e.period === period);
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="p-2 border border-gray-200 bg-gray-100 text-left w-20">
              Period
            </th>
            {DAYS_OF_WEEK.map((day) => (
              <th
                key={day}
                className="p-2 border border-gray-200 bg-gray-100 text-center"
              >
                {DAY_LABELS[day]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periodNumbers.map((period) => {
            const isNonPeriodRow = isNonPeriodLabel(periodLabels?.[period - 1]);
            return (
              <tr key={period}>
                <td
                  className={`p-2 border border-gray-200 font-medium ${
                    isNonPeriodRow ? "bg-emerald-100" : "bg-gray-50"
                  }`}
                >
                  <span className="block">
                    {periodLabels?.[period - 1] ?? `P${period}`}
                  </span>
                  {periodTimes?.[period - 1] && (
                    <span className="block text-[10px] font-normal text-gray-500 leading-tight">
                      {periodTimes[period - 1].start}-{periodTimes[period - 1].end}
                    </span>
                  )}
                </td>
                {DAYS_OF_WEEK.map((day) => {
                  const entry = getEntry(day, period);
                  return (
                    <td
                      key={`${day}-${period}`}
                      className={`p-2 border border-gray-200 text-center ${
                        entry
                          ? entry.coverageRequirement === "no_sub_required"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-blue-100 text-blue-800"
                          : isNonPeriodRow
                            ? "bg-emerald-50"
                            : "bg-white"
                      }`}
                    >
                      {entry ? (
                        <div className="leading-tight">
                          <span className="text-xs font-medium block">
                            {entry.className}
                          </span>
                          {entry.subject ? (
                            <span className="text-[10px] text-gray-700 block">
                              {entry.subject}
                            </span>
                          ) : (
                            <span className="text-[10px] text-amber-700 block">
                              Subject missing
                            </span>
                          )}
                          {entry.coverageRequirement === "no_sub_required" && (
                            <span className="text-[10px] uppercase tracking-wide font-semibold">
                              No Sub
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-300">Free</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
