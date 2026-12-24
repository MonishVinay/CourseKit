export interface CourseColorTheme {
  bg: string;
  border: string;
  text: string;
  badge: string;
  dot: string;
}

const COURSE_PALETTE: CourseColorTheme[] = [
  {
    bg: 'bg-indigo-50/90 dark:bg-indigo-950/65',
    border: 'border-indigo-300 dark:border-indigo-700/80',
    text: 'text-indigo-950 dark:text-indigo-100',
    badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/70 dark:text-indigo-200',
    dot: 'bg-indigo-500',
  },
  {
    bg: 'bg-teal-50/90 dark:bg-teal-950/65',
    border: 'border-teal-300 dark:border-teal-700/80',
    text: 'text-teal-950 dark:text-teal-100',
    badge: 'bg-teal-100 text-teal-800 dark:bg-teal-900/70 dark:text-teal-200',
    dot: 'bg-teal-500',
  },
  {
    bg: 'bg-amber-50/90 dark:bg-amber-950/60',
    border: 'border-amber-300 dark:border-amber-700/80',
    text: 'text-amber-950 dark:text-amber-100',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200',
    dot: 'bg-amber-500',
  },
  {
    bg: 'bg-violet-50/90 dark:bg-violet-950/65',
    border: 'border-violet-300 dark:border-violet-700/80',
    text: 'text-violet-950 dark:text-violet-100',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-900/70 dark:text-violet-200',
    dot: 'bg-violet-500',
  },
  {
    bg: 'bg-sky-50/90 dark:bg-sky-950/65',
    border: 'border-sky-300 dark:border-sky-700/80',
    text: 'text-sky-950 dark:text-sky-100',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-900/70 dark:text-sky-200',
    dot: 'bg-sky-500',
  },
  {
    bg: 'bg-rose-50/90 dark:bg-rose-950/65',
    border: 'border-rose-300 dark:border-rose-700/80',
    text: 'text-rose-950 dark:text-rose-100',
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200',
    dot: 'bg-rose-500',
  },
  {
    bg: 'bg-lime-50/90 dark:bg-lime-950/55',
    border: 'border-lime-400 dark:border-lime-700/80',
    text: 'text-lime-950 dark:text-lime-100',
    badge: 'bg-lime-100 text-lime-800 dark:bg-lime-900/70 dark:text-lime-200',
    dot: 'bg-lime-600 dark:bg-lime-500',
  },
  {
    bg: 'bg-fuchsia-50/90 dark:bg-fuchsia-950/65',
    border: 'border-fuchsia-300 dark:border-fuchsia-700/80',
    text: 'text-fuchsia-950 dark:text-fuchsia-100',
    badge: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/70 dark:text-fuchsia-200',
    dot: 'bg-fuchsia-500',
  },
];

export function buildCourseColorMap(offeringIds: number[]): Map<number, CourseColorTheme> {
  const unique = Array.from(new Set(offeringIds)).sort((a, b) => a - b);
  const map = new Map<number, CourseColorTheme>();
  unique.forEach((id, idx) => {
    map.set(id, COURSE_PALETTE[idx % COURSE_PALETTE.length]);
  });
  return map;
}
