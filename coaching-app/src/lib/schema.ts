import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  customType,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export type Role = "client" | "coach";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  role: text("role").$type<Role>().notNull(),
  name: text("name").notNull(),
  phone: text("phone").unique(), // E.164; the login code goes here, so no two logins share one
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loginFailures = pgTable(
  "login_failures",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_failures_email_at").on(t.email, t.at)],
);

/** One-time login codes, texted to the person's own mobile. Only a keyed hash of the code is kept. */
export const loginCodes = pgTable(
  "login_codes",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    // Ties the code to the browser that asked for it (kept in its signed pending cookie).
    nonce: text("nonce").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    wrongTries: integer("wrong_tries").notNull().default(0),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [index("login_codes_user_created").on(t.userId, t.createdAt)],
);

export type CheckInSlot = { day: number; time: string }; // day: 1 = Monday ... 7 = Sunday; time "HH:MM"
export type CoachAlert = "email" | "text" | "off";

/** One row: the client's answers and the shared schedule. */
export const profile = pgTable("profile", {
  id: integer("id").primaryKey().default(1),
  whatIDo: text("what_i_do").notNull().default(""),
  bigGoal12mo: text("big_goal_12mo").notNull().default(""),
  opportunities: text("opportunities").notNull().default(""),
  blockers: text("blockers").notNull().default(""),
  outsideAmbitions: text("outside_ambitions").notNull().default(""),
  callDay: integer("call_day").notNull().default(1),
  callTime: text("call_time").notNull().default("06:00"),
  nextCallAt: timestamp("next_call_at", { withTimezone: true }),
  checkInSchedule: jsonb("check_in_schedule")
    .$type<CheckInSlot[]>()
    .notNull()
    .default([
      { day: 3, time: "12:00" },
      { day: 5, time: "12:00" },
    ]),
  reminderTime: text("reminder_time").notNull().default("18:00"),
  textsPaused: boolean("texts_paused").notNull().default(false),
  coachAlert: text("coach_alert").$type<CoachAlert>().notNull().default("email"),
  onboardingStep: integer("onboarding_step").notNull().default(1),
  agreedAt: timestamp("agreed_at", { withTimezone: true }),
  coachNotes: text("coach_notes").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const milestones = pgTable("milestones", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  color: text("color").notNull(),
  order: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TaskType = "highLeverage" | "selfCare" | "orgDelegation" | "habit" | "none" | "unset";
export type TaskStatus = "uncommitted" | "committed" | "done" | "archived";
export type Step = { id: string; title: string; done: boolean };

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    milestoneId: integer("milestone_id").references(() => milestones.id, { onDelete: "set null" }),
    type: text("type").$type<TaskType>().notNull().default("unset"),
    leverageAnswers: jsonb("leverage_answers").$type<number[] | null>(),
    leveragePct: integer("leverage_pct"),
    status: text("status").$type<TaskStatus>().notNull().default("uncommitted"),
    committedWeek: text("committed_week"), // YYYY-MM-DD of the call that committed it
    committedBy: integer("committed_by").references(() => users.id),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    whenPlanned: text("when_planned").notNull().default(""),
    plannedHours: real("planned_hours"),
    hoursSpent: real("hours_spent"),
    steps: jsonb("steps").$type<Step[]>().notNull().default([]),
    coachNote: text("coach_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("tasks_status").on(t.status)],
);

export type TaskReview = { taskId: number; title: string; outcome: "done" | "notDone" | "carry"; hours: number | null };

export const calls = pgTable("calls", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  step: integer("step").notNull().default(1),
  durationMin: integer("duration_min"),
  feelingScore: integer("feeling_score"),
  reviewPerTask: jsonb("review_per_task").$type<TaskReview[]>().notNull().default([]),
  reviewNotes: text("review_notes").notNull().default(""),
  wins: text("wins").notNull().default(""),
  roadblocks: text("roadblocks").notNull().default(""),
  milestoneNotes: text("milestone_notes").notNull().default(""),
  committedTaskIds: jsonb("committed_task_ids").$type<number[]>().notNull().default([]),
  committedAt: timestamp("committed_at", { withTimezone: true }),
  coachNotes: text("coach_notes").notNull().default(""),
  nextCallAt: timestamp("next_call_at", { withTimezone: true }),
});

export type TextKind = "checkin" | "followup" | "reminder" | "inbound";
export type TextState = "sending" | "sent" | "failed" | "dry_run" | "received";
export type ParsedStatus = "notStarted" | "inProgress" | "done" | null;

/** Every text the app sends, and replies that came in with no open check-in. */
export const checkIns = pgTable(
  "check_ins",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").$type<TextKind>().notNull(),
    slotKey: text("slot_key"), // claims a scheduled send exactly once
    state: text("state").$type<TextState>().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    messageText: text("message_text").notNull().default(""),
    quoMessageId: text("quo_message_id"),
    error: text("error"),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    followUpOf: integer("follow_up_of"),
    followUpState: text("follow_up_state"), // null | "claimed" | "sent" | "skipped"
    replyText: text("reply_text"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    parsedStatus: text("parsed_status").$type<ParsedStatus>(),
    seenByCoach: boolean("seen_by_coach").notNull().default(false),
    coachNote: text("coach_note").notNull().default(""),
  },
  (t) => [uniqueIndex("check_ins_slot_key").on(t.slotKey)],
);

/** Quo resends a webhook it thinks failed; this makes each message count once. */
export const inboundMessages = pgTable("inbound_messages", {
  id: text("id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  addedBy: integer("added_by").references(() => users.id),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Profile = typeof profile.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Call = typeof calls.$inferSelect;
export type CheckIn = typeof checkIns.$inferSelect;
