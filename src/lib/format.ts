import { format, isToday, isYesterday, isThisWeek, isThisYear, differenceInCalendarDays } from "date-fns";

/** Chat list time column: "3:42 PM", "Yesterday", "Tuesday", "11/02/26". */
export function formatInboxTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (isToday(d)) return format(d, "h:mm a");
  if (isYesterday(d)) return "Yesterday";
  if (isThisWeek(d, { weekStartsOn: 1 }) && differenceInCalendarDays(new Date(), d) < 7) {
    return format(d, "EEEE");
  }
  return isThisYear(d) ? format(d, "MM/dd/yy") : format(d, "MM/dd/yy");
}

/** Time inside a bubble: "3:42 PM". */
export function formatBubbleTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, "h:mm a");
}

/** Timestamp in Message Info rows: "today 2:54 PM", "yesterday 4:10 PM", "Nov 20, 2:54 PM". */
export function formatReceiptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = format(d, "h:mm a");
  if (isToday(d)) return `today ${time}`;
  if (isYesterday(d)) return `yesterday ${time}`;
  return `${format(d, isThisYear(d) ? "MMM d" : "MMM d, yyyy")}, ${time}`;
}

/** Centered day chips: "Today", "Yesterday", "Tuesday", "Nov 2, 2026". */
export function formatDayChip(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  if (differenceInCalendarDays(new Date(), d) < 7) return format(d, "EEEE");
  return isThisYear(d) ? format(d, "MMM d") : format(d, "MMM d, yyyy");
}

export function sameDay(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function fileExtension(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toUpperCase() : "FILE";
}

/** "Ali" from "Ali Hassan"; the email's local part when there is no name. */
export function firstName(name: string): string {
  const clean = name.includes("@") ? name.split("@")[0] : name;
  return clean.trim().split(/\s+/)[0] || clean;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** Unread pill: caps at 99+ like WhatsApp. */
export function formatUnreadBadge(count: number): string {
  if (count <= 0) return "";
  return count > 99 ? "99+" : String(count);
}
