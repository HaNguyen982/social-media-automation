const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require(process.argv[2]);

async function main() {
  const fixture = JSON.parse(readFileSync(0, "utf8"));
  const [name, value] = fixture.cookie.split("=");
  const browser = await chromium.launch({ executablePath: process.argv[3], chromiumSandbox: true });
  try {
    const context = await browser.newContext();
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin === fixture.url) return route.continue();
      return route.abort();
    });
    await context.addCookies([{ name, value, url: fixture.url, httpOnly: true }]);
    const page = await context.newPage();
    await page.goto(`${fixture.url}/calendar`);
    await page.getByText("Chưa có lịch.").waitFor();
    await page.getByLabel("Chủ đề").fill("Chủ đề kiểm thử Calendar");
    await page.getByLabel("Thời điểm Việt Nam (UTC+7)").fill("2029-05-01T10:15");
    await page.getByRole("button", { name: "Lưu lịch" }).click();
    await page.getByText("Đã lưu lịch.").waitFor();
    await page.getByText("Chủ đề kiểm thử Calendar").waitFor();
    await page.reload();
    await page.getByText("Chủ đề kiểm thử Calendar").waitFor();
    assert.equal(await page.getByRole("button", { name: "Hủy lịch" }).count(), 1);
    console.log("PASS: Calendar submission and reload in Chrome on Next fixture");

    await page.goto(`${fixture.url}/knowledge`);
    await page.getByText("Fixture Tây y").waitFor();
    await page.getByText("Fixture Đông y").waitFor();
    await page.getByLabel("Lọc loại mục").selectOption("DISEASE");
    await page.getByLabel("Lọc nhóm y học").selectOption("WESTERN");
    await page.getByRole("button", { name: "Tìm" }).click();
    await page.getByText("Fixture Tây y").waitFor();
    await page.getByText("Fixture Đông y").waitFor({ state: "detached" });
    console.log("PASS: Knowledge tradition and kind filters render API fixture results");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
