import { rememberOfficeTarget, takeOfficeTarget } from "../src/shared/officeTarget";
it("passes an office target once without including the key in the route", () => {
  const target = "aaaaaaaa-1111-2222-3333-444444444444";
  expect(rememberOfficeTarget("owner", "session", target)).toBe("/psicologo/agenda");
  expect(takeOfficeTarget("owner", "session")).toBe(target);
  expect(takeOfficeTarget("owner", "session")).toBeNull();
  expect(rememberOfficeTarget("owner", "form", "../agenda")).toBeNull();
  expect(rememberOfficeTarget("owner", "session", target)).toBe("/psicologo/agenda");
  expect(takeOfficeTarget("other", "session")).toBeNull();
  expect(takeOfficeTarget("owner", "session")).toBeNull();
  expect(rememberOfficeTarget("owner", "form", target)).toBe("/psicologo/formularios");
  expect(takeOfficeTarget("owner", "session")).toBeNull();
  const clock = jest.spyOn(Date, "now").mockReturnValue(0);
  try {
    rememberOfficeTarget("owner", "intake", target);
    clock.mockReturnValue(60000);
    expect(takeOfficeTarget("owner", "intake")).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
