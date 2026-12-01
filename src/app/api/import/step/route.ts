import { getServerSession } from "@/lib/supabase/server";
import { stepImport } from "@/lib/import/service";
import { publicError } from "@/lib/import/errors";
import { importStepSchema } from "@/lib/validation";
import { rateLimit } from "@/lib/rate-limit";
import { refuseCrossSite } from "@/lib/same-origin";

/** Processes the next page (100 records) of an import job. The browser calls it until the job is done. */
export async function POST(request: Request) {
  const refused = refuseCrossSite(request);
  if (refused) return refused;
  const session = await getServerSession();
  if (!session) return Response.json({ code: "signed_out" }, { status: 401 });

  // Steps are sequential: a page each (one Discogs request), then a few records
  // added by hand each, stopping early while the shared budget runs low. The
  // whole app shares 60 requests a minute; one person's import gets at most 50
  // steps a minute.
  const limit = rateLimit(`import-step:${session.userId}`, 50, 60_000);
  if (!limit.ok) return Response.json({ job: null, code: "too_many", retryAfterMs: limit.retryAfterMs }, { status: 429 });

  const body = await request.json().catch(() => null);
  const parsed = importStepSchema.safeParse(body);
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });

  try {
    const result = await stepImport(session.supabase, session.userId, parsed.data.jobId);
    return Response.json(result);
  } catch (err) {
    const { status, code } = publicError(err, "server", "import/step");
    return Response.json({ code }, { status });
  }
}
