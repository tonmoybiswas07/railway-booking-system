/** Escapes user input before embedding it in a RegExp or MongoDB `$regex`. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
