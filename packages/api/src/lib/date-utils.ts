/**
 * Date utility functions.
 */

export function getDaysAgo(days: number, from: Date = new Date()): Date {
  return new Date(from.getTime() - days * 24 * 60 * 60 * 1000);
}

export function getThirtyDaysAgo(from?: Date): Date {
  return getDaysAgo(30, from);
}
