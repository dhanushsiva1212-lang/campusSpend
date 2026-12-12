(() => {
  "use strict";

  const STORAGE_KEY = "campusSpendExpenses";
  const CATEGORIES = ["Food", "Travel", "Printouts", "Snacks", "Shopping", "Other"];

  const CATEGORY_COLORS = {
    Food: "#1d4ed8",
    Travel: "#2563eb",
    Printouts: "#0284c7",
    Snacks: "#3b82f6",
    Shopping: "#60a5fa",
    Other: "#64748b",
  };

  /**
   * Generates a unique expense ID.
   */
  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return "exp_" + crypto.randomUUID().slice(0, 8);
    }
    return "exp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  /**
   * Returns today's date in YYYY-MM-DD format (local time).
   */
  function getTodayDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  /**
   * Formats a numeric amount in INR (₹) cleanly.
   */
  function formatCurrency(value) {
    const amount = Number(value) || 0;
    return "₹" + amount.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  /**
   * Rounds currency values to two decimal places to prevent floating-point drift.
   */
  function roundAmount(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  /**
   * Validates and normalizes a single expense record into the required JSON schema:
   * { id, item, amount, category, date }
   */
  function normalizeExpenseRecord(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }

    const item = typeof raw.item === "string" ? raw.item.trim() : "";
    const amount = roundAmount(raw.amount);
    const category = typeof raw.category === "string" ? raw.category.trim() : "";
    const date = typeof raw.date === "string" ? raw.date.trim() : "";
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : generateId();

    if (!item || !Number.isFinite(amount) || amount <= 0) {
      return null;
    }
    if (!CATEGORIES.includes(category)) {
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return null;
    }

    return { id, item, amount, category, date };
  }

  /**
   * Creates a new expense record from form inputs.
   */
  function createExpense({ item, amount, category, date }) {
    return normalizeExpenseRecord({
      id: generateId(),
      item,
      amount,
      category,
      date,
    });
  }

  /**
   * Calculates overall total, category totals, top category, average, and current-month total.
   */
  function computeSummary(expenses, referenceDate = getTodayDateString()) {
    const categoryTotals = {};
    for (const cat of CATEGORIES) {
      categoryTotals[cat] = 0;
    }

    let totalCents = 0;
    let monthCents = 0;
    const currentMonthPrefix = referenceDate.slice(0, 7);

    for (const exp of expenses) {
      const cents = Math.round(exp.amount * 100);
      totalCents += cents;

      if (Object.prototype.hasOwnProperty.call(categoryTotals, exp.category)) {
        categoryTotals[exp.category] = roundAmount(categoryTotals[exp.category] + exp.amount);
      }

      if (exp.date.startsWith(currentMonthPrefix)) {
        monthCents += cents;
      }
    }

    const total = totalCents / 100;
    const monthTotal = monthCents / 100;
    const count = expenses.length;
    const average = count > 0 ? roundAmount(total / count) : 0;

    let topCategory = null;
    let topCategoryAmount = 0;
    let activeCategories = 0;

    for (const cat of CATEGORIES) {
      const val = categoryTotals[cat];
      if (val > 0) {
        activeCategories += 1;
      }
      if (val > topCategoryAmount) {
        topCategoryAmount = val;
        topCategory = cat;
      }
    }

    return {
      total,
      monthTotal,
      count,
      average,
      categoryTotals,
      topCategory,
      topCategoryAmount,
      activeCategories,
    };
  }

  /**
   * Filters expenses by category and sorts newest date first.
   */
  function getFilteredExpenses(expenses, categoryFilter = "All") {
    const list =
      categoryFilter === "All"
        ? [...expenses]
        : expenses.filter((exp) => exp.category === categoryFilter);

    return list.sort((a, b) => b.date.localeCompare(a.date));
  }

  /**
   * Parses and validates an imported JSON string into normalized expense records.
   */
  function parseImportedExpensesJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.expenses)
        ? parsed.expenses
        : null;

    if (!rawList) {
      throw new Error("JSON must be an array of expense records.");
    }

    const validRecords = [];
    let skipped = 0;

    for (const entry of rawList) {
      const normalized = normalizeExpenseRecord(entry);
      if (normalized) {
        validRecords.push(normalized);
      } else {
        skipped += 1;
      }
    }

    if (validRecords.length === 0 && rawList.length > 0) {
      throw new Error("No valid expense records found in the JSON file.");
    }

    return { records: validRecords, skipped };
  }

  /**
   * Merges imported records into existing expenses without duplicating IDs.
   */
  function mergeExpenses(existing, incoming) {
    const seenIds = new Set(existing.map((e) => e.id));
    const added = [];
    let duplicates = 0;

    for (const record of incoming) {
      if (seenIds.has(record.id)) {
        duplicates += 1;
        continue;
      }
      seenIds.add(record.id);
      added.push(record);
    }

    return {
      merged: [...added, ...existing],
      addedCount: added.length,
      duplicateCount: duplicates,
    };
  }

  /**
   * Loads expenses from browser LocalStorage.
   */
  function loadExpensesFromStorage(storage = typeof localStorage !== "undefined" ? localStorage : null) {
    if (!storage) return [];
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeExpenseRecord).filter(Boolean);
    } catch {
      return [];
    }
  }

  /**
   * Persists expenses as a JSON array in browser LocalStorage.
   */
  function saveExpensesToStorage(expenses, storage = typeof localStorage !== "undefined" ? localStorage : null) {
    if (!storage) return;
    storage.setItem(STORAGE_KEY, JSON.stringify(expenses));
  }

  function getSampleExpenses() {
    const today = getTodayDateString();
    const monthPrefix = today.slice(0, 7);
    const dayNum = Math.max(1, Number(today.slice(8, 10)));
    const padDay = (d) => `${monthPrefix}-${String(Math.max(1, Math.min(28, d))).padStart(2, "0")}`;

    return [
      { id: "exp_sample_01", item: "Campus Canteen Lunch", amount: 110, category: "Food", date: today },
      { id: "exp_sample_02", item: "Metro & Bus Recharge", amount: 180, category: "Travel", date: padDay(dayNum - 1) },
      { id: "exp_sample_03", item: "Lab Record Printouts", amount: 65, category: "Printouts", date: padDay(dayNum - 2) },
      { id: "exp_sample_04", item: "Evening Coffee & Samosa", amount: 45, category: "Snacks", date: padDay(dayNum - 2) },
      { id: "exp_sample_05", item: "Notebooks & Pens", amount: 240, category: "Shopping", date: padDay(dayNum - 4) },
      { id: "exp_sample_06", item: "Club Event Contribution", amount: 150, category: "Other", date: padDay(dayNum - 5) },
    ];
  }

  // Export pure functions for Node verification if present
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      STORAGE_KEY,
      CATEGORIES,
      generateId,
      roundAmount,
      normalizeExpenseRecord,
      createExpense,
      computeSummary,
      getFilteredExpenses,
      parseImportedExpensesJson,
      mergeExpenses,
      loadExpensesFromStorage,
      saveExpensesToStorage,
      getSampleExpenses,
    };
  }

  // Browser UI Controller
  if (typeof document === "undefined") {
    return;
  }

  let expenses = loadExpensesFromStorage();
  let activeFilter = "All";
  let toastTimer = null;

  // DOM References
  const navToggle = document.getElementById("navToggle");
  const navLinks = document.getElementById("navLinks");
  const expenseForm = document.getElementById("expenseForm");
  const itemInput = document.getElementById("itemInput");
  const amountInput = document.getElementById("amountInput");
  const dateInput = document.getElementById("dateInput");
  const categoryInput = document.getElementById("categoryInput");
  const formError = document.getElementById("formError");

  const totalSpendingValue = document.getElementById("totalSpendingValue");
  const totalItemsMeta = document.getElementById("totalItemsMeta");
  const topCategoryValue = document.getElementById("topCategoryValue");
  const topCategoryMeta = document.getElementById("topCategoryMeta");
  const avgExpenseValue = document.getElementById("avgExpenseValue");
  const monthSpendingValue = document.getElementById("monthSpendingValue");

  const activeCategoryCount = document.getElementById("activeCategoryCount");
  const donutSegments = document.getElementById("donutSegments");
  const chartTotalValue = document.getElementById("chartTotalValue");
  const categoryBars = document.getElementById("categoryBars");
  const categoryTotalsGrid = document.getElementById("categoryTotalsGrid");

  const filterPills = document.getElementById("filterPills");
  const categoryFilterSelect = document.getElementById("categoryFilterSelect");
  const recordsSubtitle = document.getElementById("recordsSubtitle");
  const expenseTableBody = document.getElementById("expenseTableBody");
  const emptyState = document.getElementById("emptyState");
  const emptyStateTitle = document.getElementById("emptyStateTitle");
  const emptyStateMessage = document.getElementById("emptyStateMessage");
  const filteredTotalValue = document.getElementById("filteredTotalValue");

  const exportJsonBtn = document.getElementById("exportJsonBtn");
  const importJsonInput = document.getElementById("importJsonInput");
  const loadSampleBtn = document.getElementById("loadSampleBtn");
  const clearAllBtn = document.getElementById("clearAllBtn");
  const toastEl = document.getElementById("toast");

  function showToast(message, isError = false) {
    toastEl.textContent = message;
    toastEl.classList.toggle("toast-error", isError);
    toastEl.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 3200);
  }

  function renderSummary(summary) {
    totalSpendingValue.textContent = formatCurrency(summary.total);
    totalItemsMeta.textContent = `${summary.count} ${summary.count === 1 ? "expense" : "expenses"} recorded`;

    if (summary.topCategory) {
      topCategoryValue.textContent = summary.topCategory;
      topCategoryMeta.textContent = `${formatCurrency(summary.topCategoryAmount)} spent`;
    } else {
      topCategoryValue.textContent = "—";
      topCategoryMeta.textContent = "No spending yet";
    }

    avgExpenseValue.textContent = formatCurrency(summary.average);
    monthSpendingValue.textContent = formatCurrency(summary.monthTotal);
  }

  function renderCategoryVisualization(summary) {
    activeCategoryCount.textContent = `${summary.activeCategories} active`;
    chartTotalValue.textContent =
      summary.total >= 100000
        ? "₹" + (summary.total / 1000).toFixed(1) + "k"
        : formatCurrency(summary.total);

    // SVG Donut chart
    donutSegments.replaceChildren();
    const radius = 78;
    const circumference = 2 * Math.PI * radius;

    if (summary.total > 0) {
      let cumulativeOffset = 0;
      for (const cat of CATEGORIES) {
        const value = summary.categoryTotals[cat];
        if (value <= 0) continue;

        const sliceLength = (value / summary.total) * circumference;
        const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        circle.setAttribute("class", "donut-segment");
        circle.setAttribute("cx", "110");
        circle.setAttribute("cy", "110");
        circle.setAttribute("r", String(radius));
        circle.setAttribute("stroke", CATEGORY_COLORS[cat]);
        circle.setAttribute("stroke-dasharray", `${sliceLength} ${circumference}`);
        circle.setAttribute("stroke-dashoffset", String(-cumulativeOffset));

        const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
        const pct = ((value / summary.total) * 100).toFixed(1);
        title.textContent = `${cat}: ${formatCurrency(value)} (${pct}%)`;
        circle.appendChild(title);

        donutSegments.appendChild(circle);
        cumulativeOffset += sliceLength;
      }
    }

    // Horizontal progress bars
    const barFragments = document.createDocumentFragment();
    for (const cat of CATEGORIES) {
      const value = summary.categoryTotals[cat];
      const pct = summary.total > 0 ? Math.round((value / summary.total) * 100) : 0;

      const item = document.createElement("div");
      item.className = "bar-item";

      const meta = document.createElement("div");
      meta.className = "bar-meta";

      const nameWrap = document.createElement("span");
      nameWrap.className = "bar-name";

      const dot = document.createElement("span");
      dot.className = "color-dot";
      dot.style.backgroundColor = CATEGORY_COLORS[cat];

      const nameText = document.createTextNode(cat);
      nameWrap.append(dot, nameText);

      const amountLabel = document.createElement("span");
      amountLabel.className = "bar-amount";
      amountLabel.textContent = `${formatCurrency(value)} (${pct}%)`;

      meta.append(nameWrap, amountLabel);

      const track = document.createElement("div");
      track.className = "bar-track";

      const fill = document.createElement("div");
      fill.className = "bar-fill";
      fill.style.width = `${pct}%`;
      fill.style.backgroundColor = CATEGORY_COLORS[cat];

      track.appendChild(fill);
      item.append(meta, track);
      barFragments.appendChild(item);
    }
    categoryBars.replaceChildren(barFragments);

    // Category-wise total tiles
    const tileFragments = document.createDocumentFragment();
    for (const cat of CATEGORIES) {
      const tile = document.createElement("div");
      tile.className = "cat-total-tile";

      const head = document.createElement("div");
      head.className = "cat-total-head";

      const catLabel = document.createElement("span");
      catLabel.textContent = cat;

      const dot = document.createElement("span");
      dot.className = "color-dot";
      dot.style.backgroundColor = CATEGORY_COLORS[cat];
      head.append(catLabel, dot);

      const amount = document.createElement("div");
      amount.className = "cat-total-amount";
      amount.textContent = formatCurrency(summary.categoryTotals[cat]);

      tile.append(head, amount);
      tileFragments.appendChild(tile);
    }
    categoryTotalsGrid.replaceChildren(tileFragments);
  }

  function formatDisplayDate(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function renderTable() {
    const filtered = getFilteredExpenses(expenses, activeFilter);
    const filteredTotal = filtered.reduce((acc, exp) => roundAmount(acc + exp.amount), 0);

    filteredTotalValue.textContent = formatCurrency(filteredTotal);
    recordsSubtitle.textContent =
      activeFilter === "All"
        ? `Showing all ${filtered.length} recorded ${filtered.length === 1 ? "expense" : "expenses"}`
        : `Showing ${filtered.length} ${activeFilter} ${filtered.length === 1 ? "expense" : "expenses"}`;

    expenseTableBody.replaceChildren();

    if (filtered.length === 0) {
      emptyState.hidden = false;
      if (expenses.length === 0) {
        emptyStateTitle.textContent = "No expenses recorded yet";
        emptyStateMessage.textContent =
          "Add your first expense above or import a saved JSON file to get started.";
      } else {
        emptyStateTitle.textContent = `No expenses in ${activeFilter}`;
        emptyStateMessage.textContent =
          "Try selecting another category filter or add a new expense in this category.";
      }
      return;
    }

    emptyState.hidden = true;
    const rows = document.createDocumentFragment();

    for (const exp of filtered) {
      const tr = document.createElement("tr");

      const dateTd = document.createElement("td");
      dateTd.textContent = formatDisplayDate(exp.date);

      const itemTd = document.createElement("td");
      const titleSpan = document.createElement("span");
      titleSpan.className = "item-title";
      titleSpan.textContent = exp.item;
      const idSpan = document.createElement("span");
      idSpan.className = "item-id";
      idSpan.textContent = `ID: ${exp.id}`;
      itemTd.append(titleSpan, idSpan);

      const categoryTd = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = "category-badge";
      const dot = document.createElement("span");
      dot.className = "color-dot";
      dot.style.backgroundColor = CATEGORY_COLORS[exp.category] || "#2563eb";
      badge.append(dot, document.createTextNode(exp.category));
      categoryTd.appendChild(badge);

      const amountTd = document.createElement("td");
      amountTd.className = "text-right amount-cell";
      amountTd.textContent = formatCurrency(exp.amount);

      const actionTd = document.createElement("td");
      actionTd.className = "text-center";
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "delete-btn";
      delBtn.dataset.id = exp.id;
      delBtn.setAttribute("aria-label", `Delete ${exp.item}`);
      delBtn.textContent = "Delete";
      actionTd.appendChild(delBtn);

      tr.append(dateTd, itemTd, categoryTd, amountTd, actionTd);
      rows.appendChild(tr);
    }

    expenseTableBody.appendChild(rows);
  }

  function syncFilterControls() {
    const buttons = filterPills.querySelectorAll(".filter-pill");
    buttons.forEach((btn) => {
      const isSelected = btn.dataset.category === activeFilter;
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-selected", String(isSelected));
    });
    categoryFilterSelect.value = activeFilter;
  }

  function renderApp() {
    const summary = computeSummary(expenses);
    renderSummary(summary);
    renderCategoryVisualization(summary);
    syncFilterControls();
    renderTable();
  }

  function persistAndRender() {
    saveExpensesToStorage(expenses);
    renderApp();
  }

  // Event Listeners
  navToggle.addEventListener("click", () => {
    const open = navLinks.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", String(open));
  });

  navLinks.addEventListener("click", (event) => {
    if (event.target.matches(".nav-link")) {
      navLinks.querySelectorAll(".nav-link").forEach((link) => link.classList.remove("active"));
      event.target.classList.add("active");
      navLinks.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
    }
  });

  expenseForm.addEventListener("submit", (event) => {
    event.preventDefault();
    formError.textContent = "";

    const item = itemInput.value.trim();
    const amount = Number(amountInput.value);
    const category = categoryInput.value;
    const date = dateInput.value;

    if (!item) {
      formError.textContent = "Please enter an item name.";
      itemInput.focus();
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      formError.textContent = "Please enter a valid amount greater than 0.";
      amountInput.focus();
      return;
    }
    if (!date) {
      formError.textContent = "Please select a valid date.";
      dateInput.focus();
      return;
    }

    const newExpense = createExpense({ item, amount, category, date });
    if (!newExpense) {
      formError.textContent = "Unable to save expense. Please check all fields.";
      return;
    }

    expenses.unshift(newExpense);
    persistAndRender();

    expenseForm.reset();
    dateInput.value = getTodayDateString();
    itemInput.focus();
    showToast(`Added "${newExpense.item}" (${formatCurrency(newExpense.amount)})`);
  });

  filterPills.addEventListener("click", (event) => {
    const btn = event.target.closest(".filter-pill");
    if (!btn) return;
    activeFilter = btn.dataset.category || "All";
    renderApp();
  });

  categoryFilterSelect.addEventListener("change", (event) => {
    activeFilter = event.target.value;
    renderApp();
  });

  expenseTableBody.addEventListener("click", (event) => {
    const deleteBtn = event.target.closest(".delete-btn");
    if (!deleteBtn) return;

    const targetId = deleteBtn.dataset.id;
    const targetExpense = expenses.find((exp) => exp.id === targetId);
    expenses = expenses.filter((exp) => exp.id !== targetId);
    persistAndRender();

    if (targetExpense) {
      showToast(`Deleted "${targetExpense.item}"`);
    }
  });

  exportJsonBtn.addEventListener("click", () => {
    if (expenses.length === 0) {
      showToast("No expenses to export yet.", true);
      return;
    }

    const jsonString = JSON.stringify(expenses, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `student-expenses-${getTodayDateString()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);

    showToast(`Exported ${expenses.length} expense(s) as JSON`);
  });

  importJsonInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const { records, skipped } = parseImportedExpensesJson(text);
      const { merged, addedCount, duplicateCount } = mergeExpenses(expenses, records);

      expenses = merged;
      persistAndRender();

      const details = [];
      if (duplicateCount > 0) details.push(`${duplicateCount} duplicate skipped`);
      if (skipped > 0) details.push(`${skipped} invalid skipped`);
      const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
      showToast(`Imported ${addedCount} expense(s)${suffix}`);
    } catch (err) {
      showToast(err.message || "Invalid JSON file.", true);
    } finally {
      importJsonInput.value = "";
    }
  });

  loadSampleBtn.addEventListener("click", () => {
    const sample = getSampleExpenses();
    const { merged, addedCount } = mergeExpenses(expenses, sample);
    expenses = merged;
    persistAndRender();

    if (addedCount > 0) {
      showToast(`Loaded ${addedCount} sample expenses`);
    } else {
      showToast("Sample expenses are already loaded");
    }
  });

  clearAllBtn.addEventListener("click", () => {
    if (expenses.length === 0) {
      showToast("There are no expenses to clear.");
      return;
    }
    const confirmed = window.confirm("Delete all recorded expenses from LocalStorage?");
    if (!confirmed) return;

    expenses = [];
    activeFilter = "All";
    persistAndRender();
    showToast("All expense records cleared");
  });

  // Initial Setup
  dateInput.value = getTodayDateString();
  renderApp();
})();
