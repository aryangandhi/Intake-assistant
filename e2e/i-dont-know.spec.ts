import { test, expect, type Page, type BrowserContext } from "@playwright/test";

// Frontend system tests for spec section 8, Current medications: the "I don't know" option.
// They drive the real patient portal and EMR through the UI, and fail until the feature is built.
//
// Test hooks the UI is expected to provide (so the tests can find the new controls):
//   data-testid="med-row"                      one per medication row
//   data-testid="unknown-name|unknown-dose|unknown-unit|unknown-frequency"
//                                              the small "I don't know" button beside each box
//   data-testid="unknown-<field>-change"       the Change control on a part marked "I don't know"
//   checkbox labelled "I take medications but I don't know their names"   the whole-list choice
// A part marked unknown shows the words "I don't know" in the row, and the summary bullet and
// Flagged / missing item say that the patient "does not know the dose" (or unit, frequency, name).

const PASSWORD = "password";
const THANK_YOU = "Thank you, your intake form has been sent to your care team.";

async function loginWith(page: Page, email: string) {
  await page.getByLabel(/email/i).first().fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /log in|sign in/i }).click();
}

async function openFromEmail(context: BrowserContext, page: Page, linkName: RegExp) {
  const [popup] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: linkName }).click()]);
  await popup.waitForLoadState();
  return popup;
}

/** Signs in as Jane Doe through the inbox and opens the Current medications step of her intake form. */
async function openMedicationsStep(page: Page, context: BrowserContext) {
  await page.goto("/inbox");
  await loginWith(page, "jane.doe@example.com");
  await page.getByRole("link", { name: /Action needed: Complete your new patient intake form/ }).click();
  const mcc = await openFromEmail(context, page, /Open MyConnectedCare/);
  await mcc.getByRole("link", { name: /Questionnaires/ }).click();
  await mcc.getByRole("link", { name: "Start Intake Form" }).click();
  await mcc.waitForLoadState("networkidle");
  for (let i = 0; i < 10 && !(await mcc.locator("#in-med_list").count()); i++) {
    await mcc.getByRole("button", { name: "Next →" }).click();
  }
  await expect(mcc.locator("#in-med_list")).toBeVisible();
  return mcc;
}

async function oncologistOpensLatestIntake(page: Page, patient: string) {
  await page.goto("/emr");
  if (page.url().includes("/login")) await loginWith(page, "oncologist@wrhn-demo.ca");
  await page.getByRole("link", { name: patient }).click();
  await page.getByRole("link", { name: "Oncology New Patient Intake" }).first().click();
  await expect(page.getByRole("heading", { name: "Oncology New Patient Intake" })).toBeVisible();
}

const medRow = (page: Page) => page.getByTestId("med-row").first();

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/reset")).ok()).toBeTruthy();
});

test("Each medication part has an I don't know button that marks it unknown, and Next does not pause", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const row = medRow(mcc);
  await mcc.locator("#in-med_list").fill("Metformin");

  await row.getByTestId("unknown-dose").click();
  await row.getByTestId("unknown-unit").click();
  await row.getByTestId("unknown-frequency").click();

  // Each marked part shows "I don't know" instead of a value.
  await expect(row.getByTestId(/^unknown-box-/)).toHaveCount(3);
  await expect(row.getByTestId("unknown-box-dose")).toContainText("I don't know");
  await expect(row.getByTestId("unknown-box-unit")).toContainText("I don't know");
  await expect(row.getByTestId("unknown-box-frequency")).toContainText("I don't know");
  // It is a real answer: no "Please add the dose" notice and no spelling question.
  await mcc.getByRole("heading", { name: "Current medications" }).click();
  await expect(mcc.getByTestId("dose-gap")).toHaveCount(0);
  await expect(mcc.getByTestId("name-warning")).toHaveCount(0);

  // Screenshot of the new option in the patient portal (the sticky help bar would cover the row).
  await mcc.evaluate(() => document.querySelectorAll("*").forEach((el) => { if (["sticky", "fixed"].includes(getComputedStyle(el).position) && el.tagName !== "BODY") (el as HTMLElement).style.position = "static"; }));
  await mcc.screenshot({ path: "docs/screenshots/medication-i-dont-know.png", fullPage: true });

  await mcc.getByRole("button", { name: "Next →" }).click();
  await expect(mcc.locator("#in-med_list")).toHaveCount(0);

  // Autosave keeps the unknown answers across a reload.
  await mcc.getByRole("button", { name: "Current medications" }).click();
  await expect(mcc.locator("#in-med_list")).toBeVisible();
  await mcc.reload();
  await mcc.waitForLoadState("networkidle");
  await mcc.getByRole("button", { name: "Current medications" }).click();
  await expect(mcc.locator("#in-med_list")).toHaveValue("Metformin");
  await expect(mcc.getByTestId("med-row").first().getByTestId(/^unknown-box-/)).toHaveCount(3);
});

test("A medication answered I don't know is not listed on the review step, and the form still sends", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const row = medRow(mcc);
  await mcc.locator("#in-med_list").fill("Metformin");
  await row.getByTestId("unknown-dose").click();
  await row.getByTestId("unknown-unit").click();
  await row.getByTestId("unknown-frequency").click();

  await mcc.getByRole("button", { name: "Review and send" }).click();
  // Other steps are blank, so the review step still warns; the medications question must not be one of them.
  await expect(mcc.getByText(/questions are not answered yet/)).toBeVisible();
  await expect(mcc.getByRole("button", { name: /^Current medications:/ })).toHaveCount(0);

  await mcc.getByRole("button", { name: "Send to my care team" }).click();
  await expect(mcc.getByRole("heading", { name: THANK_YOU })).toBeVisible();
});

test("Change clears an I don't know answer so a real value can be entered", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const row = medRow(mcc);
  await mcc.locator("#in-med_list").fill("Metformin");

  await row.getByTestId("unknown-dose").click();
  await expect(row.getByTestId("unknown-box-dose")).toContainText("I don't know");
  await row.getByTestId("unknown-dose-change").click();
  await expect(row.getByTestId("unknown-box-dose")).toHaveCount(0);

  await mcc.locator("#in-med_list-0-dose").fill("500");
  await mcc.locator("#in-med_list-0-unit").selectOption("mg");
  await mcc.locator("#in-med_list-0-frequency").fill("twice a day");
  await expect(row.getByTestId(/^unknown-box-/)).toHaveCount(0);

  // A real dose and unit are saved normally.
  await mcc.getByRole("button", { name: "Next →" }).click();
  await expect(mcc.locator("#in-med_list")).toHaveCount(0);
  await mcc.getByRole("button", { name: "Current medications" }).click();
  await expect(mcc.locator("#in-med_list-0-dose")).toHaveValue("500");
  await expect(mcc.getByTestId("dose-gap")).toHaveCount(0);
});

test("The whole-list I don't know choice is available, moves to the next step, and never means taking no medications", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const unknownList = mcc.getByLabel("I take medications but I don't know their names");

  // Checking the whole-list choice answers the question, so the form moves on.
  await expect(unknownList).toBeVisible();
  await unknownList.click(); // click, not check(): the box advances to the next step and unmounts
  await expect(mcc.getByRole("heading", { name: "Medical history" })).toBeVisible();

  // The choice was kept, and is distinct from "I don't take any medications".
  await mcc.getByRole("button", { name: "Current medications" }).click();
  const none = mcc.getByLabel("I don't take any medications");
  await expect(unknownList).toBeChecked();
  await expect(none).not.toBeChecked();

  // Checking "none" also moves on, and clears the unknown choice.
  await none.click();
  await expect(mcc.getByRole("heading", { name: "Medical history" })).toBeVisible();
  await mcc.getByRole("button", { name: "Current medications" }).click();
  await expect(none).toBeChecked();
  await expect(unknownList).not.toBeChecked();

  // Either choice counts as an answer on the review step.
  await mcc.getByRole("button", { name: "Review and send" }).click();
  await expect(mcc.getByRole("button", { name: /^Current medications:/ })).toHaveCount(0);
});

test("A misspelt row hidden behind the whole-list I don't know choice does not trap the patient", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  await mcc.locator("#in-med_list").fill("meform");
  await mcc.locator("#in-med_list-0-dose").click();
  await expect(mcc.getByTestId("name-warning")).toBeVisible();

  // The whole-list choice hides the rows (and their spelling question), so nothing may send the patient back to them.
  await mcc.getByLabel("I take medications but I don't know their names").click();
  await expect(mcc.getByRole("heading", { name: "Medical history" })).toBeVisible();
  await mcc.getByRole("button", { name: "Next →" }).click();
  await expect(mcc.getByText(/^Step 6 of/)).toBeVisible();
  await mcc.getByRole("button", { name: "Review and send" }).click();
  await expect(mcc.getByRole("button", { name: "Send to my care team" })).toBeVisible();
  await mcc.getByRole("button", { name: "Save and finish later" }).click();
  await expect(mcc).toHaveURL(/saved=1/);
});

test("I don't know for the medication name skips the spelling question and does not pause the form", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const row = medRow(mcc);
  await mcc.locator("#in-med_list").fill("meform");

  await row.getByTestId("unknown-name").click();
  // Leaving the name area would normally ask about the misspelling; an unknown name must not.
  await mcc.locator("#in-med_list-0-dose").click();
  await expect(mcc.getByTestId("name-warning")).toHaveCount(0);

  await mcc.getByRole("button", { name: "Next →" }).click();
  await expect(mcc.locator("#in-med_list")).toHaveCount(0);
});

test("An unknown dose reaches the oncologist's raw data, summary flags and clinic note", async ({ page, context }) => {
  const mcc = await openMedicationsStep(page, context);
  const row = medRow(mcc);
  await mcc.locator("#in-med_list").fill("Metformin");
  await row.getByTestId("unknown-dose").click();
  await row.getByTestId("unknown-unit").click();
  await mcc.locator("#in-med_list-0-frequency").fill("twice a day");

  for (let i = 0; i < 15 && !(await mcc.getByRole("button", { name: "Send to my care team" }).count()); i++) {
    await mcc.getByRole("button", { name: "Next →" }).click();
  }
  await mcc.getByRole("button", { name: "Send to my care team" }).click();
  await expect(mcc.getByRole("heading", { name: THANK_YOU })).toBeVisible();

  const emr = await context.newPage();
  await oncologistOpensLatestIntake(emr, "Doe, Jane");
  await expect(emr.getByText("AI Summary (point form)")).toBeVisible({ timeout: 30_000 });

  // Raw form data keeps the unknown parts.
  await expect(emr.locator("#raw-med_list")).toContainText("Metformin");
  await expect(emr.locator("#raw-med_list")).toContainText("I don't know");

  // The summary and the flagged items say the patient does not know the dose, and never that they take nothing.
  await expect(emr.getByText(/Patient takes Metformin but does not know the dose/i)).toBeVisible();
  await expect(emr.getByRole("button", { name: /^Patient does not know the dose or unit for Metformin/ })).toBeVisible();
  await expect(emr.getByText(/takes no medications/i)).toHaveCount(0);

  // The clinic note gets the same statement.
  await emr.getByRole("button", { name: "Copy to clinic note" }).click();
  await expect(emr.locator("#currentMedications")).toHaveValue(/does not know the dose/i);
});

test("The nurse PowerForm offers the same I don't know options", async ({ page }) => {
  await page.goto("/intake-assistant");
  await loginWith(page, "nurse@wrhn-demo.ca");
  await page.getByRole("link", { name: "Upcoming intakes" }).click();
  await page.getByRole("link", { name: "Doe, Jane" }).click();
  await page.getByRole("link", { name: "Start PowerForm" }).click();
  await page.waitForLoadState("networkidle");

  const row = medRow(page);
  await expect(row.getByTestId("unknown-name")).toBeVisible();
  await expect(row.getByTestId("unknown-dose")).toBeVisible();
  await expect(row.getByTestId("unknown-unit")).toBeVisible();
  await expect(row.getByTestId("unknown-frequency")).toBeVisible();
  await page.getByLabel("I take medications but I don't know their names").check();
  await expect(page.getByLabel("I don't take any medications")).not.toBeChecked();
});
