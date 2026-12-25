import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const url = "http://localhost:5173";
test("mobile welcome, draft, theme and drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(page.getByRole("heading", { name: /Hello/ })).toBeVisible();
  await page.getByTitle("Toggle theme").click();
  await expect(page.locator("html")).toHaveClass("dark");
  await page.screenshot({ path: "../.local/mobile.png" });
  await page.getByText("Help me debug my code").click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
    /debug/,
  );
  await page.getByLabel("Send", { exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTitle("Open sidebar").click();
  await expect(page.getByText("Archived chats")).toBeVisible();
});
test("local verification, sign-in, upload and history", async ({ page }) => {
  test.skip(
    process.env.LOCAL_MAIL_TEST !== "1",
    "Requires dedicated development mailbox",
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      !/Failed to load resource:.*(401|409)/.test(msg.text())
    )
      errors.push(msg.type());
  });
  const email = randomUUID() + "@gmail.com",
    password = randomUUID();
  await page.goto(url);
  await page.getByText("Sign in", { exact: true }).click();
  const form = page.locator("dialog form");
  await page.getByText("Create account").click();
  const submit = form.getByRole("button");
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText("Please enter your name.");
  await form.getByLabel("Given name").fill("  Browser test  ");
  await form.getByLabel("Email").fill("bad@");
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Please enter a valid email address.",
  );
  await form.getByLabel("Email").fill("  " + email.toUpperCase() + "  ");
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Please enter your password.",
  );
  await form.getByLabel("Password").fill("short");
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Password must be 10 to 128 characters.",
  );

  await form.getByLabel("Password").fill(password);
  await form.getByRole("button").click();
  await expect(form.getByRole("button")).toHaveText("Sign in");
  await expect(page.locator("dialog [role=status]")).toContainText(
    "Account created successfully!",
  );
  await expect(page.locator("dialog [role=status]")).toContainText(
    ".local/mail.txt",
  );
  await page.getByText("Create account", { exact: true }).click();
  await form.getByLabel("Given name").fill("Duplicate");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill(randomUUID());
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "An account with this email already exists.",
  );
  await page.locator("dialog").getByText("Sign in", { exact: true }).click();
  await page.getByText("Resend verification").click();
  await submit.click();
  await expect(submit).toHaveText("Sign in");
  const link = readFileSync("../.local/mail.txt", "utf8");
  if (!link.startsWith(url + "/#verify/")) throw Error("Unexpected mailbox");

  await page.goto(link);
  await expect(submit).toHaveText("Verify email");
  await form.getByLabel("Password").fill(password);
  await form.getByRole("button").click();
  await expect(submit).toHaveText("Sign in");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill(randomUUID());
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Invalid email or password.",
  );
  await form.getByLabel("Password").fill(password);
  await form.getByRole("button").click();
  await expect(page.getByText("Browser test")).toBeVisible();
  await expect(page).toHaveURL(url + "/dashboard");
  await page.reload();
  await expect(page.getByText("Browser test")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({
    name: "hello.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await expect(page.getByTitle("Delete document")).toBeVisible();
  await page.reload();
  await expect(page.getByTitle("Delete document")).toBeVisible();
  await page.route("**/api/chat/stream", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({ error: "Offline test" }) + "\n",
    }),
  );
  await page.locator("textarea").fill("Summarize this");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Offline test");
  await expect(page.locator("textarea")).toHaveValue("Summarize this");
  await page.getByTitle("Conversation options").click();
  await form.locator("input").fill("Test conversation");
  await form.getByText("Rename").click();
  await expect(page.locator("header")).toContainText("Test conversation");
  await page.getByText("Browser test").click();
  await page.getByText("Sign out").click();
  await expect(page.getByText("Sign in", { exact: true })).toBeVisible();
  await page.goto(url + "/dashboard");
  await expect(page).toHaveURL(url + "/");
  await expect(page.locator("dialog")).toBeVisible();
  await page.getByText("Forgot password?").click();
  await form.getByLabel("Email").fill(email);
  await submit.click();
  await expect(submit).toHaveText("Sign in");
  const reset = readFileSync("../.local/mail.txt", "utf8");
  if (!reset.startsWith(url + "/#reset/")) throw Error("Reset link missing");
  await page.goto(reset);
  await expect(submit).toHaveText("Reset password");
  const next = randomUUID();
  await form.getByLabel("Password").fill(next);
  await submit.click();
  await expect(submit).toHaveText("Sign in");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill(password);
  await submit.click();
  await expect(form.getByRole("alert")).toHaveText(
    "Invalid email or password.",
  );
  await form.getByLabel("Password").fill(next);
  await submit.click();
  await expect(page).toHaveURL(url + "/dashboard");
  await expect(page.getByText("Browser test")).toBeVisible();
  expect(errors).toEqual([]);
});

test("second domain, single submit and protected chat", async ({ page }) => {
  test.skip(
    process.env.LOCAL_MAIL_TEST !== "1",
    "Requires dedicated development mailbox",
  );
  const email = randomUUID() + "+test@example.org",
    password = randomUUID();
  await page.goto(url + "/c/1");
  await expect(page).toHaveURL(url + "/");
  await expect(page.locator("dialog")).toBeVisible();
  await page.getByText("Create account").click();
  const form = page.locator("dialog form");
  await form.getByLabel("Given name").fill("Second test");
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill(password);
  let submissions = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/auth/register")) submissions++;
  });
  await form.evaluate((el) => {
    (el as HTMLFormElement).requestSubmit();
    (el as HTMLFormElement).requestSubmit();
  });
  await expect(form.getByRole("button")).toHaveText("Sign in");
  expect(submissions).toBe(1);
  const link = readFileSync("../.local/mail.txt", "utf8");
  if (!link.startsWith(url + "/#verify/"))
    throw Error("Missing verification link");
  await page.goto(link);
  await expect(form.getByRole("button")).toHaveText("Verify email");
  await form.getByLabel("Password").fill(password);
  await form.getByRole("button").click();
  await expect(form.getByRole("button")).toHaveText("Sign in");
  await form.getByLabel("Password").fill(password);
  await form.getByRole("button").click();
  await expect(page).toHaveURL(url + "/dashboard");
  await expect(page.getByText("Second test")).toBeVisible();
  await page.getByText("Second test").click();
  await page.getByText("Sign out").click();
  await expect(page).toHaveURL(url + "/");
});
