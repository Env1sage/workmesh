export const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const asUtc = (day: string) => new Date(`${day}T00:00:00Z`);

export const daysFromToday = (day: string) => Math.round((asUtc(day).getTime() - asUtc(today()).getTime()) / 86_400_000);

export function dayLabel(day: string) {
  const offset = daysFromToday(day);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  return asUtc(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export const fullTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}

export const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  asUtc(day).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });

export const monthLabel = (month: string) => formatDay(`${month}-01`, { month: 'long', year: 'numeric' });

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
