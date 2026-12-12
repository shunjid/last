import { redirect } from "next/navigation";

export default async function Page({ searchParams }: PageProps<"/sessions">) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      query.append(key, item);
    }
  }
  const session = query.get("session");
  if (session) redirect(`/sessions/${encodeURIComponent(session)}`);
  const search = query.toString();
  redirect(search ? `/?${search}` : "/");
}
