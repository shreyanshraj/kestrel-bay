import { db, route } from "@/lib/api";
import { getDashboard } from "@/lib/dashboard";

/** Everything the Monday screen needs. */
export const GET = route(async () => getDashboard(db()));
