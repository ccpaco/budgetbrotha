// Date helpers that work on local-time strings: dates are "YYYY-MM-DD", months are "YYYY-MM".

const pad = (n: number) => String(n).padStart(2, "0");

export function today(): string {
  return new Date().toLocaleDateString("en-CA"); // en-CA formats as YYYY-MM-DD
}

// Local date and time as "YYYY-MM-DDTHH:mm:ss.sss". It sorts as text and starts with today()'s format.
export function nowStamp(): string {
  const d = new Date();
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${today()}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${ms}`;
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// The given day in the given month, clamped to the month's last day (31 in Feb → 28 or 29).
export function dueDate(month: string, day: number): string {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return `${month}-${pad(Math.min(day, lastDay))}`;
}

export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}
