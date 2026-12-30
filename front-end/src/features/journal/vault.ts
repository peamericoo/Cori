// Only encrypted envelopes leave the browser. Keys and cleartext live for one open journal.
import { request } from "../portal/api";

const path = "/v1/patient/journal";
export const headerId = "00000000-0000-0000-0000-000000000000";
const encoder = new TextEncoder();
const marker = "cori.journal.v1";
export const moods = ["Muito mal", "Mal", "Mais ou menos", "Bem", "Muito bem"] as const;
export const feelings = [
  "Alegria",
  "Tristeza",
  "Calma",
  "Ansiedade",
  "Gratidão",
  "Raiva",
  "Medo",
  "Esperança",
  "Cansaço",
  "Alívio",
  "Solidão",
  "Confusão",
];
export const influences = [
  "Sono",
  "Família",
  "Trabalho",
  "Estudos",
  "Saúde",
  "Amigos",
  "Relações",
  "Dinheiro",
  "Rotina",
  "Tempo para mim",
];

export type Page = {
  created: string;
  mood: number | null;
  feelings: string[];
  influences: string[];
  body: string;
  pinned: boolean;
  archived: boolean;
};
export type Entry = Page & { id: string; revision: number };
export type Box = { entry_id: string; revision: number; envelope: string };
export type Vault = { owner: string; key: CryptoKey; salt: Uint8Array<ArrayBuffer> };

function pack(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
function unpack(encoded: string) {
  return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
}
function aad(owner: string, id: string, revision: number) {
  return encoder.encode(JSON.stringify([marker, owner, id, revision]));
}
export async function unlock(owner: string, phrase: string, header?: Box): Promise<Vault> {
  const salt = header
    ? unpack(header.envelope).slice(0, 16)
    : crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(phrase.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, hash: "SHA-256", iterations: 600000 },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const vault = { owner, key, salt };
  if (
    header &&
    (header.entry_id !== headerId ||
      header.revision !== 1 ||
      (await open(vault, header)) !== marker)
  )
    throw Error("Diário indisponível");
  return vault;
}

export async function seal(vault: Vault, id = headerId, revision = 1, page?: Page): Promise<Box> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(page ? JSON.stringify(page) : marker);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(vault.owner, id, revision) },
    vault.key,
    data,
  );
  const bytes = new Uint8Array(28 + encrypted.byteLength);
  bytes.set(vault.salt);
  bytes.set(iv, 16);
  bytes.set(new Uint8Array(encrypted), 28);
  if (bytes.length > 2097152)
    throw Object.assign(new Error("Registro extenso."), { statusCode: 413 });
  return { entry_id: id, revision, envelope: pack(bytes) };
}

async function open(vault: Vault, box: Box) {
  const raw = unpack(box.envelope);
  if (!vault.salt.every((b, i) => raw[i] === b)) throw Error("Diário indisponível");
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: raw.slice(16, 28),
      additionalData: aad(vault.owner, box.entry_id, box.revision),
    },
    vault.key,
    raw.slice(28),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(plain);
}
export async function readEntry(vault: Vault, box: Box): Promise<Entry> {
  const page: Page = JSON.parse(await open(vault, box));
  return { ...page, id: box.entry_id, revision: box.revision };
}
export async function loadBoxes(token: string) {
  const boxes: Box[] = [];
  for (;;) {
    const last = boxes.at(-1)?.entry_id;
    const batch = await request<Box[]>(
      token,
      path + (last ? "?after=" + encodeURIComponent(last) : ""),
    );
    if (!batch.length) return boxes;
    if (last && batch[0].entry_id <= last) throw Error("Ordem inválida");
    boxes.push(...batch);
  }
}
export async function storeBox(token: string, box: Box) {
  const { entry_id, ...data } = box;
  return request<Box>(token, path + "/" + encodeURIComponent(entry_id), "PUT", data);
}
