import { localPortuguese, punctuate, type Engine } from "../src/features/journal/speech";

test("never starts browser dictation unless local Portuguese is verified", async () => {
  const web = jest.fn();
  expect(await localPortuguese(web as unknown as Engine)).toBeNull();
  expect(web).not.toHaveBeenCalled();
  const accessible = jest.fn().mockResolvedValue("downloadable");
  const speech = class {
    static available = accessible;
    get processLocally() {
      return true;
    }
    set processLocally(_value: boolean) {}
  };
  expect(await localPortuguese(speech as unknown as Engine)).toBeNull();
  expect(accessible).toHaveBeenCalledWith({ langs: ["pt-BR"], processLocally: true });
  accessible.mockResolvedValue("available");
  expect(await localPortuguese(speech as unknown as Engine)).toMatchObject({
    lang: "pt-BR",
    processLocally: true,
    continuous: true,
    interimResults: true,
  });
});
test("Portuguese accents, pauses and dictated punctuation", () => {
  expect(punctuate("hoje vírgula estou bem ponto final amanhã também")).toBe(
    "Hoje, estou bem. Amanhã também.",
  );
  expect(punctuate("como foi ponto de interrogação")).toBe("Como foi?");
  expect(punctuate("ótimo!")).toBe("Ótimo!");
  expect(punctuate(" ")).toBe("");
});
