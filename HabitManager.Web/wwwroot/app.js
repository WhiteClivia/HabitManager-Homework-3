const $ = id => document.getElementById(id);
const editor = $("editor");
const fields = editor.elements;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
let filter = "today";
let habits = [];
let editing = null;
let busy = false;

for (const day of weekdays) {
    const label = element("label");
    const input = Object.assign(element("input"), { type: "checkbox", name: "weekday", value: day });
    label.append(input, " " + day);
    $("week").append(label);
}

function element(tag, text = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

function button(text, action) {
    const node = element("button", text);
    node.type = "button";
    node.onclick = action;
    return node;
}

function today() {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map(part => String(part).padStart(2, "0")).join("-");
}

function scheduled(habit, date) {
    const schedule = habit.schedule;
    if (schedule.repeatType === "Daily") return true;
    if (schedule.repeatType === "Once") return schedule.onceDate === date;
    const weekday = new Date(date + "T12:00:00").getDay();
    return schedule.daysOfWeek.includes(weekdays[(weekday + 6) % 7]);
}

function completed(habit, date) {
    return habit.completions.some(item => item.date === date);
}

async function api(path, method = "GET", data) {
    const response = await fetch("/api/" + path, {
        method, headers: data ? { "Content-Type": "application/json" } : {},
        body: data ? JSON.stringify(data) : undefined
    });
    if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.detail || problem?.title || "API request failed (" + response.status + ").");
    }
    return response.json();
}

function status(text, error = false) {
    $("status").textContent = text;
    $("status").classList.toggle("error", error);
}

async function run(action, success = "") {
    if (busy) return;
    busy = true;
    for (const id of ["navigation", "list", "detail", "editor"]) $(id).inert = true;
    status("Working…");
    try {
        await action();
        status(success);
    } catch (error) {
        status(error.message, true);
    } finally {
        for (const id of ["navigation", "list", "detail", "editor"]) $(id).inert = false;
        busy = false;
    }
}

function show(panel) {
    for (const id of ["list", "detail", "editor"]) $(id).hidden = id !== panel;
}

async function load() {
    habits = await api("habits");
    renderList();
    show("list");
}

function renderList() {
    const date = today();
    const active = habits.filter(habit => habit.status === "Active");
    const due = active.filter(habit => scheduled(habit, date));
    $("progress").textContent = due.filter(habit => completed(habit, date)).length + " of " + due.length + " completed today";
    const visible = filter === "today" ? due : filter === "active" ? active : habits.filter(habit => habit.status === "Archived");
    $("list").replaceChildren();
    if (!visible.length) $("list").append(element("p", "No habits in this view."));
    for (const habit of visible) {
        const card = element("article");
        card.append(element("h2", habit.name));
        if (completed(habit, date)) card.append(element("p", "✓ Completed today"));
        card.append(button("View details", () => run(() => openDetail(habit.id))));
        $("list").append(card);
    }
}

async function openDetail(id) {
    const habit = await api("habits/" + id);
    const panel = $("detail");
    const date = today();
    const done = completed(habit, date);
    const archived = habit.status === "Archived";
    const schedule = habit.schedule;
    const scheduleText = schedule.onceDate || schedule.daysOfWeek?.join(", ");
    const heading = element("h2", habit.name);
    heading.tabIndex = -1;
    panel.replaceChildren(heading, element("p", habit.description),
        element("p", schedule.repeatType + (scheduleText ? " • " + scheduleText : "")),
        element("p", habit.status + " • " + (done ? "Completed today" : scheduled(habit, date) ? "Due today" : "Not due today")));
    const actions = element("div");
    actions.className = "actions";
    actions.append(button("Back to list", () => run(load)));
    if (!archived) actions.append(button("Edit", () => openEditor(habit)));
    actions.append(button(archived ? "Restore" : "Archive", () => run(async () => {
        await api("habits/" + id + "/archive", archived ? "DELETE" : "PUT");
        await openDetail(id);
    }, archived ? "Habit restored." : "Habit archived.")));
    if (!archived && (done || scheduled(habit, date))) {
        actions.append(button(done ? "Undo today's completion" : "Mark complete today", () => run(async () => {
            await api("habits/" + id + "/completions/" + date, done ? "DELETE" : "PUT");
            await openDetail(id);
        }, done ? "Completion removed." : "Completion recorded.")));
    }
    panel.append(actions, element("h3", "Completion history"));
    const history = element("ul");
    for (const item of habit.completions) history.append(element("li", item.date));
    panel.append(history.children.length ? history : element("p", "No completions yet."));
    show("detail");
    heading.focus();
}

function scheduleFields() {
    $("week").hidden = fields.repeat.value !== "Weekly";
    $("once").hidden = fields.repeat.value !== "Once";
    fields.onceDate.required = fields.repeat.value === "Once";
}

function openEditor(habit = null) {
    status("");
    editing = habit;
    editor.reset();
    $("editorTitle").textContent = habit ? "Edit habit" : "New habit";
    fields.name.value = habit?.name ?? "";
    fields.description.value = habit?.description ?? "";
    fields.repeat.value = habit?.schedule.repeatType ?? "Daily";
    fields.onceDate.value = habit?.schedule.onceDate ?? today();
    for (const input of fields.weekday)
        input.checked = habit?.schedule.daysOfWeek?.includes(input.value) ?? false;
    scheduleFields();
    show("editor");
    fields.name.focus();
}

fields.repeat.onchange = scheduleFields;
editor.onsubmit = event => {
    event.preventDefault();
    run(async () => {
        const repeatType = fields.repeat.value;
        const schedule = { repeatType };
        if (repeatType === "Weekly") schedule.daysOfWeek = [...fields.weekday].filter(input => input.checked).map(input => input.value);
        if (repeatType === "Once") schedule.onceDate = fields.onceDate.value;
        const data = { name: fields.name.value, description: fields.description.value, schedule };
        const habit = await api(editing ? "habits/" + editing.id : "habits", editing ? "PUT" : "POST", data);
        await openDetail(habit.id);
    }, "Habit saved.");
};

$("cancel").onclick = () => editing ? run(() => openDetail(editing.id)) : show("list");
$("add").onclick = () => openEditor();
$("refresh").onclick = () => run(load, "List refreshed.");
for (const item of document.querySelectorAll("[data-filter]")) {
    item.setAttribute("aria-pressed", item.dataset.filter === filter);
    item.onclick = () => {
        filter = item.dataset.filter;
        for (const tab of document.querySelectorAll("[data-filter]"))
            tab.setAttribute("aria-pressed", tab === item);
        run(load);
    };
}
run(load);
