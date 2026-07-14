const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const htmlPath = path.join(__dirname, "notes-app.html");
const html = fs.readFileSync(htmlPath, "utf8");

function test(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

function loadCore() {
  const match = html.match(/\/\* NOTES_CORE_START \*\/([\s\S]*?)\/\* NOTES_CORE_END \*\//);
  assert(match, "HTML 中缺少 NOTES_CORE 测试标记");
  const sandbox = {
    console,
    crypto: {
      randomUUID: () => "fixed-test-id"
    },
    Date,
    Math,
    String,
    Array,
    JSON
  };
  vm.createContext(sandbox);
  vm.runInContext(`${match[1]}; this.__core = NotesCore;`, sandbox);
  return sandbox.__core;
}

const NotesCore = loadCore();

test("HTML 包含左右两块核心界面", () => {
  assert(html.includes('class="sidebar"'), "缺少左侧笔记列表区域");
  assert(html.includes('class="editor"'), "缺少右侧编辑区域");
  assert(html.includes('id="notesList"'), "缺少笔记列表容器");
  assert(html.includes('id="contentInput"'), "缺少正文编辑框");
});

test("新建笔记会补齐默认字段", () => {
  const note = NotesCore.createNote({ title: "  ", content: "正文" }, "2026-07-14T00:00:00.000Z");
  assert.strictEqual(note.id, "fixed-test-id");
  assert.strictEqual(note.title, "未命名笔记");
  assert.strictEqual(note.content, "正文");
  assert.strictEqual(note.createdAt, "2026-07-14T00:00:00.000Z");
  assert.strictEqual(note.updatedAt, "2026-07-14T00:00:00.000Z");
});

test("保存笔记会更新标题、内容和更新时间", () => {
  const notes = [
    NotesCore.createNote({ id: "a", title: "旧标题", content: "旧内容" }, "2026-07-14T00:00:00.000Z")
  ];
  const next = NotesCore.saveNote(notes, "a", { title: "新标题", content: "新内容" }, "2026-07-14T01:00:00.000Z");
  assert.strictEqual(next[0].title, "新标题");
  assert.strictEqual(next[0].content, "新内容");
  assert.strictEqual(next[0].updatedAt, "2026-07-14T01:00:00.000Z");
});

test("搜索会匹配标题和正文", () => {
  const notes = [
    NotesCore.createNote({ id: "a", title: "会议", content: "下周讨论路线图" }, "2026-07-14T01:00:00.000Z"),
    NotesCore.createNote({ id: "b", title: "灵感", content: "做一个笔记工具" }, "2026-07-14T02:00:00.000Z")
  ];
  assert.deepStrictEqual(NotesCore.filterNotes(notes, "路线").map((note) => note.id), ["a"]);
  assert.deepStrictEqual(NotesCore.filterNotes(notes, "灵感").map((note) => note.id), ["b"]);
});

test("删除当前笔记后会选择相邻笔记", () => {
  const notes = [
    NotesCore.createNote({ id: "a", title: "A" }, "2026-07-14T03:00:00.000Z"),
    NotesCore.createNote({ id: "b", title: "B" }, "2026-07-14T02:00:00.000Z"),
    NotesCore.createNote({ id: "c", title: "C" }, "2026-07-14T01:00:00.000Z")
  ];
  assert.strictEqual(NotesCore.selectAfterDelete(notes, "b"), "c");
  assert.deepStrictEqual(NotesCore.deleteNote(notes, "b").map((note) => note.id), ["a", "c"]);
});

test("损坏的本地存储内容会安全回退为空数组", () => {
  const parsed = NotesCore.parseStoredNotes("{bad json");
  assert(Array.isArray(parsed));
  assert.strictEqual(parsed.length, 0);
  assert.deepStrictEqual(NotesCore.parseStoredNotes(JSON.stringify([{ id: "x", title: "X" }])).map((note) => note.id), ["x"]);
});

test("today hot button exists in the HTML", () => {
  assert(html.includes('id="hotButton"'), "missing today hot button");
  assert(html.includes('id="hotStatus"'), "missing today hot status");
});

test("today hot content is formatted as a note", () => {
  const content = NotesCore.buildHotNoteContent({
    items: [
      {
        title: "商汤开源视觉模型",
        source: "SenseTime",
        summary: "统一处理 OCR、检测和分割等视觉任务。",
        url: "https://example.com/hot"
      }
    ]
  }, "2026-07-14T08:00:00.000Z");

  assert(content.includes("今日热点 · 2026-07-14"));
  assert(content.includes("共 1 条"));
  assert(content.includes("商汤开源视觉模型"));
  assert(content.includes("SenseTime"));
  assert(content.includes("https://example.com/hot"));
});

test("today hot note is updated once per day instead of duplicated", () => {
  const notes = [
    NotesCore.createNote({ id: "a", title: "普通笔记", content: "保留" }, "2026-07-14T00:00:00.000Z")
  ];
  const first = NotesCore.upsertHotNote(notes, {
    items: [{ title: "第一版热点" }]
  }, "2026-07-14T08:00:00.000Z");
  const second = NotesCore.upsertHotNote(first.notes, {
    items: [{ title: "第二版热点" }]
  }, "2026-07-14T09:00:00.000Z");

  assert.strictEqual(first.notes.length, 2);
  assert.strictEqual(second.notes.length, 2);
  assert.strictEqual(second.activeId, first.activeId);
  const active = second.notes.find((note) => note.id === second.activeId);
  assert(active.content.includes("第二版热点"));
  assert.strictEqual(active.hotDate, "2026-07-14");
});
