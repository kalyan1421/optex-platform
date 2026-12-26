import { publicApi } from '@/lib/api-server';
import { mainBranch } from '@/lib/business';

/**
 * The main branch's week as the branch records have it, or null when it cannot
 * be read. Opening hours were typed into four pages and no two agreed, so a
 * page that quotes hours reads them here (or with `useBranches` in the
 * browser), and says nothing rather than something old when it cannot.
 */
export async function loadMainBranchHours() {
  try {
    const branches = await publicApi({ revalidate: 3600, tags: ['branches'] }).branches.list();
    return mainBranch(branches)?.hours ?? null;
  } catch (err) {
    console.error('[branch-hours] could not load the branches:', err);
    return null;
  }
}

const SCHEMA_DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
];

/** [hours] as schema.org entries, or undefined when there is nothing to state. */
export function openingHoursSpecification(hours) {
  const open = SCHEMA_DAYS.filter(([key]) => Array.isArray(hours?.[key]) && hours[key].length >= 2);
  if (open.length === 0) return undefined;
  return open.map(([key, dayOfWeek]) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek,
    opens: hours[key][0],
    closes: hours[key][1],
  }));
}
