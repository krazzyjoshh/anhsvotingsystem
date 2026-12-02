const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = process.env.BROWSER_BASE_URL || "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname), "Browser recovery checks require a local server.");

(async () => {
  const browser = await chromium.launch(process.env.BROWSER_EXECUTABLE
    ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: "msedge" });
  try {
    for (const address of ["", "saved-election-address"]) {
      const context = await browser.newContext();
      await context.route("**/*", (route) => new URL(route.request().url()).origin === new URL(origin).origin ? route.continue() : route.abort());
      let resumed = 0, reads = 0;
      const errors = [];
      const state = { published: Boolean(address), publishingIncomplete: true, chainStatus: 0,
        electionAddress: address, wallet: "wallet", programId: "program", balance: 0,
        positions: 2, tokens: 13, totalTokens: 13, tokensRegistered: address ? 6 : null,
        estimate: { publish: 0.1, perVoter: 0.01, allVoters: 0.13 },
        job: { running: false, done: 6, total: 13, step: "Registering tokens", error: "Publishing was interrupted." } };
      // Every API request is mocked. No election, wallet or real voter is used.
      await context.route("**/api/**", async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        let data;
        if (pathname === "/api/admin/me") data = { id: 1, email: "test@example.invalid" };
        else if (pathname === "/api/admin/stats") data = { students: 13, tokens: 13, voted: 0, status: "pending", published: true };
        else if (pathname === "/api/admin/results") data = { published: false, positions: [] };
        else if (pathname === "/api/admin/election/settings") data = {
          title: "Recovery Test", schoolYear: "SY 2026-2027", periodStart: "", periodEnd: "", announcement: "", published: true,
        };
        else if (pathname === "/api/admin/blockchain/publish") {
          assert.equal(route.request().method(), "POST"); resumed++;
          state.job = { ...state.job, running: true, error: "" };
          data = { ok: true, job: state.job };
        } else if (pathname === "/api/admin/blockchain") {
          if (resumed && ++reads > 1) {
            Object.assign(state, { publishingIncomplete: false, published: true, tokensRegistered: 13, electionAddress: "saved-election-address" });
            state.job = { running: false, done: 13, total: 13, step: "Done", error: "" };
          }
          data = state;
        } else throw new Error(`Unexpected API request: ${pathname}`);
        await route.fulfill({ status: pathname.endsWith("/publish") ? 202 : 200, contentType: "application/json", body: JSON.stringify(data) });
      });
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (dialog) => dialog.accept());
      await page.addInitScript(() => localStorage.setItem("adminToken", "mock-test-session"));
      await page.goto(`${origin}/admin/blockchain`);
      const resume = page.getByRole("button", { name: "Resume publishing", exact: true });
      await resume.waitFor(); assert.equal(await resume.isEnabled(), true);
      assert.equal(await page.getByLabel("Election title", { exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Open voting", exact: true }).count(), 0);
      await resume.click();
      await page.getByRole("button", { name: "Open voting", exact: true }).waitFor();
      assert.equal(resumed, 1); assert.deepEqual(errors, []);
      await context.close();
    }
    console.log("PASS: interrupted jobs with and without a saved address show Resume publishing, preserve locked metadata, and switch to status controls only after completion. Zero balance permits reconciliation. All API calls mocked.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
