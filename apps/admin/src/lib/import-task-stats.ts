/** Status counts describe the current page; total describes the filtered result set. */
import { isActiveImportStatus } from "../routes/imports/types";

export function summarizeImportPage(
  tasks: ReadonlyArray<{ status: string }>,
  filteredTotal: number,
) {
  const counts = { total: filteredTotal, running: 0, failed: 0, completed: 0 };
  for (const task of tasks) {
    if (isActiveImportStatus(task.status)) counts.running += 1;
    else if (task.status === "failed") counts.failed += 1;
    else if (task.status === "ready" || task.status === "published") counts.completed += 1;
  }
  return counts;
}
