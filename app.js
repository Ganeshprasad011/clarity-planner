/* ============================================================
   Clarity — planner logic
   Vanilla JS. All data lives in localStorage. Voice uses the
   browser's Web Speech API. Optional AI uses any OpenAI-compatible
   chat completions endpoint configured in Settings.
   ============================================================ */

(function () {
  "use strict";

  /* ----------------------------------------------------------
     Constants & state
     ---------------------------------------------------------- */

  const STORE_KEY = "clarity.tasks.v1";
  const AI_KEY = "clarity.ai.v1";
  const NOTIFIED_KEY = "clarity.notified.v1";
  const STUDY_KEY = "clarity.study.v1";
  const PROFILE_KEY = "clarity.profile.v1";
  const COMMUNITY_KEY = "clarity.community.v1";
  const WELLBEING_KEY = "clarity.wellbeing.v1";
  const NOTES_KEY = "clarity.notes.v1";
  const VIEWS = [
    "planner",
    "reminders",
    "pending",
    "study",
    "review",
    "community",
    "wellbeing",
    "profile",
    "upcoming",
  ];

  const PROFILE_SYMBOLS = ["✦", "☀", "☾", "★", "◆", "☁", "⚡", "☘"];
  const INTEREST_OPTIONS = [
    "Study together",
    "Focus sprints",
    "Exam prep",
    "Creative work",
    "Fitness buddies",
    "Career growth",
    "Mindfulness",
    "Book club",
  ];
  const CHAT_ROOMS = [
    { id: "focus", label: "Focus lounge" },
    { id: "study", label: "Study jam" },
    { id: "wellness", label: "Wellness circle" },
  ];

  const CATEGORY_LABELS = {
    work: "Work",
    personal: "Personal",
    study: "Study",
    health: "Health",
    finance: "Finance",
    other: "Other",
  };

  const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
  const URGENCY_ORDER = { critical: 0, high: 1, normal: 2, low: 3 };
  const URGENCY_LABELS = { low: "Low", normal: "Normal", high: "High", critical: "Critical" };
  const AURA_META = {
    critical: { label: "Critical", blurb: "Needs you now" },
    overdue: { label: "Overdue", blurb: "Past its date" },
    elevated: { label: "Elevated", blurb: "Due very soon" },
    charging: { label: "Charging", blurb: "Coming up" },
    calm: { label: "Calm", blurb: "Under control" },
    resolved: { label: "Resolved", blurb: "Done and dusted" },
  };

  const STUDY_PRESETS = [25, 45, 60, 90];

  const state = {
    tasks: [],
    filter: "all",
    dateFilter: null, // ISO string
    pendingFilter: "all",
    editingId: null,
    notified: new Set(),
    expanded: new Set(),
    studySessions: [],
    view: "planner",
    profile: {
      name: "",
      focus: "",
      symbol: "✦",
      interests: [],
      textSize: "standard",
    },
    community: null,
    wellbeing: null,
    notes: [],
    study: {
      preset: 25,
      breakLength: 5,
      phase: "idle", // idle | focus | break | paused-focus | paused-break
      remaining: 25 * 60,
      endsAt: 0,
      running: false,
      interval: null,
      startedAt: null,
      taskId: "",
    },
  };

  /* ----------------------------------------------------------
     Small utilities
     ---------------------------------------------------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid() {
    return "t_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function safeParse(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch { return fallback; }
  }

  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { toast("Storage is full – remove an item and try again."); return false; }
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function todayDate() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }

  function addMonths(date, n) {
    const d = new Date(date);
    d.setMonth(d.getMonth() + n);
    return d;
  }

  function toISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function fromISO(iso) {
    if (!iso) return null;
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return null;
    const date = new Date(y, m - 1, d);
    date.setHours(0, 0, 0, 0);
    return isNaN(date.getTime()) ? null : date;
  }

  function daysBetween(a, b) {
    const MS = 86400000;
    return Math.round((b - a) / MS);
  }

  function formatDate(date, opts) {
    return date.toLocaleDateString("en-US", opts || { month: "short", day: "numeric" });
  }

  function formatLongDate(date) {
    return date.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  function plural(n, singular, pluralWord) {
    return countLabel(n, singular, pluralWord);
  }

  function countLabel(n, singular, pluralWord) {
    return `${n} ${n === 1 ? singular : pluralWord || singular + "s"}`;
  }

  function relativeDay(iso) {
    const date = fromISO(iso);
    if (!date) return "";
    const diff = daysBetween(todayDate(), date);
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    if (diff === -1) return "Yesterday";
    if (diff < 0) return `${Math.abs(diff)} days overdue`;
    if (diff < 7) return `In ${diff} days`;
    return formatDate(date);
  }

  function toast(message) {
    const wrap = $("#toastWrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 320);
    }, 2600);
  }

  /* ----------------------------------------------------------
     Persistence
     ---------------------------------------------------------- */

  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        state.tasks = parsed.filter(Boolean).map(normalizeTask);
      }
    } catch (err) {
      console.warn("Could not load tasks:", err);
      state.tasks = [];
    }

    try {
      const notified = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || "[]");
      state.notified = new Set(Array.isArray(notified) ? notified : []);
    } catch (err) {
      state.notified = new Set();
    }

    loadStudySessions();
  }

  function loadStudySessions() {
    try {
      const raw = localStorage.getItem(STUDY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      state.studySessions = Array.isArray(parsed)
        ? parsed.filter(Boolean).map((s) => ({
            id: s.id || uid(),
            minutes: Number(s.minutes) || 0,
            preset: Number(s.preset) || Number(s.minutes) || 0,
            startedAt: s.startedAt || new Date().toISOString(),
            endedAt: s.endedAt || s.startedAt || new Date().toISOString(),
            taskId: s.taskId || "",
            label: s.label || "Focus session",
          }))
        : [];
    } catch (err) {
      state.studySessions = [];
    }
  }

  function saveStudySessions() {
    try {
      localStorage.setItem(STUDY_KEY, JSON.stringify(state.studySessions));
    } catch (err) {
      console.warn("Could not save study sessions:", err);
    }
  }

  /* ----------------------------------------------------------
     Profile, community, wellbeing and note photos
     ---------------------------------------------------------- */

  function seedChatMessage(room, text) {
    return {
      id: uid(),
      author: "Nova",
      text,
      createdAt: new Date().toISOString(),
      system: true,
      room,
    };
  }

  function defaultCommunity() {
    return {
      posts: [
        {
          id: "seed_welcome",
          author: "Nova",
          text: "Welcome to the Clarity community. Share a win, ask for a focus tip, or start a study jam. This is a local preview — your posts stay on this device until a backend is connected.",
          createdAt: new Date().toISOString(),
          likes: 3,
          liked: false,
          system: true,
        },
      ],
      jams: [],
      rooms: {
        focus: [seedChatMessage("focus", "Welcome to the Focus lounge. What are you working on today?")],
        study: [seedChatMessage("study", "This is the Study jam room. Share your subject and session goal.")],
        wellness: [seedChatMessage("wellness", "Welcome to the Wellness circle. Be kind to yourself and to others here.")],
      },
      activeRoom: "focus",
    };
  }

  function normalizeCommunity(data) {
    const base = defaultCommunity();
    if (!data || typeof data !== "object") return base;
    const rooms = data.rooms && typeof data.rooms === "object" ? data.rooms : {};
    return {
      posts: Array.isArray(data.posts)
        ? data.posts.filter((p) => p && p.text).map((p) => ({
            id: p.id || uid(),
            author: String(p.author || "You"),
            text: String(p.text),
            createdAt: p.createdAt || new Date().toISOString(),
            likes: Number(p.likes) || 0,
            liked: Boolean(p.liked),
            system: Boolean(p.system),
          }))
        : base.posts,
      jams: Array.isArray(data.jams)
        ? data.jams.filter((j) => j && j.topic).map((j) => ({
            id: j.id || uid(),
            topic: String(j.topic),
            when: j.when || "",
            host: String(j.host || "You"),
            joined: Boolean(j.joined),
          }))
        : [],
      rooms: {
        focus: Array.isArray(rooms.focus) ? rooms.focus.filter(Boolean) : base.rooms.focus,
        study: Array.isArray(rooms.study) ? rooms.study.filter(Boolean) : base.rooms.study,
        wellness: Array.isArray(rooms.wellness) ? rooms.wellness.filter(Boolean) : base.rooms.wellness,
      },
      activeRoom: CHAT_ROOMS.some((r) => r.id === data.activeRoom) ? data.activeRoom : "focus",
    };
  }

  function defaultWellbeing() {
    return {
      moods: {},
      journal: [],
      chat: [
        {
          id: uid(),
          role: "nova",
          text: "Hi, I'm Nova. This is your private space. How are you feeling today?",
          createdAt: new Date().toISOString(),
        },
      ],
    };
  }

  function normalizeWellbeing(data) {
    const base = defaultWellbeing();
    if (!data || typeof data !== "object") return base;
    return {
      moods: data.moods && typeof data.moods === "object" ? data.moods : {},
      journal: Array.isArray(data.journal)
        ? data.journal.filter((e) => e && e.text).map((e) => ({
            id: e.id || uid(),
            text: String(e.text),
            createdAt: e.createdAt || new Date().toISOString(),
          }))
        : [],
      chat: Array.isArray(data.chat)
        ? data.chat.filter((m) => m && m.text).map((m) => ({
            id: m.id || uid(),
            role: m.role === "you" ? "you" : "nova",
            text: String(m.text),
            createdAt: m.createdAt || new Date().toISOString(),
          }))
        : base.chat,
    };
  }

  function loadExtras() {
    const profile = safeParse(PROFILE_KEY, null);
    if (profile && typeof profile === "object") {
      state.profile = Object.assign({}, state.profile, profile, {
        interests: Array.isArray(profile.interests) ? profile.interests : [],
      });
    }
    if (!PROFILE_SYMBOLS.includes(state.profile.symbol)) state.profile.symbol = "✦";
    if (!["standard", "large", "xlarge"].includes(state.profile.textSize)) {
      state.profile.textSize = "standard";
    }

    state.community = normalizeCommunity(safeParse(COMMUNITY_KEY, null));
    state.wellbeing = normalizeWellbeing(safeParse(WELLBEING_KEY, null));

    const notes = safeParse(NOTES_KEY, []);
    state.notes = Array.isArray(notes)
      ? notes.filter((n) => n && n.id && n.data).slice(0, 8)
      : [];

    applyTextSize();
  }

  function saveProfile() {
    return saveJSON(PROFILE_KEY, state.profile);
  }

  function saveCommunity() {
    return saveJSON(COMMUNITY_KEY, state.community);
  }

  function saveWellbeing() {
    return saveJSON(WELLBEING_KEY, state.wellbeing);
  }

  function saveNotes() {
    return saveJSON(NOTES_KEY, state.notes);
  }

  function applyTextSize() {
    const size = state.profile.textSize || "standard";
    if (size === "standard") document.documentElement.removeAttribute("data-text-size");
    else document.documentElement.setAttribute("data-text-size", size);
  }

  function todayKey() {
    return toISO(todayDate());
  }

  function normalizeSubtask(s) {
    return {
      id: s.id || "s_" + Math.random().toString(36).slice(2, 9),
      title: String(s.title || "Step"),
      completed: Boolean(s.completed),
    };
  }

  function normalizeTask(t) {
    return {
      id: t.id || uid(),
      title: String(t.title || "Untitled task"),
      notes: String(t.notes || ""),
      priority: ["high", "medium", "low"].includes(t.priority) ? t.priority : "medium",
      urgency: ["low", "normal", "high", "critical"].includes(t.urgency) ? t.urgency : "normal",
      category: CATEGORY_LABELS[t.category] ? t.category : "other",
      mandatory: Boolean(t.mandatory),
      due: t.due || "",
      reminderTime: t.reminderTime || "",
      duration: t.duration || "",
      subtasks: Array.isArray(t.subtasks) ? t.subtasks.filter(Boolean).map(normalizeSubtask) : [],
      completed: Boolean(t.completed),
      createdAt: t.createdAt || new Date().toISOString(),
      completedAt: t.completedAt || null,
    };
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.tasks));
    } catch (err) {
      console.warn("Could not save tasks:", err);
      toast("Storage is full — could not save.");
    }
  }

  function saveNotified() {
    try {
      localStorage.setItem(NOTIFIED_KEY, JSON.stringify(Array.from(state.notified)));
    } catch (err) {
      /* best effort */
    }
  }

  /* ----------------------------------------------------------
     Task operations
     ---------------------------------------------------------- */

  function addTask(data) {
    const task = normalizeTask({
      id: uid(),
      title: data.title,
      notes: data.notes || "",
      priority: data.priority || "medium",
      urgency: data.urgency || "normal",
      category: data.category || "other",
      mandatory: Boolean(data.mandatory),
      due: data.due || "",
      reminderTime: data.reminderTime || "",
      duration: data.duration || "",
      subtasks: data.subtasks || [],
      completed: false,
      createdAt: new Date().toISOString(),
    });
    state.tasks.unshift(task);
    saveTasks();
    renderAll();
    return task;
  }

  function findTask(id) {
    return state.tasks.find((t) => t.id === id) || null;
  }

  function toggleTask(id) {
    const task = findTask(id);
    if (!task) return;
    task.completed = !task.completed;
    task.completedAt = task.completed ? new Date().toISOString() : null;
    saveTasks();
    renderAll();
  }

  function deleteTask(id) {
    state.tasks = state.tasks.filter((t) => t.id !== id);
    saveTasks();
    renderAll();
    toast("Task removed");
  }

  function updateTask(id, data) {
    const task = findTask(id);
    if (!task) return;
    Object.assign(task, {
      title: data.title || task.title,
      notes: data.notes != null ? data.notes : task.notes,
      priority: data.priority || task.priority,
      urgency: data.urgency || task.urgency,
      category: data.category || task.category,
      mandatory: data.mandatory != null ? Boolean(data.mandatory) : task.mandatory,
      due: data.due != null ? data.due : task.due,
      reminderTime: data.reminderTime != null ? data.reminderTime : task.reminderTime,
      duration: data.duration != null ? data.duration : task.duration,
    });
    saveTasks();
    renderAll();
  }

  function activeTasks() {
    return state.tasks.filter((t) => !t.completed);
  }

  /* ----------------------------------------------------------
     Aura, subtasks, weekly helpers
     ---------------------------------------------------------- */

  function auraFor(task) {
    if (!task) return { key: "calm", ...AURA_META.calm };
    if (task.completed) return { key: "resolved", ...AURA_META.resolved };
    const due = fromISO(task.due);
    const diff = due ? daysBetween(todayDate(), due) : null;
    if (diff != null && diff < 0) return { key: "overdue", ...AURA_META.overdue };
    if (task.urgency === "critical") return { key: "critical", ...AURA_META.critical };
    if (task.urgency === "high" || diff === 0) return { key: "elevated", ...AURA_META.elevated };
    if (diff != null && diff <= 3) return { key: "charging", ...AURA_META.charging };
    return { key: "calm", ...AURA_META.calm };
  }

  const AURA_RANK = { critical: 0, overdue: 1, elevated: 2, charging: 3, calm: 4, resolved: 5 };

  function overallAura(list) {
    const active = (list || activeTasks()).filter((t) => !t.completed);
    if (!active.length) return { key: "calm", ...AURA_META.calm };
    let bestKey = "calm";
    active.forEach((t) => {
      const k = auraFor(t).key;
      if (AURA_RANK[k] < AURA_RANK[bestKey]) bestKey = k;
    });
    return { key: bestKey, ...AURA_META[bestKey] };
  }

  function auraChipHtml(task) {
    const aura = auraFor(task);
    return `<span class="aura-chip aura-${aura.key}" title="${escapeHtml(aura.blurb)}">
      <span class="aura-dot" aria-hidden="true"></span>${escapeHtml(aura.label)}
    </span>`;
  }

  /* ----------------------------------------------------------
     Aura points and levels
     ---------------------------------------------------------- */

  function completedTasks() {
    return state.tasks.filter((t) => t.completed);
  }

  function focusMinutesTotal() {
    return state.studySessions.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
  }

  function auraPoints() {
    return (
      completedTasks().length * 10 +
      focusMinutesTotal() +
      (state.wellbeing ? state.wellbeing.journal.length * 2 : 0) +
      (state.community ? state.community.posts.filter((p) => !p.system).length * 2 : 0)
    );
  }

  function auraLevel(points) {
    if (points >= 600) return { key: "radiant", label: "Radiant", next: null };
    if (points >= 300) return { key: "elevated", label: "Elevated", next: 600 };
    if (points >= 150) return { key: "charging", label: "Charging", next: 300 };
    if (points >= 50) return { key: "steady", label: "Steady", next: 150 };
    return { key: "calm", label: "Calm", next: 50 };
  }

  function nextTaskForNow() {
    const active = activeTasks();
    if (!active.length) return null;
    const dueToday = active
      .filter((t) => t.due === toISO(todayDate()))
      .sort((a, b) => (a.reminderTime || "99:99").localeCompare(b.reminderTime || "99:99"));
    if (dueToday.length) return dueToday[0];
    const upcoming = active
      .filter((t) => t.due && fromISO(t.due) >= todayDate())
      .sort((a, b) => a.due.localeCompare(b.due));
    return upcoming[0] || active[0];
  }

  function suggestSubtasks(title) {
    const t = String(title || "").toLowerCase();
    if (/report|essay|thesis|paper|article|document|write|writing/.test(t)) {
      return ["Outline the structure", "Draft the sections", "Add data and citations", "Review and finalise"];
    }
    if (/study|exam|revision|revise|course|lecture|assignment/.test(t)) {
      return ["Gather notes and resources", "Review the key concepts", "Work through practice questions", "Self-test and summarise"];
    }
    if (/presentation|slide|deck|pitch|demo/.test(t)) {
      return ["Outline the key message", "Build the slides", "Add visuals and data", "Rehearse and finalise"];
    }
    if (/budget|finance|bill|tax|invoice|payment/.test(t)) {
      return ["Collect the figures", "Review the numbers", "Plan the actions", "Confirm and file"];
    }
    if (/clean|laundry|room|home|house|organi[sz]e/.test(t)) {
      return ["Clear and sort", "Clean the surfaces", "Put everything back", "Final check"];
    }
    if (/website|app|project|design|build|code|feature/.test(t)) {
      return ["Define the scope", "Build a first version", "Test and fix issues", "Polish and ship"];
    }
    return ["Define the outcome", "Do a focused first pass", "Review and refine", "Finish and deliver"];
  }

  function breakDownTask(taskId, steps) {
    const task = findTask(taskId);
    if (!task) return [];
    const list = steps && steps.length ? steps : suggestSubtasks(task.title);
    const existing = new Set(task.subtasks.map((s) => s.title.toLowerCase()));
    const added = [];
    list.forEach((title) => {
      const clean = String(title || "").trim();
      if (!clean || existing.has(clean.toLowerCase())) return;
      const sub = normalizeSubtask({ title: clean });
      task.subtasks.push(sub);
      existing.add(clean.toLowerCase());
      added.push(sub);
    });
    if (task.subtasks.length) state.expanded.add(taskId);
    saveTasks();
    renderAll();
    return added;
  }

  function addSubtask(taskId, title) {
    const task = findTask(taskId);
    const clean = String(title || "").trim();
    if (!task || !clean) return null;
    const sub = normalizeSubtask({ title: clean });
    task.subtasks.push(sub);
    state.expanded.add(taskId);
    saveTasks();
    renderAll();
    return sub;
  }

  function toggleSubtask(taskId, subId) {
    const task = findTask(taskId);
    if (!task) return;
    const sub = task.subtasks.find((s) => s.id === subId);
    if (!sub) return;
    sub.completed = !sub.completed;
    saveTasks();
    renderAll();
  }

  function removeSubtask(taskId, subId) {
    const task = findTask(taskId);
    if (!task) return;
    task.subtasks = task.subtasks.filter((s) => s.id !== subId);
    saveTasks();
    renderAll();
  }

  function subtaskProgress(task) {
    const total = task.subtasks.length;
    const done = task.subtasks.filter((s) => s.completed).length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }

  function startOfWeek(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    const offset = (d.getDay() + 6) % 7; // Monday as first day
    d.setDate(d.getDate() - offset);
    return d;
  }

  function weekRange() {
    const start = startOfWeek(todayDate());
    return { start, end: addDays(start, 6) };
  }

  function completedInRange(start, end) {
    const endExclusive = addDays(end, 1);
    return state.tasks
      .filter((t) => t.completed && t.completedAt)
      .filter((t) => {
        const d = new Date(t.completedAt);
        return d >= start && d < endExclusive;
      });
  }

  function bestDeed(list) {
    if (!list.length) return null;
    return list
      .slice()
      .sort((a, b) => {
        const pa = PRIORITY_ORDER[a.priority];
        const pb = PRIORITY_ORDER[b.priority];
        if (pa !== pb) return pa - pb;
        const ua = URGENCY_ORDER[a.urgency] != null ? URGENCY_ORDER[a.urgency] : 2;
        const ub = URGENCY_ORDER[b.urgency] != null ? URGENCY_ORDER[b.urgency] : 2;
        if (ua !== ub) return ua - ub;
        return new Date(b.completedAt || 0) - new Date(a.completedAt || 0);
      })[0];
  }

  function studySessionsThisWeek() {
    const { start, end } = weekRange();
    const endExclusive = addDays(end, 1);
    return state.studySessions.filter((s) => {
      const d = new Date(s.endedAt || s.startedAt);
      return d >= start && d < endExclusive;
    });
  }

  function sessionMinutes(list) {
    return list.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
  }

  function studyTodayMinutes() {
    const iso = toISO(todayDate());
    return sessionMinutes(
      state.studySessions.filter((s) => toISO(new Date(s.endedAt || s.startedAt)) === iso)
    );
  }

  function studyStreak() {
    const days = new Set(
      state.studySessions.map((s) => toISO(new Date(s.endedAt || s.startedAt)))
    );
    let streak = 0;
    let d = todayDate();
    while (days.has(toISO(d))) {
      streak += 1;
      d = addDays(d, -1);
    }
    return streak;
  }

  function sortedActive() {
    return activeTasks().slice().sort((a, b) => {
      const pa = PRIORITY_ORDER[a.priority];
      const pb = PRIORITY_ORDER[b.priority];
      if (pa !== pb) return pa - pb;
      const ua = URGENCY_ORDER[a.urgency] != null ? URGENCY_ORDER[a.urgency] : 2;
      const ub = URGENCY_ORDER[b.urgency] != null ? URGENCY_ORDER[b.urgency] : 2;
      if (ua !== ub) return ua - ub;
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    });
  }

  /* ----------------------------------------------------------
     Rendering
     ---------------------------------------------------------- */

  function renderAll() {
    renderStats();
    renderTaskList();
    renderWeek();
    renderReminders();
    renderPending();
    renderStudy();
    renderReview();
    renderMonths();
    renderProfile();
    renderCommunity();
    renderWellbeing();
    renderNotes();
    updateNowStatus();
  }

  function renderAura() {
    const points = auraPoints();
    const level = auraLevel(points);
    const headerPoints = $("#auraPoints");
    const nowAura = $("#nowAura");
    if (headerPoints) headerPoints.textContent = points;
    if (nowAura) {
      nowAura.textContent = level.label;
      nowAura.setAttribute("data-aura", level.key);
    }

    const profilePoints = $("#profileAuraPoints");
    const profileLevel = $("#profileAuraLevel");
    const meter = $("#auraMeterFill");
    const nextText = $("#auraNext");
    const tasksDone = $("#profileTasksDone");
    const focusMinutes = $("#profileFocusMinutes");
    const journalCount = $("#profileJournalCount");
    const postCount = $("#profilePostCount");
    const levelLine = $("#profileLevel");

    if (profilePoints) profilePoints.textContent = points;
    if (profileLevel) {
      profileLevel.textContent = level.label;
      profileLevel.setAttribute("data-aura", level.key);
    }
    if (levelLine) levelLine.textContent = level.label + " — " + points + " aura points";

    const previous = { calm: 0, steady: 50, charging: 150, elevated: 300, radiant: 600 }[level.key] || 0;
    const target = level.next || 600;
    const pct = target > previous
      ? Math.max(4, Math.min(100, ((points - previous) / (target - previous)) * 100))
      : 100;
    if (meter) meter.style.width = pct + "%";
    if (nextText) {
      nextText.textContent = level.next
        ? target - points + " points to " + auraLevel(target).label + "."
        : "You have reached the highest aura level.";
    }

    if (tasksDone) tasksDone.textContent = completedTasks().length;
    if (focusMinutes) focusMinutes.textContent = focusMinutesTotal();
    if (journalCount) journalCount.textContent = state.wellbeing ? state.wellbeing.journal.length : 0;
    if (postCount) postCount.textContent = state.community
      ? state.community.posts.filter((p) => !p.system).length
      : 0;
  }

  function updateNowStatus() {
    const textEl = $("#nowText");
    const dot = $("#nowDot");
    if (!textEl) return;

    const s = state.study;
    let message = "";
    let mode = "calm";

    if (s.phase === "focus" && s.running) {
      message = "Focus session in progress — " + formatClock(s.remaining) + " left";
      mode = "charging";
    } else if (s.phase === "break" && s.running) {
      message = "On a break — " + formatClock(s.remaining) + " left";
      mode = "resolved";
    } else if (s.phase === "paused-focus" || s.phase === "paused-break") {
      message = "Session paused — " + formatClock(s.remaining) + " left";
      mode = "elevated";
    } else {
      const next = nextTaskForNow();
      if (next) {
        const due = fromISO(next.due);
        message = "Next up: " + next.title + (due ? " — due " + formatDate(due) : "");
        mode = auraFor(next).key;
      } else {
        message = state.tasks.length
          ? "All clear — nothing pending right now."
          : "All clear — add a task to get started.";
      }
    }

    textEl.textContent = message;
    if (dot) dot.setAttribute("data-mode", mode);
    renderAura();
  }

  function renderStats() {
    const active = activeTasks();
    const total = state.tasks.length;
    const completed = total - active.length;

    const weekEnd = addDays(todayDate(), 7);
    const dueThisWeek = active.filter((t) => {
      const d = fromISO(t.due);
      return d && d >= todayDate() && d < weekEnd;
    }).length;

    const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

    const a = $("#statActive");
    const w = $("#statWeek");
    const p = $("#statDone");
    const auraEl = $("#statAura");
    if (a) a.textContent = active.length;
    if (w) w.textContent = dueThisWeek;
    if (p) p.textContent = pct + "%";
    if (auraEl) {
      const aura = overallAura(active);
      auraEl.textContent = aura.label;
      auraEl.setAttribute("data-aura", aura.key);
      auraEl.title = aura.blurb;
    }
  }

  function taskMatchesFilter(task) {
    if (state.filter !== "all" && task.category !== state.filter) return false;
    if (state.dateFilter && task.due !== state.dateFilter) return false;
    return true;
  }

  function renderTaskList() {
    const list = $("#taskList");
    const empty = $("#taskEmpty");
    if (!list) return;

    let tasks = state.tasks.slice().sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const pa = PRIORITY_ORDER[a.priority];
      const pb = PRIORITY_ORDER[b.priority];
      if (pa !== pb) return pa - pb;
      const ua = URGENCY_ORDER[a.urgency] != null ? URGENCY_ORDER[a.urgency] : 2;
      const ub = URGENCY_ORDER[b.urgency] != null ? URGENCY_ORDER[b.urgency] : 2;
      if (ua !== ub) return ua - ub;
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    });

    tasks = tasks.filter(taskMatchesFilter);

    list.innerHTML = tasks.map(taskHtml).join("");

    if (empty) empty.classList.toggle("show", tasks.length === 0);

    // Date filter chip
    const chip = $("#clearDateFilter");
    if (chip) {
      if (state.dateFilter) {
        const d = fromISO(state.dateFilter);
        chip.hidden = false;
        chip.innerHTML = `Showing <strong>${escapeHtml(formatDate(d))}</strong> · Clear ✕`;
      } else {
        chip.hidden = true;
      }
    }

    // Wire actions
    $$(".task", list).forEach((el) => {
      const id = el.getAttribute("data-id");
      const check = $(".check", el);
      if (check) {
        check.addEventListener("click", () => toggleTask(id));
      }
      const edit = $(".edit-btn", el);
      if (edit) edit.addEventListener("click", () => beginEdit(id));
      const del = $(".del-btn", el);
      if (del) del.addEventListener("click", () => {
        if (confirm("Remove this task?")) deleteTask(id);
      });

      const breakdown = $(".breakdown-btn", el);
      if (breakdown) {
        breakdown.addEventListener("click", () => {
          const task = findTask(id);
          if (!task) return;
          if (!task.subtasks.length) {
            const added = breakDownTask(id);
            toast(`Broke it into ${added.length} steps`);
          } else if (state.expanded.has(id)) {
            state.expanded.delete(id);
            renderTaskList();
          } else {
            state.expanded.add(id);
            renderTaskList();
          }
        });
      }

      $$(".subtask-check", el).forEach((btn) => {
        btn.addEventListener("click", () => {
          toggleSubtask(id, btn.getAttribute("data-sub"));
        });
      });

      $$(".subtask-del", el).forEach((btn) => {
        btn.addEventListener("click", () => {
          removeSubtask(id, btn.getAttribute("data-sub"));
        });
      });

      const subForm = $(".subtask-add", el);
      if (subForm) {
        subForm.addEventListener("submit", (e) => {
          e.preventDefault();
          const input = $("input", subForm);
          const value = input ? input.value.trim() : "";
          if (!value) return;
          addSubtask(id, value);
          toast("Step added");
        });
      }

      attachTilt(el);
    });
  }

  function taskHtml(task) {
    const due = fromISO(task.due);
    const diff = due ? daysBetween(todayDate(), due) : null;

    let dueClass = "";
    let dueText = "";
    if (due) {
      if (!task.completed && diff < 0) {
        dueClass = "overdue";
        dueText = relativeDay(task.due);
      } else if (diff === 0) {
        dueClass = "today";
        dueText = "Today";
      } else if (diff === 1) {
        dueText = "Tomorrow";
      } else {
        dueText = formatDate(due);
      }
    }

    const dueMarkup = due
      ? `<span class="meta ${dueClass}">
           <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>
           ${escapeHtml(dueText)}
         </span>`
      : "";

    const timeMarkup = task.reminderTime
      ? `<span class="meta">
           <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
           ${escapeHtml(task.reminderTime)}
         </span>`
      : "";

    const durationMarkup = task.duration
      ? `<span class="meta">
           <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l2 1"/></svg>
           ${escapeHtml(task.duration)} min
         </span>`
      : "";

    const notesMarkup = task.notes
      ? `<p class="task-notes">${escapeHtml(task.notes)}</p>`
      : "";

    const progress = subtaskProgress(task);
    const expanded = state.expanded.has(task.id);
    const huge = Number(task.duration) >= 90;

    const subtaskMarkup = progress.total || expanded
      ? `<div class="subtask-wrap ${expanded ? "open" : ""}">
           ${progress.total
             ? `<div class="subtask-progress">
                  <span class="subtask-bar"><span style="width:${progress.pct}%"></span></span>
                  <span class="subtask-count">${progress.done}/${progress.total} steps done</span>
                </div>`
             : ""}
           ${expanded
             ? `<div class="subtask-list">
                  ${task.subtasks
                    .map(
                      (sub) => `
                    <div class="subtask ${sub.completed ? "done" : ""}">
                      <button class="subtask-check" type="button" data-sub="${escapeHtml(sub.id)}" aria-label="${sub.completed ? "Mark step as not done" : "Mark step as done"}">
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>
                      </button>
                      <span class="subtask-title">${escapeHtml(sub.title)}</span>
                      <button class="subtask-del" type="button" data-sub="${escapeHtml(sub.id)}" aria-label="Remove step">✕</button>
                    </div>`
                    )
                    .join("")}
                  <form class="subtask-add">
                    <input placeholder="Add a step…" aria-label="Add a step to this task" maxlength="90" />
                    <button type="submit">Add</button>
                  </form>
                </div>`
             : ""}
         </div>`
      : "";

    return `
      <div class="task ${task.completed ? "done" : ""}" data-id="${escapeHtml(task.id)}">
        <button class="check" aria-label="${task.completed ? "Mark as not done" : "Mark as done"}">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>
        </button>
        <div class="task-main">
          <div class="task-title-row">
            <span class="task-title">${escapeHtml(task.title)}</span>
            <span class="prio ${task.priority}">${task.priority}</span>
            <span class="urgency-chip urg-${task.urgency}">${escapeHtml(URGENCY_LABELS[task.urgency])}</span>
            <span class="cat-chip cat-${task.category}">${CATEGORY_LABELS[task.category]}</span>
            <span class="mode-chip ${task.mandatory ? "mandatory" : "interruptible"}">${task.mandatory ? "Mandatory" : "Interruptible"}</span>
            ${auraChipHtml(task)}
          </div>
          ${notesMarkup}
          <div class="task-meta">
            ${dueMarkup}
            ${timeMarkup}
            ${durationMarkup}
            <button type="button" class="breakdown-btn ${huge ? "huge" : ""}" title="${progress.total ? "Show or hide the steps for this task" : "Break this task into smaller steps"}">
              ${progress.total ? `<span class="bd-icon" aria-hidden="true">${expanded ? "▴" : "▾"}</span> ${progress.total} steps` : `<span class="bd-icon" aria-hidden="true">✂</span> Break down`}
            </button>
          </div>
          ${subtaskMarkup}
        </div>
        <div class="task-actions">
          <button class="icon-action edit-btn" title="Edit task" aria-label="Edit task">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button class="icon-action danger del-btn" title="Delete task" aria-label="Delete task">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>
          </button>
        </div>
      </div>
    `;
  }

  function renderWeek() {
    const wrap = $("#weekStrip");
    if (!wrap) return;

    const start = todayDate();
    const days = [];
    for (let i = 0; i < 7; i++) days.push(addDays(start, i));

    wrap.innerHTML = days
      .map((d, i) => {
        const iso = toISO(d);
        const count = activeTasks().filter((t) => t.due === iso).length;
        const isToday = i === 0;
        return `
          <button class="day-chip ${isToday ? "today" : ""} ${count ? "has-items" : ""}"
                  data-date="${iso}" title="Show tasks due ${escapeHtml(formatLongDate(d))}">
            <span class="dow">${d.toLocaleDateString("en-US", { weekday: "short" })}</span>
            <span class="dnum">${d.getDate()}</span>
            <span class="dcount">${count ? count + (count === 1 ? " task" : " tasks") : "Free"}</span>
          </button>
        `;
      })
      .join("");

    $$(".day-chip", wrap).forEach((chip) => {
      chip.addEventListener("click", () => {
        state.dateFilter = chip.getAttribute("data-date");
        renderTaskList();
        document.getElementById("planner").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function renderReminders() {
    const list = $("#reminderList");
    const countEl = $("#dueSoonCount");
    if (!list) return;

    const today = todayDate();
    const horizon = addDays(today, 14);

    const items = activeTasks()
      .filter((t) => {
        const d = fromISO(t.due);
        if (!d) return false;
        return d < addDays(today, 1) || (d >= today && d <= horizon);
      })
      .sort((a, b) => (a.due || "").localeCompare(b.due || ""));

    if (countEl) {
      countEl.textContent =
        items.length === 0
          ? "Nothing scheduled"
          : items.length + (items.length === 1 ? " item due soon" : " items due soon");
    }

    if (items.length === 0) {
      list.innerHTML = `<div class="rem-empty">You're all clear for the next two weeks. Add a task with a due date to see it here.</div>`;
      return;
    }

    list.innerHTML = items
      .map((task) => {
        const due = fromISO(task.due);
        const diff = daysBetween(today, due);
        const overdue = diff < 0;
        const soon = diff >= 0 && diff <= 2;
        const dateClass = overdue ? "overdue" : soon ? "soon" : "";

        return `
          <div class="reminder" data-id="${escapeHtml(task.id)}">
            <div class="rem-date ${dateClass}">
              <span class="rm">${due.toLocaleDateString("en-US", { month: "short" })}</span>
              <span class="rd">${due.getDate()}</span>
            </div>
            <div class="rem-main">
              <div class="rem-title">
                ${escapeHtml(task.title)}
                <span class="cat-chip cat-${task.category}">${CATEGORY_LABELS[task.category]}</span>
              </div>
              <div class="rem-sub">
                ${
                  overdue
                    ? `<span class="overdue-tag">Overdue · ${escapeHtml(relativeDay(task.due))}</span>`
                    : soon
                    ? `<span class="soon-tag">${escapeHtml(relativeDay(task.due))}</span>`
                    : `<span>${escapeHtml(relativeDay(task.due))}</span>`
                }
                ${task.reminderTime ? `<span>at ${escapeHtml(task.reminderTime)}</span>` : ""}
              </div>
            </div>
            <button class="icon-action check-rem" title="Mark complete" aria-label="Mark complete">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
            </button>
          </div>
        `;
      })
      .join("");

    $$(".check-rem", list).forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.closest(".reminder").getAttribute("data-id");
        toggleTask(id);
        toast("Marked complete");
      });
    });
  }

  function renderMonths() {
    const grid = $("#monthGrid");
    if (!grid) return;

    const today = todayDate();
    const startMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const groups = new Map();

    const overdue = activeTasks().filter((t) => {
      const d = fromISO(t.due);
      return d && d < today;
    });

    activeTasks()
      .filter((t) => t.due)
      .forEach((t) => {
        const d = fromISO(t.due);
        if (!d || d < today) return; // overdue handled separately
        const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        if (!groups.has(key)) groups.set(key, { date: new Date(d.getFullYear(), d.getMonth(), 1), items: [] });
        groups.get(key).items.push(t);
      });

    const entries = Array.from(groups.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .filter(([, g]) => g.date >= startMonth && g.date <= addMonths(startMonth, 5));

    const cards = [];
    if (overdue.length) cards.push(monthCardHtml("Overdue", overdue));
    entries.forEach(([, group]) => {
      const title = group.date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      cards.push(monthCardHtml(title, group.items));
    });

    if (cards.length === 0) {
      grid.innerHTML = `<div class="month-card"><div class="month-head"><h3>No commitments yet</h3></div><p class="month-empty">Add a task with a due date and it will appear here, grouped by month.</p></div>`;
      return;
    }

    grid.innerHTML = cards.join("");
  }

  function monthCardHtml(title, items) {
    const sorted = items
      .slice()
      .sort((a, b) => (a.due || "").localeCompare(b.due || "") || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

    return `
      <div class="month-card">
        <div class="month-head">
          <h3>${escapeHtml(title)}</h3>
          <span class="month-count">${sorted.length} ${sorted.length === 1 ? "item" : "items"}</span>
        </div>
        ${sorted
          .map((t) => {
            const d = fromISO(t.due);
            return `
              <div class="month-item ${t.priority}">
                <span class="dot"></span>
                <div class="mi-main">
                  <div class="mi-title">${escapeHtml(t.title)}</div>
                  <div class="mi-date">${escapeHtml(formatDate(d, { weekday: "short", month: "short", day: "numeric" }))} · ${CATEGORY_LABELS[t.category]}</div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  /* ----------------------------------------------------------
     Profile, community, personal space and notes rendering
     ---------------------------------------------------------- */

  const MOOD_NOTES = {
    calm: "Calm is a good place to build from. Keep one small commitment today.",
    okay: "Okay is enough. You don't have to be at your best every day.",
    low: "Low days happen. Be gentle with yourself and choose one tiny next step.",
    anxious: "Anxiety can feel loud. Try the breathing exercise, then write down one thing within your control.",
    energised: "Good energy — give it a direction with a short focus block.",
  };

  function relativeTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "just now";
    const diff = Date.now() - date.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + "m ago";
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + "h ago";
    const days = Math.floor(hours / 24);
    if (days === 1) return "yesterday";
    if (days < 7) return days + "d ago";
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  function initialOf(name) {
    const clean = String(name || "?").trim();
    return (clean.charAt(0) || "?").toUpperCase();
  }

  function renderProfile() {
    const p = state.profile;

    const bigAvatar = $("#profileBigAvatar");
    const headerAvatar = $("#headerAvatar");
    const nameDisplay = $("#profileNameDisplay");
    if (bigAvatar) bigAvatar.textContent = p.symbol || "?";
    if (headerAvatar) headerAvatar.textContent = p.symbol || "?";
    if (nameDisplay) nameDisplay.textContent = p.name || "Your profile";

    const nameInput = $("#profileNameInput");
    const focusInput = $("#profileFocusInput");
    if (nameInput && document.activeElement !== nameInput) nameInput.value = p.name || "";
    if (focusInput && document.activeElement !== focusInput) focusInput.value = p.focus || "";

    const symbolWrap = $("#symbolChoices");
    if (symbolWrap && !symbolWrap.childElementCount) {
      symbolWrap.innerHTML = PROFILE_SYMBOLS.map(
        (symbol) =>
          `<button type="button" data-symbol="${escapeHtml(symbol)}" aria-label="Use ${escapeHtml(symbol)} as your avatar">${escapeHtml(symbol)}</button>`
      ).join("");
    }
    $$("#symbolChoices button").forEach((btn) => {
      const active = btn.getAttribute("data-symbol") === (p.symbol || "?");
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    $$("#sizeChoices button").forEach((btn) => {
      const active = btn.getAttribute("data-size") === (p.textSize || "standard");
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    $$("#interestList input").forEach((input) => {
      input.checked = p.interests.includes(input.value);
    });

    renderAura();
  }

  function renderPosts() {
    const list = $("#postList");
    if (!list) return;

    const posts = state.community.posts
      .slice()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const count = $("#feedCount");
    if (count) count.textContent = posts.length + (posts.length === 1 ? " post" : " posts");

    if (!posts.length) {
      list.innerHTML = `<div class="session-empty">No posts yet. Share the first one above.</div>`;
      return;
    }

    list.innerHTML = posts
      .map((post) => {
        const liked = Boolean(post.liked);
        return `
          <article class="post">
            <div class="post-head">
              <span class="post-avatar" aria-hidden="true">${escapeHtml(initialOf(post.author))}</span>
              <div>
                <strong>${escapeHtml(post.author)}</strong>
                <span>${escapeHtml(relativeTime(post.createdAt))}</span>
              </div>
            </div>
            <p class="post-text">${escapeHtml(post.text)}</p>
            <div class="post-actions">
              <button class="post-like ${liked ? "active" : ""}" type="button" data-post-like="${escapeHtml(post.id)}"
                aria-pressed="${liked}" aria-label="${liked ? "Unlike" : "Like"} post by ${escapeHtml(post.author)}">
                <span aria-hidden="true">?</span> <span>${Number(post.likes) || 0}</span>
              </button>
              ${post.system ? "" : `<button class="link-btn" type="button" data-post-delete="${escapeHtml(post.id)}">Delete</button>`}
            </div>
          </article>
        `;
      })
      .join("");
  }

  function jamWhenLabel(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Time to be confirmed";
    return (
      date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) +
      " — " +
      date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    );
  }

  function renderJams() {
    const list = $("#jamList");
    if (!list) return;

    const jams = state.community.jams
      .slice()
      .sort((a, b) => String(a.when).localeCompare(String(b.when)));

    if (!jams.length) {
      list.innerHTML = `<div class="group-empty">No study jams planned yet. Create one above.</div>`;
      return;
    }

    list.innerHTML = jams
      .map(
        (jam) => `
        <div class="jam-item">
          <strong>${escapeHtml(jam.topic)}</strong>
          <span>${escapeHtml(jamWhenLabel(jam.when))} — hosted by ${escapeHtml(jam.host)}</span>
          <div class="jam-foot">
            <span class="muted">${jam.joined ? "You're joining" : "Open to join"}</span>
            <button class="link-btn" type="button" data-jam-join="${escapeHtml(jam.id)}">
              ${jam.joined ? "Leave" : "Join"}
            </button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function renderInterestGroups() {
    const list = $("#groupList");
    if (!list) return;
    const interests = state.profile.interests || [];
    const count = $("#groupCount");
    if (count) count.textContent = interests.length + " joined";

    if (!interests.length) {
      list.innerHTML = `<p class="group-empty">Choose interests in your profile to find your groups here.</p>`;
      return;
    }
    list.innerHTML = interests
      .map((interest) => `<span class="group-chip">${escapeHtml(interest)}</span>`)
      .join("");
  }

  function renderRoomTabs() {
    const tabs = $("#roomTabs");
    if (!tabs) return;
    tabs.innerHTML = CHAT_ROOMS.map((room) => {
      const active = state.community.activeRoom === room.id;
      return `<button type="button" role="tab" data-room="${room.id}" aria-selected="${active}" class="${active ? "active" : ""}">${escapeHtml(room.label)}</button>`;
    }).join("");
  }

  function renderChat() {
    const log = $("#chatLog");
    if (!log) return;
    const room = state.community.activeRoom;
    const messages = state.community.rooms[room] || [];
    const myName = state.profile.name || "You";

    if (!messages.length) {
      log.innerHTML = `<div class="group-empty">No messages yet. Say hello.</div>`;
      return;
    }

    log.innerHTML = messages
      .slice(-40)
      .map((msg) => {
        const self = msg.author === myName || msg.author === "You";
        return `<div class="chat-msg ${self ? "self" : ""}">
          <strong>${escapeHtml(self ? "You" : msg.author)}</strong>${escapeHtml(msg.text)}
        </div>`;
      })
      .join("");
    log.scrollTop = log.scrollHeight;
  }

  function renderCommunity() {
    renderPosts();
    renderJams();
    renderInterestGroups();
    renderRoomTabs();
    renderChat();
  }

  function renderMood() {
    const mood = state.wellbeing.moods[todayKey()] || "";
    $$("#moodChoices button").forEach((btn) => {
      const active = btn.getAttribute("data-mood") === mood;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const note = $("#moodNote");
    if (note) {
      note.textContent = mood
        ? MOOD_NOTES[mood] || "Thanks for checking in."
        : "Pick a mood to check in. No one else can see this.";
    }
  }

  function renderBuddyChat() {
    const log = $("#buddyLog");
    if (!log) return;
    const chat = state.wellbeing.chat;
    log.innerHTML = chat
      .slice(-60)
      .map(
        (msg) =>
          `<div class="chat-msg ${msg.role === "you" ? "self" : ""}">
            <strong>${msg.role === "you" ? "You" : "Nova"}</strong>${escapeHtml(msg.text)}
          </div>`
      )
      .join("");
    log.scrollTop = log.scrollHeight;
  }

  function renderJournal() {
    const list = $("#journalList");
    const count = $("#journalCount");
    if (count) count.textContent = state.wellbeing.journal.length + " entries";
    if (!list) return;

    const entries = state.wellbeing.journal
      .slice()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    if (!entries.length) {
      list.innerHTML = `<div class="group-empty">No entries yet. Your reflections stay on this device.</div>`;
      return;
    }

    list.innerHTML = entries
      .map(
        (entry) => `
        <div class="journal-entry">
          <p>${escapeHtml(entry.text)}</p>
          <div class="journal-entry-foot">
            <span>${escapeHtml(new Date(entry.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</span>
            <button class="link-btn" type="button" data-journal-delete="${escapeHtml(entry.id)}">Delete</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  function renderWellbeing() {
    if (!state.wellbeing) return;
    renderMood();
    renderBuddyChat();
    renderJournal();
  }

  function renderNotes() {
    const grid = $("#noteGrid");
    const empty = $("#noteEmpty");
    const count = $("#notesCount");
    if (count) count.textContent = state.notes.length + (state.notes.length === 1 ? " photo" : " photos");
    if (!grid) return;

    grid.innerHTML = state.notes
      .map(
        (note, index) => `
        <button class="note-thumb" type="button" data-note-view="${escapeHtml(note.id)}" aria-label="View study note photo ${index + 1}">
          <img src="${escapeHtml(note.data)}" alt="" loading="lazy" />
        </button>
      `
      )
      .join("");
    if (empty) empty.classList.toggle("show", state.notes.length === 0);
  }

  /* ----------------------------------------------------------
     Pending tasks
     ---------------------------------------------------------- */

  function renderPending() {
    const list = $("#pendingList");
    const countEl = $("#pendingCount");
    if (!list) return;

    let tasks = sortedActive();
    if (state.pendingFilter === "mandatory") tasks = tasks.filter((t) => t.mandatory);
    else if (state.pendingFilter === "interruptible") tasks = tasks.filter((t) => !t.mandatory);

    const totalPending = activeTasks().length;
    if (countEl) {
      countEl.textContent = totalPending
        ? `${totalPending} ${totalPending === 1 ? "item" : "items"} open`
        : "Nothing pending";
    }

    if (tasks.length === 0) {
      list.innerHTML = `<div class="pending-empty">${
        totalPending ? "No tasks match this filter." : "You're all caught up. Add a task to see it here."
      }</div>`;
      return;
    }

    list.innerHTML = tasks.map(pendingItemHtml).join("");

    $$(".pending-item", list).forEach((el) => {
      const id = el.getAttribute("data-id");
      el.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        beginEdit(id);
      });
      const check = $(".pending-check", el);
      if (check) {
        check.addEventListener("click", () => {
          toggleTask(id);
          toast("Marked complete");
        });
      }
      attachTilt(el);
    });
  }

  function pendingItemHtml(task) {
    const aura = auraFor(task);
    const dueText = task.due ? relativeDay(task.due) : "No date";
    const dueClass = task.due && fromISO(task.due) && fromISO(task.due) < todayDate() ? "overdue" : "";
    const progress = subtaskProgress(task);

    return `
      <div class="pending-item ${task.mandatory ? "mandatory" : "interruptible"}" data-id="${escapeHtml(task.id)}">
        <span class="aura-orb aura-${aura.key}" title="${escapeHtml(aura.label + " — " + aura.blurb)}"></span>
        <div class="pending-main">
          <div class="pending-title">
            <span>${escapeHtml(task.title)}</span>
            <span class="cat-chip cat-${task.category}">${CATEGORY_LABELS[task.category]}</span>
          </div>
          <div class="pending-meta">
            <span class="pending-due ${dueClass}">${escapeHtml(dueText)}</span>
            <span class="urgency-chip urg-${task.urgency}">${escapeHtml(URGENCY_LABELS[task.urgency])}</span>
            <span class="mode-chip ${task.mandatory ? "mandatory" : "interruptible"}">${task.mandatory ? "Mandatory" : "Interruptible"}</span>
            <span class="pending-aura">${escapeHtml(aura.label)}</span>
            ${progress.total ? `<span class="pending-steps">${progress.done}/${progress.total} steps</span>` : ""}
          </div>
        </div>
        <button class="icon-action pending-check" title="Mark complete" aria-label="Mark task complete">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
        </button>
      </div>
    `;
  }

  /* ----------------------------------------------------------
     Weekly review
     ---------------------------------------------------------- */

  function renderReview() {
    const { start, end } = weekRange();
    const done = completedInRange(start, end);
    const sessions = studySessionsThisWeek();
    const focus = sessionMinutes(sessions);
    const deed = bestDeed(done);

    const bestTitle = $("#bestDeedTitle");
    const bestMeta = $("#bestDeedMeta");
    if (bestTitle) bestTitle.textContent = deed ? deed.title : "No wins logged yet";
    if (bestMeta) {
      bestMeta.textContent = deed
        ? `${CATEGORY_LABELS[deed.category]} · ${URGENCY_LABELS[deed.urgency]} urgency · finished ${formatDate(new Date(deed.completedAt))}`
        : "Complete a task and it will be celebrated here.";
    }

    const completedEl = $("#weekCompleted");
    if (completedEl) completedEl.textContent = done.length;

    const focusEl = $("#weekFocus");
    if (focusEl) focusEl.textContent = focus;

    const auraEl = $("#weekAura");
    if (auraEl) {
      const weekAura = done.length
        ? overallAura(done.map((t) => ({ ...t, completed: false })))
        : overallAura(activeTasks());
      auraEl.textContent = weekAura.label;
      auraEl.setAttribute("data-aura", weekAura.key);
      auraEl.title = weekAura.blurb;
    }

    const rangeEl = $("#weekRange");
    if (rangeEl) {
      rangeEl.textContent = `${formatDate(start)} – ${formatDate(end)}`;
    }

    const log = $("#weekLog");
    if (!log) return;

    const entries = [];
    done.forEach((t) => {
      entries.push({
        when: new Date(t.completedAt),
        type: "task",
        title: t.title,
        meta: `${CATEGORY_LABELS[t.category]} · ${t.priority} priority`,
        tag: "Done",
      });
    });
    sessions.forEach((s) => {
      entries.push({
        when: new Date(s.endedAt || s.startedAt),
        type: "session",
        title: s.label && s.label !== "Focus session" ? `Focused on ${s.label}` : "Focus session",
        meta: `${s.minutes} minutes${s.taskId && findTask(s.taskId) ? " · " + findTask(s.taskId).title : ""}`,
        tag: "Focus",
      });
    });

    entries.sort((a, b) => b.when - a.when);

    if (!entries.length) {
      log.innerHTML = `<div class="week-log-empty">Nothing logged this week yet. Complete a task or start a focus session — your story will build here.</div>`;
      return;
    }

    log.innerHTML = entries
      .slice(0, 20)
      .map(
        (entry) => `
        <div class="log-item">
          <span class="log-dot ${entry.type}" aria-hidden="true"></span>
          <div class="log-main">
            <div class="log-title">${escapeHtml(entry.title)}</div>
            <div class="log-meta">${escapeHtml(entry.meta)} · ${escapeHtml(entry.when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }))}</div>
          </div>
          <span class="log-tag ${entry.type}">${entry.tag}</span>
        </div>
      `
      )
      .join("");
  }

  function weeklySummaryText() {
    const { start, end } = weekRange();
    const done = completedInRange(start, end);
    const sessions = studySessionsThisWeek();
    const focus = sessionMinutes(sessions);
    const deed = bestDeed(done);

    if (!done.length && !sessions.length) {
      return "You haven't logged anything this week yet. Add a task or start a focus session and I'll summarise it for you.";
    }

    const parts = [];
    parts.push(
      `This week you completed ${done.length} ${done.length === 1 ? "task" : "tasks"}`
    );
    if (focus) {
      parts.push(
        `and focused for ${focus} minutes across ${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`
      );
    }
    let text = parts.join(" ") + ".";
    if (deed) {
      text += ` Your best deed was "${deed.title}" — ${CATEGORY_LABELS[deed.category]}, ${URGENCY_LABELS[deed.urgency]} urgency.`;
    }
    if (done.length > 1) {
      const others = done
        .filter((t) => t.id !== deed.id)
        .slice(0, 3)
        .map((t) => t.title);
      if (others.length) text += ` You also finished ${others.join(", ")}.`;
    }
    const streak = studyStreak();
    if (streak > 1) text += ` You're on a ${streak}-day focus streak.`;
    return text;
  }

  /* ----------------------------------------------------------
     Study mode
     ---------------------------------------------------------- */

  function formatClock(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds));
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${String(sec).padStart(2, "0")}`;
  }

  function renderStudy() {
    renderStudyTaskOptions();
    renderStudyStats();
    renderSessionList();
    updateStudyUI();
  }

  function renderStudyTaskOptions() {
    const sel = $("#studyTaskSelect");
    if (!sel) return;
    const current = state.study.taskId || "";
    const active = activeTasks();
    sel.innerHTML =
      `<option value="">No task</option>` +
      active
        .map(
          (t) =>
            `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`
        )
        .join("");
    sel.value = current && active.some((t) => t.id === current) ? current : "";
    state.study.taskId = sel.value;
  }

  function renderStudyStats() {
    const todayEl = $("#studyToday");
    const weekEl = $("#studyWeek");
    const countEl = $("#studyCount");
    const streakEl = $("#studyStreak");
    if (todayEl) todayEl.textContent = studyTodayMinutes();
    if (weekEl) weekEl.textContent = sessionMinutes(studySessionsThisWeek());
    if (countEl) countEl.textContent = studySessionsThisWeek().length;
    if (streakEl) streakEl.textContent = studyStreak();
  }

  function renderSessionList() {
    const list = $("#sessionList");
    if (!list) return;
    const recent = state.studySessions
      .slice()
      .sort((a, b) => new Date(b.endedAt || b.startedAt) - new Date(a.endedAt || a.startedAt))
      .slice(0, 8);

    if (!recent.length) {
      list.innerHTML = `<div class="session-empty">No sessions yet. Start your first focus block and it will be tracked here.</div>`;
      return;
    }

    list.innerHTML = recent
      .map((s) => {
        const ended = new Date(s.endedAt || s.startedAt);
        const task = s.taskId ? findTask(s.taskId) : null;
        return `
          <div class="session-item">
            <span class="session-badge">${Number(s.minutes) || 0}</span>
            <div class="session-main">
              <strong>${escapeHtml(task ? task.title : s.label || "Focus session")}</strong>
              <span>${escapeHtml(ended.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }))} · ${escapeHtml(ended.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }))}</span>
            </div>
            <span class="session-min">${Number(s.minutes) || 0} min</span>
          </div>
        `;
      })
      .join("");
  }

  function updateStudyUI() {
    const s = state.study;
    const timeEl = $("#timerTime");
    const face = $("#timerFace");
    const phaseEl = $("#studyPhase");
    const captionEl = $("#timerCaption");
    const linkEl = $("#studyTaskLabel");
    const startBtn = $("#studyStart");
    const pauseBtn = $("#studyPause");
    const ring = $("#timerProgress");

    const phaseLabels = {
      idle: "Ready to focus",
      focus: "Focus in progress",
      break: "On break — step away",
      "paused-focus": "Focus paused",
      "paused-break": "Break paused",
    };
    const captions = {
      idle: "Focus block",
      focus: "Focus block",
      break: "Break",
      "paused-focus": "Paused",
      "paused-break": "Break paused",
    };

    if (timeEl) timeEl.textContent = formatClock(s.remaining);
    if (phaseEl) phaseEl.textContent = phaseLabels[s.phase] || "Ready to focus";
    if (captionEl) captionEl.textContent = captions[s.phase] || "Focus block";
    if (face) face.setAttribute("data-phase", s.phase);

    const task = s.taskId ? findTask(s.taskId) : null;
    if (linkEl) linkEl.textContent = task ? task.title : "No task linked";

    const total =
      (s.phase === "break" || s.phase === "paused-break" ? s.breakLength : s.preset) * 60;
    const elapsed = Math.max(0, total - s.remaining);
    const pct = total > 0 ? Math.min(1, elapsed / total) : 0;
    if (ring) {
      const circumference = 2 * Math.PI * 88;
      ring.style.strokeDasharray = circumference;
      ring.style.strokeDashoffset = circumference * (1 - pct);
    }

    if (startBtn) {
      if (s.phase === "focus" || s.phase === "break") {
        startBtn.textContent = s.phase === "break" ? "Skip break" : "Focusing…";
        startBtn.disabled = s.phase === "focus";
      } else if (s.phase === "paused-focus" || s.phase === "paused-break") {
        startBtn.textContent = "Resume";
        startBtn.disabled = false;
      } else {
        startBtn.textContent = "Start focus";
        startBtn.disabled = false;
      }
    }

    if (pauseBtn) {
      const canPause = s.phase === "focus" || s.phase === "break";
      pauseBtn.disabled = !canPause;
      pauseBtn.textContent = "Pause";
    }

    $$("#studyPresets button").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.getAttribute("data-min")) === s.preset);
    });

    const breakSel = $("#breakLength");
    if (breakSel) breakSel.value = String(s.breakLength);

    const sel = $("#studyTaskSelect");
    if (sel && sel.value !== s.taskId) sel.value = s.taskId;

    updateNowStatus();
  }

  function updateStudyTick() {
    const s = state.study;
    if (!s.running) return;
    s.remaining = Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000));
    updateStudyUI();
    if (s.remaining <= 0) {
      if (s.phase === "focus") completeFocusBlock();
      else if (s.phase === "break") completeBreak();
    }
  }

  function ensureStudyInterval() {
    if (state.study.interval) return;
    state.study.interval = setInterval(updateStudyTick, 1000);
  }

  function stopStudyInterval() {
    if (state.study.interval) {
      clearInterval(state.study.interval);
      state.study.interval = null;
    }
  }

  function startStudy(minutes) {
    const s = state.study;
    const value = Math.max(1, Math.min(180, Number(minutes) || s.preset || 25));
    s.preset = value;
    s.phase = "focus";
    s.remaining = value * 60;
    s.startedAt = new Date().toISOString();
    s.endsAt = Date.now() + value * 60 * 1000;
    s.running = true;
    ensureStudyInterval();
    updateStudyUI();
    toast(`Focus block started — ${countLabel(value, "minute")}`);
    return value;
  }

  function startBreak() {
    const s = state.study;
    s.phase = "break";
    s.remaining = Math.max(1, s.breakLength) * 60;
    s.endsAt = Date.now() + s.remaining * 1000;
    s.running = true;
    ensureStudyInterval();
    updateStudyUI();
  }

  function completeFocusBlock() {
    const s = state.study;
    const task = s.taskId ? findTask(s.taskId) : null;
    const endedAt = new Date();
    state.studySessions.unshift({
      id: uid(),
      minutes: s.preset,
      preset: s.preset,
      startedAt: s.startedAt || endedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      taskId: s.taskId || "",
      label: task ? task.title : "Focus session",
    });
    saveStudySessions();

    toast(`${countLabel(s.preset, "minute")} logged — time for a ${s.breakLength}-minute break.`);
    speak(`Well done. ${countLabel(s.preset, "minute")} logged. Take a ${s.breakLength} minute break.`);
    startBreak();
    renderStudy();
    renderReview();
  }

  function completeBreak() {
    const s = state.study;
    s.running = false;
    s.phase = "idle";
    s.remaining = s.preset * 60;
    s.endsAt = 0;
    stopStudyInterval();
    toast("Break finished — start your next focus block when ready.");
    speak("Break finished. Start your next focus block when you're ready.");
    updateStudyUI();
    renderStudy();
  }

  function pauseStudy() {
    const s = state.study;
    if (!s.running) return;
    s.remaining = Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000));
    s.running = false;
    s.phase = s.phase === "focus" ? "paused-focus" : "paused-break";
    stopStudyInterval();
    updateStudyUI();
    toast("Paused");
  }

  function resumeStudy() {
    const s = state.study;
    if (s.phase !== "paused-focus" && s.phase !== "paused-break") return;
    s.phase = s.phase === "paused-focus" ? "focus" : "break";
    s.endsAt = Date.now() + Math.max(1, s.remaining) * 1000;
    s.running = true;
    ensureStudyInterval();
    updateStudyUI();
    toast("Resumed");
  }

  function resetStudy() {
    const s = state.study;
    stopStudyInterval();
    s.running = false;
    s.phase = "idle";
    s.remaining = s.preset * 60;
    s.endsAt = 0;
    s.startedAt = null;
    updateStudyUI();
    renderStudy();
  }

  /* ----------------------------------------------------------
     Task form
     ---------------------------------------------------------- */

  function bindForm() {
    const form = $("#taskForm");
    if (!form) return;

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = $("#fTitle").value.trim();
      if (!title) {
        toast("Please enter a task title");
        $("#fTitle").focus();
        return;
      }

      const data = {
        title,
        notes: $("#fNotes").value.trim(),
        priority: $("#fPriority").value,
        urgency: $("#fUrgency").value,
        mandatory: $("#fMode").value === "mandatory",
        category: $("#fCategory").value,
        due: $("#fDue").value || "",
        reminderTime: $("#fTime").value || "",
        duration: $("#fDuration").value || "",
      };

      if (state.editingId) {
        updateTask(state.editingId, data);
        toast("Task updated");
        exitEdit();
      } else {
        addTask(data);
        toast("Task added");
      }

      form.reset();
      $("#fPriority").value = "medium";
      $("#fUrgency").value = "normal";
      $("#fMode").value = "interruptible";
      $("#fCategory").value = "work";
      $("#fTitle").focus();

      if (data.due && data.reminderTime) requestNotifications(true);
    });

    const cancel = $("#cancelEdit");
    if (cancel) cancel.addEventListener("click", exitEdit);
  }

  function beginEdit(id) {
    const task = findTask(id);
    if (!task) return;
    state.editingId = id;

    $("#fTitle").value = task.title;
    $("#fNotes").value = task.notes;
    $("#fPriority").value = task.priority;
    $("#fUrgency").value = task.urgency;
    $("#fMode").value = task.mandatory ? "mandatory" : "interruptible";
    $("#fCategory").value = task.category;
    $("#fDue").value = task.due;
    $("#fTime").value = task.reminderTime;
    $("#fDuration").value = task.duration;

    $("#formSubmit").textContent = "Save changes";
    $("#editBadge").hidden = false;
    $("#cancelEdit").hidden = false;

    document.getElementById("planner").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#fTitle").focus();
  }

  function exitEdit() {
    state.editingId = null;
    const form = $("#taskForm");
    if (form) form.reset();
    $("#fPriority").value = "medium";
    $("#fUrgency").value = "normal";
    $("#fMode").value = "interruptible";
    $("#fCategory").value = "work";
    $("#formSubmit").textContent = "Add task";
    $("#editBadge").hidden = true;
    $("#cancelEdit").hidden = true;
  }

  /* ----------------------------------------------------------
     Filters & misc UI
     ---------------------------------------------------------- */

  function bindFilters() {
    const filters = $("#filters");
    if (filters) {
      $$("button", filters).forEach((btn) => {
        btn.addEventListener("click", () => {
          $$("button", filters).forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          state.filter = btn.getAttribute("data-cat");
          renderTaskList();
        });
      });
    }

    const clear = $("#clearDateFilter");
    if (clear) {
      clear.addEventListener("click", () => {
        state.dateFilter = null;
        renderTaskList();
      });
    }
  }

  function bindScroll() {
    $$("[data-scroll]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-scroll");
        if (VIEWS.includes(id)) {
          applyView(id);
          history.pushState(null, "", `#${id}`);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const target = document.getElementById(id);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function bindPendingFilters() {
    const filters = $("#pendingFilters");
    if (!filters) return;
    $$("button", filters).forEach((btn) => {
      btn.addEventListener("click", () => {
        $$("button", filters).forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.pendingFilter = btn.getAttribute("data-mode") || "all";
        renderPending();
      });
    });
  }

  function bindStudy() {
    const presets = $("#studyPresets");
    if (presets) {
      $$("button", presets).forEach((btn) => {
        btn.addEventListener("click", () => {
          const min = Number(btn.getAttribute("data-min")) || 25;
          state.study.preset = min;
          if (state.study.phase === "idle") {
            state.study.remaining = min * 60;
          } else {
            toast("New length applies to your next focus block");
          }
          updateStudyUI();
        });
      });
    }

    const breakSel = $("#breakLength");
    if (breakSel) {
      breakSel.addEventListener("change", () => {
        state.study.breakLength = Number(breakSel.value) || 5;
        updateStudyUI();
      });
    }

    const taskSel = $("#studyTaskSelect");
    if (taskSel) {
      taskSel.addEventListener("change", () => {
        state.study.taskId = taskSel.value;
        updateStudyUI();
      });
    }

    const start = $("#studyStart");
    if (start) {
      start.addEventListener("click", () => {
        const s = state.study;
        if (s.phase === "break" && s.running) {
          completeBreak();
          return;
        }
        if (s.phase === "paused-focus" || s.phase === "paused-break") {
          resumeStudy();
          return;
        }
        if (s.phase === "focus" || s.phase === "break") return;
        startStudy(s.preset);
      });
    }

    const pause = $("#studyPause");
    if (pause) pause.addEventListener("click", pauseStudy);

    const reset = $("#studyReset");
    if (reset) reset.addEventListener("click", resetStudy);

    const clear = $("#clearSessions");
    if (clear) {
      clear.addEventListener("click", () => {
        if (!state.studySessions.length) {
          toast("No sessions to clear");
          return;
        }
        if (confirm("Clear all study session history?")) {
          state.studySessions = [];
          saveStudySessions();
          renderStudy();
          renderReview();
          toast("Session history cleared");
        }
      });
    }

    const readWeek = $("#readWeek");
    if (readWeek) {
      readWeek.addEventListener("click", () => {
        const text = weeklySummaryText();
        if ("speechSynthesis" in window) {
          speak(text);
          toast("Reading your week aloud");
        } else {
          toast(text);
        }
      });
    }
  }

  /* Subtle pointer-driven 3D glide. Disabled for reduced motion. */
  /* ----------------------------------------------------------
     Profile, community, wellbeing and notes bindings
     ---------------------------------------------------------- */

  function bindProfile() {
    const form = $("#profileForm");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        state.profile.name = ($("#profileNameInput").value || "").trim().slice(0, 40);
        state.profile.focus = ($("#profileFocusInput").value || "").trim().slice(0, 30);
        if (saveProfile()) {
          renderProfile();
          updateHeroGreeting();
          toast("Profile saved");
        }
      });
    }

    const symbolWrap = $("#symbolChoices");
    if (symbolWrap) {
      symbolWrap.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-symbol]");
        if (!btn) return;
        state.profile.symbol = btn.getAttribute("data-symbol") || "?";
        saveProfile();
        renderProfile();
        toast("Avatar updated");
      });
    }

    const sizeWrap = $("#sizeChoices");
    if (sizeWrap) {
      sizeWrap.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-size]");
        if (!btn) return;
        state.profile.textSize = btn.getAttribute("data-size") || "standard";
        saveProfile();
        applyTextSize();
        renderProfile();
        toast("Text size updated");
      });
    }

    const interestList = $("#interestList");
    if (interestList) {
      interestList.addEventListener("change", () => {
        state.profile.interests = $$("#interestList input:checked").map((input) => input.value);
        saveProfile();
        renderProfile();
        renderCommunity();
      });
    }
  }

  function bindCommunity() {
    const name = () => state.profile.name || "You";

    const postForm = $("#postForm");
    if (postForm) {
      postForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = ($("#postText").value || "").trim();
        if (!text) return;
        state.community.posts.push({
          id: uid(),
          author: name(),
          text: text.slice(0, 400),
          createdAt: new Date().toISOString(),
          likes: 0,
          liked: false,
          system: false,
        });
        if (saveCommunity()) {
          $("#postText").value = "";
          renderCommunity();
          renderAura();
          toast("Posted to the community");
        }
      });
    }

    const postList = $("#postList");
    if (postList) {
      postList.addEventListener("click", (e) => {
        const likeBtn = e.target.closest("[data-post-like]");
        if (likeBtn) {
          const post = state.community.posts.find((p) => p.id === likeBtn.getAttribute("data-post-like"));
          if (!post) return;
          post.liked = !post.liked;
          post.likes = Math.max(0, (Number(post.likes) || 0) + (post.liked ? 1 : -1));
          saveCommunity();
          renderPosts();
          return;
        }

        const deleteBtn = e.target.closest("[data-post-delete]");
        if (deleteBtn) {
          if (!confirm("Delete this post?")) return;
          state.community.posts = state.community.posts.filter(
            (p) => p.id !== deleteBtn.getAttribute("data-post-delete")
          );
          saveCommunity();
          renderCommunity();
          renderAura();
          toast("Post deleted");
        }
      });
    }

    const jamForm = $("#jamForm");
    if (jamForm) {
      const whenInput = $("#jamWhen");
      if (whenInput) {
        const now = new Date();
        now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        whenInput.min = now.toISOString().slice(0, 16);
      }
      jamForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const topic = ($("#jamTopic").value || "").trim();
        const when = $("#jamWhen").value;
        if (!topic || !when) return;
        state.community.jams.push({
          id: uid(),
          topic: topic.slice(0, 80),
          when,
          host: name(),
          joined: true,
        });
        if (saveCommunity()) {
          $("#jamTopic").value = "";
          $("#jamWhen").value = "";
          renderJams();
          toast("Study jam created");
        }
      });
    }

    const jamList = $("#jamList");
    if (jamList) {
      jamList.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-jam-join]");
        if (!btn) return;
        const jam = state.community.jams.find((j) => j.id === btn.getAttribute("data-jam-join"));
        if (!jam) return;
        jam.joined = !jam.joined;
        saveCommunity();
        renderJams();
        toast(jam.joined ? "Joined the study jam" : "Left the study jam");
      });
    }

    const roomTabs = $("#roomTabs");
    if (roomTabs) {
      roomTabs.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-room]");
        if (!btn) return;
        state.community.activeRoom = btn.getAttribute("data-room");
        saveCommunity();
        renderRoomTabs();
        renderChat();
      });
    }

    const chatForm = $("#chatForm");
    if (chatForm) {
      chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = $("#chatInput");
        const text = (input.value || "").trim();
        if (!text) return;
        const room = state.community.activeRoom;
        state.community.rooms[room].push({
          id: uid(),
          author: name(),
          text: text.slice(0, 240),
          createdAt: new Date().toISOString(),
          system: false,
        });
        if (saveCommunity()) {
          input.value = "";
          renderChat();
        }
      });
    }
  }

  function buddyReply(text) {
    const t = text.toLowerCase();
    if (/(suicide|kill myself|self.?harm|end my life|don'?t want to live|hurt myself)/.test(t)) {
      return "I'm really glad you told me. Please reach out to someone you trust or a crisis line right now — in the US you can call or text 988. If you are in immediate danger, call your local emergency number. I'm here to listen, but I can't keep you safe on my own.";
    }
    if (/(anxious|anxiety|panic|worried|nervous|overwhelm)/.test(t)) {
      return "That sounds uncomfortable. Let's slow it down together: breathe in for four, hold for four, and out for four. What is one small thing that feels within reach right now?";
    }
    if (/(sad|down|low|depress|lonely|alone|cry)/.test(t)) {
      return "I'm sorry you're carrying that. You don't have to fix everything today. Would it help to name one feeling, or write a few lines in the journal?";
    }
    if (/(tired|exhausted|burn|sleep|drained)/.test(t)) {
      return "Rest is part of the plan, not a failure. Could you give yourself ten minutes away from screens, or start a short break in Study mode?";
    }
    if (/(angry|mad|frustrat|annoy)/.test(t)) {
      return "That frustration makes sense. Try putting it into words here without editing yourself. What happened, and what do you wish had gone differently?";
    }
    if (/(stressed|stress|pressure|deadline|too much)/.test(t)) {
      return "When everything feels urgent, choose one next action. What is the smallest useful step you could take in the next ten minutes?";
    }
    if (/(happy|good|great|proud|excited|better)/.test(t)) {
      return "I love that for you. What helped today? Naming it can make it easier to come back to.";
    }
    return "Thank you for sharing that with me. I'm listening. Would it help most to get it off your chest, break it into one small step, or just sit with it for a minute?";
  }

  const breath = { timer: null };

  function setBreathPhase(label, phase) {
    const circle = $("#breathCircle");
    const text = $("#breathLabel");
    if (circle) circle.setAttribute("data-phase", phase);
    if (text) text.textContent = label;
  }

  function stopBreathing(finished) {
    if (breath.timer) clearInterval(breath.timer);
    breath.timer = null;
    setBreathPhase(finished ? "Well done" : "Ready", "idle");
    const btn = $("#breathStart");
    if (btn) btn.textContent = "Start 4-4-4 breathing";
    if (finished) toast("Breathing complete — notice how you feel.");
  }

  function startBreathing() {
    if (breath.timer) {
      stopBreathing(false);
      return;
    }

    const phases = [
      ["Inhale", 4],
      ["Hold", 4],
      ["Exhale", 4],
    ];
    let index = 0;
    let left = phases[0][1];
    let cycles = 0;

    const paint = () => setBreathPhase(phases[index][0] + " — " + left + "s", phases[index][0].toLowerCase());
    paint();

    const btn = $("#breathStart");
    if (btn) btn.textContent = "Stop breathing";

    breath.timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        index += 1;
        if (index >= phases.length) {
          index = 0;
          cycles += 1;
        }
        if (cycles >= 3) {
          stopBreathing(true);
          return;
        }
        left = phases[index][1];
      }
      paint();
    }, 1000);
  }

  function bindWellbeing() {
    const moodChoices = $("#moodChoices");
    if (moodChoices) {
      moodChoices.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-mood]");
        if (!btn) return;
        state.wellbeing.moods[todayKey()] = btn.getAttribute("data-mood");
        saveWellbeing();
        renderMood();
        renderAura();
        toast("Mood saved for today");
      });
    }

    const journalForm = $("#journalForm");
    if (journalForm) {
      journalForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = ($("#journalText").value || "").trim();
        if (!text) return;
        state.wellbeing.journal.push({
          id: uid(),
          text: text.slice(0, 800),
          createdAt: new Date().toISOString(),
        });
        if (saveWellbeing()) {
          $("#journalText").value = "";
          renderJournal();
          renderAura();
          toast("Journal entry saved");
        }
      });
    }

    const journalList = $("#journalList");
    if (journalList) {
      journalList.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-journal-delete]");
        if (!btn) return;
        state.wellbeing.journal = state.wellbeing.journal.filter(
          (entry) => entry.id !== btn.getAttribute("data-journal-delete")
        );
        saveWellbeing();
        renderJournal();
        renderAura();
        toast("Journal entry deleted");
      });
    }

    const buddyForm = $("#buddyForm");
    if (buddyForm) {
      buddyForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = $("#buddyInput");
        const text = (input.value || "").trim();
        if (!text) return;
        state.wellbeing.chat.push({
          id: uid(),
          role: "you",
          text: text.slice(0, 500),
          createdAt: new Date().toISOString(),
        });
        state.wellbeing.chat.push({
          id: uid(),
          role: "nova",
          text: buddyReply(text),
          createdAt: new Date().toISOString(),
        });
        saveWellbeing();
        input.value = "";
        renderBuddyChat();
      });
    }

    const breathStart = $("#breathStart");
    if (breathStart) breathStart.addEventListener("click", startBreathing);
  }

  function resizeImage(file, maxSize, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the image."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Could not open the image."));
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  let lightboxNoteId = null;

  function openNoteLightbox(id) {
    const note = state.notes.find((n) => n.id === id);
    const modal = $("#noteLightbox");
    const img = $("#noteLightboxImg");
    if (!note || !modal || !img) return;
    lightboxNoteId = id;
    img.src = note.data;
    img.alt = note.name ? "Study note: " + note.name : "Study note photo";
    modal.hidden = false;
    setTimeout(() => $("#noteLightboxClose").focus(), 60);
  }

  function closeNoteLightbox() {
    const modal = $("#noteLightbox");
    const img = $("#noteLightboxImg");
    if (modal) modal.hidden = true;
    if (img) img.removeAttribute("src");
    lightboxNoteId = null;
  }

  async function addNotePhotos(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type && f.type.startsWith("image/"));
    if (!files.length) return;

    const room = 8 - state.notes.length;
    if (room <= 0) {
      toast("You can keep up to 8 note photos. Delete one first.");
      return;
    }

    const before = state.notes.slice();
    const chosen = files.slice(0, room);
    for (const file of chosen) {
      try {
        const data = await resizeImage(file, 960, 0.72);
        state.notes.unshift({
          id: uid(),
          name: file.name || "Study note",
          data,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Could not add photo:", err);
      }
    }

    if (!saveNotes()) {
      state.notes = before;
      renderNotes();
      return;
    }

    renderNotes();
    toast(chosen.length === 1 ? "Photo added" : chosen.length + " photos added");
  }

  function bindNotes() {
    const input = $("#notePhotoInput");
    if (input) {
      input.addEventListener("change", () => {
        addNotePhotos(input.files);
        input.value = "";
      });
    }

    const grid = $("#noteGrid");
    if (grid) {
      grid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-note-view]");
        if (btn) openNoteLightbox(btn.getAttribute("data-note-view"));
      });
    }

    const close = $("#noteLightboxClose");
    if (close) close.addEventListener("click", closeNoteLightbox);

    const modal = $("#noteLightbox");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeNoteLightbox();
      });
    }

    const del = $("#noteLightboxDelete");
    if (del) {
      del.addEventListener("click", () => {
        if (!lightboxNoteId) return;
        state.notes = state.notes.filter((n) => n.id !== lightboxNoteId);
        saveNotes();
        renderNotes();
        closeNoteLightbox();
        toast("Photo deleted");
      });
    }
  }

  function attachTilt(el) {
    if (!el || el.dataset.tiltBound === "1") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.dataset.tiltBound = "1";
    let frame = 0;

    el.addEventListener("pointermove", (e) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.transform =
          `perspective(900px) rotateX(${(-py * 4).toFixed(2)}deg) ` +
          `rotateY(${(px * 5).toFixed(2)}deg) translateZ(6px)`;
      });
    });

    el.addEventListener("pointerleave", () => {
      if (frame) cancelAnimationFrame(frame);
      el.style.transform = "";
    });
  }

  /* ----------------------------------------------------------
     Notifications
     ---------------------------------------------------------- */

  function requestNotifications(fromTask) {
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      if (fromTask) toast("Reminders enabled");
      return;
    }
    if (Notification.permission === "denied") return;
    Notification.requestPermission().then((perm) => {
      if (perm === "granted" && fromTask) toast("Reminders enabled");
    });
  }

  function checkReminders() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const now = new Date();
    activeTasks().forEach((task) => {
      if (!task.due || !task.reminderTime) return;
      const dueAt = new Date(task.due + "T" + task.reminderTime + ":00");
      if (isNaN(dueAt.getTime())) return;
      const delta = now - dueAt;
      // fire once, within a 90-minute freshness window
      if (delta >= 0 && delta < 90 * 60 * 1000 && !state.notified.has(task.id)) {
        try {
          new Notification("Reminder · " + task.title, {
            body: `${CATEGORY_LABELS[task.category]} · due ${formatLongDate(fromISO(task.due))} at ${task.reminderTime}`,
            tag: task.id,
          });
        } catch (err) {
          /* ignore */
        }
        state.notified.add(task.id);
        saveNotified();
      }
    });
  }

  function bindNotifications() {
    const btn = $("#enableNotifications");
    if (btn) {
      btn.addEventListener("click", () => {
        if (!("Notification" in window)) {
          toast("Notifications aren't supported here");
          return;
        }
        Notification.requestPermission().then((perm) => {
          if (perm === "granted") {
            toast("Reminders enabled");
            btn.textContent = "Notifications on";
            btn.disabled = true;
          } else {
            toast("Notifications were blocked");
          }
        });
      });
      if ("Notification" in window && Notification.permission === "granted") {
        btn.textContent = "Notifications on";
        btn.disabled = true;
      }
    }
  }

  /* ============================================================
     Natural-language date parsing (used by the assistant)
     ============================================================ */

  const MONTH_INDEX = {
    january: 0, jan: 0,
    february: 1, feb: 1,
    march: 2, mar: 2,
    april: 3, apr: 3,
    may: 4,
    june: 5, jun: 5,
    july: 6, jul: 6,
    august: 7, aug: 7,
    september: 8, sep: 8, sept: 8,
    october: 9, oct: 9,
    november: 10, nov: 10,
    december: 11, dec: 11,
  };

  const WEEKDAY_INDEX = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
    thursday: 4, friday: 5, saturday: 6,
  };

  function nextWeekday(name) {
    const target = WEEKDAY_INDEX[name.toLowerCase()];
    if (target == null) return null;
    const today = todayDate();
    let diff = (target - today.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    return addDays(today, diff);
  }

  /**
   * Extract a due date from free text.
   * Returns { date: Date|null, rest: string } where rest has the date phrase removed.
   */
  function extractDate(input) {
    let text = " " + input + " ";
    let found = null;

    const take = (regex, handler) => {
      if (found) return;
      const m = text.match(regex);
      if (!m) return;
      const d = handler(m);
      if (d instanceof Date && !isNaN(d.getTime())) {
        found = d;
        text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
      }
    };

    // ISO date
    take(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, (m) => new Date(+m[1], +m[2] - 1, +m[3]));

    // in N days / weeks
    take(/\bin\s+(\d{1,2})\s+(days?|weeks?)\b/i, (m) =>
      addDays(todayDate(), /week/i.test(m[2]) ? +m[1] * 7 : +m[1])
    );

    // day after tomorrow
    take(/\b(?:due\s+|on\s+|by\s+)?day\s+after\s+tomorrow\b/i, () => addDays(todayDate(), 2));

    // today / tonight / yesterday / tomorrow
    take(/\b(?:due\s+|on\s+|by\s+)?today\b/i, () => todayDate());
    take(/\b(?:due\s+|on\s+|by\s+)?tonight\b/i, () => todayDate());
    take(/\b(?:due\s+|on\s+|by\s+)?tomorrow\b/i, () => addDays(todayDate(), 1));
    take(/\b(?:due\s+|on\s+|by\s+)?yesterday\b/i, () => addDays(todayDate(), -1));

    // next week / next month
    take(/\bnext\s+week\b/i, () => addDays(todayDate(), 7));
    take(/\bnext\s+month\b/i, () => addMonths(todayDate(), 1));

    // Month name + day: "December 25", "25 December", "25th of December"
    take(/\b(?:on\s+|by\s+|due\s+|before\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i, (m) => {
      const day = +m[1];
      const month = MONTH_INDEX[m[2].toLowerCase()];
      if (month == null) return null;
      let year = todayDate().getFullYear();
      let d = new Date(year, month, day);
      if (d < todayDate()) d = new Date(year + 1, month, day);
      return d;
    });

    take(/\b(?:on\s+|by\s+|due\s+|before\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => {
      const month = MONTH_INDEX[m[1].toLowerCase()];
      const day = +m[2];
      if (month == null) return null;
      let year = todayDate().getFullYear();
      let d = new Date(year, month, day);
      if (d < todayDate()) d = new Date(year + 1, month, day);
      return d;
    });

    // Weekday (optionally next/this/on)
    take(/\b(?:next\s+|this\s+|on\s+|by\s+|due\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i, (m) =>
      nextWeekday(m[1])
    );

    // Numeric dd/mm or dd/mm/yyyy (assume day-first unless first part > 12)
    take(/\b(?:on\s+|by\s+|due\s+|before\s+)?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/, (m) => {
      let a = +m[1];
      let b = +m[2];
      let year = m[3] ? +m[3] : todayDate().getFullYear();
      if (year < 100) year += 2000;
      let day, month;
      if (a > 12) { day = a; month = b - 1; }
      else if (b > 12) { month = a - 1; day = b; }
      else { day = a; month = b - 1; } // day-first default
      if (month < 0 || month > 11) return null;
      let d = new Date(year, month, day);
      if (!m[3] && d < todayDate()) d = new Date(year + 1, month, day);
      return d;
    });

    // Clean dangling connectors from the leftover title
    let rest = text
      .replace(/\s+/g, " ")
      .replace(/\s+\b(due|on|by|before|for|at)\s*$/i, "")
      .replace(/^\s*\b(due|on|by|before|for|at)\b\s*/i, "")
      .trim();

    return { date: found, rest };
  }

  function extractTime(input) {
    let text = input;
    let time = null;

    const m = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (m) {
      let h = +m[1];
      const min = m[2] ? +m[2] : 0;
      const pm = /pm/i.test(m[3]);
      if (pm && h !== 12) h += 12;
      if (!pm && h === 12) h = 0;
      if (h >= 0 && h < 24 && min >= 0 && min < 60) {
        time = String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0");
        text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
      }
    } else {
      const m2 = text.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
      if (m2) {
        const h = +m2[1];
        const min = +m2[2];
        if (h >= 0 && h < 24 && min >= 0 && min < 60) {
          time = String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0");
          text = text.slice(0, m2.index) + " " + text.slice(m2.index + m2[0].length);
        }
      }
    }
    return { time, rest: text.replace(/\s+/g, " ").trim() };
  }

  function detectPriority(text) {
    const t = " " + text.toLowerCase() + " ";
    if (/\b(urgent|asap|critical)\b/.test(t) || /\b(top|high)\s+priority\b/.test(t)) {
      return { priority: "high", rest: stripWords(text, ["high priority", "top priority", "urgent", "asap", "critical"]) };
    }
    if (/\blow\s+priority\b/.test(t) || /\b(whenever|someday)\b/.test(t)) {
      return { priority: "low", rest: stripWords(text, ["low priority", "whenever", "someday"]) };
    }
    if (/\b(medium|normal)\s+priority\b/.test(t)) {
      return { priority: "medium", rest: stripWords(text, ["medium priority", "normal priority"]) };
    }
    return { priority: "medium", rest: text };
  }

  function detectUrgency(text) {
    const explicit =
      text.match(/\b(?:urgency|urgency level)\s*:?\s*(low|normal|high|critical)\b/i) ||
      text.match(/\b(low|normal|high|critical)\s+urgency\b/i);
    if (explicit) {
      const urgency = explicit[1].toLowerCase();
      return {
        urgency,
        rest: stripWords(text, [
          "urgency " + urgency,
          urgency + " urgency",
          "urgency level",
          "urgency",
        ]),
      };
    }
    return { urgency: "normal", rest: text };
  }

  function detectMode(text) {
    const t = " " + text.toLowerCase() + " ";
    if (/\b(mandatory|non-?negotiable|must[- ]do)\b/.test(t)) {
      return {
        mandatory: true,
        rest: stripWords(text, ["non-negotiable", "non negotiable", "mandatory", "must do", "must-do"]),
      };
    }
    if (/\b(interruptible|flexible|optional)\b/.test(t)) {
      return {
        mandatory: false,
        rest: stripWords(text, ["interruptible", "flexible", "optional"]),
      };
    }
    return { mandatory: false, rest: text };
  }

  function stripWords(text, words) {
    let out = text;
    words
      .slice()
      .sort((a, b) => b.length - a.length)
      .forEach((w) => {
        out = out.replace(new RegExp("\\b" + escapeRegExp(w) + "\\b", "gi"), " ");
      });
    return out.replace(/\s+/g, " ").trim();
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function detectCategory(text) {
    const t = text.toLowerCase();
    // explicit "category work"
    const explicit = t.match(/\bcategory\s+(work|personal|study|health|finance|other)\b/);
    if (explicit) {
      const cat = explicit[1];
      return { category: cat, rest: text.replace(new RegExp("\\bcategory\\s+" + cat + "\\b", "i"), " ") };
    }
    const rules = [
      { cat: "finance", words: ["finance", "finance", "bill", "payment", "rent", "bank", "tax", "invoice", "budget", "subscription"] },
      { cat: "health", words: ["health", "gym", "doctor", "workout", "medicine", "dentist", "hospital", "exercise", "appointment"] },
      { cat: "study", words: ["study", "school", "college", "exam", "class", "homework", "assignment", "revision", "course", "lecture"] },
      { cat: "work", words: ["work", "office", "meeting", "client", "report", "email", "presentation", "deadline", "project", "interview"] },
      { cat: "personal", words: ["personal", "home", "groceries", "family", "clean", "laundry", "birthday", "call"] },
    ];
    for (const rule of rules) {
      if (rule.words.some((w) => new RegExp("\\b" + escapeRegExp(w) + "\\b", "i").test(t))) {
        return { category: rule.cat, rest: text };
      }
    }
    return { category: "other", rest: text };
  }

  function cleanupTitle(title) {
    let t = title
      .replace(/\s+/g, " ")
      .replace(/^[\s:,\-–—]+/, "")
      .replace(/[\s:,\-–—]+$/, "")
      .trim();
    // Remove a dangling generic category label at the end (only when the
    // title has enough words that the label is clearly a trailing tag).
    if (t.split(/\s+/).length > 2) {
      t = t.replace(/\s+\b(work|personal|study|health|finance|other)\b\s*$/i, "").trim();
    }
    // Remove dangling connectors
    t = t.replace(/\b(due|on|by|before|for|at)\s*$/i, "").trim();
    if (!t) return "";
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /* ----------------------------------------------------------
     Assistant: rule-based intent handling
     ---------------------------------------------------------- */

  function summarizeDueSoon(days) {
    const today = todayDate();
    const end = addDays(today, days);
    const items = activeTasks()
      .filter((t) => {
        const d = fromISO(t.due);
        return d && d >= today && d <= end;
      })
      .sort((a, b) => (a.due || "").localeCompare(b.due || ""));
    return items;
  }

  function listText(items, max) {
    const shown = items.slice(0, max || 5);
    return shown
      .map((t) => `${t.title} (${relativeDay(t.due)})`)
      .join(", ");
  }

  function handleRuleBased(raw) {
    let text = raw
      .trim()
      .replace(/^(hey|hi|ok|okay)?\s*(nova|clarity|assistant|planner)[, ]*/i, "")
      .trim();

    const lower = text.toLowerCase();

    /* ---- Help ---- */
    if (/^(help|what can you do|commands|how do i use)/i.test(lower)) {
      return {
        reply:
          "I can add and manage tasks, show what's due or pending, plan your day, break big tasks into steps, start study sessions, and summarise your week. Try: 'Add task prepare the report due tomorrow high priority work', 'What's due this week?', 'Show pending tasks', 'Start a 45 minute study session', 'Break down the report', or 'What did I do this week?'.",
      };
    }

    /* ---- Study mode ---- */
    if (
      !/^(add|remind|create|schedule|new\s+task|put)\b/i.test(text) &&
      (/(study|focus)\s+(mode|session|block|timer)/i.test(lower) ||
        /start\s+(a\s+)?(study|focus)/i.test(lower) ||
        /start\s+studying/i.test(lower))
    ) {
      if (state.study.phase === "focus" || state.study.phase === "break") {
        return {
          reply: `A study block is already running with ${formatClock(state.study.remaining)} left. You can pause or reset it in the Study panel.`,
          action: "study",
        };
      }
      const minuteMatch = lower.match(/(\d{1,3})\s*(?:min|minute|minutes)/);
      const minutes = minuteMatch ? Math.max(1, Math.min(180, Number(minuteMatch[1]))) : state.study.preset;
      startStudy(minutes);
      return {
        reply: `Study mode started for ${countLabel(minutes, "minute")}. I'll track it and prompt you for a ${state.study.breakLength}-minute break when the block ends.`,
        action: "study",
      };
    }

    if (
      !/^(add|remind|create|schedule|new\s+task|put)\b/i.test(text) &&
      /^(take|start|have)\s+(a\s+)?break\b|^break\s*time$/i.test(lower)
    ) {
      if (state.study.phase === "focus") {
        return {
          reply: "Finish the current focus block first — I'll start the break automatically when the timer ends.",
          action: "break",
        };
      }
      startBreak();
      return { reply: `Break started for ${countLabel(state.study.breakLength, "minute")}.`, action: "break" };
    }

    /* ---- Weekly review ---- */
    if (
      /weekly\s+(summary|review)|what\s+(did|have)\s+i\s+(do|done)|what\s+i\s+did|best\s+deed|review\s+my\s+week|summar(y|ise)\s+my\s+week/i.test(
        lower
      )
    ) {
      return { reply: weeklySummaryText(), action: "weekly" };
    }

    /* ---- Pending tasks ---- */
    if (
      !/^(add|remind|create|schedule|new\s+task|put)\b/i.test(text) &&
      (/\bpending\b|what'?s\s+left|what\s+is\s+left/i.test(lower))
    ) {
      const tasks = sortedActive();
      if (!tasks.length) {
        return { reply: "You have no pending tasks. Everything is clear.", action: "pending" };
      }
      const mandatory = tasks.filter((t) => t.mandatory).length;
      const breakdown = mandatory
        ? `${mandatory} mandatory, ${tasks.length - mandatory} interruptible. `
        : "";
      return {
        reply: `You have ${tasks.length} pending ${tasks.length === 1 ? "task" : "tasks"}. ${breakdown}Next up: ${listText(tasks, 5)}.`,
        action: "pending",
      };
    }

    /* ---- Break a large task into steps ---- */
    const breakdownMatch = text.match(
      /^(?:break\s*down|breakdown|split|divide|chunk)\s+(?:the\s+|my\s+)?(.+?)(?:\s+task)?$/i
    );
    if (breakdownMatch) {
      const target = breakdownMatch[1].replace(/\s+task$/i, "").trim();
      const task = bestMatchTask(target);
      if (!task) {
        return { reply: `I couldn't find a task matching "${target}".` };
      }
      const added = breakDownTask(task.id);
      if (!added.length) {
        return {
          reply: `"${task.title}" is already broken into ${task.subtasks.length} steps.`,
          action: "breakdown",
        };
      }
      return {
        reply: `Broke "${task.title}" into ${task.subtasks.length} steps: ${task.subtasks
          .map((s) => s.title)
          .join(", ")}.`,
        action: "breakdown",
      };
    }

    /* ---- Mandatory vs interruptible ---- */
    const modeMatch = text.match(
      /(?:make|mark|set)\s+(.+?)\s+(?:as\s+)?(mandatory|non-?negotiable|interruptible|flexible)\b/i
    );
    if (modeMatch) {
      const target = modeMatch[1].trim();
      const mandatory = /mandatory|non-?negotiable/i.test(modeMatch[2]);
      const task = bestMatchTask(target);
      if (!task) {
        return { reply: `I couldn't find a task matching "${target}".` };
      }
      task.mandatory = mandatory;
      saveTasks();
      renderAll();
      return {
        reply: `"${task.title}" is now ${mandatory ? "mandatory — I'll protect it" : "interruptible"}.`,
        action: "mode",
      };
    }

    /* ---- Set urgency ---- */
    const urgencyMatch =
      text.match(/set\s+(?:the\s+)?urgency\s+(?:of|for)\s+(.+?)\s+to\s+(low|normal|high|critical)/i) ||
      text.match(/(?:make|mark)\s+(.+?)\s+(low|normal|high|critical)\s+urgency/i);
    if (urgencyMatch) {
      const target = urgencyMatch[1].trim();
      const urgency = urgencyMatch[2].toLowerCase();
      const task = bestMatchTask(target);
      if (!task) {
        return { reply: `I couldn't find a task matching "${target}".` };
      }
      task.urgency = urgency;
      saveTasks();
      renderAll();
      return {
        reply: `"${task.title}" is now ${URGENCY_LABELS[urgency]} urgency.`,
        action: "urgency",
      };
    }

    /* ---- Add task ---- */
    const addMatch = text.match(
      /^(?:please\s+)?(?:remind\s+me\s+to|add(?:\s+a|\s+an)?(?:\s+new)?(?:\s+task|\s+reminder)?(?:\s+to)?|create(?:\s+a|\s+an)?(?:\s+new)?(?:\s+task|\s+reminder)?(?:\s+to)?|new\s+task(?:\s+to)?|schedule(?:\s+a)?(?:\s+new)?(?:\s+task|\s+reminder)?(?:\s+to)?|set(?:\s+a)?\s+reminder(?:\s+to)?|put)\b/i
    );

    if (addMatch) {
      let rest = text.slice(addMatch[0].length).trim();

      const dateRes = extractDate(rest);
      rest = dateRes.rest;
      const timeRes = extractTime(rest);
      rest = timeRes.rest;
      const urgencyRes = detectUrgency(rest);
      rest = urgencyRes.rest;
      const prioRes = detectPriority(rest);
      rest = prioRes.rest;
      const modeRes = detectMode(rest);
      rest = modeRes.rest;
      const catRes = detectCategory(rest);
      rest = catRes.rest;

      const title = cleanupTitle(rest);

      if (!title) {
        return { reply: "What would you like the task to be? For example: 'Add task pay the electricity bill due Friday'." };
      }

      const task = addTask({
        title,
        priority: prioRes.priority,
        urgency: urgencyRes.urgency,
        mandatory: modeRes.mandatory,
        category: catRes.category,
        due: dateRes.date ? toISO(dateRes.date) : "",
        reminderTime: timeRes.time || "",
      });

      const duePart = task.due ? ` due ${relativeDay(task.due)}` : " with no due date";
      const modePart = task.mandatory ? ", mandatory" : "";
      return {
        reply: `Added "${task.title}" to ${CATEGORY_LABELS[task.category]}${duePart}, marked ${task.priority} priority and ${URGENCY_LABELS[task.urgency]} urgency${modePart}.`,
        action: "added",
        task,
      };
    }

    /* ---- Complete task ---- */
    const completeMatch = text.match(
      /^(?:mark|complete|finish|done|tick\s+off|check\s+off|i\s+finished)\s+(.+)$/i
    );
    if (completeMatch) {
      let target = completeMatch[1]
        .replace(/\s+(?:as\s+)?(?:done|complete|completed|finished)$/i, "")
        .trim();
      const task = bestMatchTask(target);
      if (task) {
        toggleTask(task.id);
        return { reply: `Done — "${task.title}" is marked complete.`, action: "completed" };
      }
      return { reply: `I couldn't find an active task matching "${target}".` };
    }

    /* ---- Delete task ---- */
    const delMatch = text.match(/^(?:delete|remove|cancel)\s+(?:task\s+)?(.+)$/i);
    if (delMatch) {
      const target = delMatch[1].trim();
      const task = bestMatchTask(target);
      if (task) {
        const title = task.title;
        deleteTask(task.id);
        return { reply: `Removed "${title}".`, action: "deleted" };
      }
      return { reply: `I couldn't find a task matching "${target}".` };
    }

    /* ---- List due / reminders ---- */
    if (/(what'?s|what\s+is|show|list).*(due|reminder|task)|^due\b|^(reminders?|tasks?)\b/i.test(lower)) {
      const week = /week/i.test(lower) ? 7 : /month/i.test(lower) ? 30 : 7;
      const items = summarizeDueSoon(week);
      const overdueCount = activeTasks().filter((t) => {
        const d = fromISO(t.due);
        return d && d < todayDate();
      }).length;
      const overdueNote = overdueCount
        ? ` You also have ${overdueCount} overdue ${overdueCount === 1 ? "item" : "items"}.`
        : "";
      if (items.length === 0) {
        return {
          reply: `You have nothing due in the next ${week === 7 ? "week" : week + " days"}.${overdueNote || " You're all clear."}`,
          action: "list",
        };
      }
      return {
        reply: `You have ${items.length} ${items.length === 1 ? "item" : "items"} due: ${listText(items, 6)}.${overdueNote}`,
        action: "list",
      };
    }

    /* ---- Plan day ---- */
    if (/plan\s+(my\s+)?day|what\s+should\s+i\s+do|prioriti[sz]e/i.test(lower)) {
      return { reply: planMyDayText(), action: "plan" };
    }

    /* ---- Coming up / commitments ---- */
    if (/coming\s+up|schemes?|commitments?|next\s+month/i.test(lower)) {
      return { reply: comingUpText(), action: "upcoming" };
    }

    /* ---- Generic fallback ---- */
    return null;
  }

  function bestMatchTask(query) {
    const q = query.toLowerCase().trim();
    if (!q) return null;
    const active = activeTasks();
    let exact = active.find((t) => t.title.toLowerCase() === q);
    if (exact) return exact;
    let contains = active.find((t) => t.title.toLowerCase().includes(q) || q.includes(t.title.toLowerCase()));
    if (contains) return contains;
    // token overlap scoring
    const qTokens = q.split(/\s+/).filter((w) => w.length > 2);
    let best = null;
    let bestScore = 0;
    active.forEach((t) => {
      const titleTokens = t.title.toLowerCase().split(/\s+/);
      const score = qTokens.reduce((acc, w) => acc + (titleTokens.some((tt) => tt.includes(w)) ? 1 : 0), 0);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    });
    return bestScore > 0 ? best : null;
  }

  function planMyDayText() {
    const today = todayDate();
    const overdue = activeTasks().filter((t) => {
      const d = fromISO(t.due);
      return d && d < today;
    });
    const dueToday = activeTasks().filter((t) => t.due === toISO(today));
    const alreadyCovered = new Set([...overdue, ...dueToday].map((t) => t.id));
    const high = activeTasks()
      .filter((t) => t.priority === "high" && !alreadyCovered.has(t.id))
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))
      .slice(0, 2);

    const parts = [];
    if (overdue.length) parts.push(`clear ${overdue.length} overdue ${overdue.length === 1 ? "item" : "items"} first: ${listText(overdue, 3)}`);
    if (dueToday.length) parts.push(`finish what's due today: ${listText(dueToday, 3)}`);
    if (high.length) parts.push(`then tackle high priority: ${listText(high, 2)}`);

    if (parts.length === 0) {
      const suggestions = sortedActive().slice(0, 3);
      if (suggestions.length === 0) return "Your day is clear. Add a task whenever you're ready.";
      return `Nothing is urgent. A good place to start: ${listText(suggestions, 3)}.`;
    }
    const joined = parts.join("; ");
    return "Here's your plan: " + joined.charAt(0).toUpperCase() + joined.slice(1) + ".";
  }

  function comingUpText() {
    const items = activeTasks()
      .filter((t) => t.due)
      .sort((a, b) => (a.due || "").localeCompare(b.due || ""))
      .slice(0, 6);
    if (items.length === 0) return "You have no upcoming commitments with dates yet.";
    return `Coming up: ${items
      .map((t) => `${t.title} on ${formatDate(fromISO(t.due))}`)
      .join("; ")}.`;
  }

  /* ----------------------------------------------------------
     Assistant: optional AI endpoint
     ---------------------------------------------------------- */

  function loadAIConfig() {
    try {
      const raw = localStorage.getItem(AI_KEY);
      if (!raw) return { endpoint: "", model: "", key: "" };
      const cfg = JSON.parse(raw);
      return {
        endpoint: cfg.endpoint || "",
        model: cfg.model || "",
        key: cfg.key || "",
      };
    } catch (err) {
      return { endpoint: "", model: "", key: "" };
    }
  }

  function aiConfigured() {
    const cfg = loadAIConfig();
    return Boolean(cfg.endpoint && cfg.model);
  }

  async function askAI(userText) {
    const cfg = loadAIConfig();
    const active = activeTasks();
    const taskContext = active.length
      ? active
          .slice(0, 25)
          .map((t) => `- ${t.title} | due:${t.due || "none"} | priority:${t.priority} | urgency:${t.urgency} | mode:${t.mandatory ? "mandatory" : "interruptible"} | category:${t.category}`)
          .join("\n")
      : "(no active tasks)";

    const system = [
      "You are Nova, a concise, professional planning assistant.",
      "Today is " + formatLongDate(todayDate()) + ".",
      "Help the user plan tasks and stay organised. Be brief and practical.",
      "If the user asks to add tasks, append one marker per task on its own line in EXACTLY this format:",
      "[[TASK: title | due:YYYY-MM-DD | priority:high|medium|low | urgency:low|normal|high|critical | mode:mandatory|interruptible | category:work|personal|study|health|finance|other]]",
      "Use an empty due value if no date is given. Do not invent tasks the user did not ask for.",
      "",
      "Current active tasks:",
      taskContext,
    ].join("\n");

    const headers = { "Content-Type": "application/json" };
    if (cfg.key) headers["Authorization"] = "Bearer " + cfg.key;

    const body = {
      model: cfg.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userText },
      ],
      temperature: 0.4,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);

    try {
      const res = await fetch(cfg.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}${errText ? " — " + errText.slice(0, 160) : ""}`);
      }
      const data = await res.json();
      const content =
        (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
      if (!content) throw new Error("Empty response from AI endpoint");
      return content;
    } catch (err) {
      clearTimeout(timer);
      console.warn("AI request failed:", err);
      return null;
    }
  }

  function applyTaskMarkers(reply) {
    const marker = /\[\[TASK:\s*([^\]]+)\]\]/gi;
    const added = [];
    let m;
    while ((m = marker.exec(reply)) !== null) {
      const body = m[1];
      const parts = body.split("|").map((s) => s.trim());
      const titlePart = (parts[0] || "").replace(/^title\s*:\s*/i, "").trim();
      if (!titlePart) continue;

      let due = "";
      let priority = "medium";
      let urgency = "normal";
      let mandatory = false;
      let category = "other";
      parts.slice(1).forEach((p) => {
        const mm = p.match(/^(\w+)\s*:\s*(.*)$/);
        if (!mm) return;
        const k = mm[1].toLowerCase();
        const v = mm[2].trim();
        if (k === "due" && /^\d{4}-\d{2}-\d{2}$/.test(v)) due = v;
        if (k === "priority" && ["high", "medium", "low"].includes(v.toLowerCase())) priority = v.toLowerCase();
        if (k === "urgency" && ["low", "normal", "high", "critical"].includes(v.toLowerCase())) urgency = v.toLowerCase();
        if (k === "mode") mandatory = /^mandatory|non-?negotiable$/i.test(v);
        if (k === "category" && CATEGORY_LABELS[v.toLowerCase()]) category = v.toLowerCase();
      });

      const task = addTask({ title: titlePart, due, priority, urgency, mandatory, category });
      added.push(task);
    }
    const clean = reply.replace(marker, "").replace(/\n{3,}/g, "\n\n").trim();
    return { clean, added };
  }

  /* ----------------------------------------------------------
     Assistant controller (voice + text)
     ---------------------------------------------------------- */

  const assistant = {
    panel: null,
    transcript: null,
    note: null,
    micBtn: null,
    hint: null,
    state: "Ready to help",
    listening: false,
    recognition: null,
    supported: false,
    busy: false,
    muted: false,
  };

  function setVoiceState(text) {
    assistant.state = text;
    const el = $("#voiceState");
    if (el) el.textContent = text;
  }

  function setTranscript(html) {
    if (assistant.transcript) assistant.transcript.innerHTML = html;
  }

  function showNote(text) {
    if (!assistant.note) return;
    if (!text) {
      assistant.note.hidden = true;
      assistant.note.textContent = "";
    } else {
      assistant.note.hidden = false;
      assistant.note.textContent = text;
    }
  }

  function openVoicePanel() {
    const panel = $("#voicePanel");
    if (!panel) return;
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    panel.removeAttribute("inert");
    setTimeout(() => {
      const input = $("#voiceText");
      if (input && !assistant.listening) input.focus({ preventScroll: true });
    }, 240);
  }

  function closeVoicePanel() {
    const panel = $("#voicePanel");
    if (!panel) return;
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    panel.setAttribute("inert", "");
    stopListening();
  }

  function toggleVoicePanel() {
    const panel = $("#voicePanel");
    if (!panel) return;
    if (panel.classList.contains("open")) closeVoicePanel();
    else openVoicePanel();
  }

  function speak(text) {
    if (assistant.muted) return;
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const clean = text.replace(/\[\[.*?\]\]/g, "").replace(/[*_`#]/g, "").trim();
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = "en-US";
      utter.rate = 1.02;
      utter.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find((v) => /en-US/i.test(v.lang) && /female|samantha|aria|jenny|zira/i.test(v.name));
      if (preferred) utter.voice = preferred;
      window.speechSynthesis.speak(utter);
    } catch (err) {
      /* ignore */
    }
  }

  function initSpeechRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      assistant.supported = false;
      const hint = $("#voiceHint");
      if (hint) hint.textContent = "Voice isn't supported in this browser — type below.";
      const btn = $("#heroVoice");
      if (btn) btn.addEventListener("click", () => {
        openVoicePanel();
        setTimeout(() => $("#voiceText").focus(), 300);
      });
      return;
    }

    assistant.supported = true;
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = "en-US";

    rec.onstart = () => {
      assistant.listening = true;
      setListeningUI(true);
      setVoiceState("Listening…");
      showNote("");
    };

    rec.onresult = (event) => {
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (interim) setVoiceState("Hearing: " + interim.slice(0, 40));
      if (finalText.trim()) {
        setTranscript(`<span class="you">You:</span> ${escapeHtml(finalText.trim())}`);
        runAssistant(finalText.trim());
      }
    };

    rec.onerror = (event) => {
      assistant.listening = false;
      setListeningUI(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setVoiceState("Microphone blocked");
        showNote("Microphone access is blocked. Allow it in your browser, or type your command below.");
      } else if (event.error === "no-speech") {
        setVoiceState("Didn't catch that");
      } else {
        setVoiceState("Voice error");
      }
    };

    rec.onend = () => {
      assistant.listening = false;
      setListeningUI(false);
      if (assistant.state === "Listening…" || assistant.state.startsWith("Hearing:")) {
        setVoiceState("Ready to help");
      }
    };

    assistant.recognition = rec;
  }

  function setListeningUI(on) {
    const mic = $("#micBtn");
    const dot = $("#voiceDot");
    const hint = $("#voiceHint");
    if (mic) mic.classList.toggle("listening", on);
    if (dot) dot.classList.toggle("listening", on);
    if (hint) hint.textContent = on ? "Listening… speak now" : "Tap to speak";
  }

  function startListening() {
    if (!assistant.supported) {
      const input = $("#voiceText");
      if (input) input.focus();
      showNote("Voice capture isn't available here. Type your command instead — it works the same way.");
      return;
    }
    if (assistant.listening) {
      stopListening();
      return;
    }
    try {
      window.speechSynthesis && window.speechSynthesis.cancel();
      assistant.recognition.start();
    } catch (err) {
      // start() can throw if called twice; ignore
    }
  }

  function stopListening() {
    if (assistant.recognition && assistant.listening) {
      try { assistant.recognition.stop(); } catch (err) { /* ignore */ }
    }
    assistant.listening = false;
    setListeningUI(false);
  }

  async function runAssistant(rawText) {
    if (assistant.busy) return;
    const text = String(rawText || "").trim();
    if (!text) return;

    assistant.busy = true;
    setVoiceState("Thinking…");
    showNote("");

    if (!assistant.transcript) assistant.transcript = $("#transcript");

    // ensure what the user said is shown even when arriving from typed input
    if (!assistant.transcript.innerHTML.includes(escapeHtml(text))) {
      setTranscript(`<span class="you">You:</span> ${escapeHtml(text)}`);
    }

    const ruleResult = handleRuleBased(text);

    if (ruleResult) {
      const reply = ruleResult.reply;
      setTranscript(`<span class="you">You:</span> ${escapeHtml(text)}<br><span class="clarity">Nova:</span> ${escapeHtml(reply)}`);
      setVoiceState("Ready to help");
      speak(reply);
      assistant.busy = false;
      return;
    }

    // No rule matched → try the AI endpoint if configured
    if (aiConfigured()) {
      const aiReply = await askAI(text);
      if (aiReply) {
        const { clean, added } = applyTaskMarkers(aiReply);
        const shown = clean || (added.length ? "Added " + added.length + " task(s)." : "Done.");
        setTranscript(`<span class="you">You:</span> ${escapeHtml(text)}<br><span class="clarity">Nova:</span> ${escapeHtml(shown)}`);
        setVoiceState("Ready to help");
        speak(shown);
        if (added.length) toast(`Added ${added.length} task${added.length === 1 ? "" : "s"}`);
        assistant.busy = false;
        return;
      }
      showNote("I couldn't reach the AI endpoint. Check the endpoint, model and key in settings. Task commands still work offline.");
    } else {
      showNote(
        "For free-form conversation, connect an AI model in settings. Meanwhile I can add tasks, show what's due, complete tasks and plan your day — try one of the suggestions below."
      );
    }

    const fallback =
      "I can add and manage tasks, show what's due or pending, plan your day, break tasks into steps, start study sessions, and summarise your week. Try 'Add task prepare the report due tomorrow', 'Show pending tasks', 'Start a 25 minute study session', 'Break down the report', or 'What did I do this week?'.";
    setTranscript(`<span class="you">You:</span> ${escapeHtml(text)}<br><span class="clarity">Nova:</span> ${escapeHtml(fallback)}`);
    setVoiceState("Ready to help");
    speak(fallback);
    assistant.busy = false;
  }

  /* ----------------------------------------------------------
     Settings modal
     ---------------------------------------------------------- */

  function openSettings() {
    const cfg = loadAIConfig();
    $("#aiEndpoint").value = cfg.endpoint;
    $("#aiModel").value = cfg.model;
    $("#aiKey").value = cfg.key;
    const modal = $("#settingsModal");
    modal.hidden = false;
    setTimeout(() => $("#aiEndpoint").focus(), 60);
  }

  function closeSettings() {
    $("#settingsModal").hidden = true;
  }

  function bindSettings() {
    $("#settingsBtn").addEventListener("click", openSettings);
    $("#settingsClose").addEventListener("click", closeSettings);
    $("#footerSettings").addEventListener("click", openSettings);

    $("#settingsModal").addEventListener("click", (e) => {
      if (e.target === $("#settingsModal")) closeSettings();
    });

    $("#aiSave").addEventListener("click", () => {
      const cfg = {
        endpoint: $("#aiEndpoint").value.trim(),
        model: $("#aiModel").value.trim(),
        key: $("#aiKey").value.trim(),
      };
      localStorage.setItem(AI_KEY, JSON.stringify(cfg));
      closeSettings();
      toast(cfg.endpoint && cfg.model ? "AI assistant connected" : "Settings saved");
    });

    $("#aiClear").addEventListener("click", () => {
      localStorage.removeItem(AI_KEY);
      $("#aiEndpoint").value = "";
      $("#aiModel").value = "";
      $("#aiKey").value = "";
      toast("AI settings cleared");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#settingsModal").hidden) closeSettings();
        else if (!$("#noteLightbox").hidden) closeNoteLightbox();
        else if ($("#voicePanel").classList.contains("open")) closeVoicePanel();
      }
    });
  }

  /* ----------------------------------------------------------
     Voice panel bindings
     ---------------------------------------------------------- */

  function bindVoice() {
    assistant.panel = $("#voicePanel");
    assistant.transcript = $("#transcript");
    assistant.note = $("#assistantNote");

    $("#voiceFab").addEventListener("click", toggleVoicePanel);
    $("#voiceClose").addEventListener("click", closeVoicePanel);
    $("#heroVoice").addEventListener("click", () => {
      openVoicePanel();
      if (assistant.supported) {
        setTimeout(() => {
          if (!assistant.listening) startListening();
        }, 350);
      }
    });

    $("#micBtn").addEventListener("click", startListening);

    $("#voiceForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#voiceText");
      const value = input.value.trim();
      if (!value) return;
      input.value = "";
      runAssistant(value);
    });

    $$("#voiceChips button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmd = btn.getAttribute("data-cmd");
        if (cmd) runAssistant(cmd);
      });
    });

    // warm up voices for speech synthesis
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
  }

  /* ----------------------------------------------------------
     Hero greeting + rotating quotes
     ---------------------------------------------------------- */

  const HERO_QUOTES = [
    { lead: "Start where you are.", tail: "Use what you have.", by: "Arthur Ashe" },
    { lead: "Well begun", tail: "is half done.", by: "Aristotle" },
    { lead: "Little by little,", tail: "a little becomes a lot.", by: "Proverb" },
    { lead: "The secret of getting ahead", tail: "is getting started.", by: "Mark Twain" },
    { lead: "You don't have to see", tail: "the whole staircase.", by: "Martin Luther King Jr." },
    { lead: "Do small things", tail: "with great love.", by: "Mother Teresa" },
    { lead: "Focus on being productive", tail: "instead of busy.", by: "Tim Ferriss" },
    { lead: "One step at a time", tail: "is still a path forward.", by: "Clarity" },
    { lead: "Make space for what matters.", tail: "Let the rest wait.", by: "Clarity" },
    { lead: "Today is a good day", tail: "to begin again.", by: "Clarity" },
    { lead: "A calm mind", tail: "makes room for clear thinking.", by: "Clarity" },
    { lead: "Small deeds done", tail: "are better than great deeds planned.", by: "Peter Marshall" },
  ];

  let heroQuoteIndex = 0;
  let heroQuoteBusy = false;

  function greetingForHour(hour) {
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    if (hour >= 17 && hour < 22) return "Good evening";
    return "Hello, night owl";
  }

  function heroProfileName() {
    try {
      const raw = localStorage.getItem("clarity.profile.v1");
      const profile = raw ? JSON.parse(raw) : null;
      return profile && typeof profile.name === "string" ? profile.name.trim() : "";
    } catch (err) {
      return "";
    }
  }

  function updateHeroGreeting() {
    const el = $("#heroGreeting");
    if (!el) return;
    const name = heroProfileName();
    el.textContent = greetingForHour(new Date().getHours()) + (name ? ", " + name : "");
  }

  function paintHeroQuote(index, animate) {
    const textEl = $("#heroQuoteText");
    const byEl = $("#heroQuoteBy");
    if (!textEl || !byEl) return;

    const quote = HERO_QUOTES[index] || HERO_QUOTES[0];
    const render = () => {
      textEl.innerHTML = escapeHtml(quote.lead) + "<br /><em>" + escapeHtml(quote.tail) + "</em>";
      byEl.textContent = "— " + quote.by;
    };

    if (!animate) {
      render();
      return;
    }

    if (heroQuoteBusy) return;
    heroQuoteBusy = true;
    textEl.classList.add("is-fading");
    byEl.classList.add("is-fading");
    window.setTimeout(() => {
      render();
      textEl.classList.remove("is-fading");
      byEl.classList.remove("is-fading");
      heroQuoteBusy = false;
    }, 240);
  }

  function swapHeroQuote() {
    if (HERO_QUOTES.length < 2) return;
    let next = heroQuoteIndex;
    while (next === heroQuoteIndex) {
      next = Math.floor(Math.random() * HERO_QUOTES.length);
    }
    heroQuoteIndex = next;
    paintHeroQuote(next, true);
  }

  function initHero() {
    updateHeroGreeting();
    heroQuoteIndex = Math.floor(Math.random() * HERO_QUOTES.length);
    paintHeroQuote(heroQuoteIndex, false);

    const nextBtn = $("#heroQuoteNext");
    if (nextBtn) nextBtn.addEventListener("click", swapHeroQuote);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduceMotion) {
      setInterval(() => {
        if (!document.hidden) swapHeroQuote();
      }, 14000);
    }

    setInterval(updateHeroGreeting, 60000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) updateHeroGreeting();
    });
  }

  /* ----------------------------------------------------------
     View routing
     ---------------------------------------------------------- */

  function applyView(view) {
    if (!VIEWS.includes(view)) view = "planner";
    // Update header
    document.documentElement.dataset.view = view;

    // Hide all panels first
    $$(".view").forEach((p) => p.hidden = true);

    // Show every panel that belongs to this view
    $$(`.view[data-view-panel="${view}"]`).forEach((panel) => {
      panel.hidden = false;
    });

    // Keep the hero only on the overview
    const hero = $("#top");
    if (hero) hero.hidden = view !== "planner";

    // Update section tabs
    $$(".section-tabs button").forEach((btn) => {
      const isActive = btn.getAttribute("data-view") === view;
      btn.classList.toggle("active", isActive);
      if (isActive) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });

    // Persist in localStorage
    try { localStorage.setItem("clarity.currentView", view); } catch {}
    state.view = view;
  }

  function initViewRouting() {
    // Hash-based routing, fallback to the overview
    const hash = location.hash.slice(1) || "";
    const initial = VIEWS.includes(hash)
      ? hash
      : VIEWS.includes(localStorage.getItem("clarity.currentView"))
        ? localStorage.getItem("clarity.currentView")
        : "planner";

    // Set initial view
    applyView(initial);

    // Listen for hash changes
    window.addEventListener("hashchange", () => {
      const hash = location.hash.slice(1) || "";
      applyView(VIEWS.includes(hash) ? hash : "planner");
    });

    // Wire section tabs
    $$(".section-tabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-view");
        applyView(view);
        history.pushState(null, "", `#${view}`);
        btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    // Wire buttons that jump to a section
    $$("[data-view-link]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-view-link");
        applyView(view);
        history.pushState(null, "", `#${view}`);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }

  /* ----------------------------------------------------------
     Boot
     ---------------------------------------------------------- */

  function boot() {
    loadTasks();
    loadExtras();
    bindForm();
    bindFilters();
    bindPendingFilters();
    bindStudy();
    bindProfile();
    bindCommunity();
    bindWellbeing();
    bindNotes();
    bindScroll();
    bindNotifications();
    bindSettings();
    bindVoice();
    initSpeechRecognition();
    initHero();
    initViewRouting();
    renderAll();
    $$(".tilt-card").forEach(attachTilt);

    // Reminder checks
    checkReminders();
    setInterval(checkReminders, 30000);

    // Show a gentle hint the first time
    if (state.tasks.length === 0) {
      const hint = $("#voiceHint");
      if (hint && assistant.supported) hint.textContent = "Tap to speak";
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
