import { access, appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const runtime = "nodejs";

/**
 * Appends saved cards to an Obsidian vault on this machine. Every write stays inside
 * `<OBSIDIAN_VAULT>/<OBSIDIAN_FOLDER>` (default "Morph"), so your own notes are never touched.
 */
function config() {
  const vault = process.env.OBSIDIAN_VAULT?.trim();
  if (!vault) return null;
  const folder = (process.env.OBSIDIAN_FOLDER || "Morph").replace(/^[/\\]+|[/\\]+$/g, "");
  return {
    vault: path.resolve(vault.replace(/^~(?=$|\/)/, process.env.HOME ?? "~")),
    folder,
    autosave: process.env.OBSIDIAN_AUTOSAVE !== "false",
  };
}

const bodySchema = z.object({
  file: z.string().min(4).max(200),
  header: z.string().max(4000),
  content: z.string().min(1).max(20_000),
});

export async function GET() {
  const c = config();
  if (!c) return Response.json({ enabled: false });
  const exists = await access(c.vault).then(
    () => true,
    () => false,
  );
  return Response.json({ enabled: exists, autosave: c.autosave, vault: path.basename(c.vault), folder: c.folder });
}

/** A page of another site, open in a browser on this Mac, could otherwise write into the vault. */
function fromThisPage(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (origin && URL.parse(origin)?.host !== request.headers.get("host")) return false;
  return (request.headers.get("content-type") ?? "").includes("application/json");
}

export async function POST(request: Request) {
  if (!fromThisPage(request)) return Response.json({ error: "Not allowed from here" }, { status: 403 });
  const c = config();
  if (!c) return Response.json({ error: "Set OBSIDIAN_VAULT in .env.local" }, { status: 404 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Expected { file, header, content }" }, { status: 400 });

  const root = path.join(c.vault, c.folder);
  const target = path.resolve(root, body.data.file);
  // Only Markdown files inside the Morph folder: no "..", no absolute paths, no other extensions.
  if (!target.startsWith(root + path.sep) || path.extname(target) !== ".md") {
    return Response.json({ error: "Invalid file" }, { status: 400 });
  }

  try {
    await access(c.vault);
  } catch {
    return Response.json({ error: `Vault not found: ${c.vault}` }, { status: 404 });
  }

  await mkdir(path.dirname(target), { recursive: true });
  const existing = await readFile(target, "utf8").catch(() => null);
  const text = existing === null ? body.data.header + body.data.content : (existing.endsWith("\n") || existing === "" ? "" : "\n") + body.data.content;
  await appendFile(target, text, "utf8");
  return Response.json({ ok: true, file: path.relative(c.vault, target) });
}
