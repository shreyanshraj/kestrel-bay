import { connection } from "next/server";
import { MondayScreen } from "@/components/MondayScreen";
import { getDashboard } from "@/lib/dashboard";

// The Monday screen. Read from the database on every request (never built ahead of time),
// so it always shows what Dana has told the app.
export default async function Page() {
  await connection();
  const dashboard = await getDashboard();
  return <MondayScreen data={dashboard} />;
}
