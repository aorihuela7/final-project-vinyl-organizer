import { cookies } from "next/headers";
import { LandingStartChoices } from "@/components/start-choices";
import { knownSignedOut } from "@/lib/auth-hint";

export default async function Home() {
  // Clerk's cookie, as the request brought it: someone who may be signed in reads their own lines from the first paint.
  const cookie = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-12">
      <LandingStartChoices signedInHint={!knownSignedOut(cookie)} />
    </main>
  );
}
