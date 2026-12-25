"use strict";

const PROGRESS_KEY = "us50_progress_v1";
const SETTINGS_KEY = "us50_settings_v1";
const SMALL_NORTHEAST = new Set(["RI", "DE", "CT", "NJ", "MD", "MA"]);
const GROUP_NAMES = [
  "太平洋岸・北西部",
  "ロッキー山脈",
  "南西部・南部平原",
  "北部グレートプレーンズ",
  "中西部・五大湖",
  "オザーク・下流ミシシッピ",
  "南東部",
  "アパラチア・オハイオ川",
  "中部大西洋岸",
  "ニューイングランド",
];
const MODE_PROMPTS = {
  map: {
    title: "この州の名前は？",
    description: "赤い州を見て、次の項目も思い出しましょう。",
  },
  text: {
    title: "この州はどこ？",
    description: "ヒントから、この州が地図のどこにあるか思い浮かべましょう。",
  },
  compare: {
    title: "2つの州はどう違う？",
    description: "位置関係、気候、産業、スポーツを比べてみましょう。",
  },
};
const RESULT_LABELS = { miss: "まだ", fuzzy: "あやふや", good: "完璧" };
const MAP_CLASSES = ["state-default", "state-target", "state-neighbor", "state-compare", "state-mastered", "state-selected"];
const PROGRESS_STYLES = {
  mastered: { label: "完璧", stateClass: "state-mastered", dotClass: "mastered-dot" },
  review: { label: "あやふや／要復習", stateClass: "state-neighbor", dotClass: "review-dot" },
  unstudied: { label: "未学習", stateClass: "state-default", dotClass: "default-dot" },
};

const state = {
  currentMode: "map",
  currentGroup: "all",
  isMapOpen: true,
  isAnswerRevealed: false,
  comparisonAnswer: 0,
  question: [],
  lastDraw: [],
  quizZoom: "full",
  progressZoom: "full",
  progressSelection: "",
  dialog: null,
  progress: {},
  settings: { autoZoom: true, compareScope: "group" },
  storageWarning: "",
};

const byId = (id) => document.getElementById(id);
const ui = {
  app: byId("app"),
  bootStatus: byId("boot-status"),
  quiz: byId("quiz"),
  groupFilter: byId("group-filter"),
  questionTitle: byId("question-title"),
  questionDescription: byId("question-description"),
  hints: byId("question-hints"),
  mapPanel: byId("map-panel"),
  quizMap: byId("quiz-map"),
  toggleMap: byId("toggle-map"),
  toggleLabel: byId("map-toggle-label"),
  reveal: byId("reveal-answer"),
  answer: byId("answer-panel"),
  unanswered: byId("unanswered-actions"),
  ratings: byId("rating-actions"),
  ratingPrompt: byId("rating-prompt"),
  resetFilter: byId("reset-filter"),
  targetLegend: byId("target-legend"),
  compareLegend: byId("compare-legend"),
  neighborLegend: byId("neighbor-legend"),
  studyMeter: byId("study-meter"),
  studyCount: byId("study-count").querySelector("b"),
  settingsButton: byId("open-settings"),
  progressButton: byId("open-progress"),
  progressDialog: byId("progress-dialog"),
  settingsDialog: byId("settings-dialog"),
  progressMap: byId("progress-map"),
  progressSelect: byId("progress-select"),
  progressDetail: byId("progress-detail"),
  resetProgress: byId("reset-progress"),
  autoZoom: byId("auto-zoom"),
  compareScope: byId("compare-scope"),
  storageNotice: byId("storage-notice"),
  announcement: byId("announcement"),
  modeButtons: [...document.querySelectorAll(".mode-tabs [data-mode]")],
  quizZoomButtons: [...document.querySelectorAll("[data-quiz-zoom]")],
  progressZoomButtons: [...document.querySelectorAll("[data-progress-zoom]")],
};

let states;
let codes;
let map;
let renderedAnswer;
let renderedProgressSelection;
let renderedProgressData;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function storageUnavailable() {
  state.storageWarning = "端末に保存できません。ページを閉じると今回の変更は失われます。";
}

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (error) {
    if (!(error instanceof SyntaxError)) storageUnavailable();
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    state.storageWarning = "";
  } catch {
    storageUnavailable();
  }
}

function loadSavedData() {
  const savedProgress = readStorage(PROGRESS_KEY);
  for (const code of codes) {
    const record = savedProgress?.[code];
    if (
      record && Number.isSafeInteger(record.correct) && record.correct >= 0
      && Number.isSafeInteger(record.miss) && record.miss >= 0
      && Object.hasOwn(RESULT_LABELS, record.lastResult)
    ) {
      state.progress[code] = record;
    }
  }

  const savedSettings = readStorage(SETTINGS_KEY);
  if (typeof savedSettings?.autoZoom === "boolean") state.settings.autoZoom = savedSettings.autoZoom;
  if (savedSettings?.compareScope === "all") state.settings.compareScope = "all";
}

function candidatesForFilter() {
  if (state.currentGroup === "all") return codes;
  if (state.currentGroup === "weak") {
    return codes.filter((code) => {
      const record = state.progress[code];
      return record && (record.miss >= record.correct || record.lastResult === "miss");
    });
  }
  return codes.filter((code) => states[code].group === Number(state.currentGroup));
}

function avoidRecent(pool, previous, slot) {
  const fresh = pool.filter((code) => !previous.includes(code));
  if (fresh.length) return fresh;
  const other = pool.filter((code) => code !== previous[slot]);
  return other.length ? other : pool;
}

function randomFrom(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

function comparisonState(first, candidates, previous) {
  const nationwide = state.settings.compareScope === "all";
  const peers = (nationwide ? codes : candidates).filter((code) => code !== first);
  const pool = peers.length ? peers : codes.filter((code) => code !== first);
  const available = avoidRecent(pool, previous, 1);
  if (!nationwide) {
    const sameGroup = available.filter((code) => states[code].group === states[first].group);
    if (sameGroup.length) return randomFrom(sameGroup);
  }
  return randomFrom(available);
}

function automaticZoom(question) {
  const shouldZoom = state.settings.autoZoom
    && question.some((code) => SMALL_NORTHEAST.has(code))
    && question.every((code) => map.northeastStates.has(code));
  return shouldZoom ? "northeast" : "full";
}

function nextQuestion() {
  const candidates = candidatesForFilter();
  const previous = state.lastDraw;
  const question = [];

  if (candidates.length) {
    const first = randomFrom(avoidRecent(candidates, previous, 0));
    question.push(first);
    if (state.currentMode === "compare") {
      question.push(comparisonState(first, candidates, previous));
    }
    state.lastDraw = question;
  }

  state.question = question;
  state.isAnswerRevealed = false;
  state.comparisonAnswer = 0;
  state.isMapOpen = question.length > 0 && state.currentMode === "map";
  state.quizZoom = automaticZoom(question);
}

function localDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function announce(text) {
  ui.announcement.textContent = text;
}

function recordResult(result) {
  if (!state.isAnswerRevealed) return;
  const question = state.question;
  const updatedAt = localDate();
  const progress = { ...state.progress };

  for (const code of question) {
    const previous = progress[code] ?? { correct: 0, miss: 0 };
    progress[code] = {
      correct: previous.correct + Number(result === "good"),
      miss: previous.miss + Number(result === "miss"),
      lastResult: result,
      updatedAt,
    };
  }

  state.progress = progress;
  writeStorage(PROGRESS_KEY, progress);
  nextQuestion();
  render();
  ui.questionTitle.focus({ preventScroll: true });
  const names = question.map((code) => states[code].name_ja).join("と");
  announce(state.storageWarning
    ? `${names}を「${RESULT_LABELS[result]}」と評価しました。端末への保存に失敗しました。`
    : `${names}を「${RESULT_LABELS[result]}」で記録しました。`);
}

function progressStyle(record) {
  if (!record) return PROGRESS_STYLES.unstudied;
  const total = record.correct + record.miss;
  const mastered = record.lastResult === "good" && total > 0 && record.correct / total >= 0.8;
  return mastered ? PROGRESS_STYLES.mastered : PROGRESS_STYLES.review;
}

function statusDot(className) {
  const dot = element("i", `dot ${className}`);
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

function appendFact(list, label, value) {
  const row = element("div");
  row.append(element("dt", "", label), element("dd", "", value));
  list.append(row);
}

function joinItems(items) {
  return items.length ? items.join("、") : "なし";
}

function recallTopics() {
  const list = element("ul", "recall-topics");
  for (const topic of ["略称", "州都", "主要産業", "NFL・MLB"]) {
    list.append(element("li", "", topic));
  }
  return list;
}

function stateCard(code, comparisonSlot) {
  const info = states[code];
  const card = element("article", "state-card");
  const header = element("header");
  const title = element("h3");
  if (comparisonSlot !== undefined) {
    title.append(statusDot(comparisonSlot === 0 ? "target-dot" : "compare-dot"));
    title.append(element("span", "visually-hidden", comparisonSlot === 0 ? "州A " : "州B "));
  }
  title.append(document.createTextNode(info.name_ja), element("span", "state-code", code));
  const meta = element("p", "state-meta", `${info.name_en} · ${info.region} · Group ${info.group}`);
  header.append(title, meta);

  const details = element("dl");
  const locationFacts = [
    ["州都", info.capital],
    ["主要都市", joinItems(info.major_cities)],
    ["隣接州", joinItems(info.neighbors.map((neighbor) => `${states[neighbor].name_ja}（${neighbor}）`))],
  ];
  const comparisonFacts = [
    ["気候", info.climate],
    ["主要産業", joinItems(info.industries)],
    ["NFL", joinItems(info.sports.nfl)],
    ["MLB", joinItems(info.sports.mlb)],
  ];
  const facts = comparisonSlot === undefined
    ? [...locationFacts, ...comparisonFacts] : [...comparisonFacts, ...locationFacts];
  for (const [label, value] of facts) appendFact(details, label, value);
  appendFact(details, "観光名所", joinItems(info.landmarks));
  appendFact(details, "食文化", joinItems(info.food_culture));
  appendFact(details, "歴史メモ", info.history_note);

  card.append(header, details);
  return card;
}

function textHints(code) {
  const info = states[code];
  const block = element("div", "text-hints");
  const abbreviation = element("p", "hint-code");
  abbreviation.append(element("span", "", "略称"), element("strong", "", code));
  const facts = element("div", "hint-facts");
  const industries = element("p");
  industries.append(element("b", "", "産業"), info.industries.slice(0, 2).join("・"));
  const sports = element("p");
  sports.append(element("b", "", "本拠地"), `NFL ${info.sports.nfl.length} / MLB ${info.sports.mlb.length}`);
  facts.append(industries, sports);
  block.append(abbreviation, facts);
  return block;
}

function comparisonHints(question) {
  const hints = element("div", "compare-hints");
  question.forEach((code, index) => {
    const label = index === 0 ? "A" : "B";
    const item = element("span", "compare-hint");
    item.append(statusDot(index === 0 ? "target-dot" : "compare-dot"), `${label} ${states[code].name_ja}`, element("abbr", "", code));
    hints.append(item);
  });
  return hints;
}

function renderQuestion() {
  ui.hints.replaceChildren();
  if (!state.question.length) {
    ui.questionTitle.textContent = "復習する州はありません";
    ui.questionDescription.textContent = "「苦手州のみ」に該当する学習履歴がありません。";
    return;
  }

  const prompt = MODE_PROMPTS[state.currentMode];
  ui.questionTitle.textContent = state.isAnswerRevealed ? "解答" : prompt.title;
  ui.questionDescription.textContent = prompt.description;
  if (state.isAnswerRevealed) return;
  if (state.currentMode === "map") ui.hints.append(recallTopics());
  if (state.currentMode === "text") ui.hints.append(textHints(state.question[0]));
  if (state.currentMode === "compare") ui.hints.append(comparisonHints(state.question));
}

function comparisonAnswerTabs(question) {
  const tabs = element("div", "answer-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "比較する州の解答");
  question.forEach((code, index) => {
    const slot = index === 0 ? "A" : "B";
    const button = element("button");
    button.type = "button";
    button.dataset.answerSlot = index;
    button.setAttribute("aria-label", `州${slot}、${states[code].name_ja}`);
    button.setAttribute("aria-controls", `comparison-detail-${index}`);
    button.append(statusDot(index === 0 ? "target-dot" : "compare-dot"), `${slot} · ${code}`);
    button.addEventListener("click", () => {
      state.comparisonAnswer = index;
      render();
      ui.answer.scrollTop = 0;
    });
    tabs.append(button);
  });
  return tabs;
}

function renderAnswer() {
  ui.answer.hidden = !state.isAnswerRevealed;
  if (!state.isAnswerRevealed) {
    ui.answer.replaceChildren();
    renderedAnswer = null;
    return;
  }

  if (renderedAnswer !== state.question) {
    const comparing = state.question.length === 2;
    const cards = state.question.map((code, index) => {
      const card = stateCard(code, comparing ? index : undefined);
      if (comparing) card.id = `comparison-detail-${index}`;
      return card;
    });
    ui.answer.replaceChildren(...cards);
    if (comparing) ui.answer.prepend(comparisonAnswerTabs(state.question));
    ui.answer.scrollTop = 0;
    renderedAnswer = state.question;
  }

  for (const button of ui.answer.querySelectorAll("[data-answer-slot]")) {
    const active = Number(button.dataset.answerSlot) === state.comparisonAnswer;
    button.setAttribute("aria-pressed", String(active));
    byId(button.getAttribute("aria-controls")).hidden = !active;
  }
}

function setZoom(view, mode, buttons, dataAttribute) {
  view.svg.setAttribute("viewBox", mode === "northeast" ? map.northeastBox : map.fullBox);
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button.dataset[dataAttribute] === mode));
  }
}

function renderQuizMap() {
  const open = state.isMapOpen;
  const [first, second] = state.question;
  ui.mapPanel.classList.toggle("is-collapsed", !open);
  ui.mapPanel.inert = !open;
  ui.mapPanel.setAttribute("aria-hidden", String(!open));
  ui.toggleMap.setAttribute("aria-expanded", String(open));
  ui.toggleLabel.textContent = open ? "地図を隠す" : state.currentMode === "text" ? "地図をチラ見する" : "地図を表示";
  ui.targetLegend.textContent = second ? "州A" : "出題中の州";
  ui.compareLegend.hidden = !second;
  ui.neighborLegend.hidden = !first || !state.isAnswerRevealed || Boolean(second) || !states[first].neighbors.length;

  const neighbors = state.isAnswerRevealed && !second ? states[first].neighbors : [];
  for (const [code, node] of map.quiz.nodes) {
    node.classList.remove(...MAP_CLASSES);
    if (code === first) node.classList.add("state-target");
    else if (code === second) node.classList.add("state-compare");
    else if (neighbors.includes(code)) node.classList.add("state-neighbor");
    else node.classList.add("state-default");
  }

  const answerNames = state.isAnswerRevealed ? state.question.map((code) => states[code].name_ja).join("、") : "";
  map.quiz.svg.setAttribute("aria-label", answerNames ? `50州の地図。対象は${answerNames}` : "アメリカ合衆国の50州の地図");
  setZoom(map.quiz, state.quizZoom, ui.quizZoomButtons, "quizZoom");
}

function progressStats(record) {
  const stats = element("div", "progress-stats");
  const status = progressStyle(record);
  const label = element("p");
  label.append(statusDot(status.dotClass), status.label);
  stats.append(label);

  if (record) {
    const total = record.correct + record.miss;
    const results = element("dl");
    appendFact(results, "正答", record.correct);
    appendFact(results, "誤答", record.miss);
    appendFact(results, "正答率", total > 0 ? `${Math.round(record.correct * 100 / total)}%` : "—");
    appendFact(results, "前回", RESULT_LABELS[record.lastResult]);
    if (typeof record.updatedAt === "string") appendFact(results, "学習日", record.updatedAt);
    stats.append(results);
  }
  return stats;
}

function pickProgressState(code, fromSelect = false) {
  state.progressSelection = code;
  if (fromSelect && code && !map.northeastStates.has(code)) state.progressZoom = "full";
  render();
}

function renderProgressMap() {
  for (const [code, node] of map.progress.nodes) {
    const status = progressStyle(state.progress[code]);
    const selected = code === state.progressSelection;
    const inView = state.progressZoom === "full" || map.northeastStates.has(code);
    node.classList.remove(...MAP_CLASSES);
    node.classList.add(status.stateClass);
    node.classList.toggle("state-selected", selected);
    node.setAttribute("tabindex", inView ? "0" : "-1");
    node.setAttribute("aria-label", `${states[code].name_ja}（${code}）、${status.label}`);
    node.setAttribute("aria-pressed", String(selected));
  }
  setZoom(map.progress, state.progressZoom, ui.progressZoomButtons, "progressZoom");
  ui.progressSelect.value = state.progressSelection;

  if (renderedProgressSelection !== state.progressSelection || renderedProgressData !== state.progress) {
    const code = state.progressSelection;
    if (code) {
      ui.progressDetail.replaceChildren(progressStats(state.progress[code]), stateCard(code));
    } else {
      ui.progressDetail.replaceChildren(element("p", "", "地図をタップするか、一覧から州を選んでください。"));
    }
    renderedProgressSelection = code;
    renderedProgressData = state.progress;
  }
  ui.resetProgress.disabled = Object.keys(state.progress).length === 0;
}

function renderDialog(dialog, open) {
  if (open && !dialog.open) dialog.showModal();
  else if (!open && dialog.open) dialog.close();
}

function render() {
  const hasQuestion = state.question.length > 0;
  ui.quiz.dataset.mode = state.currentMode;
  ui.quiz.classList.toggle("is-map-collapsed", !state.isMapOpen);
  ui.quiz.classList.toggle("is-revealed", state.isAnswerRevealed);

  for (const button of ui.modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.currentMode));
  }
  ui.groupFilter.value = state.currentGroup;
  renderQuestion();
  renderQuizMap();
  renderAnswer();

  ui.unanswered.hidden = !hasQuestion || state.isAnswerRevealed;
  ui.ratings.hidden = !state.isAnswerRevealed;
  ui.resetFilter.hidden = hasQuestion;
  ui.ratingPrompt.textContent = state.question.length === 2 ? "2州まとめて自己評価" : "今回の手応えは？";
  ui.reveal.setAttribute("aria-expanded", String(state.isAnswerRevealed));

  const learned = Object.keys(state.progress).length;
  ui.studyMeter.value = learned;
  ui.studyCount.textContent = learned;
  ui.storageNotice.textContent = state.storageWarning;
  ui.storageNotice.hidden = !state.storageWarning;

  ui.autoZoom.checked = state.settings.autoZoom;
  ui.compareScope.value = state.settings.compareScope;
  if (state.dialog === "progress") renderProgressMap();
  renderDialog(ui.progressDialog, state.dialog === "progress");
  renderDialog(ui.settingsDialog, state.dialog === "settings");
}

function setupControls() {
  ui.groupFilter.add(new Option("全50州", "all"));
  GROUP_NAMES.forEach((name, index) => {
    const group = index + 1;
    ui.groupFilter.add(new Option(`Group ${group} · ${name}`, String(group)));
  });
  ui.groupFilter.add(new Option("苦手州のみ", "weak"));
  ui.progressSelect.add(new Option("州を選択", ""));
  for (const code of codes) ui.progressSelect.add(new Option(`${states[code].name_ja}（${code}）`, code));

  for (const button of ui.modeButtons) {
    button.addEventListener("click", () => {
      if (state.currentMode === button.dataset.mode) return;
      state.currentMode = button.dataset.mode;
      nextQuestion();
      render();
    });
  }

  ui.groupFilter.addEventListener("change", () => {
    state.currentGroup = ui.groupFilter.value;
    nextQuestion();
    render();
  });

  ui.resetFilter.addEventListener("click", () => {
    state.currentGroup = "all";
    nextQuestion();
    render();
    ui.questionTitle.focus({ preventScroll: true });
  });

  ui.toggleMap.addEventListener("click", () => {
    state.isMapOpen = !state.isMapOpen;
    render();
  });

  ui.reveal.addEventListener("click", () => {
    state.isAnswerRevealed = true;
    state.isMapOpen = true;
    render();
    ui.answer.focus({ preventScroll: true });
  });

  for (const button of ui.quizZoomButtons) {
    button.addEventListener("click", () => {
      state.quizZoom = button.dataset.quizZoom;
      render();
    });
  }

  for (const button of ui.progressZoomButtons) {
    button.addEventListener("click", () => {
      state.progressZoom = button.dataset.progressZoom;
      render();
    });
  }

  for (const button of ui.ratings.querySelectorAll("[data-result]")) {
    button.addEventListener("click", () => recordResult(button.dataset.result));
  }

  ui.progressButton.addEventListener("click", () => {
    state.dialog = "progress";
    state.progressZoom = "full";
    render();
  });

  ui.settingsButton.addEventListener("click", () => {
    state.dialog = "settings";
    render();
  });

  for (const dialog of [ui.progressDialog, ui.settingsDialog]) {
    const dismiss = () => {
      state.dialog = null;
      render();
    };
    dialog.querySelector("[data-close-dialog]").addEventListener("click", dismiss);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      dismiss();
    });
  }

  ui.progressSelect.addEventListener("change", () => pickProgressState(ui.progressSelect.value, true));

  ui.resetProgress.addEventListener("click", () => {
    if (!window.confirm("50州すべての学習履歴をリセットしますか？")) return;
    state.progress = {};
    writeStorage(PROGRESS_KEY, null);
    if (state.currentGroup === "weak") nextQuestion();
    render();
    ui.progressDialog.querySelector("[data-close-dialog]").focus({ preventScroll: true });
    if (state.storageWarning) {
      window.alert("端末に保存された履歴を削除できませんでした。");
    } else {
      announce("学習履歴をリセットしました。");
    }
  });

  ui.autoZoom.addEventListener("change", () => {
    state.settings.autoZoom = ui.autoZoom.checked;
    state.quizZoom = automaticZoom(state.question);
    writeStorage(SETTINGS_KEY, state.settings);
    render();
  });

  ui.compareScope.addEventListener("change", () => {
    state.settings.compareScope = ui.compareScope.value;
    writeStorage(SETTINGS_KEY, state.settings);
    if (state.currentMode === "compare" && !state.isAnswerRevealed) nextQuestion();
    render();
  });
}

function parseMap(text) {
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  const ids = [...svg.querySelectorAll("[id]")].map((node) => node.id);
  const fullBox = svg.getAttribute("viewBox");
  const northeastBox = svg.getAttribute("data-ne-viewbox");
  const validBox = (box) => {
    const values = box?.trim().split(/[\s,]+/).map(Number);
    return values?.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0;
  };

  if (
    svg.localName !== "svg" || svg.namespaceURI !== "http://www.w3.org/2000/svg"
    || ids.length !== codes.length || !codes.every((code) => ids.includes(code))
    || !validBox(fullBox) || !validBox(northeastBox)
  ) {
    throw new Error("Invalid state map");
  }
  return { svg, fullBox, northeastBox };
}

function mountMap(source, container, interactive) {
  const svg = document.importNode(source, true);
  svg.setAttribute("role", interactive ? "group" : "img");
  svg.setAttribute("aria-label", interactive ? "州を選べる進捗マップ" : "アメリカ合衆国の50州の地図");
  const nodes = new Map();

  for (const node of svg.querySelectorAll("[id]")) {
    const code = node.id;
    node.dataset.state = code;
    nodes.set(code, node);
    if (!interactive) continue;

    node.id = `progress-${code}`;
    node.setAttribute("role", "button");
    node.addEventListener("click", () => {
      pickProgressState(code);
      if (matchMedia("(max-width: 760px)").matches) {
        ui.progressDetail.scrollIntoView({ block: "nearest" });
      }
    });
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pickProgressState(code);
      }
    });
  }

  container.replaceChildren(svg);
  return { svg, nodes };
}

function statesInView(view, box) {
  const [x, y, width, height] = box.trim().split(/[\s,]+/).map(Number);
  const visible = new Set();
  for (const [code, node] of view.nodes) {
    const bounds = node.getBBox();
    if (bounds.width > 0 && bounds.x >= x && bounds.y >= y
      && bounds.x + bounds.width <= x + width && bounds.y + bounds.height <= y + height) {
      visible.add(code);
    }
  }
  return visible;
}

async function load() {
  if (location.protocol === "file:") {
    showLoadError("ローカルHTTPサーバー経由で開いてください。例として python3 -m http.server 8000 を実行し、http://localhost:8000/ を開けます。");
    return;
  }

  try {
    const [dataResponse, mapResponse] = await Promise.all([fetch("./data_states.json"), fetch("./us-map.svg")]);
    if (!dataResponse.ok || !mapResponse.ok) throw new Error("Missing quiz assets");
    const [data, mapText] = await Promise.all([dataResponse.json(), mapResponse.text()]);
    states = data;
    codes = Object.keys(states).sort();
    if (codes.length !== 50 || !codes.every((code) => /^[A-Z]{2}$/.test(code))) {
      throw new Error("Invalid state data");
    }

    const { svg, fullBox, northeastBox } = parseMap(mapText);
    const quiz = mountMap(svg, ui.quizMap, false);
    const progress = mountMap(svg, ui.progressMap, true);
    loadSavedData();
    setupControls();
    ui.app.hidden = false;
    map = { quiz, progress, fullBox, northeastBox, northeastStates: statesInView(quiz, northeastBox) };
    nextQuestion();
    render();

    ui.bootStatus.hidden = true;
    ui.settingsButton.disabled = false;
  } catch {
    ui.app.hidden = true;
    showLoadError("地図または州データを読み込めませんでした。必要なファイルを同じフォルダに置き、ローカルHTTPサーバーまたはGitHub Pages経由で開いてください。");
    return;
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      announce("オフライン用の準備ができませんでした。オンラインでクイズを利用できます。");
    });
  }
}

function showLoadError(message) {
  ui.bootStatus.textContent = message;
  ui.bootStatus.classList.add("is-error");
}

load();
