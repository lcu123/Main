/**
 * Every word the app shows or texts lives here, so you can change any of it
 * without touching the rest of the code. After an edit, redeploy.
 */

export const APP_NAME = "Show Up";
export const APP_TAGLINE = "Our weekly planning ritual";

// ---------------------------------------------------------------- onboarding

export const ONBOARDING = {
  welcome: {
    title: "Welcome!",
    intro: "Everyone should have a weekly planning ritual. Here's why ours works:",
    points: [
      ["It's coached.", "Planning alone is weak. People do their best work when they're connected and supported."],
      ["It's evidence-based.", "It's built on what the research says actually gets goals done."],
      ["It's all about High Leverage.", "The biggest growth moves, not busy work."],
    ] as [string, string][],
    footer: "Our weekly call is for working ON the business, not in it. The important, not the urgent.",
    button: "Love it! Let's begin",
  },
  expect: {
    title: "What to expect",
    points: [
      ["Your goals will not get easier.", "Expect yourself to get better."],
      ["No overnight results.", "This is long-lasting behavior change, and the results compound."],
      ["Your coach won't tell you what to do.", "She asks questions so you find your own answers."],
      ["Action is everything.", "You just need to show up."],
    ] as [string, string][],
    button: "Execution is everything. Got it",
  },
  whatIDo: {
    label: "Planning Questionnaire 1/5",
    title: "What do you do?",
    prompt:
      "Give a general sense of what you're up to. Be specific about your industry, and say if you work on more than one business or project.",
    example:
      "I'm the founder of a rocket company... I also have some side hustles in the solar and electric vehicle space.",
  },
  bigGoal: {
    label: "Planning Questionnaire 2/5",
    title: "What is your big goal for the next 12 months?",
    prompt: "In a nutshell, what's the big thing you want to make happen in the next year? Be ambitious!",
    example:
      "I want to grow sales by 200% and get myself so out of the weeds that I can take a month off without anything breaking!",
    winsTitle: "What would be a huge win in your first few months?",
    winsPrompt:
      "Picture yourself a few months from now thinking \"Wow, I can't believe I got that done!\" What did you get done?",
    winsRules: [
      "Walk the line between challenging and achievable.",
      "If everything is a priority, nothing is.",
      "Pick your top 3-5 projects toward the 12-month goal.",
      "Your coach will help you sharpen them on your first call.",
    ],
    winsExamples: [
      "By the end of the month, I'd like to have job posts for my account manager role up on LinkedIn and Indeed so I can begin to delegate and scale.",
      "By the end of the quarter, I want to publish two new podcasts a week with leaders in my industry to drive inbound leads.",
      "In the next 8 weeks I want to finish and ship the beta of my new app to my list of leads.",
    ],
    addButton: "Add",
    addAnother: "Add Another Project",
  },
  opportunities: {
    label: "Planning Questionnaire 3/5",
    title: "What do you think are the biggest opportunities in your business?",
    prompt: "Think growth levers.",
    bullets: [
      "If you could flip a switch on an idea that would make your business 10x right away, what would it be?",
      "How do you make money, and how could you do it better?",
      "What's the idea you think will work but have been avoiding trying?",
    ],
    example:
      "Expanding into new markets, launching a second product to our current customers and improving our website's conversion rate... just to start!",
  },
  blockers: {
    label: "Planning Questionnaire 4/5",
    title: "What has stopped you from taking action on your biggest ideas and goals until now?",
    prompt: "Full honesty here will help your coach help you.",
    bullets: [
      "What do you struggle with the most?",
      "What obstacles are blocking you?",
      "What's stopped you from acting on your best and boldest ideas?",
    ],
    example:
      "Running the business and taking care of my clients feels like all I have time to do. It's been next to impossible to carve out time for the next level of growth. And I need my team working more on their own!",
  },
  outside: {
    label: "Planning Questionnaire 5/5",
    title: "What are your biggest ambitions outside of business and work?",
    prompt: "It can't always be about work.",
    bullets: [
      "How do you balance your ambition?",
      "What goals outside of work, working on yourself or a passion project, really light you up?",
      "If you wanted your coach to know one thing about what makes you, you, what would it be?",
    ],
    example: "I'd love to get into the best shape of my life and learn to play another instrument!",
  },
  schedule: {
    title: "Your schedule",
    prompt: "When do we meet each week, and when should the app text you between calls?",
    callLabel: "Weekly call (in person)",
    phoneLabel: "Your mobile number for check-in texts",
    phoneHelp: "It is also your login number. To change it, ask your coach.",
    checkInsLabel: "Check-in texts",
    checkInsHelp: "Texts go out at the times you pick, day or night (Pacific time).",
  },
  agreements: {
    title: "How to get the most out of your weekly call",
    points: [
      ["Show up to every call.", "Like a personal trainer, but for getting things done. You always make more progress when you show up, most of all when you don't feel like it."],
      ["Take 10 minutes to get ready.", "Think about your highest-leverage chances right now. Come ready to review the last seven days and learn from them."],
      ["Note roadblocks during the week.", "Write down what you struggled with and bring it to the call. Not mentioning it is self-sabotage."],
      ["Show up even if your tasks aren't done.", "This works without willpower, because all you have to do is show up. The most important time to show up is when it feels like it's not working."],
    ] as [string, string][],
    checkbox: "I agree to show up each and every week",
    button: "Questionnaire finished. Let's start planning!",
  },
};

// ---------------------------------------------------------------- dashboard

export const DASHBOARD = {
  successThisMonth: {
    title: "Success This Month",
    tip: "Your history of committed tasks completed per week (and the time it took) for the last month.",
  },
  committed: {
    title: "Committed Tasks",
    tip: "Tasks that you've committed to complete this week.",
    empty: "You don't have any committed tasks at the moment.",
  },
  uncommitted: {
    title: "Uncommitted Tasks",
    tip: "Tasks that you know about but haven't committed to yet.",
    empty:
      "It doesn't look like you have any uncommitted tasks yet. Add a new one using the box above this message.",
  },
  milestones: {
    title: "Milestones",
    tip: "These are your big projects. Your grand slams, your Everests.",
    empty: "No milestones yet. Add your top 3-5 projects.",
  },
  archiveEmpty: "Nothing in your archive yet. Get to work!",
  checkInsEmpty: "No check-in texts yet.",
  filesEmpty: "No files yet.",
  deleteConfirm: "Are you sure? You will delete this task. This can't be undone.",
};

// ---------------------------------------------------------------- task types

export const TASK_TYPES = {
  highLeverage: {
    name: "High Leverage",
    icon: "🚀",
    text: "The absolute best use of your time, pursuing your biggest and boldest chances for growth and success.",
  },
  selfCare: {
    name: "Self Care",
    icon: "🧘",
    text: "Investing in yourself now so that you can get more done later, with more ease and enjoyment.",
  },
  orgDelegation: {
    name: "Organization & Delegation",
    icon: "🗂️",
    text: "Unglamorous work that simply has to be done. And you have to be the one to do it.",
  },
  habit: {
    name: "Habit Building",
    icon: "🏃",
    text: "Behavior you want to make a routine, often with slow but compounding results.",
  },
  none: {
    name: "None of these",
    icon: "✖️",
    text: "Something you have to do that can't be put in a box!",
  },
} as const;

export type TypedTaskType = keyof typeof TASK_TYPES;

// ---------------------------------------------------------------- leverage scorer

export const LEVERAGE = {
  title: "How high leverage is it?",
  resultSuffix: "high leverage",
  button: "Complete",
  questions: [
    {
      axis: "Aligned",
      q: "How aligned with your Milestones is this task?",
      a: ["Off track from big goals", "Loosely connected, needs doing", "Could help, can't hurt", "Highly aligned", "Essential for success"],
    },
    {
      axis: "Courage",
      q: "How courageous is this task?",
      a: ["No fear at all", "Barely scary", "A little daring", "Brave", "Terrifying, and worth it"],
    },
    {
      axis: "ON the business",
      q: "Is this task working ON the business, or in it?",
      a: ["Routine work", "Could hand off with guidance", "Start it, then hand off", "Build a system and delegate", "Pure strategic new thinking"],
    },
    {
      axis: "Needs accountability",
      q: "How much accountability do you have for this task?",
      a: ["Others clearly expect it", "A little beyond what's expected", "A mentor expects it", "Welcome, but nobody expects it", "Nobody expects it but you"],
      note: "A higher score means fewer people will hold you to it, so you need more accountability.",
    },
    {
      axis: "Important > urgent",
      q: "Is this task more important than it is urgent?",
      a: ["Putting out a fire", "Small improvement", "Fixes today, helps tomorrow", "Quiet long-term impact", "Game changer for the future"],
    },
    {
      axis: "Growth",
      q: "Will this task drive growth for your business?",
      a: ["No money upside", "Little money upside", "Some return, maybe", "Big growth driver", "Biggest, fastest money chance"],
    },
  ],
};

// ---------------------------------------------------------------- milestone colors

export const MILESTONE_COLORS: { name: string; hex: string }[] = [
  { name: "Green", hex: "#22b14c" },
  { name: "Pink", hex: "#f4848c" },
  { name: "Violet", hex: "#8a3ee0" },
  { name: "Gold", hex: "#f0a202" },
  { name: "Cyan", hex: "#00b8d4" },
  { name: "Cornflower", hex: "#6495ed" },
  { name: "Rose", hex: "#e3245e" },
  { name: "Sea Green", hex: "#20b2aa" },
  { name: "Lilac", hex: "#b666d2" },
  { name: "Copper", hex: "#cb6d51" },
  { name: "Watermelon", hex: "#fc6c85" },
  { name: "Navy", hex: "#2b3a67" },
];

// ---------------------------------------------------------------- weekly call script

export const CALL = {
  targetMinutes: 30,
  maxTasksBeforeWarning: 5,
  steps: [
    {
      key: "open",
      title: "Open",
      script: ["How are you feeling about this week, 1 to 10?"],
    },
    {
      key: "review",
      title: "Review the last 7 days",
      script: ["What got done?", "What didn't, and why?"],
    },
    {
      key: "wins",
      title: "Wins",
      script: ["What are you proud of this week?"],
    },
    {
      key: "roadblocks",
      title: "Roadblocks",
      script: [
        "What got in the way?",
        "Where did you avoid the hard thing?",
        "What will you do differently?",
      ],
    },
    {
      key: "milestones",
      title: "Milestones check",
      script: ["Are these still your top 3-5?", "Anything to add, change or drop?"],
    },
    {
      key: "choose",
      title: "Choose this week's tasks",
      script: ["Which of these is the most courageous?", "Which one moves the 12-month goal the most?"],
    },
    {
      key: "commit",
      title: "Commit",
      script: ["When exactly will you do each one this week?", "Do you commit?"],
    },
    {
      key: "close",
      title: "Close",
      script: ["When is our next call?", "Do these check-in times work this week?"],
    },
  ],
  commitButton: "I commit.",
  tooMany: "That's more than 5 tasks. If everything is a priority, nothing is.",
};

// ---------------------------------------------------------------- texts

/** {task} is filled with the top committed task. Rotated in order. */
export const CHECKIN_TEXTS_WITH_TASK = [
  "Hey, it's check-in time. How's \"{task}\" going? Reply 1 = not started, 2 = in progress, 3 = done. Add a note if you're stuck.",
  "Check-in: where are you on \"{task}\"? Reply 1 = not started, 2 = in progress, 3 = done. Anything in the way? Say so.",
];

export const CHECKIN_TEXTS_NO_TASK = ["Quick one: anything blocking you this week? Just reply with it."];

export const FOLLOWUP_TEXT =
  "Just making sure you saw my last text. A one-word reply is fine. Showing up is the whole game.";

/** {when} is like "Monday at 6:00 AM". */
export const REMINDER_TEXT =
  "Weekly call tomorrow, {when}. Take 10 mins tonight to think about your highest-leverage opportunities.";

/** Sent to the coach when the client replies, if she picked text alerts. {reply} is his reply. */
export const COACH_ALERT_TEXT = "He replied to his check-in: \"{reply}\"";
