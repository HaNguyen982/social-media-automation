const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const assert = require("node:assert/strict");
const test = require("node:test");
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const statusFile = join(__dirname, "../src/components/posts/publishing-status.tsx");
const compiled = ts.transpileModule(readFileSync(statusFile, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText;
const exportsObject = {};
runInNewContext(compiled, { require, exports: exportsObject }, { filename: statusFile });
const { PublishingStatus } = exportsObject;

test("T03-13 renders the backend blocker on the shared list and detail status component", () => {
  const markup = renderToStaticMarkup(createElement(PublishingStatus, {
    eligibility: {
      code: "MEDICAL_VERIFICATION_REQUIRED",
      eligible: false,
      message: "Chờ xác minh y khoa.",
    },
  }));
  assert.match(markup, /Chờ xác minh y khoa\./);
  assert.doesNotMatch(markup, /Chưa đủ điều kiện/);
  assert.match(renderToStaticMarkup(createElement(PublishingStatus)), /Chưa nhận được trạng thái xuất bản từ Backend/);

  const postsManager = readFileSync(join(__dirname, "../src/components/posts/posts-manager.tsx"), "utf8");
  assert.match(postsManager, /<PublishingStatus eligibility=\{post\.publishingEligibility\}/);
  assert.match(postsManager, /<PublishingStatus eligibility=\{selectedPost\.publishingEligibility\}/);
});
