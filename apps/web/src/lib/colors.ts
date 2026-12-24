export interface CourseColorTheme {
  bg: string;
  border: string;
  text: string;
  badge: string;
  dot: string;
}

const COURSE_PALETTE: CourseColorTheme[] = [
  {
    bg: 'bg-indigo-50/90',
    border: 'border-indigo-300',
    text: 'text-indigo-950',
    badge: 'bg-indigo-100 text-indigo-800',
    dot: 'bg-indigo-500',
  },
  {
    bg: 'bg-teal-50/90',
    border: 'border-teal-300',
    text: 'text-teal-950',
    badge: 'bg-teal-100 text-teal-800',
    dot: 'bg-teal-500',
  },
  {
    bg: 'bg-amber-50/90',
    border: 'border-amber-300',
    text: 'text-amber-950',
    badge: 'bg-amber-100 text-amber-800',
    dot: 'bg-amber-500',
  },
  {
    bg: 'bg-violet-50/90',
    border: 'border-violet-300',
    text: 'text-violet-950',
    badge: 'bg-violet-100 text-violet-800',
    dot: 'bg-violet-500',
  },
  {
    bg: 'bg-sky-50/90',
    border: 'border-sky-300',
    text: 'text-sky-950',
    badge: 'bg-sky-100 text-sky-800',
    dot: 'bg-sky-500',
  },
  {
    bg: 'bg-rose-50/90',
    border: 'border-rose-300',
    text: 'text-rose-950',
    badge: 'bg-rose-100 text-rose-800',
    dot: 'bg-rose-500',
  },
  {
    bg: 'bg-lime-50/90',
    border: 'border-lime-400',
    text: 'text-lime-950',
    badge: 'bg-lime-100 text-lime-800',
    dot: 'bg-lime-600',
  },
  {
    bg: 'bg-fuchsia-50/90',
    border: 'border-fuchsia-300',
    text: 'text-fuchsia-950',
    badge: 'bg-fuchsia-100 text-fuchsia-800',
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
