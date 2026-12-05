import type { Config, Context } from "@netlify/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { attempts, topics, type Question } from "../../db/schema.ts";

/* ------------------------------------------------------------------ helpers */

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
const fail = (status: number, error: string) => json({ error }, status);

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

/** Normalise one question from admin input (accepts the original file's JSON format). */
function cleanQuestion(item: any): Question | null {
  if (!item || item.o == null || !Array.isArray(item.o) || item.o.length !== 4) return null;
  const a = Number(item.a);
  if (!Number.isInteger(a) || a < 0 || a > 3) return null;
  const pair = (v: unknown, max = 4000): [string, string] => {
    if (Array.isArray(v)) {
      const hi = str(v[0], max);
      return [hi, str(v[1], max) || hi];
    }
    const s = str(v, max);
    return [s, s];
  };
  const q = pair(item.q);
  if (!q[0]) return null;
  const o = item.o.map((opt: unknown) => pair(opt, 1000));
  if (o.some((p: [string, string]) => !p[0])) return null;
  const x = item.x ? pair(item.x) : (["सही उत्तर चिह्नित है।", "Correct answer marked."] as [string, string]);
  return { t: str(item.t, 4) || "c", q, o, a, x };
}

function cleanTopicInput(body: any) {
  const titleHi = str(body?.hi ?? body?.titleHi, 200);
  const titleEn = str(body?.en ?? body?.titleEn, 200) || titleHi;
  const subHi = str(body?.subHi, 300);
  const subEn = str(body?.subEn, 300) || subHi;
  const mins = int(body?.mins, 1, 300, 40);
  const raw = Array.isArray(body?.qs) ? body.qs : Array.isArray(body?.questions) ? body.questions : [];
  const questions = raw.map(cleanQuestion).filter(Boolean) as Question[];
  return { titleHi, titleEn, subHi, subEn, mins, questions, rejected: raw.length - questions.length };
}

/* -------------------------------------------------------------- admin auth */

const sha = (s: string) => createHash("sha256").update(s).digest();
const failedLogins = new Map<string, { n: number; until: number }>(); // per-instance throttle only

function checkAdmin(req: Request, context: Context): Response | null {
  const pin = process.env.ADMIN_PIN;
  if (!pin) return fail(503, "ADMIN_PIN is not configured on the server.");
  const ip = context.ip || "unknown";
  const rec = failedLogins.get(ip);
  if (rec && rec.until > Date.now()) return fail(429, "Too many wrong attempts. Try again in a few minutes.");
  const given = req.headers.get("x-admin-pin") || "";
  if (given && timingSafeEqual(sha(given), sha(pin))) {
    failedLogins.delete(ip);
    return null;
  }
  const n = (rec?.n ?? 0) + 1;
  failedLogins.set(ip, { n, until: n >= 8 ? Date.now() + 5 * 60_000 : 0 });
  return fail(401, "Wrong PIN");
}

/* ----------------------------------------------------------------- routes */

const listColumns = {
  id: topics.id,
  hi: topics.titleHi,
  en: topics.titleEn,
  subHi: topics.subHi,
  subEn: topics.subEn,
  mins: topics.mins,
  count: sql<number>`jsonb_array_length(${topics.questions})`.mapWith(Number),
  createdAt: topics.createdAt,
  updatedAt: topics.updatedAt,
};

async function listTopics() {
  return db.select(listColumns).from(topics).orderBy(asc(topics.sortOrder), asc(topics.createdAt));
}

async function getTopic(id: string) {
  const [row] = await db.select().from(topics).where(eq(topics.id, id)).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    hi: row.titleHi,
    en: row.titleEn,
    subHi: row.subHi,
    subEn: row.subEn,
    mins: row.mins,
    qs: row.questions,
    updatedAt: row.updatedAt,
  };
}

async function submitAttempt(req: Request) {
  const body: any = await req.json().catch(() => null);
  const topicId = str(body?.topicId, 100);
  const name = str(body?.name, 40);
  if (!topicId || !name) return fail(400, "Name and topic are required.");
  const [topic] = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
  if (!topic) return fail(404, "Topic not found");

  const qs = topic.questions;
  const given: unknown[] = Array.isArray(body?.answers) ? body.answers : [];
  let correct = 0, wrong = 0, skipped = 0, blank = 0;
  qs.forEach((q, i) => {
    const a = given[i];
    if (a === 4) skipped++;
    else if (typeof a !== "number" || !Number.isInteger(a) || a < 0 || a > 3) blank++;
    else if (a === q.a) correct++;
    else wrong++;
  });
  const total = qs.length;
  const net = correct - (wrong + blank) / 3;
  const score = Math.round(Math.max(0, net) * 100) / 100;
  const pct = total ? Math.max(0, Math.round((net / total) * 100)) : 0;

  const [row] = await db
    .insert(attempts)
    .values({
      topicId,
      topicTitle: topic.titleHi,
      name,
      district: str(body?.district, 40),
      mode: body?.mode === "practice" ? "practice" : "exam",
      correct, wrong, skipped, blank, total, score, pct,
      durationSec: int(body?.durationSec, 0, 6 * 3600, 0),
    })
    .returning({ id: attempts.id });

  return json({ id: row.id, correct, wrong, skipped, blank, total, score, pct }, 201);
}

async function adminRoutes(req: Request, parts: string[]) {
  const [resource, id] = parts;
  const m = req.method;

  if (resource === "login" && m === "POST") return json({ ok: true });

  if (resource === "leaderboard" && m === "GET") {
    const url = new URL(req.url);
    const topicId = str(url.searchParams.get("topic"), 100);
    const mode = str(url.searchParams.get("mode"), 10);
    const conds = [];
    if (topicId) conds.push(eq(attempts.topicId, topicId));
    if (mode === "exam" || mode === "practice") conds.push(eq(attempts.mode, mode));
    const rows = await db
      .select()
      .from(attempts)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(attempts.createdAt))
      .limit(3000);
    return json({ attempts: rows });
  }

  if (resource === "attempts" && id && m === "DELETE") {
    await db.delete(attempts).where(eq(attempts.id, int(id, 0, 2 ** 31 - 1, 0)));
    return json({ ok: true });
  }

  if (resource === "topics") {
    if (!id && m === "POST") {
      const t = cleanTopicInput(await req.json().catch(() => null));
      if (!t.titleHi) return fail(400, "Topic title is required.");
      if (!t.questions.length) return fail(400, "Add at least one valid question.");
      const [{ maxOrder }] = await db
        .select({ maxOrder: sql<number>`coalesce(max(${topics.sortOrder}), 0)`.mapWith(Number) })
        .from(topics);
      const newId = "custom_" + Date.now();
      await db.insert(topics).values({
        id: newId,
        titleHi: t.titleHi, titleEn: t.titleEn, subHi: t.subHi, subEn: t.subEn,
        mins: t.mins, questions: t.questions, sortOrder: maxOrder + 10,
      });
      return json({ id: newId, count: t.questions.length, rejected: t.rejected }, 201);
    }
    if (id && m === "PUT") {
      const t = cleanTopicInput(await req.json().catch(() => null));
      if (!t.titleHi) return fail(400, "Topic title is required.");
      if (!t.questions.length) return fail(400, "Add at least one valid question.");
      const res = await db
        .update(topics)
        .set({
          titleHi: t.titleHi, titleEn: t.titleEn, subHi: t.subHi, subEn: t.subEn,
          mins: t.mins, questions: t.questions, updatedAt: new Date(),
        })
        .where(eq(topics.id, id))
        .returning({ id: topics.id });
      if (!res.length) return fail(404, "Topic not found");
      return json({ id, count: t.questions.length, rejected: t.rejected });
    }
    if (id && m === "PATCH") {
      // move up / down in the home-page order
      const body: any = await req.json().catch(() => ({}));
      const dir = body?.dir === "up" ? -1 : 1;
      const all = await db.select({ id: topics.id }).from(topics).orderBy(asc(topics.sortOrder), asc(topics.createdAt));
      const idx = all.findIndex((r) => r.id === id);
      const swap = idx + dir;
      if (idx < 0) return fail(404, "Topic not found");
      if (swap >= 0 && swap < all.length) {
        [all[idx], all[swap]] = [all[swap], all[idx]];
        await db.transaction(async (tx) => {
          for (let i = 0; i < all.length; i++) {
            await tx.update(topics).set({ sortOrder: (i + 1) * 10 }).where(eq(topics.id, all[i].id));
          }
        });
      }
      return json({ ok: true });
    }
    if (id && m === "DELETE") {
      await db.delete(topics).where(eq(topics.id, id));
      return json({ ok: true });
    }
  }

  if (resource === "export" && m === "GET") {
    const rows = await db.select().from(topics).orderBy(asc(topics.sortOrder), asc(topics.createdAt));
    const out = rows.map((r) => ({
      id: r.id, hi: r.titleHi, en: r.titleEn, subHi: r.subHi, subEn: r.subEn, mins: r.mins, qs: r.questions,
    }));
    return json({ customTopics: out, exportedAt: new Date().toISOString() });
  }

  if (resource === "import" && m === "POST") {
    // Accepts the offline app's backup file ({customTopics:[...]}) or a plain array of topics.
    const body: any = await req.json().catch(() => null);
    const list: any[] = Array.isArray(body) ? body : Array.isArray(body?.customTopics) ? body.customTopics : [];
    if (!list.length) return fail(400, "No topics found in this file.");
    const [{ maxOrder }] = await db
      .select({ maxOrder: sql<number>`coalesce(max(${topics.sortOrder}), 0)`.mapWith(Number) })
      .from(topics);
    let added = 0, updated = 0, order = maxOrder;
    for (const item of list.slice(0, 200)) {
      const t = cleanTopicInput(item);
      if (!t.titleHi || !t.questions.length) continue;
      const tid = str(item?.id, 100) || "custom_" + Date.now() + "_" + added;
      const existing = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, tid)).limit(1);
      const values = {
        titleHi: t.titleHi, titleEn: t.titleEn, subHi: t.subHi, subEn: t.subEn, mins: t.mins, questions: t.questions,
      };
      if (existing.length) {
        await db.update(topics).set({ ...values, updatedAt: new Date() }).where(eq(topics.id, tid));
        updated++;
      } else {
        order += 10;
        await db.insert(topics).values({ id: tid, ...values, sortOrder: order });
        added++;
      }
    }
    return json({ added, updated });
  }

  return fail(404, "Not found");
}

/* ---------------------------------------------------------------- handler */

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);

  try {
    if (parts[0] === "topics" && req.method === "GET") {
      if (!parts[1]) return json({ topics: await listTopics() });
      const t = await getTopic(parts[1]);
      return t ? json(t) : fail(404, "Topic not found");
    }
    if (parts[0] === "attempts" && req.method === "POST") return await submitAttempt(req);
    if (parts[0] === "admin") {
      const denied = checkAdmin(req, context);
      if (denied) return denied;
      return await adminRoutes(req, parts.slice(1));
    }
    return fail(404, "Not found");
  } catch (err) {
    console.error(err);
    return fail(500, "Server error");
  }
};

export const config: Config = { path: "/api/*" };
