/**
 * Daily Notes — Offline-First Neumorphic Daily Planner
 * Pure vanilla JavaScript (IIFE), zero runtime dependencies.
 * Preserves all existing daily_planner_* localStorage keys & adds v2 schema safely.
 */
(function () {
  "use strict";

  /* ========================================================================
     1. Safe Storage & Local Date Helpers
     ======================================================================== */
  const STORAGE_PREFIX = "daily_planner_";
  const SCHEMA_VERSION = 2;
  const memoryStore = {};
  let isUsingMemoryFallback = false;

  const safeStorage = {
    getItem(key) {
      try {
        if (typeof window !== "undefined" && "localStorage" in window && window.localStorage !== null) {
          return window.localStorage.getItem(key);
        }
      } catch (_err) {
        isUsingMemoryFallback = true;
      }
      return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
    },
    setItem(key, val) {
      try {
        if (typeof window !== "undefined" && "localStorage" in window && window.localStorage !== null) {
          window.localStorage.setItem(key, String(val));
          return true;
        }
      } catch (_err) {
        isUsingMemoryFallback = true;
      }
      memoryStore[key] = String(val);
      return true;
    },
    removeItem(key) {
      try {
        if (typeof window !== "undefined" && "localStorage" in window && window.localStorage !== null) {
          window.localStorage.removeItem(key);
          return;
        }
      } catch (_err) {
        isUsingMemoryFallback = true;
      }
      delete memoryStore[key];
    }
  };

  function getStorage(key, fallback) {
    try {
      const raw = safeStorage.getItem(STORAGE_PREFIX + key);
      if (raw === null || raw === undefined || raw === "") return fallback;
      return JSON.parse(raw);
    } catch (_err) {
      // Preserve raw unparseable value; return safe fallback
      return fallback;
    }
  }

  function setStorage(key, data) {
    try {
      safeStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(data));
    } catch (err) {
      console.error("Storage write error", err);
    }
  }

  function formatLocalDate(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function parseLocalDate(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return new Date();
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(dateStr, delta) {
    const d = parseLocalDate(dateStr);
    d.setDate(d.getDate() + delta);
    return formatLocalDate(d);
  }

  function formatPrettyDate(dateStr, opts) {
    const d = parseLocalDate(dateStr);
    return d.toLocaleDateString(undefined, opts || { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  function nextRoundedHourTime() {
    const now = new Date();
    const nextHour = (now.getHours() + 1) % 24;
    return `${String(nextHour).padStart(2, "0")}:00`;
  }

  function getGreeting(d = new Date()) {
    const h = d.getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /* ========================================================================
     2. Normalization & Non-Destructive Schema v2 Migration
     ======================================================================== */
  function normalizeSubtask(st) {
    if (!st || typeof st !== "object") return { text: String(st || ""), completed: false };
    return {
      text: String(st.text ?? st.title ?? ""),
      completed: Boolean(st.completed)
    };
  }

  function normalizeTodo(t) {
    if (!t || typeof t !== "object") return null;
    const text = String(t.text ?? t.title ?? "").trim();
    if (!text) return null;
    const validCategories = ["work", "personal"];
    const validTypes = ["in_progress", "urgent", "dependent"];
    const validRepeats = ["none", "daily", "weekdays", "weekly"];
    const category = validCategories.includes(t.category) ? t.category : "work";
    const type = validTypes.includes(t.type) ? t.type : "in_progress";
    const repeat = validRepeats.includes(t.repeat) ? t.repeat : "none";
    const completed = Boolean(t.completed);
    return {
      id: String(t.id || uid("todo")),
      text,
      title: text, // backwards compatibility with v1 consumers
      category,
      type,
      repeat,
      repeatSourceId: t.repeatSourceId ? String(t.repeatSourceId) : null,
      completed,
      createdAt: typeof t.createdAt === "number" ? t.createdAt : Date.now(),
      completedAt: completed ? (typeof t.completedAt === "number" ? t.completedAt : Date.now()) : null,
      subtasks: Array.isArray(t.subtasks) ? t.subtasks.map(normalizeSubtask).filter((s) => s.text) : []
    };
  }

  function normalizePriority(p) {
    if (!p || typeof p !== "object") return null;
    const text = String(p.text ?? p.title ?? "").trim();
    if (!text) return null;
    const completed = Boolean(p.completed);
    return {
      id: String(p.id || uid("pri")),
      text,
      completed,
      starred: p.starred !== undefined ? Boolean(p.starred) : true,
      createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
      completedAt: completed ? (typeof p.completedAt === "number" ? p.completedAt : Date.now()) : null
    };
  }

  function normalizeEvent(ev) {
    if (!ev || typeof ev !== "object") return null;
    const title = String(ev.title ?? ev.text ?? "").trim();
    if (!title) return null;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date || "")) ? ev.date : formatLocalDate();
    const time = /^\d{2}:\d{2}$/.test(String(ev.time || "")) ? ev.time : "09:00";
    const notes = String(ev.notes ?? ev.details ?? "").trim();
    return {
      id: String(ev.id || uid("evt")),
      title,
      date,
      time,
      notes
    };
  }

  function normalizeReminder(r) {
    if (!r || typeof r !== "object") return null;
    const text = String(r.text ?? r.title ?? "").trim();
    if (!text) return null;
    return {
      id: String(r.id || uid("rem")),
      text,
      completed: Boolean(r.completed),
      createdAt: typeof r.createdAt === "number" ? r.createdAt : (typeof r.created === "number" ? r.created : Date.now()),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(r.dueDate || "")) ? r.dueDate : null,
      dueTime: /^\d{2}:\d{2}$/.test(String(r.dueTime || "")) ? r.dueTime : null,
      notificationId: typeof r.notificationId === "number" ? r.notificationId : null
    };
  }

  function normalizeDayData(raw) {
    const obj = raw && typeof raw === "object" ? raw : {};
    return {
      todos: Array.isArray(obj.todos) ? obj.todos.map(normalizeTodo).filter(Boolean) : [],
      priorities: Array.isArray(obj.priorities) ? obj.priorities.map(normalizePriority).filter(Boolean) : [],
      events: Array.isArray(obj.events) ? obj.events.map(normalizeEvent).filter(Boolean) : [],
      scratchpad: typeof obj.scratchpad === "string" ? obj.scratchpad : "",
      journal: typeof obj.journal === "string" ? obj.journal : ""
    };
  }

  const DEFAULT_TEMPLATES = [
    {
      id: "tpl_morning",
      name: "Morning Routine",
      items: [
        { text: "Review top 3 priorities for today", category: "personal", type: "in_progress" },
        { text: "Check calendar & inbox", category: "work", type: "in_progress" },
        { text: "Hydrate & 10-min stretch", category: "personal", type: "in_progress" }
      ]
    },
    {
      id: "tpl_weekly",
      name: "Weekly Review",
      items: [
        { text: "Clear unfinished tasks from this week", category: "work", type: "in_progress" },
        { text: "Plan next week's key milestones", category: "work", type: "in_progress" },
        { text: "Write a 5-minute weekly reflection", category: "personal", type: "in_progress" }
      ]
    }
  ];

  /* ========================================================================
     3. Application State & Store
     ======================================================================== */
  const todayDateString = formatLocalDate(new Date());

  const state = {
    activeView: "today",
    selectedDate: todayDateString,
    noteMode: "scratchpad", // "scratchpad" | "journal"
    activeTodoFilter: "all",
    showAllPriorities: false,
    expandedTodos: new Set(),
    allSavedDates: [],
    currentDay: normalizeDayData(null),
    reminders: [],
    templates: [],
    repeatRules: [],
    settings: {
      theme: "system",
      haptics: true,
      reducedMotion: "system",
      weekStart: 1 // 1 = Monday, 0 = Sunday
    },
    lastRingPct: 0,
    lastPriorityAllDone: false
  };

  function loadSettings() {
    const legacyTheme = safeStorage.getItem("app_theme");
    const saved = getStorage("settings", null);
    if (saved && typeof saved === "object") {
      state.settings = {
        theme: ["system", "light", "dark"].includes(saved.theme) ? saved.theme : (legacyTheme || "system"),
        haptics: saved.haptics !== undefined ? Boolean(saved.haptics) : true,
        reducedMotion: saved.reducedMotion === "reduce" ? "reduce" : "system",
        weekStart: saved.weekStart === 0 ? 0 : 1
      };
    } else {
      state.settings.theme = (legacyTheme === "dark" || legacyTheme === "light") ? legacyTheme : "system";
      setStorage("settings", state.settings);
    }
  }

  function saveSettings() {
    setStorage("settings", state.settings);
    if (state.settings.theme === "light" || state.settings.theme === "dark") {
      safeStorage.setItem("app_theme", state.settings.theme);
    }
  }

  function loadDayData(dateStr) {
    const raw = getStorage("date_" + dateStr, null);
    if (raw && typeof raw === "object") {
      return normalizeDayData(raw);
    }
    // Check legacy v0 keys when loading today for the first time
    if (dateStr === todayDateString) {
      const legacyTodos = getStorage("todos", null);
      const legacyPriorities = getStorage("priorities", null);
      const legacyEvents = getStorage("events", null);
      const legacyScratch = safeStorage.getItem(STORAGE_PREFIX + "scratchpad");
      const legacyJournal = safeStorage.getItem(STORAGE_PREFIX + "journal");
      if (legacyTodos || legacyPriorities || legacyEvents || legacyScratch || legacyJournal) {
        return normalizeDayData({
          todos: legacyTodos || [],
          priorities: legacyPriorities || [],
          events: legacyEvents || [],
          scratchpad: legacyScratch || "",
          journal: legacyJournal || ""
        });
      }
    }
    return normalizeDayData(null);
  }

  function saveDayData(dateStr, data) {
    const clean = normalizeDayData(data);
    setStorage("date_" + dateStr, clean);
    if (!state.allSavedDates.includes(dateStr)) {
      state.allSavedDates.push(dateStr);
      state.allSavedDates.sort((a, b) => b.localeCompare(a));
      setStorage("all_dates_index", state.allSavedDates);
    }
  }

  function dayHasContent(data) {
    if (!data) return false;
    return (
      (data.todos && data.todos.length > 0) ||
      (data.priorities && data.priorities.length > 0) ||
      (data.events && data.events.length > 0) ||
      Boolean((data.scratchpad || "").trim()) ||
      Boolean((data.journal || "").trim())
    );
  }

  function loadState() {
    loadSettings();

    const rawDates = getStorage("all_dates_index", [todayDateString]);
    state.allSavedDates = Array.isArray(rawDates)
      ? Array.from(new Set(rawDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)))))
      : [todayDateString];
    if (!state.allSavedDates.includes(todayDateString)) {
      state.allSavedDates.unshift(todayDateString);
    }
    state.allSavedDates.sort((a, b) => b.localeCompare(a));
    setStorage("all_dates_index", state.allSavedDates);

    const rawReminders = getStorage("reminders", []);
    state.reminders = Array.isArray(rawReminders) ? rawReminders.map(normalizeReminder).filter(Boolean) : [];

    const savedTemplates = getStorage("templates", null);
    state.templates = Array.isArray(savedTemplates) && savedTemplates.length > 0 ? savedTemplates : DEFAULT_TEMPLATES.slice();

    const savedRules = getStorage("repeat_rules", []);
    state.repeatRules = Array.isArray(savedRules) ? savedRules.filter((r) => r && r.id && r.text) : [];

    state.currentDay = loadDayData(state.selectedDate);
    ensureRecurringTodosForDate(state.selectedDate, state.currentDay);

    // Idempotent non-destructive v2 marker
    const currentVer = getStorage("schema_version", 1);
    if (currentVer < SCHEMA_VERSION) {
      // Ensure today's migrated data is persisted safely without deleting legacy keys
      if (dayHasContent(state.currentDay)) {
        saveDayData(todayDateString, state.currentDay);
      }
      setStorage("schema_version", SCHEMA_VERSION);
    }
  }

  function saveState() {
    saveDayData(state.selectedDate, state.currentDay);
  }

  function saveReminders() {
    setStorage("reminders", state.reminders);
  }

  function saveRepeatRules() {
    setStorage("repeat_rules", state.repeatRules);
  }

  function ruleMatchesDate(rule, dateStr) {
    if (!rule || rule.active === false || !rule.repeat || rule.repeat === "none") return false;
    if (rule.startDate && dateStr < rule.startDate) return false;
    if (Array.isArray(rule.skippedDates) && rule.skippedDates.includes(dateStr)) return false;
    const dow = parseLocalDate(dateStr).getDay(); // 0=Sun..6=Sat
    if (rule.repeat === "daily") return true;
    if (rule.repeat === "weekdays") return dow >= 1 && dow <= 5;
    if (rule.repeat === "weekly") return dow === (typeof rule.weekday === "number" ? rule.weekday : parseLocalDate(rule.startDate || dateStr).getDay());
    return false;
  }

  function ensureRecurringTodosForDate(dateStr, dayObj) {
    if (!dayObj || !Array.isArray(state.repeatRules) || state.repeatRules.length === 0) return false;
    const existingRuleIds = new Set(
      (dayObj.todos || []).map((t) => t.repeatSourceId).filter(Boolean)
    );
    let changed = false;
    state.repeatRules.forEach((rule) => {
      if (!ruleMatchesDate(rule, dateStr)) return;
      if (existingRuleIds.has(rule.id)) return;
      const clonedSubs = Array.isArray(rule.subtasks)
        ? rule.subtasks.map((s) => ({ text: String(s.text || ""), completed: false }))
        : [];
      const spawned = normalizeTodo({
        id: uid("todo"),
        text: rule.text,
        category: rule.category,
        type: rule.type,
        repeat: rule.repeat,
        repeatSourceId: rule.id,
        completed: false,
        createdAt: Date.now(),
        subtasks: clonedSubs
      });
      if (spawned) {
        dayObj.todos.push(spawned);
        existingRuleIds.add(rule.id);
        changed = true;
      }
    });
    if (changed) {
      saveDayData(dateStr, dayObj);
    }
    return changed;
  }

  function registerRepeatRuleForTodo(todo, startDate) {
    if (!todo || !todo.repeat || todo.repeat === "none") return;
    const weekday = parseLocalDate(startDate).getDay();
    if (todo.repeatSourceId) {
      const existing = state.repeatRules.find((r) => r.id === todo.repeatSourceId);
      if (existing) {
        existing.text = todo.text;
        existing.category = todo.category;
        existing.type = todo.type;
        existing.repeat = todo.repeat;
        existing.weekday = weekday;
        existing.active = true;
        saveRepeatRules();
        return;
      }
    }
    const ruleId = uid("rep");
    todo.repeatSourceId = ruleId;
    state.repeatRules.push({
      id: ruleId,
      text: todo.text,
      category: todo.category,
      type: todo.type,
      repeat: todo.repeat,
      weekday,
      startDate,
      subtasks: (todo.subtasks || []).map((s) => ({ text: s.text, completed: false })),
      skippedDates: [],
      active: true
    });
    saveRepeatRules();
  }

  function disableRepeatRuleForTodo(todo) {
    if (!todo || !todo.repeatSourceId) return;
    const rule = state.repeatRules.find((r) => r.id === todo.repeatSourceId);
    if (rule) {
      rule.active = false;
      saveRepeatRules();
    }
    todo.repeat = "none";
  }

  /* ========================================================================
     4. Capacitor Optional Bridges (Haptics & Local Notifications)
     ======================================================================== */
  function triggerHaptic(style = "LIGHT") {
    if (!state.settings.haptics) return;
    try {
      const haptics = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
      if (haptics && typeof haptics.impact === "function") {
        haptics.impact({ style });
      }
    } catch (_err) {
      // Safe no-op on web or unsupported environments
    }
  }

  function getLocalNotificationsPlugin() {
    try {
      const ln = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
      return ln || null;
    } catch (_err) {
      return null;
    }
  }

  async function requestAndScheduleReminderNotification(reminder) {
    const ln = getLocalNotificationsPlugin();
    if (!ln || !reminder || !reminder.dueDate) {
      return { scheduled: false, reason: "unsupported" };
    }
    try {
      let perm = await ln.checkPermissions();
      if (perm.display !== "granted") {
        perm = await ln.requestPermissions();
      }
      if (perm.display !== "granted") {
        return { scheduled: false, reason: "denied" };
      }
      const timeStr = reminder.dueTime || "09:00";
      const [hh, mm] = timeStr.split(":").map(Number);
      const target = parseLocalDate(reminder.dueDate);
      target.setHours(hh || 9, mm || 0, 0, 0);
      if (target.getTime() <= Date.now()) {
        return { scheduled: false, reason: "past" };
      }
      const notifId = reminder.notificationId || Math.floor((Date.now() % 2000000000) + Math.random() * 1000);
      await ln.schedule({
        notifications: [{
          id: notifId,
          title: "Daily Notes Reminder",
          body: reminder.text,
          schedule: { at: target }
        }]
      });
      reminder.notificationId = notifId;
      saveReminders();
      return { scheduled: true };
    } catch (_err) {
      return { scheduled: false, reason: "error" };
    }
  }

  async function cancelReminderNotification(reminder) {
    const ln = getLocalNotificationsPlugin();
    if (!ln || !reminder || !reminder.notificationId) return;
    try {
      await ln.cancel({ notifications: [{ id: reminder.notificationId }] });
    } catch (_err) {
      // Ignore
    }
  }

  /* ========================================================================
     5. Theme, Reduced Motion & Toast with Undo
     ======================================================================== */
  const systemDarkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function applyThemeAndMotion() {
    const mode = state.settings.theme;
    const isDark = mode === "dark" || (mode === "system" && systemDarkQuery && systemDarkQuery.matches);
    const resolved = isDark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", resolved);

    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) {
      metaTheme.setAttribute("content", isDark ? "#1a1e26" : "#e8edf4");
    }

    if (state.settings.reducedMotion === "reduce") {
      document.documentElement.setAttribute("data-reduced-motion", "reduce");
    } else {
      document.documentElement.removeAttribute("data-reduced-motion");
    }
  }

  if (systemDarkQuery) {
    const onSystemThemeChange = () => {
      if (state.settings.theme === "system") applyThemeAndMotion();
    };
    if (typeof systemDarkQuery.addEventListener === "function") {
      systemDarkQuery.addEventListener("change", onSystemThemeChange);
    } else if (typeof systemDarkQuery.addListener === "function") {
      systemDarkQuery.addListener(onSystemThemeChange);
    }
  }

  let toastTimer = null;
  let activeUndoFn = null;

  function showToast(message, undoCallback = null) {
    const container = document.getElementById("toast-container");
    const msgEl = document.getElementById("toast-msg");
    const undoBtn = document.getElementById("toast-undo-btn");
    if (!container || !msgEl || !undoBtn) return;

    clearTimeout(toastTimer);
    activeUndoFn = typeof undoCallback === "function" ? undoCallback : null;
    msgEl.textContent = message;
    undoBtn.classList.toggle("hidden", !activeUndoFn);
    container.classList.add("show");

    const duration = activeUndoFn ? 5000 : 2200;
    toastTimer = setTimeout(() => {
      container.classList.remove("show");
      activeUndoFn = null;
    }, duration);
  }

  document.getElementById("toast-undo-btn")?.addEventListener("click", () => {
    const fn = activeUndoFn;
    activeUndoFn = null;
    clearTimeout(toastTimer);
    document.getElementById("toast-container")?.classList.remove("show");
    if (typeof fn === "function") {
      fn();
      triggerHaptic("MEDIUM");
      showToast("Restored");
    }
  });

  /* ========================================================================
     6. Accessible Bottom Sheet / Modal Manager (Focus Trap & Escape)
     ======================================================================== */
  const overlayEl = document.getElementById("overlay-backdrop");
  const sheetPanel = document.getElementById("sheet-panel");
  const sheetTitleEl = document.getElementById("sheet-title");
  const sheetBodyEl = document.getElementById("sheet-body");
  const sheetCloseBtn = document.getElementById("sheet-close-btn");

  let lastFocusedEl = null;
  let onSheetCloseCallback = null;

  function getFocusableElements(container) {
    return Array.from(
      container.querySelectorAll(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  }

  function openSheet({ title, html, modalCenter = false, onMount = null, onClose = null }) {
    if (!overlayEl || !sheetPanel || !sheetTitleEl || !sheetBodyEl) return;
    lastFocusedEl = document.activeElement;
    onSheetCloseCallback = onClose;

    overlayEl.classList.toggle("modal-center", Boolean(modalCenter));
    sheetTitleEl.textContent = title;
    sheetBodyEl.innerHTML = html;

    overlayEl.classList.add("open");
    overlayEl.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    if (typeof onMount === "function") {
      onMount(sheetBodyEl);
    }

    requestAnimationFrame(() => {
      const autoTarget = sheetBodyEl.querySelector("[data-autofocus]");
      if (autoTarget) {
        autoTarget.focus();
      } else {
        const focusables = getFocusableElements(sheetPanel);
        (focusables[0] || sheetPanel).focus();
      }
    });
  }

  function closeSheet() {
    if (!overlayEl || !overlayEl.classList.contains("open")) return;
    overlayEl.classList.remove("open");
    overlayEl.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    if (typeof onSheetCloseCallback === "function") {
      onSheetCloseCallback();
      onSheetCloseCallback = null;
    }
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
      lastFocusedEl = null;
    }
  }

  sheetCloseBtn?.addEventListener("click", closeSheet);
  overlayEl?.addEventListener("click", (e) => {
    if (e.target === overlayEl) closeSheet();
  });

  document.addEventListener("keydown", (e) => {
    if (!overlayEl || !overlayEl.classList.contains("open")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeSheet();
      return;
    }
    if (e.key === "Tab") {
      const focusables = getFocusableElements(sheetPanel);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* ========================================================================
     7. Deterministic Quick Capture Shorthand Parser
     ======================================================================== */
  function parseShorthand(rawText, lockedIntent = null) {
    const raw = String(rawText || "");
    let intent = lockedIntent || "task";
    let category = "work";
    let type = "in_progress";
    let time = null;
    let date = state.selectedDate;
    const tokens = [];

    let cleaned = raw;

    // Priority shorthand: leading * or standalone *
    if (!lockedIntent && /(^|\s)\*(\s|$)/.test(cleaned)) {
      intent = "priority";
      cleaned = cleaned.replace(/(^|\s)\*(\s|$)/g, " ");
      tokens.push({ label: "Priority (*)", kind: "work" });
    }

    // Category tags
    if (/#work\b/i.test(cleaned)) {
      category = "work";
      cleaned = cleaned.replace(/#work\b/gi, "");
      tokens.push({ label: "#work", kind: "work" });
    } else if (/#personal\b/i.test(cleaned)) {
      category = "personal";
      cleaned = cleaned.replace(/#personal\b/gi, "");
      tokens.push({ label: "#personal", kind: "personal" });
    }

    // Status tags
    if (/!urgent\b/i.test(cleaned)) {
      type = "urgent";
      cleaned = cleaned.replace(/!urgent\b/gi, "");
      tokens.push({ label: "!urgent", kind: "urgent" });
    } else if (/!(dependent|dep)\b/i.test(cleaned)) {
      type = "dependent";
      cleaned = cleaned.replace(/!(dependent|dep)\b/gi, "");
      tokens.push({ label: "!dependent", kind: "dependent" });
    } else if (/!(progress|in_progress)\b/i.test(cleaned)) {
      type = "in_progress";
      cleaned = cleaned.replace(/!(progress|in_progress)\b/gi, "");
      tokens.push({ label: "!in_progress", kind: "in_progress" });
    }

    // Time shorthand: @5pm, @5:30pm, @17:00, @9am
    const timeMatch = cleaned.match(/@(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
    if (timeMatch) {
      let hh = parseInt(timeMatch[1], 10);
      const mm = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const mer = timeMatch[3] ? timeMatch[3].toLowerCase() : null;
      if (mer === "pm" && hh < 12) hh += 12;
      if (mer === "am" && hh === 12) hh = 0;
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        time = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
        cleaned = cleaned.replace(timeMatch[0], "");
        tokens.push({ label: `@${time}`, kind: "work" });
        if (!lockedIntent) {
          intent = "event";
        }
      }
    }

    // Date shorthand: tomorrow / today
    if (/\btomorrow\b/i.test(cleaned)) {
      date = addDays(todayDateString, 1);
      cleaned = cleaned.replace(/\btomorrow\b/gi, "");
      tokens.push({ label: `Tomorrow (${date})`, kind: "personal" });
    } else if (/\btoday\b/i.test(cleaned)) {
      date = todayDateString;
      cleaned = cleaned.replace(/\btoday\b/gi, "");
      tokens.push({ label: "Today", kind: "personal" });
    }

    const finalText = cleaned.replace(/\s{2,}/g, " ").trim() || raw.trim();
    return { intent, category, type, time, date, text: finalText, tokens };
  }

  /* ========================================================================
     8. Navigation & Date Switching
     ======================================================================== */
  function flushNotesImmediately() {
    if (state.activeView !== "notes") return;
    const notesTextarea = document.getElementById("notes-textarea");
    if (!notesTextarea) return;
    if (state.noteMode === "scratchpad") {
      state.currentDay.scratchpad = notesTextarea.value;
    } else {
      state.currentDay.journal = notesTextarea.value;
    }
    saveState();
    const statusEl = document.getElementById("notes-save-status");
    if (statusEl) statusEl.textContent = "Saved";
  }

  function navigate(viewName) {
    const valid = ["today", "plan", "notes", "review"];
    if (!valid.includes(viewName)) return;
    if (state.activeView === "notes" && viewName !== "notes") {
      flushNotesImmediately();
    }
    state.activeView = viewName;

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      const active = btn.getAttribute("data-view") === viewName;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.querySelectorAll(".view-panel").forEach((panel) => {
      const active = panel.id === `view-${viewName}`;
      panel.classList.toggle("active", active);
    });

    if (viewName === "today") renderToday();
    if (viewName === "plan") renderPlan();
    if (viewName === "notes") renderNotes();
    if (viewName === "review") renderReview();

    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function switchDate(newDateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(newDateStr || ""))) return;
    const prevDate = state.selectedDate;
    flushNotesImmediately();
    state.selectedDate = newDateStr;
    state.currentDay = loadDayData(newDateStr);
    ensureRecurringTodosForDate(newDateStr, state.currentDay);
    state.showAllPriorities = false;
    state.lastRingPct = 0;

    renderToday();
    if (newDateStr !== prevDate) {
      const animClass = newDateStr > prevDate ? "slide-next" : "slide-prev";
      const stripEl = document.getElementById("day-strip");
      const dateEl = document.getElementById("greeting-date");
      [stripEl, dateEl].forEach((el) => {
        if (!el) return;
        el.classList.remove("slide-next", "slide-prev");
        void el.offsetWidth;
        el.classList.add(animClass);
      });
    }
    if (state.activeView === "plan") renderPlan();
    if (state.activeView === "notes") renderNotes();
    if (state.activeView === "review") renderReview();
  }

  /* ========================================================================
     9. Render: Today Dashboard
     ======================================================================== */
  function renderDayStrip() {
    const strip = document.getElementById("day-strip");
    if (!strip) return;

    const sel = parseLocalDate(state.selectedDate);
    const dayOfWeek = sel.getDay(); // 0=Sun..6=Sat
    const startOffset = state.settings.weekStart === 1 ? (dayOfWeek === 0 ? -6 : 1 - dayOfWeek) : -dayOfWeek;

    const weekStartDate = new Date(sel);
    weekStartDate.setDate(sel.getDate() + startOffset);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStartDate);
      d.setDate(weekStartDate.getDate() + i);
      const dateStr = formatLocalDate(d);
      const isSelected = dateStr === state.selectedDate;
      const isToday = dateStr === todayDateString;
      const hasData = state.allSavedDates.includes(dateStr) && dayHasContent(loadDayData(dateStr));

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `day-chip${isSelected ? " selected" : ""}${isToday ? " is-today" : ""}${hasData ? " has-data" : ""}`;
      btn.setAttribute("data-date", dateStr);
      btn.setAttribute("aria-label", formatPrettyDate(dateStr));
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
      btn.innerHTML = `
        <span class="day-chip-name">${d.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)}</span>
        <span class="day-chip-num">${d.getDate()}</span>
        <span class="day-chip-dot" aria-hidden="true"></span>
      `;
      frag.appendChild(btn);
    }
    strip.innerHTML = "";
    strip.appendChild(frag);
  }

  function renderCarryOverBanner() {
    const banner = document.getElementById("carryover-banner");
    const textEl = document.getElementById("carryover-text");
    if (!banner || !textEl) return;

    const dismissed = getStorage("carryover_dismissed_" + todayDateString, false);
    if (state.selectedDate !== todayDateString || dismissed) {
      banner.classList.add("hidden");
      return;
    }

    const yesterdayStr = addDays(todayDateString, -1);
    const yesterdayData = loadDayData(yesterdayStr);
    const unfinished = (yesterdayData.todos || []).filter((t) => !t.completed);

    if (unfinished.length === 0) {
      banner.classList.add("hidden");
      return;
    }

    textEl.textContent = `${unfinished.length} unfinished task${unfinished.length === 1 ? "" : "s"} from yesterday`;
    banner.classList.remove("hidden");
  }

  let countUpRaf = null;
  function animateRing(targetPct, totalTodos, doneTodos) {
    const ringCircle = document.getElementById("progress-ring-circle");
    const pctEl = document.getElementById("progress-pct");
    const summaryEl = document.getElementById("progress-summary");
    const cardEl = document.getElementById("progress-card");
    if (!ringCircle || !pctEl || !summaryEl) return;

    const circumference = 2 * Math.PI * 27; // ~169.65
    const offset = circumference * (1 - targetPct / 100);
    ringCircle.style.strokeDasharray = circumference.toFixed(2);
    ringCircle.style.strokeDashoffset = offset.toFixed(2);

    if (totalTodos === 0) {
      summaryEl.textContent = "Add a task to track today";
    } else if (doneTodos === totalTodos) {
      summaryEl.textContent = `All ${totalTodos} task${totalTodos === 1 ? "" : "s"} complete!`;
    } else {
      summaryEl.textContent = `${doneTodos} of ${totalTodos} task${totalTodos === 1 ? "" : "s"} complete`;
    }

    const reduce = state.settings.reducedMotion === "reduce" ||
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    if (reduce) {
      pctEl.textContent = `${targetPct}%`;
      state.lastRingPct = targetPct;
    } else {
      cancelAnimationFrame(countUpRaf);
      const startVal = state.lastRingPct;
      const startTime = performance.now();
      const duration = 380;
      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = Math.round(startVal + (targetPct - startVal) * eased);
        pctEl.textContent = `${val}%`;
        if (t < 1) {
          countUpRaf = requestAnimationFrame(step);
        } else {
          state.lastRingPct = targetPct;
        }
      };
      countUpRaf = requestAnimationFrame(step);
    }

    // Subtle celebration pulse when all top priorities are done
    const topPriorities = state.currentDay.priorities.slice(0, 3);
    const allTopDone = topPriorities.length > 0 && topPriorities.every((p) => p.completed);
    if (allTopDone && !state.lastPriorityAllDone && cardEl) {
      cardEl.classList.remove("celebrate");
      void cardEl.offsetWidth;
      cardEl.classList.add("celebrate");
    }
    state.lastPriorityAllDone = allTopDone;
  }

  function formatEventCountdown(ev) {
    const now = new Date();
    const [hh, mm] = (ev.time || "09:00").split(":").map(Number);
    const target = parseLocalDate(ev.date);
    target.setHours(hh || 0, mm || 0, 0, 0);
    const diffMin = Math.round((target.getTime() - now.getTime()) / 60000);
    if (diffMin <= 0 && diffMin >= -30) return "Now";
    if (diffMin < 60) return `In ${diffMin}m`;
    const hours = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    if (hours < 24) return mins > 0 ? `In ${hours}h ${mins}m` : `In ${hours}h`;
    const days = Math.round(hours / 24);
    return days === 1 ? "Tomorrow" : `In ${days}d`;
  }

  function collectAllEventsSorted() {
    const all = [];
    const seenIds = new Set();
    const datesToCheck = Array.from(new Set([...state.allSavedDates, state.selectedDate]));
    datesToCheck.forEach((d) => {
      const data = d === state.selectedDate ? state.currentDay : loadDayData(d);
      (data.events || []).forEach((ev) => {
        if (!seenIds.has(ev.id)) {
          seenIds.add(ev.id);
          all.push({ ...ev, _hostDate: d });
        }
      });
    });
    all.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    return all;
  }

  function renderNextUp() {
    const bodyEl = document.getElementById("next-up-body");
    const badgeEl = document.getElementById("next-up-countdown");
    const actionsEl = document.getElementById("next-up-actions");
    if (!bodyEl || !badgeEl || !actionsEl) return;

    const nowStr = `${formatLocalDate(new Date())} ${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`;
    const allEvents = collectAllEventsSorted();
    const nextEv = allEvents.find((ev) => `${ev.date} ${ev.time}` >= nowStr);

    if (!nextEv) {
      badgeEl.classList.add("hidden");
      bodyEl.innerHTML = `
        <div class="next-up-title">Clear schedule ahead</div>
        <div class="next-up-meta">No upcoming events</div>
      `;
      actionsEl.innerHTML = `<button type="button" class="btn btn-sm" id="next-up-schedule-btn">Schedule event</button>`;
      return;
    }

    badgeEl.textContent = formatEventCountdown(nextEv);
    badgeEl.classList.remove("hidden");
    const prettyDay = nextEv.date === todayDateString ? "Today" : formatPrettyDate(nextEv.date, { weekday: "short", month: "short", day: "numeric" });
    bodyEl.innerHTML = `
      <div class="next-up-title">${escapeHtml(nextEv.title)}</div>
      <div class="next-up-meta">${escapeHtml(prettyDay)} at ${escapeHtml(nextEv.time)}${nextEv.notes ? ` • ${escapeHtml(nextEv.notes)}` : ""}</div>
    `;
    const gcalUrl = createGoogleCalendarUrl(nextEv);
    actionsEl.innerHTML = `
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <a href="${gcalUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Calendar</a>
        <button type="button" class="btn btn-sm" data-action="goto-plan">View Plan</button>
      </div>
    `;
  }

  function renderTodayReminders() {
    const card = document.getElementById("today-reminders-card");
    const list = document.getElementById("today-reminders-list");
    if (!card || !list) return;

    const activeReminders = state.reminders.filter((r) => !r.completed);
    if (activeReminders.length === 0) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    list.innerHTML = activeReminders.slice(0, 3).map((r) => `
      <div class="reminder-item" data-reminder-id="${escapeHtml(r.id)}">
        <button type="button" class="check-well" role="checkbox" aria-checked="false" aria-label="Complete reminder: ${escapeHtml(r.text)}" data-action="toggle-reminder" data-id="${escapeHtml(r.id)}">
          <svg viewBox="0 0 14 14"><polyline points="2.5 7.5 5.5 10.5 11.5 3.5"/></svg>
        </button>
        <div class="flex-1">
          <div class="reminder-text" style="font-weight:600; font-size:0.9rem;">${escapeHtml(r.text)}</div>
          ${r.dueDate ? `<div class="text-muted" style="font-size:0.75rem;">Due ${escapeHtml(r.dueDate)}${r.dueTime ? ` at ${escapeHtml(r.dueTime)}` : ""}</div>` : ""}
        </div>
      </div>
    `).join("");
  }

  function renderPrioritiesOnToday() {
    const list = document.getElementById("today-priorities-list");
    const toggleAllBtn = document.getElementById("toggle-all-priorities-btn");
    if (!list || !toggleAllBtn) return;

    const all = state.currentDay.priorities;
    if (all.length === 0) {
      toggleAllBtn.classList.add("hidden");
      list.innerHTML = `
        <div class="empty-state" style="padding:12px 0;">
          <p>Pick up to 3 things that matter most today.</p>
          <button type="button" class="btn btn-sm" id="empty-add-priority-btn">Add a priority</button>
        </div>
      `;
      return;
    }

    const visible = state.showAllPriorities ? all : all.slice(0, 3);
    list.innerHTML = visible.map((p) => `
      <div class="priority-row ${p.completed ? "done" : ""}" data-priority-id="${escapeHtml(p.id)}">
        <button type="button" class="check-well" role="checkbox" aria-checked="${p.completed ? "true" : "false"}" aria-label="Mark priority ${escapeHtml(p.text)} as ${p.completed ? "incomplete" : "complete"}" data-action="toggle-priority" data-id="${escapeHtml(p.id)}">
          <svg viewBox="0 0 14 14"><polyline points="2.5 7.5 5.5 10.5 11.5 3.5"/></svg>
        </button>
        <span class="priority-text">${escapeHtml(p.text)}</span>
        <button type="button" class="star-toggle ${p.starred ? "starred" : ""}" aria-label="${p.starred ? "Unstar" : "Star"} priority" aria-pressed="${p.starred ? "true" : "false"}" data-action="star-priority" data-id="${escapeHtml(p.id)}">
          <svg class="icon"><use href="#icon-star"/></svg>
        </button>
        <button type="button" class="mini-icon-btn" aria-label="Delete priority" data-action="delete-priority" data-id="${escapeHtml(p.id)}">
          <svg class="icon"><use href="#icon-trash"/></svg>
        </button>
      </div>
    `).join("");

    if (all.length > 3) {
      toggleAllBtn.classList.remove("hidden");
      toggleAllBtn.textContent = state.showAllPriorities ? "Show top 3" : `Show all ${all.length} priorities`;
    } else {
      toggleAllBtn.classList.add("hidden");
    }
  }

  function updateFilterPillCounts() {
    const allTodos = state.currentDay.todos || [];
    const counts = {
      all: allTodos.length,
      work: allTodos.filter((t) => t.category === "work").length,
      personal: allTodos.filter((t) => t.category === "personal").length,
      urgent: allTodos.filter((t) => t.type === "urgent").length,
      in_progress: allTodos.filter((t) => t.type === "in_progress").length,
      dependent: allTodos.filter((t) => t.type === "dependent").length
    };
    const labels = {
      all: "All",
      work: "💼 Work",
      personal: "🏠 Personal",
      urgent: "🔥 Urgent",
      in_progress: "🔄 In Progress",
      dependent: "⏳ Dependent"
    };
    document.querySelectorAll("#todo-filter-bar [data-filter]").forEach((pill) => {
      const f = pill.getAttribute("data-filter");
      const base = labels[f] || f;
      pill.textContent = counts[f] > 0 ? `${base} (${counts[f]})` : base;
    });
  }

  function renderTodosOnToday() {
    const list = document.getElementById("today-todo-list");
    if (!list) return;

    updateFilterPillCounts();

    const filtered = state.currentDay.todos.filter((t) => {
      if (state.activeTodoFilter === "all") return true;
      if (state.activeTodoFilter === "work" || state.activeTodoFilter === "personal") return t.category === state.activeTodoFilter;
      return t.type === state.activeTodoFilter;
    });

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <p>${state.activeTodoFilter === "all" ? "No tasks for this day yet. Add one above!" : "No tasks match this filter."}</p>
          ${state.activeTodoFilter !== "all" ? `<button type="button" class="btn btn-sm" data-action="reset-filter">Show all tasks</button>` : ""}
        </div>
      `;
      return;
    }

    const repeatLabels = { daily: "🔁 Daily", weekdays: "📅 Weekdays", weekly: "🗓️ Weekly" };

    list.innerHTML = filtered.map((todo) => {
      const subTotal = (todo.subtasks || []).length;
      const subDone = (todo.subtasks || []).filter((s) => s.completed).length;
      const isExpanded = state.expandedTodos.has(todo.id) || subTotal > 0;
      const repeatBadge = todo.repeat && todo.repeat !== "none"
        ? `<span class="badge badge-repeat">${escapeHtml(repeatLabels[todo.repeat] || "🔁 Repeat")}</span>`
        : "";

      const subtasksHtml = (todo.subtasks || []).map((st, idx) => `
        <div class="subtask-row ${st.completed ? "done" : ""}">
          <button type="button" class="check-well" style="width:22px;height:22px;min-width:22px;" role="checkbox" aria-checked="${st.completed ? "true" : "false"}" aria-label="Toggle subtask ${escapeHtml(st.text)}" data-action="toggle-subtask" data-id="${escapeHtml(todo.id)}" data-index="${idx}">
            <svg viewBox="0 0 14 14"><polyline points="2.5 7.5 5.5 10.5 11.5 3.5"/></svg>
          </button>
          <span class="subtask-label">${escapeHtml(st.text)}</span>
          <button type="button" class="mini-icon-btn" aria-label="Delete subtask" data-action="delete-subtask" data-id="${escapeHtml(todo.id)}" data-index="${idx}">
            <svg class="icon"><use href="#icon-x"/></svg>
          </button>
        </div>
      `).join("");

      return `
        <article class="todo-card ${todo.completed ? "completed" : ""}" data-todo-id="${escapeHtml(todo.id)}" data-category="${escapeHtml(todo.category)}" data-type="${escapeHtml(todo.type)}">
          <div class="todo-main-row">
            <button type="button" class="check-well" role="checkbox" aria-checked="${todo.completed ? "true" : "false"}" aria-label="Mark ${escapeHtml(todo.text)} as ${todo.completed ? "incomplete" : "complete"}" data-action="toggle-todo" data-id="${escapeHtml(todo.id)}">
              <svg viewBox="0 0 14 14"><polyline points="2.5 7.5 5.5 10.5 11.5 3.5"/></svg>
            </button>

            <div class="todo-body">
              <div class="todo-title">${escapeHtml(todo.text)}</div>
              <div class="todo-badges">
                <select class="badge badge-${todo.category} badge-select" aria-label="Category for ${escapeHtml(todo.text)}" data-action="change-category" data-id="${escapeHtml(todo.id)}">
                  <option value="work" ${todo.category === "work" ? "selected" : ""}>💼 Work</option>
                  <option value="personal" ${todo.category === "personal" ? "selected" : ""}>🏠 Personal</option>
                </select>
                <select class="badge badge-${todo.type} badge-select" aria-label="Status for ${escapeHtml(todo.text)}" data-action="change-type" data-id="${escapeHtml(todo.id)}">
                  <option value="in_progress" ${todo.type === "in_progress" ? "selected" : ""}>🔄 In Progress</option>
                  <option value="urgent" ${todo.type === "urgent" ? "selected" : ""}>🔥 Urgent</option>
                  <option value="dependent" ${todo.type === "dependent" ? "selected" : ""}>⏳ Dependent</option>
                </select>
                ${repeatBadge}
                ${subTotal > 0 ? `<span class="section-meta">${subDone}/${subTotal} subtasks</span>` : ""}
              </div>
            </div>

            <div class="todo-row-actions">
              <button type="button" class="mini-icon-btn" aria-label="Repeat task to next day" title="Repeat to next day" data-action="repeat-todo" data-id="${escapeHtml(todo.id)}">
                <svg class="icon"><use href="#icon-repeat"/></svg>
              </button>
              <button type="button" class="mini-icon-btn" aria-label="Subtasks" title="Add or view subtasks" data-action="toggle-subtask-panel" data-id="${escapeHtml(todo.id)}">
                <svg class="icon"><use href="#icon-subtask"/></svg>
              </button>
              <button type="button" class="mini-icon-btn" aria-label="Edit task" title="Edit task" data-action="edit-todo" data-id="${escapeHtml(todo.id)}">
                <svg class="icon"><use href="#icon-edit"/></svg>
              </button>
              <button type="button" class="mini-icon-btn" style="color:var(--danger);" aria-label="Delete task" title="Delete task" data-action="delete-todo" data-id="${escapeHtml(todo.id)}">
                <svg class="icon"><use href="#icon-trash"/></svg>
              </button>
            </div>
          </div>

          <div class="subtasks-box ${isExpanded ? "" : "hidden"}" id="subtasks-${escapeHtml(todo.id)}">
            ${subtasksHtml}
            <div class="subtask-add-row">
              <label for="sub-inp-${escapeHtml(todo.id)}" class="sr-only">New subtask</label>
              <input type="text" id="sub-inp-${escapeHtml(todo.id)}" class="input-well flex-1" placeholder="Add subtask…" data-subtask-input="${escapeHtml(todo.id)}">
              <button type="button" class="btn btn-sm" data-action="add-subtask" data-id="${escapeHtml(todo.id)}">Add</button>
            </div>
          </div>
        </article>
      `;
    }).join("");
  }

  function renderToday() {
    const isToday = state.selectedDate === todayDateString;
    const greetingEl = document.getElementById("greeting-title");
    const dateEl = document.getElementById("greeting-date");
    const jumpTodayBtn = document.getElementById("jump-today-btn");
    const nativeDateInput = document.getElementById("native-date-input");
    const contextBanner = document.getElementById("date-context-banner");
    const contextText = document.getElementById("date-context-text");

    if (greetingEl) {
      greetingEl.textContent = isToday ? getGreeting() : formatPrettyDate(state.selectedDate, { weekday: "long" });
    }
    if (dateEl) {
      dateEl.textContent = formatPrettyDate(state.selectedDate, { weekday: "short", month: "long", day: "numeric", year: "numeric" });
    }
    if (jumpTodayBtn) jumpTodayBtn.classList.toggle("hidden", isToday);
    if (nativeDateInput) nativeDateInput.value = state.selectedDate;

    if (contextBanner && contextText) {
      if (state.selectedDate < todayDateString) {
        contextBanner.classList.remove("hidden");
        contextText.textContent = `Viewing past date: ${formatPrettyDate(state.selectedDate)}`;
      } else if (state.selectedDate > todayDateString) {
        contextBanner.classList.remove("hidden");
        contextText.textContent = `Planning ahead: ${formatPrettyDate(state.selectedDate)}`;
      } else {
        contextBanner.classList.add("hidden");
      }
    }

    renderDayStrip();
    renderCarryOverBanner();

    const totalTodos = state.currentDay.todos.length;
    const doneTodos = state.currentDay.todos.filter((t) => t.completed).length;
    const pct = totalTodos === 0 ? 0 : Math.round((doneTodos / totalTodos) * 100);
    animateRing(pct, totalTodos, doneTodos);

    renderNextUp();
    renderTodayReminders();
    renderPrioritiesOnToday();
    renderTodosOnToday();
  }

  /* ========================================================================
     10. Render: Plan (Reminders + Vertical Timeline)
     ======================================================================== */
  function formatGCalDate(dateStr, timeStr) {
    const cleanDate = dateStr.replace(/-/g, "");
    const cleanTime = timeStr.replace(/:/g, "") + "00";
    return `${cleanDate}T${cleanTime}`;
  }

  function createGoogleCalendarUrl(event) {
    try {
      const startIso = formatGCalDate(event.date, event.time);
      const [hours, mins] = event.time.split(":").map(Number);
      const endHour = (hours + 1) % 24;
      const endIso = formatGCalDate(event.date, `${String(endHour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`);
      const params = new URLSearchParams({
        text: event.title,
        dates: `${startIso}/${endIso}`,
        details: event.notes || "Created with Daily Notes"
      });
      return `https://calendar.google.com/calendar/render?action=TEMPLATE&${params.toString()}`;
    } catch (_err) {
      return "https://calendar.google.com";
    }
  }

  function renderPlan() {
    const remList = document.getElementById("plan-reminders-list");
    const timelineEl = document.getElementById("plan-timeline");

    if (remList) {
      if (state.reminders.length === 0) {
        remList.innerHTML = `<div class="empty-state" style="padding:12px 0;"><p>No pinned reminders right now.</p></div>`;
      } else {
        const sortedRem = [...state.reminders].sort((a, b) => Number(a.completed) - Number(b.completed));
        remList.innerHTML = sortedRem.map((r) => `
          <div class="reminder-item ${r.completed ? "done" : ""}" data-reminder-id="${escapeHtml(r.id)}">
            <button type="button" class="check-well" role="checkbox" aria-checked="${r.completed ? "true" : "false"}" aria-label="Toggle reminder ${escapeHtml(r.text)}" data-action="toggle-reminder" data-id="${escapeHtml(r.id)}">
              <svg viewBox="0 0 14 14"><polyline points="2.5 7.5 5.5 10.5 11.5 3.5"/></svg>
            </button>
            <div class="flex-1">
              <div class="reminder-text" style="font-weight:600; font-size:0.94rem;">${escapeHtml(r.text)}</div>
              ${r.dueDate ? `<div class="text-muted" style="font-size:0.78rem;">Due ${escapeHtml(r.dueDate)}${r.dueTime ? ` at ${escapeHtml(r.dueTime)}` : ""}</div>` : ""}
            </div>
            <button type="button" class="mini-icon-btn" aria-label="Edit reminder" data-action="edit-reminder" data-id="${escapeHtml(r.id)}">
              <svg class="icon"><use href="#icon-edit"/></svg>
            </button>
            <button type="button" class="mini-icon-btn" style="color:var(--danger);" aria-label="Delete reminder" data-action="delete-reminder" data-id="${escapeHtml(r.id)}">
              <svg class="icon"><use href="#icon-trash"/></svg>
            </button>
          </div>
        `).join("");
      }
    }

    if (timelineEl) {
      const allEvents = collectAllEventsSorted();
      if (allEvents.length === 0) {
        timelineEl.innerHTML = `
          <div class="empty-state">
            <p>No scheduled events yet.</p>
            <button type="button" class="btn btn-sm" id="empty-add-event-btn">Schedule your first event</button>
          </div>
        `;
        return;
      }

      const nowStr = `${formatLocalDate(new Date())} ${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`;
      const upcoming = allEvents.filter((ev) => `${ev.date} ${ev.time}` >= nowStr);
      const past = allEvents.filter((ev) => `${ev.date} ${ev.time}` < nowStr).reverse();
      const ordered = [...upcoming, ...past];

      // Group sequentially by date preserving upcoming-first order
      const groups = [];
      ordered.forEach((ev) => {
        const last = groups[groups.length - 1];
        const isPastGroup = `${ev.date} ${ev.time}` < nowStr;
        if (!last || last.date !== ev.date || last.isPast !== isPastGroup) {
          groups.push({ date: ev.date, isPast: isPastGroup, items: [ev] });
        } else {
          last.items.push(ev);
        }
      });

      timelineEl.innerHTML = groups.map((g) => {
        const dayLabel = g.date === todayDateString
          ? "Today"
          : (g.date === addDays(todayDateString, 1) ? "Tomorrow" : formatPrettyDate(g.date));
        return `
          <div class="timeline-day-group">
            <div class="timeline-day-label">${escapeHtml(dayLabel)}${g.isPast ? " • Past" : ""}</div>
            <div class="timeline-list">
              ${g.items.map((ev) => {
                const isPast = `${ev.date} ${ev.time}` < nowStr;
                return `
                  <div class="timeline-item ${isPast ? "past" : ""}">
                    <div class="timeline-time">${escapeHtml(ev.time)}</div>
                    <div class="timeline-title">${escapeHtml(ev.title)}</div>
                    ${ev.notes ? `<div class="timeline-notes">${escapeHtml(ev.notes)}</div>` : ""}
                    <div class="timeline-actions">
                      <a href="${createGoogleCalendarUrl(ev)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">
                        <svg class="icon"><use href="#icon-external"/></svg>
                        Google Calendar
                      </a>
                      <button type="button" class="btn btn-sm" data-action="edit-event" data-id="${escapeHtml(ev.id)}" data-host-date="${escapeHtml(ev._hostDate)}">Edit</button>
                      <button type="button" class="btn btn-sm btn-danger" data-action="delete-event" data-id="${escapeHtml(ev.id)}" data-host-date="${escapeHtml(ev._hostDate)}">Delete</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;
      }).join("");
    }
  }

  /* ========================================================================
     11. Render: Notes (Scratchpad + Journal)
     ======================================================================== */
  let notesDebounceTimer = null;

  function updateNotesStats() {
    const textarea = document.getElementById("notes-textarea");
    const statsEl = document.getElementById("notes-stats");
    if (!textarea || !statsEl) return;
    const trimmed = textarea.value.trim();
    const chars = textarea.value.length;
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    statsEl.textContent = `${words} word${words === 1 ? "" : "s"} • ${chars} character${chars === 1 ? "" : "s"}`;
  }

  function renderNotes() {
    const textarea = document.getElementById("notes-textarea");
    const dateLabel = document.getElementById("notes-date-label");
    const statusEl = document.getElementById("notes-save-status");
    if (!textarea) return;

    const seg = document.getElementById("notes-segmented");
    if (seg) seg.setAttribute("data-mode", state.noteMode);

    document.querySelectorAll("[data-note-mode]").forEach((btn) => {
      const active = btn.getAttribute("data-note-mode") === state.noteMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (dateLabel) {
      dateLabel.textContent = state.selectedDate === todayDateString ? "Today" : formatPrettyDate(state.selectedDate);
    }

    const expectedVal = state.noteMode === "scratchpad" ? (state.currentDay.scratchpad || "") : (state.currentDay.journal || "");
    if (document.activeElement !== textarea || textarea.value !== expectedVal) {
      textarea.value = expectedVal;
    }

    textarea.placeholder = state.noteMode === "scratchpad"
      ? "Jot down quick thoughts, links, or phone numbers…"
      : "Write freely without distraction. Reflections stay private on your device…";

    if (statusEl) statusEl.textContent = "Saved";
    updateNotesStats();
  }

  /* ========================================================================
     12. Render: Review (Stats, Streak, Weekly Review, History, Templates)
     ======================================================================== */
  function computeStreakAndStats() {
    let allDone = 0;
    let weekDone = 0;

    const sel = parseLocalDate(todayDateString);
    const dow = sel.getDay();
    const offset = state.settings.weekStart === 1 ? (dow === 0 ? -6 : 1 - dow) : -dow;
    const weekDates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sel);
      d.setDate(sel.getDate() + offset + i);
      weekDates.push(formatLocalDate(d));
    }
    const weekSet = new Set(weekDates);

    let weekPrioritiesDone = 0;
    let weekJournalDays = 0;

    state.allSavedDates.forEach((dt) => {
      const data = dt === state.selectedDate ? state.currentDay : loadDayData(dt);
      const doneCount = (data.todos || []).filter((t) => t.completed).length;
      allDone += doneCount;
      if (weekSet.has(dt)) {
        weekDone += doneCount;
        weekPrioritiesDone += (data.priorities || []).filter((p) => p.completed).length;
        if ((data.journal || "").trim().length > 0) weekJournalDays++;
      }
    });

    // Streak: consecutive days ending today (or yesterday if today has no activity yet)
    const isDayActive = (dt) => {
      const data = dt === state.selectedDate ? state.currentDay : loadDayData(dt);
      return (
        (data.todos || []).some((t) => t.completed) ||
        (data.priorities || []).some((p) => p.completed) ||
        Boolean((data.journal || "").trim())
      );
    };

    let streak = 0;
    let cursor = isDayActive(todayDateString) ? todayDateString : addDays(todayDateString, -1);
    while (state.allSavedDates.includes(cursor) && isDayActive(cursor)) {
      streak++;
      cursor = addDays(cursor, -1);
      if (streak > 3650) break;
    }

    return {
      allDone,
      weekDone,
      weekDates,
      streak,
      weekPrioritiesDone,
      weekJournalDays
    };
  }

  function renderReview() {
    const todayData = state.selectedDate === todayDateString ? state.currentDay : loadDayData(todayDateString);
    const todayDone = (todayData.todos || []).filter((t) => t.completed).length;
    const todayTotal = (todayData.todos || []).length;

    const { allDone, weekDone, weekDates, streak, weekPrioritiesDone, weekJournalDays } = computeStreakAndStats();

    document.getElementById("stat-today").textContent = `${todayDone}/${todayTotal}`;
    document.getElementById("stat-week").textContent = String(weekDone);
    document.getElementById("stat-alltime").textContent = String(allDone);
    document.getElementById("streak-badge").textContent = `${streak} day streak`;

    const weekStripEl = document.getElementById("review-week-strip");
    if (weekStripEl) {
      weekStripEl.innerHTML = weekDates.map((dt) => {
        const data = dt === state.selectedDate ? state.currentDay : loadDayData(dt);
        const total = (data.todos || []).length;
        const done = (data.todos || []).filter((t) => t.completed).length;
        const pct = total === 0 ? ((data.journal || "").trim() ? 35 : 8) : Math.max(12, Math.round((done / total) * 100));
        const d = parseLocalDate(dt);
        return `
          <div class="week-col">
            <div class="week-bar-track" title="${escapeHtml(formatPrettyDate(dt))}: ${done}/${total} tasks">
              <div class="week-bar-fill" style="height:${pct}%;"></div>
            </div>
            <span class="day-chip-name">${d.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)}</span>
          </div>
        `;
      }).join("");
    }

    const weeklyRange = document.getElementById("weekly-review-range");
    const weeklySummary = document.getElementById("weekly-review-summary");
    if (weeklyRange) {
      weeklyRange.textContent = `${formatPrettyDate(weekDates[0], { month: "short", day: "numeric" })} – ${formatPrettyDate(weekDates[6], { month: "short", day: "numeric" })}`;
    }
    if (weeklySummary) {
      weeklySummary.textContent = `Completed ${weekDone} task${weekDone === 1 ? "" : "s"}, checked off ${weekPrioritiesDone} priorit${weekPrioritiesDone === 1 ? "y" : "ies"}, and wrote in your journal on ${weekJournalDays} day${weekJournalDays === 1 ? "" : "s"}.`;
    }

    const historyMeta = document.getElementById("history-count-meta");
    const historyList = document.getElementById("review-history-list");
    const sortedDates = [...state.allSavedDates].sort((a, b) => b.localeCompare(a));
    if (historyMeta) historyMeta.textContent = `${sortedDates.length} day${sortedDates.length === 1 ? "" : "s"}`;

    if (historyList) {
      historyList.innerHTML = sortedDates.map((dt) => {
        const data = dt === state.selectedDate ? state.currentDay : loadDayData(dt);
        const todoCount = (data.todos || []).length;
        const doneCount = (data.todos || []).filter((t) => t.completed).length;
        const priCount = (data.priorities || []).length;
        const hasScratch = Boolean((data.scratchpad || "").trim());
        const hasJournal = Boolean((data.journal || "").trim());
        const tags = [];
        if (dt === todayDateString) tags.push("Today");
        if (todoCount > 0) tags.push(`${doneCount}/${todoCount} tasks`);
        if (priCount > 0) tags.push(`${priCount} priorities`);
        if (hasScratch) tags.push("Scratchpad");
        if (hasJournal) tags.push("Journal");
        if (tags.length === 0) tags.push("Blank");

        return `
          <button type="button" class="history-row ${dt === state.selectedDate ? "current" : ""}" data-action="open-history-date" data-date="${escapeHtml(dt)}">
            <div>
              <div style="font-weight:700; font-size:0.92rem;">${escapeHtml(formatPrettyDate(dt))}</div>
              <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(tags.join(" • "))}</div>
            </div>
            <span class="badge badge-work">Open</span>
          </button>
        `;
      }).join("");
    }
  }

  /* ========================================================================
     13. Sheets: Quick Capture, Task Edit, Event Editor, Reminder Editor,
         Carry-Over Review, Templates, Search, Settings/About, Import
     ======================================================================== */
  function openQuickCaptureSheet(initialIntent = null) {
    let chosenIntent = initialIntent || "task";
    let userLockedIntent = Boolean(initialIntent);

    openSheet({
      title: "Quick Capture",
      html: `
        <div class="intent-chips" role="group" aria-label="Capture type">
          ${["task", "priority", "event", "reminder", "note"].map((k) => `
            <button type="button" class="pill ${chosenIntent === k ? "active" : ""}" data-qc-intent="${k}">
              ${k.charAt(0).toUpperCase() + k.slice(1)}
            </button>
          `).join("")}
        </div>
        <form id="qc-form">
          <label for="qc-input" class="sr-only">Capture text</label>
          <textarea id="qc-input" class="input-well" rows="3" placeholder="e.g. Call Alex tomorrow @5pm #work !urgent" data-autofocus style="min-height:84px; resize:none;"></textarea>
          <div class="parsed-preview" id="qc-preview" aria-live="polite"></div>
          <p class="shorthand-hint">Shorthand: <code>#work</code> <code>#personal</code> <code>!urgent</code> <code>!dependent</code> <code>@5pm</code> <code>tomorrow</code> <code>*</code></p>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:14px;">
            <button type="button" class="btn btn-sm" id="qc-more-btn">Full form…</button>
            <button type="submit" class="btn btn-primary" id="qc-save-btn">Save</button>
          </div>
        </form>
      `,
      onMount(root) {
        const input = root.querySelector("#qc-input");
        const preview = root.querySelector("#qc-preview");
        const intentBtns = root.querySelectorAll("[data-qc-intent]");

        const refreshPreview = () => {
          const parsed = parseShorthand(input.value, userLockedIntent ? chosenIntent : null);
          if (!userLockedIntent) {
            chosenIntent = parsed.intent;
            intentBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-qc-intent") === chosenIntent));
          }
          const chips = [`<span class="badge badge-work">Save as: ${escapeHtml(chosenIntent)}</span>`];
          parsed.tokens.forEach((tok) => {
            chips.push(`<span class="badge badge-${tok.kind}">${escapeHtml(tok.label)}</span>`);
          });
          preview.innerHTML = input.value.trim() ? chips.join("") : "";
        };

        intentBtns.forEach((btn) => {
          btn.addEventListener("click", () => {
            chosenIntent = btn.getAttribute("data-qc-intent");
            userLockedIntent = true;
            intentBtns.forEach((b) => b.classList.toggle("active", b === btn));
            refreshPreview();
            input.focus();
          });
        });

        input.addEventListener("input", refreshPreview);

        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            root.querySelector("#qc-form").requestSubmit();
          }
        });

        root.querySelector("#qc-more-btn").addEventListener("click", () => {
          const parsed = parseShorthand(input.value, userLockedIntent ? chosenIntent : null);
          closeSheet();
          if (chosenIntent === "event") {
            openEventSheet({ title: parsed.text, date: parsed.date, time: parsed.time || nextRoundedHourTime(), notes: "" });
          } else if (chosenIntent === "reminder") {
            openReminderSheet({ text: parsed.text, dueDate: parsed.date, dueTime: parsed.time || "" });
          } else {
            openQuickCaptureSheet(chosenIntent);
          }
        });

        root.querySelector("#qc-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const raw = input.value.trim();
          if (!raw) return;
          const parsed = parseShorthand(raw, userLockedIntent ? chosenIntent : null);
          const intent = userLockedIntent ? chosenIntent : parsed.intent;
          const targetDate = parsed.date;

          if (intent === "task") {
            const newTodo = normalizeTodo({
              id: uid("todo"),
              text: parsed.text,
              category: parsed.category,
              type: parsed.type,
              completed: false,
              createdAt: Date.now(),
              subtasks: []
            });
            if (targetDate === state.selectedDate) {
              state.currentDay.todos.unshift(newTodo);
              saveState();
              renderToday();
            } else {
              const d = loadDayData(targetDate);
              d.todos.unshift(newTodo);
              saveDayData(targetDate, d);
            }
            showToast(`Task added to ${targetDate === todayDateString ? "Today" : targetDate}`);
          } else if (intent === "priority") {
            const newPri = normalizePriority({ id: uid("pri"), text: parsed.text, completed: false, starred: true });
            if (targetDate === state.selectedDate) {
              state.currentDay.priorities.push(newPri);
              saveState();
              renderToday();
            } else {
              const d = loadDayData(targetDate);
              d.priorities.push(newPri);
              saveDayData(targetDate, d);
            }
            showToast("Priority added");
          } else if (intent === "event") {
            const newEv = normalizeEvent({
              id: uid("evt"),
              title: parsed.text,
              date: targetDate,
              time: parsed.time || nextRoundedHourTime(),
              notes: ""
            });
            if (targetDate === state.selectedDate) {
              state.currentDay.events.push(newEv);
              saveState();
            } else {
              const d = loadDayData(targetDate);
              d.events.push(newEv);
              saveDayData(targetDate, d);
            }
            if (state.activeView === "today") renderToday();
            if (state.activeView === "plan") renderPlan();
            showToast("Event scheduled");
          } else if (intent === "reminder") {
            const newRem = normalizeReminder({
              id: uid("rem"),
              text: parsed.text,
              completed: false,
              createdAt: Date.now(),
              dueDate: parsed.tokens.some((t) => t.label.includes("Tomorrow") || t.label === "Today") ? targetDate : null,
              dueTime: parsed.time
            });
            state.reminders.unshift(newRem);
            saveReminders();
            if (state.activeView === "today") renderToday();
            if (state.activeView === "plan") renderPlan();
            showToast("Reminder pinned");
          } else if (intent === "note") {
            const dayObj = targetDate === state.selectedDate ? state.currentDay : loadDayData(targetDate);
            dayObj.scratchpad = dayObj.scratchpad ? `${dayObj.scratchpad}\n${parsed.text}` : parsed.text;
            saveDayData(targetDate, dayObj);
            if (state.activeView === "notes") renderNotes();
            showToast("Added to Scratchpad");
          }

          triggerHaptic("LIGHT");
          closeSheet();
        });
      }
    });
  }

  function openTaskEditSheet(todoId) {
    const todo = state.currentDay.todos.find((t) => t.id === todoId);
    if (!todo) return;

    openSheet({
      title: "Edit Task",
      html: `
        <form id="edit-todo-form" class="stack-3">
          <div>
            <label for="et-text" class="field-label">Task</label>
            <input type="text" id="et-text" class="input-well" value="${escapeHtml(todo.text)}" required data-autofocus>
          </div>
          <div class="grid-3">
            <div>
              <label for="et-cat" class="field-label">Category</label>
              <select id="et-cat" class="select-well">
                <option value="work" ${todo.category === "work" ? "selected" : ""}>💼 Work</option>
                <option value="personal" ${todo.category === "personal" ? "selected" : ""}>🏠 Personal</option>
              </select>
            </div>
            <div>
              <label for="et-type" class="field-label">Status</label>
              <select id="et-type" class="select-well">
                <option value="in_progress" ${todo.type === "in_progress" ? "selected" : ""}>🔄 In Progress</option>
                <option value="urgent" ${todo.type === "urgent" ? "selected" : ""}>🔥 Urgent</option>
                <option value="dependent" ${todo.type === "dependent" ? "selected" : ""}>⏳ Dependent</option>
              </select>
            </div>
            <div>
              <label for="et-repeat" class="field-label">Repeat</label>
              <select id="et-repeat" class="select-well">
                <option value="none" ${(todo.repeat || "none") === "none" ? "selected" : ""}>Once</option>
                <option value="daily" ${todo.repeat === "daily" ? "selected" : ""}>🔁 Daily</option>
                <option value="weekdays" ${todo.repeat === "weekdays" ? "selected" : ""}>📅 Weekdays</option>
                <option value="weekly" ${todo.repeat === "weekly" ? "selected" : ""}>🗓️ Weekly</option>
              </select>
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:6px;">
            <button type="button" class="btn" id="et-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save</button>
          </div>
        </form>
      `,
      onMount(root) {
        root.querySelector("#et-cancel").addEventListener("click", closeSheet);
        root.querySelector("#edit-todo-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const nextText = root.querySelector("#et-text").value.trim();
          if (!nextText) return;
          todo.text = nextText;
          todo.title = nextText;
          todo.category = root.querySelector("#et-cat").value;
          todo.type = root.querySelector("#et-type").value;
          const nextRepeat = root.querySelector("#et-repeat").value;
          if (nextRepeat === "none") {
            disableRepeatRuleForTodo(todo);
          } else {
            todo.repeat = nextRepeat;
            registerRepeatRuleForTodo(todo, state.selectedDate);
          }
          saveState();
          renderToday();
          closeSheet();
          showToast("Task updated");
        });
      }
    });
  }

  function openEventSheet(existing = null, hostDate = null) {
    const isEdit = Boolean(existing && existing.id);
    const defaultDate = existing?.date || state.selectedDate;
    const defaultTime = existing?.time || nextRoundedHourTime();

    openSheet({
      title: isEdit ? "Edit Event" : "Schedule Event",
      html: `
        <form id="event-sheet-form" class="stack-3">
          <div>
            <label for="es-title" class="field-label">Event title</label>
            <input type="text" id="es-title" class="input-well" placeholder="Meeting or appointment…" value="${escapeHtml(existing?.title || "")}" required data-autofocus>
          </div>
          <div class="grid-2">
            <div>
              <label for="es-date" class="field-label">Date</label>
              <input type="date" id="es-date" class="input-well" value="${escapeHtml(defaultDate)}" required>
            </div>
            <div>
              <label for="es-time" class="field-label">Start time</label>
              <input type="time" id="es-time" class="input-well" value="${escapeHtml(defaultTime)}" required>
            </div>
          </div>
          <div>
            <label for="es-notes" class="field-label">Notes or location</label>
            <input type="text" id="es-notes" class="input-well" placeholder="Optional details…" value="${escapeHtml(existing?.notes || "")}">
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:6px;">
            <button type="button" class="btn" id="es-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">${isEdit ? "Update" : "Schedule"}</button>
          </div>
        </form>
      `,
      onMount(root) {
        root.querySelector("#es-cancel").addEventListener("click", closeSheet);
        root.querySelector("#event-sheet-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const title = root.querySelector("#es-title").value.trim();
          const date = root.querySelector("#es-date").value || state.selectedDate;
          const time = root.querySelector("#es-time").value || "09:00";
          const notes = root.querySelector("#es-notes").value.trim();
          if (!title) return;

          if (isEdit) {
            const originDate = hostDate || existing.date;
            if (originDate === state.selectedDate) {
              state.currentDay.events = state.currentDay.events.filter((ev) => ev.id !== existing.id);
              saveState();
            } else {
              const od = loadDayData(originDate);
              od.events = od.events.filter((ev) => ev.id !== existing.id);
              saveDayData(originDate, od);
            }
          }

          const evObj = normalizeEvent({ id: existing?.id || uid("evt"), title, date, time, notes });
          if (date === state.selectedDate) {
            state.currentDay.events.push(evObj);
            saveState();
          } else {
            const td = loadDayData(date);
            td.events.push(evObj);
            saveDayData(date, td);
          }

          triggerHaptic("LIGHT");
          closeSheet();
          if (state.activeView === "today") renderToday();
          if (state.activeView === "plan") renderPlan();
          showToast(isEdit ? "Event updated" : "Event scheduled");
        });
      }
    });
  }

  function openReminderSheet(existing = null) {
    const isEdit = Boolean(existing && existing.id);
    const hasNativeNotif = Boolean(getLocalNotificationsPlugin());

    openSheet({
      title: isEdit ? "Edit Reminder" : "New Reminder",
      html: `
        <form id="rem-sheet-form" class="stack-3">
          <div>
            <label for="rs-text" class="field-label">Reminder</label>
            <input type="text" id="rs-text" class="input-well" value="${escapeHtml(existing?.text || "")}" required data-autofocus>
          </div>
          <div class="grid-2">
            <div>
              <label for="rs-date" class="field-label">Due date (optional)</label>
              <input type="date" id="rs-date" class="input-well" value="${escapeHtml(existing?.dueDate || "")}">
            </div>
            <div>
              <label for="rs-time" class="field-label">Time (optional)</label>
              <input type="time" id="rs-time" class="input-well" value="${escapeHtml(existing?.dueTime || "")}">
            </div>
          </div>
          <p class="text-muted text-sm">
            ${hasNativeNotif
              ? "Device notifications can alert you if a future due date & time are set."
              : "In-app reminders stay pinned on Today & Plan (device notifications require the native Android app)."}
          </p>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn" id="rs-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save</button>
          </div>
        </form>
      `,
      onMount(root) {
        root.querySelector("#rs-cancel").addEventListener("click", closeSheet);
        root.querySelector("#rem-sheet-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const text = root.querySelector("#rs-text").value.trim();
          const dueDate = root.querySelector("#rs-date").value || null;
          const dueTime = root.querySelector("#rs-time").value || null;
          if (!text) return;

          let target;
          if (isEdit) {
            target = state.reminders.find((r) => r.id === existing.id);
            if (target) {
              target.text = text;
              target.dueDate = dueDate;
              target.dueTime = dueTime;
            }
          } else {
            target = normalizeReminder({ id: uid("rem"), text, completed: false, createdAt: Date.now(), dueDate, dueTime });
            state.reminders.unshift(target);
          }

          saveReminders();
          if (target && dueDate && hasNativeNotif) {
            const res = await requestAndScheduleReminderNotification(target);
            if (!res.scheduled && res.reason === "denied") {
              showToast("Saved in-app (notification permission denied)");
            }
          }

          closeSheet();
          if (state.activeView === "today") renderToday();
          if (state.activeView === "plan") renderPlan();
          showToast(isEdit ? "Reminder updated" : "Reminder pinned");
        });
      }
    });
  }

  function openCarryOverReviewSheet() {
    const yesterdayStr = addDays(todayDateString, -1);
    const yData = loadDayData(yesterdayStr);
    const unfinished = (yData.todos || []).filter((t) => !t.completed);
    if (unfinished.length === 0) return;

    openSheet({
      title: "Review Yesterday's Tasks",
      html: `
        <p class="text-sm text-muted mb-3">Select the tasks you want to bring into Today:</p>
        <form id="co-form" class="stack-2">
          ${unfinished.map((t) => `
            <label class="priority-row" style="cursor:pointer;">
              <input type="checkbox" name="co-item" value="${escapeHtml(t.id)}" checked style="width:20px;height:20px;accent-color:var(--accent);">
              <span class="flex-1" style="font-weight:600;">${escapeHtml(t.text)}</span>
              <span class="badge badge-${t.category}">${escapeHtml(t.category)}</span>
            </label>
          `).join("")}
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
            <button type="button" class="btn" id="co-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Move selected</button>
          </div>
        </form>
      `,
      onMount(root) {
        root.querySelector("#co-cancel").addEventListener("click", closeSheet);
        root.querySelector("#co-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const checkedIds = new Set(Array.from(root.querySelectorAll('input[name="co-item"]:checked')).map((el) => el.value));
          if (checkedIds.size === 0) {
            closeSheet();
            return;
          }
          moveTasksFromYesterday(Array.from(checkedIds));
          closeSheet();
        });
      }
    });
  }

  function moveTasksFromYesterday(idsToMove = null) {
    const yesterdayStr = addDays(todayDateString, -1);
    const prevYesterday = JSON.stringify(loadDayData(yesterdayStr));
    const prevToday = JSON.stringify(state.currentDay);

    const yData = loadDayData(yesterdayStr);
    const toMove = (yData.todos || []).filter((t) => !t.completed && (!idsToMove || idsToMove.includes(t.id)));
    if (toMove.length === 0) return;

    const moveSet = new Set(toMove.map((t) => t.id));
    yData.todos = yData.todos.filter((t) => !moveSet.has(t.id));
    saveDayData(yesterdayStr, yData);

    const cloned = toMove.map((t) => ({ ...t, id: uid("todo"), createdAt: Date.now() }));
    state.currentDay.todos = [...cloned, ...state.currentDay.todos];
    saveState();
    renderToday();

    showToast(`Moved ${cloned.length} task${cloned.length === 1 ? "" : "s"} to today`, () => {
      saveDayData(yesterdayStr, JSON.parse(prevYesterday));
      state.currentDay = normalizeDayData(JSON.parse(prevToday));
      saveState();
      renderToday();
    });
  }

  function openSearchSheet() {
    openSheet({
      title: "Search",
      modalCenter: true,
      html: `
        <div>
          <label for="global-search-input" class="sr-only">Search tasks, notes, events, and reminders</label>
          <input type="search" id="global-search-input" class="input-well" placeholder="Search tasks, notes, journal, events, reminders…" data-autofocus>
          <div id="search-results" class="mt-3"></div>
        </div>
      `,
      onMount(root) {
        const input = root.querySelector("#global-search-input");
        const resultsEl = root.querySelector("#search-results");

        const runSearch = () => {
          const q = input.value.trim().toLowerCase();
          if (!q) {
            resultsEl.innerHTML = `<p class="text-sm text-muted">Type a keyword to search across all saved dates.</p>`;
            return;
          }

          const groups = { Tasks: [], Priorities: [], Events: [], Reminders: [], Notes: [] };

          state.reminders.forEach((r) => {
            if (r.text.toLowerCase().includes(q)) {
              groups.Reminders.push({ title: r.text, meta: r.completed ? "Completed" : "Active reminder", view: "plan", date: state.selectedDate });
            }
          });

          state.allSavedDates.forEach((dt) => {
            const data = dt === state.selectedDate ? state.currentDay : loadDayData(dt);
            const pretty = dt === todayDateString ? "Today" : formatPrettyDate(dt);

            (data.todos || []).forEach((t) => {
              const subMatch = (t.subtasks || []).some((s) => s.text.toLowerCase().includes(q));
              if (t.text.toLowerCase().includes(q) || subMatch) {
                groups.Tasks.push({ title: t.text, meta: `${pretty} • ${t.category}`, view: "today", date: dt });
              }
            });
            (data.priorities || []).forEach((p) => {
              if (p.text.toLowerCase().includes(q)) {
                groups.Priorities.push({ title: p.text, meta: `${pretty} • Priority`, view: "today", date: dt });
              }
            });
            (data.events || []).forEach((ev) => {
              if (ev.title.toLowerCase().includes(q) || (ev.notes || "").toLowerCase().includes(q)) {
                groups.Events.push({ title: ev.title, meta: `${ev.date} at ${ev.time}`, view: "plan", date: ev.date });
              }
            });
            if ((data.scratchpad || "").toLowerCase().includes(q)) {
              groups.Notes.push({ title: "Scratchpad match", meta: `${pretty} • ${(data.scratchpad || "").slice(0, 60)}…`, view: "notes", noteMode: "scratchpad", date: dt });
            }
            if ((data.journal || "").toLowerCase().includes(q)) {
              groups.Notes.push({ title: "Journal match", meta: `${pretty} • ${(data.journal || "").slice(0, 60)}…`, view: "notes", noteMode: "journal", date: dt });
            }
          });

          const totalMatches = Object.values(groups).reduce((acc, arr) => acc + arr.length, 0);
          if (totalMatches === 0) {
            resultsEl.innerHTML = `<p class="text-sm text-muted">No matches found for "${escapeHtml(q)}".</p>`;
            return;
          }

          resultsEl.innerHTML = Object.entries(groups)
            .filter(([, arr]) => arr.length > 0)
            .map(([label, arr]) => `
              <div class="search-group-title">${escapeHtml(label)} (${arr.length})</div>
              ${arr.slice(0, 15).map((hit, idx) => `
                <button type="button" class="search-result-btn" data-sr-view="${escapeHtml(hit.view)}" data-sr-date="${escapeHtml(hit.date)}" data-sr-mode="${escapeHtml(hit.noteMode || "")}" data-sr-idx="${idx}">
                  <span style="font-weight:600; font-size:0.9rem;">${escapeHtml(hit.title)}</span>
                  <span class="text-muted" style="font-size:0.76rem;">${escapeHtml(hit.meta)}</span>
                </button>
              `).join("")}
            `).join("");
        };

        input.addEventListener("input", runSearch);
        resultsEl.addEventListener("click", (e) => {
          const btn = e.target.closest(".search-result-btn");
          if (!btn) return;
          const dt = btn.getAttribute("data-sr-date");
          const vw = btn.getAttribute("data-sr-view");
          const mode = btn.getAttribute("data-sr-mode");
          closeSheet();
          if (mode) state.noteMode = mode;
          if (dt && dt !== state.selectedDate) switchDate(dt);
          navigate(vw);
        });
        runSearch();
      }
    });
  }

  function openTemplatesSheet() {
    openSheet({
      title: "Task Templates",
      html: `
        <div class="stack-2 mb-3" id="tpl-list">
          ${state.templates.map((tpl) => `
            <div class="nm-card" style="margin-bottom:8px; padding:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <div>
                  <div style="font-weight:700;">${escapeHtml(tpl.name)}</div>
                  <div class="text-muted text-sm">${tpl.items.length} tasks</div>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" data-apply-tpl="${escapeHtml(tpl.id)}">Add to day</button>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
        <form id="new-tpl-form" class="nm-card-inset stack-2">
          <div style="font-weight:700; font-size:0.86rem;">Save current tasks as a template</div>
          <input type="text" id="tpl-name-input" class="input-well" placeholder="Template name (e.g. Deep Work Day)" required>
          <button type="submit" class="btn btn-sm">Save Today's Tasks as Template</button>
        </form>
      `,
      onMount(root) {
        root.querySelector("#tpl-list").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-apply-tpl]");
          if (!btn) return;
          const tpl = state.templates.find((t) => t.id === btn.getAttribute("data-apply-tpl"));
          if (!tpl) return;
          const added = tpl.items.map((item) => normalizeTodo({
            id: uid("todo"),
            text: item.text,
            category: item.category,
            type: item.type,
            completed: false,
            subtasks: []
          })).filter(Boolean);
          state.currentDay.todos = [...added, ...state.currentDay.todos];
          saveState();
          renderToday();
          closeSheet();
          showToast(`Added ${added.length} tasks from "${tpl.name}"`);
        });

        root.querySelector("#new-tpl-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const name = root.querySelector("#tpl-name-input").value.trim();
          if (!name) return;
          if (state.currentDay.todos.length === 0) {
            showToast("Add some tasks first to save a template");
            return;
          }
          state.templates.push({
            id: uid("tpl"),
            name,
            items: state.currentDay.todos.map((t) => ({ text: t.text, category: t.category, type: t.type }))
          });
          setStorage("templates", state.templates);
          closeSheet();
          showToast(`Saved template "${name}"`);
        });
      }
    });
  }

  function openSettingsSheet() {
    const hasNativeNotif = Boolean(getLocalNotificationsPlugin());
    openSheet({
      title: "Settings & About",
      modalCenter: true,
      html: `
        <div class="stack-2">
          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Appearance</div>
              <div class="text-muted text-sm">Follow system or pick a theme</div>
            </div>
            <select id="set-theme" class="select-well" style="width:auto; min-width:120px;">
              <option value="system" ${state.settings.theme === "system" ? "selected" : ""}>System</option>
              <option value="light" ${state.settings.theme === "light" ? "selected" : ""}>Light</option>
              <option value="dark" ${state.settings.theme === "dark" ? "selected" : ""}>Dark</option>
            </select>
          </div>

          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Week Starts On</div>
              <div class="text-muted text-sm">Used in day strip &amp; review</div>
            </div>
            <select id="set-weekstart" class="select-well" style="width:auto; min-width:120px;">
              <option value="1" ${state.settings.weekStart === 1 ? "selected" : ""}>Monday</option>
              <option value="0" ${state.settings.weekStart === 0 ? "selected" : ""}>Sunday</option>
            </select>
          </div>

          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Reduced Motion</div>
              <div class="text-muted text-sm">Minimize animations</div>
            </div>
            <select id="set-motion" class="select-well" style="width:auto; min-width:120px;">
              <option value="system" ${state.settings.reducedMotion === "system" ? "selected" : ""}>System</option>
              <option value="reduce" ${state.settings.reducedMotion === "reduce" ? "selected" : ""}>Always Reduce</option>
            </select>
          </div>

          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Haptic Feedback</div>
              <div class="text-muted text-sm">Tactile tap on supported devices</div>
            </div>
            <button type="button" class="btn btn-sm" id="set-haptics-btn" aria-pressed="${state.settings.haptics ? "true" : "false"}">
              ${state.settings.haptics ? "On" : "Off"}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Notifications</div>
              <div class="text-muted text-sm">${hasNativeNotif ? "Capacitor Local Notifications available" : "Web mode: in-app reminders active"}</div>
            </div>
            <button type="button" class="btn btn-sm" id="set-notif-btn" ${hasNativeNotif ? "" : "disabled"}>
              ${hasNativeNotif ? "Enable" : "Unavailable"}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <div style="font-weight:600;">Data Backup</div>
              <div class="text-muted text-sm">Export or restore JSON locally</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-sm" id="set-export-btn">Export</button>
              <button type="button" class="btn btn-sm" id="set-import-btn">Import</button>
            </div>
          </div>

          <div class="nm-card-inset mt-2" style="display:flex; align-items:center; gap:12px;">
            <svg style="width:36px; height:36px; flex-shrink:0;"><use href="#logo-daymark"/></svg>
            <div>
              <div style="font-weight:700;">Daily Notes <span class="text-muted" style="font-weight:500;">v2.0</span></div>
              <div class="text-muted text-sm">A calmer way to plan your day. 100% offline &amp; private on your device.${isUsingMemoryFallback ? " (Memory-only storage active)" : ""}</div>
            </div>
          </div>
        </div>
      `,
      onMount(root) {
        root.querySelector("#set-theme").addEventListener("change", (e) => {
          state.settings.theme = e.target.value;
          saveSettings();
          applyThemeAndMotion();
        });
        root.querySelector("#set-weekstart").addEventListener("change", (e) => {
          state.settings.weekStart = Number(e.target.value) === 0 ? 0 : 1;
          saveSettings();
          renderToday();
          if (state.activeView === "review") renderReview();
        });
        root.querySelector("#set-motion").addEventListener("change", (e) => {
          state.settings.reducedMotion = e.target.value;
          saveSettings();
          applyThemeAndMotion();
        });
        const hapticsBtn = root.querySelector("#set-haptics-btn");
        hapticsBtn.addEventListener("click", () => {
          state.settings.haptics = !state.settings.haptics;
          hapticsBtn.textContent = state.settings.haptics ? "On" : "Off";
          hapticsBtn.setAttribute("aria-pressed", state.settings.haptics ? "true" : "false");
          saveSettings();
        });
        root.querySelector("#set-notif-btn").addEventListener("click", async () => {
          const ln = getLocalNotificationsPlugin();
          if (!ln) return;
          try {
            const res = await ln.requestPermissions();
            showToast(res.display === "granted" ? "Notifications enabled" : "Notification permission denied");
          } catch (_err) {
            showToast("Unable to request notification permission");
          }
        });
        root.querySelector("#set-export-btn").addEventListener("click", () => exportBackupJson());
        root.querySelector("#set-import-btn").addEventListener("click", () => {
          closeSheet();
          document.getElementById("import-file-input")?.click();
        });
      }
    });
  }

  /* ========================================================================
     14. Export & Validated Import (Merge or Replace with Pre-Backup)
     ======================================================================== */
  function buildBackupPayload() {
    flushNotesImmediately();
    const days = {};
    state.allSavedDates.forEach((d) => {
      days[d] = d === state.selectedDate ? state.currentDay : loadDayData(d);
    });
    return {
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      app: "Daily Notes",
      data: {
        schemaVersion: SCHEMA_VERSION,
        settings: state.settings,
        reminders: state.reminders,
        templates: state.templates,
        repeatRules: state.repeatRules,
        allDates: state.allSavedDates,
        days
      }
    };
  }

  function exportBackupJson(prefix = "daily-notes-backup") {
    try {
      const payload = buildBackupPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${prefix}-${formatLocalDate(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Backup downloaded");
    } catch (_err) {
      showToast("Export not supported in this context");
    }
  }

  function parseAndValidateBackup(rawJson) {
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_err) {
      return { valid: false, error: "Invalid JSON syntax." };
    }
    if (!parsed || typeof parsed !== "object") {
      return { valid: false, error: "Backup file must be a JSON object." };
    }

    // Support both v2 { version, app, data: { days, reminders, allDates } } and legacy v1 { days, reminders, allDates }
    const container = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
    if (!container.days || typeof container.days !== "object" || Array.isArray(container.days)) {
      return { valid: false, error: "Backup is missing valid 'days' data." };
    }

    const cleanDays = {};
    Object.entries(container.days).forEach(([dt, dayVal]) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && dayVal && typeof dayVal === "object") {
        cleanDays[dt] = normalizeDayData(dayVal);
      }
    });

    const cleanReminders = Array.isArray(container.reminders)
      ? container.reminders.map(normalizeReminder).filter(Boolean)
      : [];

    const cleanSettings = container.settings && typeof container.settings === "object" ? container.settings : null;
    const cleanTemplates = Array.isArray(container.templates) ? container.templates : null;
    const cleanRepeatRules = Array.isArray(container.repeatRules) ? container.repeatRules : null;

    return {
      valid: true,
      days: cleanDays,
      reminders: cleanReminders,
      settings: cleanSettings,
      templates: cleanTemplates,
      repeatRules: cleanRepeatRules
    };
  }

  function openImportChoiceSheet(validated) {
    const dayCount = Object.keys(validated.days).length;
    const remCount = validated.reminders.length;

    openSheet({
      title: "Import Backup",
      modalCenter: true,
      html: `
        <p class="text-sm mb-3">Found <strong>${dayCount}</strong> day${dayCount === 1 ? "" : "s"} and <strong>${remCount}</strong> reminder${remCount === 1 ? "" : "s"}.</p>
        <p class="text-sm text-muted mb-3">Choose how to restore. Replacing downloads a safety backup of your current data first.</p>
        <div class="stack-2">
          <button type="button" class="btn btn-primary" id="imp-merge-btn" data-autofocus>Merge with existing data</button>
          <button type="button" class="btn btn-danger" id="imp-replace-btn">Replace all data (auto-backs up first)</button>
          <button type="button" class="btn" id="imp-cancel-btn">Cancel</button>
        </div>
      `,
      onMount(root) {
        root.querySelector("#imp-cancel-btn").addEventListener("click", closeSheet);
        root.querySelector("#imp-merge-btn").addEventListener("click", () => {
          Object.entries(validated.days).forEach(([dt, incoming]) => {
            const existing = loadDayData(dt);
            const mergeByKey = (a, b, keyFn) => {
              const seen = new Set(a.map(keyFn));
              return [...a, ...b.filter((item) => !seen.has(keyFn(item)))];
            };
            const merged = {
              todos: mergeByKey(existing.todos, incoming.todos, (t) => `${t.id}|${t.text}`),
              priorities: mergeByKey(existing.priorities, incoming.priorities, (p) => p.text),
              events: mergeByKey(existing.events, incoming.events, (ev) => `${ev.date}|${ev.time}|${ev.title}`),
              scratchpad: existing.scratchpad && incoming.scratchpad && existing.scratchpad !== incoming.scratchpad
                ? `${existing.scratchpad}\n\n${incoming.scratchpad}`
                : (existing.scratchpad || incoming.scratchpad),
              journal: existing.journal && incoming.journal && existing.journal !== incoming.journal
                ? `${existing.journal}\n\n${incoming.journal}`
                : (existing.journal || incoming.journal)
            };
            saveDayData(dt, merged);
          });

          const existingRemKeys = new Set(state.reminders.map((r) => r.text));
          state.reminders = [...state.reminders, ...validated.reminders.filter((r) => !existingRemKeys.has(r.text))];
          saveReminders();

          state.currentDay = loadDayData(state.selectedDate);
          closeSheet();
          renderToday();
          renderPlan();
          renderNotes();
          renderReview();
          showToast("Backup merged cleanly");
        });

        root.querySelector("#imp-replace-btn").addEventListener("click", () => {
          // Download automatic backup before replacing
          exportBackupJson("daily-notes-pre-replace-backup");

          state.allSavedDates.forEach((dt) => safeStorage.removeItem(STORAGE_PREFIX + "date_" + dt));
          state.allSavedDates = Object.keys(validated.days);
          if (!state.allSavedDates.includes(todayDateString)) {
            state.allSavedDates.push(todayDateString);
          }
          state.allSavedDates.sort((a, b) => b.localeCompare(a));
          setStorage("all_dates_index", state.allSavedDates);

          Object.entries(validated.days).forEach(([dt, dayObj]) => {
            setStorage("date_" + dt, dayObj);
          });

          state.reminders = validated.reminders;
          saveReminders();

          if (validated.settings) {
            state.settings = { ...state.settings, ...validated.settings };
            saveSettings();
            applyThemeAndMotion();
          }
          if (validated.templates) {
            state.templates = validated.templates;
            setStorage("templates", state.templates);
          }
          if (validated.repeatRules) {
            state.repeatRules = validated.repeatRules;
            saveRepeatRules();
          }

          state.currentDay = loadDayData(state.selectedDate);
          closeSheet();
          renderToday();
          renderPlan();
          renderNotes();
          renderReview();
          showToast("Data replaced from backup");
        });
      }
    });
  }

  /* ========================================================================
     15. Event Wiring & Delegation
     ======================================================================== */
  function bindEvents() {
    // Bottom Tabs
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        triggerHaptic("LIGHT");
        navigate(tab.getAttribute("data-view"));
      });
    });

    // Header Actions
    document.getElementById("open-search-btn")?.addEventListener("click", openSearchSheet);
    document.getElementById("open-settings-btn")?.addEventListener("click", openSettingsSheet);
    document.getElementById("quick-theme-btn")?.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      state.settings.theme = current === "dark" ? "light" : "dark";
      saveSettings();
      applyThemeAndMotion();
      triggerHaptic("LIGHT");
      showToast(`Switched to ${state.settings.theme} theme`);
    });

    // FAB
    document.getElementById("fab-capture")?.addEventListener("click", () => {
      triggerHaptic("LIGHT");
      openQuickCaptureSheet();
    });

    // Date navigation controls
    document.getElementById("prev-day-btn")?.addEventListener("click", () => switchDate(addDays(state.selectedDate, -1)));
    document.getElementById("next-day-btn")?.addEventListener("click", () => switchDate(addDays(state.selectedDate, 1)));
    document.getElementById("jump-today-btn")?.addEventListener("click", () => switchDate(todayDateString));
    document.getElementById("banner-today-btn")?.addEventListener("click", () => switchDate(todayDateString));
    document.getElementById("native-date-input")?.addEventListener("change", (e) => {
      if (e.target.value) switchDate(e.target.value);
    });

    document.getElementById("day-strip")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-date]");
      if (chip) switchDate(chip.getAttribute("data-date"));
    });

    // Horizontal swipe on hero card / day strip
    const heroCard = document.getElementById("today-hero-card");
    if (heroCard) {
      let touchStartX = null;
      let touchStartY = null;
      heroCard.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });
      heroCard.addEventListener("touchend", (e) => {
        if (touchStartX === null || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          switchDate(addDays(state.selectedDate, dx < 0 ? 1 : -1));
        }
      }, { passive: true });
    }

    // Carry-over banner actions
    document.getElementById("carryover-move-btn")?.addEventListener("click", () => moveTasksFromYesterday());
    document.getElementById("carryover-review-btn")?.addEventListener("click", openCarryOverReviewSheet);
    document.getElementById("carryover-dismiss-btn")?.addEventListener("click", () => {
      setStorage("carryover_dismissed_" + todayDateString, true);
      renderCarryOverBanner();
    });

    // Today Quick Add Form (preserves explicit Category, Status, Repeat selectors + shorthand support)
    document.getElementById("today-quick-add-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("today-quick-add-input");
      if (!input || !input.value.trim()) return;
      const rawVal = input.value.trim();
      const parsed = parseShorthand(rawVal, "task");

      const catSelect = document.getElementById("today-task-category");
      const typeSelect = document.getElementById("today-task-type");
      const repeatSelect = document.getElementById("today-task-repeat");

      const hasExplicitCatTag = /#(work|personal)\b/i.test(rawVal);
      const hasExplicitTypeTag = /!(urgent|dependent|dep|progress|in_progress)\b/i.test(rawVal);

      const category = hasExplicitCatTag ? parsed.category : (catSelect ? catSelect.value : parsed.category);
      const type = hasExplicitTypeTag ? parsed.type : (typeSelect ? typeSelect.value : parsed.type);
      const repeat = repeatSelect ? repeatSelect.value : "none";

      const newTodo = normalizeTodo({
        id: uid("todo"),
        text: parsed.text,
        category,
        type,
        repeat,
        completed: false,
        createdAt: Date.now(),
        subtasks: []
      });
      if (!newTodo) return;
      if (repeat !== "none") {
        registerRepeatRuleForTodo(newTodo, state.selectedDate);
      }
      state.currentDay.todos.unshift(newTodo);
      saveState();
      input.value = "";
      if (repeatSelect) repeatSelect.value = "none";
      triggerHaptic("LIGHT");
      renderToday();
      showToast(repeat !== "none" ? `Repeating task added (${repeat})` : "Task added");
    });

    // Filter pills
    document.getElementById("todo-filter-bar")?.addEventListener("click", (e) => {
      const pill = e.target.closest("[data-filter]");
      if (!pill) return;
      state.activeTodoFilter = pill.getAttribute("data-filter") || "all";
      document.querySelectorAll("#todo-filter-bar .pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderTodosOnToday();
    });

    // Today view delegated actions
    document.getElementById("view-today")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action], #add-priority-quick-btn, #empty-add-priority-btn, #toggle-all-priorities-btn, #next-up-schedule-btn, #today-view-plan-btn, #open-templates-btn");
      if (!btn) return;

      if (btn.id === "add-priority-quick-btn" || btn.id === "empty-add-priority-btn") {
        openQuickCaptureSheet("priority");
        return;
      }
      if (btn.id === "toggle-all-priorities-btn") {
        state.showAllPriorities = !state.showAllPriorities;
        renderPrioritiesOnToday();
        return;
      }
      if (btn.id === "next-up-schedule-btn") {
        openEventSheet();
        return;
      }
      if (btn.id === "today-view-plan-btn") {
        navigate("plan");
        return;
      }
      if (btn.id === "open-templates-btn") {
        openTemplatesSheet();
        return;
      }

      const action = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-id");

      if (action === "goto-plan") {
        navigate("plan");
      } else if (action === "reset-filter") {
        state.activeTodoFilter = "all";
        document.querySelectorAll("#todo-filter-bar .pill").forEach((p) => p.classList.toggle("active", p.getAttribute("data-filter") === "all"));
        renderTodosOnToday();
      } else if (action === "toggle-todo") {
        const todo = state.currentDay.todos.find((t) => t.id === id);
        if (!todo) return;
        todo.completed = !todo.completed;
        todo.completedAt = todo.completed ? Date.now() : null;
        saveState();
        triggerHaptic("MEDIUM");
        renderToday();
      } else if (action === "repeat-todo") {
        const todo = state.currentDay.todos.find((t) => t.id === id);
        if (!todo) return;
        const targetDate = state.selectedDate < todayDateString ? todayDateString : addDays(state.selectedDate, 1);
        const cloned = normalizeTodo({
          id: uid("todo"),
          text: todo.text,
          category: todo.category,
          type: todo.type,
          repeat: "none",
          completed: false,
          createdAt: Date.now(),
          subtasks: (todo.subtasks || []).map((s) => ({ text: s.text, completed: false }))
        });
        const targetDay = targetDate === state.selectedDate ? state.currentDay : loadDayData(targetDate);
        targetDay.todos.unshift(cloned);
        saveDayData(targetDate, targetDay);
        triggerHaptic("LIGHT");
        const label = targetDate === todayDateString ? "Today" : (targetDate === addDays(todayDateString, 1) ? "Tomorrow" : targetDate);
        showToast(`Repeated to ${label}`, () => {
          const d = targetDate === state.selectedDate ? state.currentDay : loadDayData(targetDate);
          d.todos = d.todos.filter((t) => t.id !== cloned.id);
          saveDayData(targetDate, d);
          if (targetDate === state.selectedDate) renderToday();
        });
      } else if (action === "edit-todo") {
        openTaskEditSheet(id);
      } else if (action === "delete-todo") {
        const idx = state.currentDay.todos.findIndex((t) => t.id === id);
        if (idx === -1) return;
        const removed = state.currentDay.todos[idx];
        if (removed.repeatSourceId) {
          const rule = state.repeatRules.find((r) => r.id === removed.repeatSourceId);
          if (rule) {
            rule.skippedDates = Array.from(new Set([...(rule.skippedDates || []), state.selectedDate]));
            saveRepeatRules();
          }
        }
        state.currentDay.todos.splice(idx, 1);
        saveState();
        renderToday();
        showToast("Task deleted", () => {
          if (removed.repeatSourceId) {
            const rule = state.repeatRules.find((r) => r.id === removed.repeatSourceId);
            if (rule && Array.isArray(rule.skippedDates)) {
              rule.skippedDates = rule.skippedDates.filter((d) => d !== state.selectedDate);
              saveRepeatRules();
            }
          }
          state.currentDay.todos.splice(idx, 0, removed);
          saveState();
          renderToday();
        });
      } else if (action === "toggle-subtask-panel") {
        if (state.expandedTodos.has(id)) state.expandedTodos.delete(id);
        else state.expandedTodos.add(id);
        const box = document.getElementById(`subtasks-${id}`);
        if (box) {
          box.classList.toggle("hidden");
          if (!box.classList.contains("hidden")) {
            document.getElementById(`sub-inp-${id}`)?.focus();
          }
        }
      } else if (action === "add-subtask") {
        const inp = document.getElementById(`sub-inp-${id}`);
        const text = inp ? inp.value.trim() : "";
        if (!text) return;
        const todo = state.currentDay.todos.find((t) => t.id === id);
        if (!todo) return;
        todo.subtasks = [...(todo.subtasks || []), { text, completed: false }];
        state.expandedTodos.add(id);
        saveState();
        renderTodosOnToday();
        document.getElementById(`sub-inp-${id}`)?.focus();
      } else if (action === "toggle-subtask") {
        const subIdx = Number(btn.getAttribute("data-index"));
        const todo = state.currentDay.todos.find((t) => t.id === id);
        if (!todo || !todo.subtasks[subIdx]) return;
        todo.subtasks[subIdx].completed = !todo.subtasks[subIdx].completed;
        saveState();
        triggerHaptic("LIGHT");
        renderTodosOnToday();
      } else if (action === "delete-subtask") {
        const subIdx = Number(btn.getAttribute("data-index"));
        const todo = state.currentDay.todos.find((t) => t.id === id);
        if (!todo || !todo.subtasks[subIdx]) return;
        const removed = todo.subtasks[subIdx];
        todo.subtasks.splice(subIdx, 1);
        saveState();
        renderTodosOnToday();
        showToast("Subtask removed", () => {
          todo.subtasks.splice(subIdx, 0, removed);
          saveState();
          renderTodosOnToday();
        });
      } else if (action === "toggle-priority") {
        const p = state.currentDay.priorities.find((item) => item.id === id);
        if (!p) return;
        p.completed = !p.completed;
        p.completedAt = p.completed ? Date.now() : null;
        saveState();
        triggerHaptic("MEDIUM");
        renderToday();
      } else if (action === "star-priority") {
        const p = state.currentDay.priorities.find((item) => item.id === id);
        if (!p) return;
        p.starred = !p.starred;
        state.currentDay.priorities.sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0));
        saveState();
        renderPrioritiesOnToday();
      } else if (action === "delete-priority") {
        const idx = state.currentDay.priorities.findIndex((item) => item.id === id);
        if (idx === -1) return;
        const removed = state.currentDay.priorities[idx];
        state.currentDay.priorities.splice(idx, 1);
        saveState();
        renderToday();
        showToast("Priority deleted", () => {
          state.currentDay.priorities.splice(idx, 0, removed);
          saveState();
          renderToday();
        });
      } else if (action === "toggle-reminder") {
        toggleReminderComplete(id);
      }
    });

    // Category / Type inline <select> changes on Today
    document.getElementById("view-today")?.addEventListener("change", (e) => {
      const sel = e.target.closest("[data-action]");
      if (!sel) return;
      const action = sel.getAttribute("data-action");
      const id = sel.getAttribute("data-id");
      const todo = state.currentDay.todos.find((t) => t.id === id);
      if (!todo) return;
      if (action === "change-category") {
        todo.category = sel.value;
        saveState();
        renderTodosOnToday();
        showToast("Category updated");
      } else if (action === "change-type") {
        todo.type = sel.value;
        saveState();
        renderTodosOnToday();
        showToast("Status updated");
      }
    });

    // Enter key in inline subtask inputs
    document.getElementById("view-today")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.hasAttribute("data-subtask-input")) {
        e.preventDefault();
        const id = e.target.getAttribute("data-subtask-input");
        const addBtn = document.querySelector(`[data-action="add-subtask"][data-id="${id}"]`);
        addBtn?.click();
      }
    });

    // Plan View
    document.getElementById("plan-reminder-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("plan-reminder-input");
      if (!input || !input.value.trim()) return;
      const rem = normalizeReminder({ id: uid("rem"), text: input.value.trim(), completed: false, createdAt: Date.now() });
      state.reminders.unshift(rem);
      saveReminders();
      input.value = "";
      triggerHaptic("LIGHT");
      renderPlan();
      showToast("Reminder pinned");
    });

    document.getElementById("plan-add-event-btn")?.addEventListener("click", () => openEventSheet());

    document.getElementById("view-plan")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action], #empty-add-event-btn");
      if (!btn) return;
      if (btn.id === "empty-add-event-btn") {
        openEventSheet();
        return;
      }
      const action = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-id");
      const hostDate = btn.getAttribute("data-host-date");

      if (action === "toggle-reminder") {
        toggleReminderComplete(id);
      } else if (action === "edit-reminder") {
        const r = state.reminders.find((item) => item.id === id);
        if (r) openReminderSheet(r);
      } else if (action === "delete-reminder") {
        const idx = state.reminders.findIndex((item) => item.id === id);
        if (idx === -1) return;
        const removed = state.reminders[idx];
        cancelReminderNotification(removed);
        state.reminders.splice(idx, 1);
        saveReminders();
        renderPlan();
        renderTodayReminders();
        showToast("Reminder deleted", () => {
          state.reminders.splice(idx, 0, removed);
          saveReminders();
          renderPlan();
          renderTodayReminders();
        });
      } else if (action === "edit-event") {
        const dayObj = hostDate === state.selectedDate ? state.currentDay : loadDayData(hostDate);
        const ev = (dayObj.events || []).find((item) => item.id === id);
        if (ev) openEventSheet(ev, hostDate);
      } else if (action === "delete-event") {
        const isSelected = hostDate === state.selectedDate;
        const dayObj = isSelected ? state.currentDay : loadDayData(hostDate);
        const idx = (dayObj.events || []).findIndex((item) => item.id === id);
        if (idx === -1) return;
        const removed = dayObj.events[idx];
        dayObj.events.splice(idx, 1);
        if (isSelected) saveState();
        else saveDayData(hostDate, dayObj);
        renderPlan();
        renderNextUp();
        showToast("Event deleted", () => {
          const targetObj = isSelected ? state.currentDay : loadDayData(hostDate);
          targetObj.events.splice(idx, 0, removed);
          if (isSelected) saveState();
          else saveDayData(hostDate, targetObj);
          renderPlan();
          renderNextUp();
        });
      }
    });

    // Notes View
    document.querySelectorAll("[data-note-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        flushNotesImmediately();
        state.noteMode = btn.getAttribute("data-note-mode") || "scratchpad";
        renderNotes();
      });
    });

    const notesTextarea = document.getElementById("notes-textarea");
    const notesStatus = document.getElementById("notes-save-status");
    notesTextarea?.addEventListener("input", () => {
      if (notesStatus) notesStatus.textContent = "Saving…";
      updateNotesStats();
      clearTimeout(notesDebounceTimer);
      notesDebounceTimer = setTimeout(() => {
        flushNotesImmediately();
      }, 400);
    });

    document.getElementById("notes-insert-time-btn")?.addEventListener("click", () => {
      if (!notesTextarea) return;
      const stamp = `${notesTextarea.value ? "\n\n" : ""}--- ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ---\n`;
      notesTextarea.value += stamp;
      updateNotesStats();
      flushNotesImmediately();
      notesTextarea.focus();
    });

    document.getElementById("notes-copy-btn")?.addEventListener("click", async () => {
      if (!notesTextarea) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(notesTextarea.value);
        } else {
          notesTextarea.select();
          document.execCommand("copy");
        }
        showToast("Copied to clipboard");
      } catch (_err) {
        try {
          notesTextarea.select();
          document.execCommand("copy");
          showToast("Copied to clipboard");
        } catch (_e2) {
          showToast("Copy unavailable in this browser");
        }
      }
    });

    document.getElementById("notes-clear-btn")?.addEventListener("click", () => {
      if (!notesTextarea || !notesTextarea.value) return;
      const prev = notesTextarea.value;
      notesTextarea.value = "";
      updateNotesStats();
      flushNotesImmediately();
      showToast("Note cleared", () => {
        notesTextarea.value = prev;
        updateNotesStats();
        flushNotesImmediately();
      });
    });

    // Review View
    document.getElementById("start-weekly-reflection-btn")?.addEventListener("click", () => {
      state.noteMode = "journal";
      if (!state.currentDay.journal.trim()) {
        state.currentDay.journal = "Weekly Reflection\n- Wins this week:\n- What felt calm or effective:\n- Focus for next week:\n";
        saveState();
      }
      navigate("notes");
    });

    document.getElementById("review-history-list")?.addEventListener("click", (e) => {
      const btn = e.target.closest('[data-action="open-history-date"]');
      if (!btn) return;
      const dt = btn.getAttribute("data-date");
      if (dt) {
        switchDate(dt);
        navigate("today");
      }
    });

    document.getElementById("review-export-btn")?.addEventListener("click", () => exportBackupJson());
    document.getElementById("review-import-btn")?.addEventListener("click", () => {
      document.getElementById("import-file-input")?.click();
    });
    document.getElementById("review-settings-btn")?.addEventListener("click", openSettingsSheet);

    document.getElementById("import-file-input")?.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = parseAndValidateBackup(String(reader.result || ""));
        if (!res.valid) {
          showToast(res.error || "Invalid backup file");
          return;
        }
        openImportChoiceSheet(res);
      };
      reader.onerror = () => showToast("Could not read file");
      reader.readAsText(file);
    });

    // Flush autosave on background/visibility change & lock pinch-zoom gestures
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flushNotesImmediately();
      }
    });
    window.addEventListener("pagehide", flushNotesImmediately);
    document.addEventListener("gesturestart", (e) => e.preventDefault());
  }

  function toggleReminderComplete(id) {
    const rem = state.reminders.find((r) => r.id === id);
    if (!rem) return;
    const prev = rem.completed;
    rem.completed = !prev;
    if (rem.completed) cancelReminderNotification(rem);
    saveReminders();
    triggerHaptic("MEDIUM");
    if (state.activeView === "today") renderToday();
    if (state.activeView === "plan") renderPlan();
    showToast(rem.completed ? "Reminder completed" : "Reminder reopened", () => {
      rem.completed = prev;
      saveReminders();
      if (state.activeView === "today") renderToday();
      if (state.activeView === "plan") renderPlan();
    });
  }

  /* ========================================================================
     16. Service Worker Registration & Cold-Launch Boot
     ======================================================================== */
  function registerServiceWorker() {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.protocol === "http:")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Ignore registration errors in restricted previews
      });
    }
  }

  function init() {
    loadState();
    applyThemeAndMotion();
    bindEvents();
    renderToday();
    registerServiceWorker();

    // Refresh countdown every 30s without touching inputs
    setInterval(() => {
      if (state.activeView === "today") renderNextUp();
    }, 30000);
  }

  init();
})();
