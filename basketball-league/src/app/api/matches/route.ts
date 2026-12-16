import { NextResponse } from "next/server";
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { matches } from "@/db/schema";
import { getSession } from "@/lib/session";
import { requireRole, ForbiddenError } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { assertSeasonEditable, SeasonLockedError } from "@/lib/season-guard";

const Create = z.object({
  seasonId: z.number().int().positive(),
  homeTeamId: z.number().int().positive(),
  awayTeamId: z.number().int().positive(),
  scheduledAt: z.string().datetime().nullable().optional(),
  venue: z.string().min(2).max(120),
}).refine((d) => d.homeTeamId !== d.awayTeamId, { message: "Home and away must differ" });

export async function GET() {
  const rows = await db.select().from(matches).orderBy(matches.scheduledAt);
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  let session;
  try { session = requireRole(await getSession(), "admin"); }
  catch (e) { if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); throw e; }
  const parsed = Create.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const channel = `match-${Date.now()}-${parsed.data.homeTeamId}-${parsed.data.awayTeamId}`;
  const scheduledAt = parsed.data.scheduledAt ?? null;
  const [row] = await db
    .insert(matches)
    .values({
      ...parsed.data,
      scheduledAt,
      status: scheduledAt ? "scheduled" : "planned",
      agoraChannel: channel,
    })
    .returning();
  await logAudit(db, {
    actorId: session.userId, action: "match.create",
    targetType: "match", targetId: row.id,
    meta: { homeTeamId: row.homeTeamId, awayTeamId: row.awayTeamId },
  });
  return NextResponse.json(row, { status: 201 });
}

const BulkDelete = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
});

// Bulk delete from the schedule's "Remove Items" mode. All-or-nothing: if any
// match is in an archived season, nothing is deleted.
export async function DELETE(req: Request) {
  let session;
  try { session = requireRole(await getSession(), "admin"); }
  catch (e) { if (e instanceof ForbiddenError) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); throw e; }
  const parsed = BulkDelete.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const ids = [...new Set(parsed.data.ids)];
  const rows = await db.select({ id: matches.id, seasonId: matches.seasonId })
    .from(matches).where(inArray(matches.id, ids));
  if (rows.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    for (const seasonId of new Set(rows.map((r) => r.seasonId))) await assertSeasonEditable(seasonId);
  } catch (e) {
    if (e instanceof SeasonLockedError) return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }

  const found = rows.map((r) => r.id);
  await db.delete(matches).where(inArray(matches.id, found));
  for (const id of found) {
    await logAudit(db, {
      actorId: session.userId, action: "match.delete",
      targetType: "match", targetId: id, meta: { bulk: true },
    });
  }
  return NextResponse.json({ ok: true, deleted: found.length });
}
