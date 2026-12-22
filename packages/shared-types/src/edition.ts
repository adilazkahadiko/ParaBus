import { readFileSync } from "node:fs";

export type Edition = "public" | "production";

export function parseEdition(value: unknown): Edition {
  if (value === "public" || value === "production") return value;
  throw new Error("Edition must be public or production");
}

function readEdition(): Edition {
  let text: string;
  try {
    text = readFileSync(new URL("../../../release-build-info.json", import.meta.url), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "production";
    throw error;
  }
  const metadata = JSON.parse(text);
  return metadata.edition === undefined ? "production" : parseEdition(metadata.edition);
}

export const edition = readEdition();
export const editionName: "Public Edition" | "Production Edition" = edition === "public"
  ? "Public Edition" : "Production Edition";
export const botLimits = Object.freeze(edition === "public"
  ? { rx: 1, tx: 1, total: 2 }
  : { rx: 24, tx: 22, total: 24 });
export const publicReceiverLimit = edition === "public" ? 4 : null;
