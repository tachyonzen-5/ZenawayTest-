import { pgTable, serial, text, timestamp, integer, jsonb, real, index } from "drizzle-orm/pg-core";

/** A question: q=[hi,en], o=[[hi,en] x4], a=correct index 0-3, x=[hi,en] explanation, t=tag */
export type Question = {
  t?: string;
  q: [string, string];
  o: [string, string][];
  a: number;
  x: [string, string];
};

export const topics = pgTable("topics", {
  id: text().primaryKey(),
  titleHi: text("title_hi").notNull(),
  titleEn: text("title_en").notNull().default(""),
  subHi: text("sub_hi").notNull().default(""),
  subEn: text("sub_en").notNull().default(""),
  mins: integer().notNull().default(40),
  questions: jsonb().$type<Question[]>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const attempts = pgTable(
  "attempts",
  {
    id: serial().primaryKey(),
    topicId: text("topic_id").notNull(),
    topicTitle: text("topic_title").notNull(),
    name: text().notNull(),
    district: text().notNull().default(""),
    mode: text().notNull().default("exam"),
    correct: integer().notNull(),
    wrong: integer().notNull(),
    skipped: integer().notNull(),
    blank: integer().notNull(),
    total: integer().notNull(),
    score: real().notNull(),
    pct: integer().notNull(),
    durationSec: integer("duration_sec").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("attempts_topic_idx").on(t.topicId), index("attempts_created_idx").on(t.createdAt)],
);
