/**
 * Joins class names, dropping anything falsy.
 *
 * Deliberately not `clsx` + `tailwind-merge`: this project never needs to resolve
 * conflicting Tailwind classes, and two dependencies to concatenate strings is not a
 * trade worth making.
 */
export function cn(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(" ");
}
