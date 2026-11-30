import {
  achievements,
  challenges,
  comments,
  duels,
  posts,
  reports,
} from "@/lib/admin/resources/community";
import { foodEntries } from "@/lib/admin/resources/food-entries";
import { foods } from "@/lib/admin/resources/foods";
import { exercises, guides } from "@/lib/admin/resources/library";
import { auditLog, users, waitlist } from "@/lib/admin/resources/system";
import { recipes, water, weight, workouts } from "@/lib/admin/resources/tracking";
import type { ResourceDef } from "@/lib/admin/resources/types";

/** Alle Admin-Bereiche in der Reihenfolge der Navigation. */
export const RESOURCES: ResourceDef[] = [
  foodEntries,
  foods,
  recipes,
  water,
  weight,
  workouts,
  exercises,
  guides,
  posts,
  comments,
  reports,
  challenges,
  duels,
  achievements,
  users,
  waitlist,
  auditLog,
];

const bySlug = new Map(RESOURCES.map((resource) => [resource.slug, resource]));

export function getResource(slug: string): ResourceDef | null {
  return bySlug.get(slug) ?? null;
}
